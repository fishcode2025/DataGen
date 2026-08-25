import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';

import { type SQLInputValue } from 'node:sqlite';

import type { ExcelSheet, ExcelSource } from '@/types/models';

import { inspectExcelSource } from './excelImport';
import { openDatabase, runInTransaction } from './sqlite';

export interface ImportExcelSourceInput {
  projectId: string;
  filePath: string;
}

export interface ImportExcelSourceResult {
  source: ExcelSource;
  isDuplicateSource: boolean;
}

export interface ExcelSourceService {
  listSources: (projectId: string) => ExcelSource[];
  getSource: (projectId: string, sourceId: string) => ExcelSource;
  importSource: (input: ImportExcelSourceInput) => Promise<ImportExcelSourceResult>;
  deleteSource: (projectId: string, sourceId: string) => void;
  close: () => void;
}

export interface ExcelSourceServiceOptions {
  dbPath: string;
}

export const createExcelSourceService = ({ dbPath }: ExcelSourceServiceOptions): ExcelSourceService => {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = openDatabase(dbPath, ['foreign_keys = ON']);
  let isClosed = false;

  database.exec(`
    CREATE TABLE IF NOT EXISTS excel_sources (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      sheet_count INTEGER NOT NULL,
      summary_hash TEXT NOT NULL,
      imported_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'deprecated')),
      UNIQUE (project_id, summary_hash)
    );

    CREATE TABLE IF NOT EXISTS excel_source_sheets (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      name TEXT NOT NULL,
      row_count INTEGER NOT NULL,
      column_count INTEGER NOT NULL,
      headers_json TEXT NOT NULL,
      table_definition_id TEXT NOT NULL,
      is_duplicate_table_definition INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL,
      FOREIGN KEY (source_id) REFERENCES excel_sources(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_excel_sources_project_id_imported_at
      ON excel_sources(project_id, imported_at DESC);

    CREATE INDEX IF NOT EXISTS idx_excel_source_sheets_source_id_sort_order
      ON excel_source_sheets(source_id, sort_order ASC);
  `);

  const listSourcesStatement = database.prepare(`
    SELECT
      id,
      project_id,
      file_name,
      file_path,
      file_size,
      sheet_count,
      summary_hash,
      imported_at,
      status
    FROM excel_sources
    WHERE project_id = ?
    ORDER BY imported_at DESC, file_name COLLATE NOCASE ASC
  `);

  const getSourceStatement = database.prepare(`
    SELECT
      id,
      project_id,
      file_name,
      file_path,
      file_size,
      sheet_count,
      summary_hash,
      imported_at,
      status
    FROM excel_sources
    WHERE project_id = ? AND id = ?
    LIMIT 1
  `);

  const getSourceBySummaryHashStatement = database.prepare(`
    SELECT
      id,
      project_id,
      file_name,
      file_path,
      file_size,
      sheet_count,
      summary_hash,
      imported_at,
      status
    FROM excel_sources
    WHERE project_id = ? AND summary_hash = ?
    LIMIT 1
  `);

  const listSheetsStatement = database.prepare(`
    SELECT
      id,
      source_id,
      name,
      row_count,
      column_count,
      headers_json,
      table_definition_id,
      is_duplicate_table_definition,
      sort_order
    FROM excel_source_sheets
    WHERE source_id = ?
    ORDER BY sort_order ASC
  `);

  const listExistingSummaryHashesStatement = database.prepare(`
    SELECT summary_hash
    FROM excel_sources
    WHERE project_id = ?
  `);

  const listExistingTableDefinitionIdsStatement = database.prepare(`
    SELECT sheets.table_definition_id
    FROM excel_source_sheets AS sheets
    INNER JOIN excel_sources AS sources ON sources.id = sheets.source_id
    WHERE sources.project_id = ?
  `);

  const deleteSourceStatement = database.prepare('DELETE FROM excel_sources WHERE project_id = ? AND id = ?');

  const getProjectStatement = database.prepare('SELECT id FROM projects WHERE id = ? LIMIT 1');

  const insertSourceStatement = database.prepare(`
    INSERT INTO excel_sources (
      id,
      project_id,
      file_name,
      file_path,
      file_size,
      sheet_count,
      summary_hash,
      imported_at,
      status
    ) VALUES (
      @id,
      @project_id,
      @file_name,
      @file_path,
      @file_size,
      @sheet_count,
      @summary_hash,
      @imported_at,
      @status
    )
  `);

  const insertSheetStatement = database.prepare(`
    INSERT INTO excel_source_sheets (
      id,
      source_id,
      name,
      row_count,
      column_count,
      headers_json,
      table_definition_id,
      is_duplicate_table_definition,
      sort_order
    ) VALUES (
      @id,
      @source_id,
      @name,
      @row_count,
      @column_count,
      @headers_json,
      @table_definition_id,
      @is_duplicate_table_definition,
      @sort_order
    )
  `);

  return {
    listSources: (projectId: string) => {
      const sourceRows = listSourcesStatement.all(projectId) as unknown as ExcelSourceRow[];
      return sourceRows.map((sourceRow) => mapExcelSourceRow(sourceRow, listSheetsForSource(listSheetsStatement, sourceRow.id)));
    },
    getSource: (projectId: string, sourceId: string) => {
      const sourceRow = getSourceStatement.get(projectId, sourceId) as ExcelSourceRow | undefined;

      if (!sourceRow) {
        throw new Error('Excel 来源不存在。');
      }

      return mapExcelSourceRow(sourceRow, listSheetsForSource(listSheetsStatement, sourceId));
    },
    importSource: async ({ projectId, filePath }) => {
      ensureProjectExists(getProjectStatement, projectId);

      const normalizedFilePath = normalizeFilePath(filePath);
      const existingSummaryHashRows = listExistingSummaryHashesStatement.all(projectId) as Array<{
        summary_hash: string;
      }>;
      const existingSummaryHashes = existingSummaryHashRows.map((row) => row.summary_hash);
      const existingTableDefinitionIds = (
        listExistingTableDefinitionIdsStatement.all(projectId) as Array<{ table_definition_id: string }>
      ).map((row) => row.table_definition_id);

      const inspection = await inspectExcelSource({
        filePath: normalizedFilePath,
        existingSourceIds: existingSummaryHashes,
        existingTableDefinitionIds,
      });

      if (inspection.isDuplicateSource) {
        const existingSourceRow = getSourceBySummaryHashStatement.get(projectId, inspection.sourceId) as
          | ExcelSourceRow
          | undefined;

        if (!existingSourceRow) {
          throw new Error('检测到重复来源，但未找到现有档案。');
        }

        return {
          source: mapExcelSourceRow(existingSourceRow, listSheetsForSource(listSheetsStatement, existingSourceRow.id)),
          isDuplicateSource: true,
        };
      }

      const fileStat = await stat(normalizedFilePath);
      const importedAt = new Date().toISOString();
      const sourceId = `src-${randomUUID()}`;

      const sourceRow: ExcelSourceRow = {
        id: sourceId,
        project_id: projectId,
        file_name: path.basename(normalizedFilePath),
        file_path: normalizedFilePath,
        file_size: fileStat.size,
        sheet_count: inspection.sheets.length,
        summary_hash: inspection.sourceId,
        imported_at: importedAt,
        status: 'active',
      };

      const sheetRows: SheetInsertRow[] = inspection.sheets.map((sheet, index) => ({
        id: `sheet-${randomUUID()}`,
        source_id: sourceId,
        name: sheet.name,
        row_count: sheet.rowCount,
        column_count: sheet.columnCount,
        headers_json: JSON.stringify(sheet.headers),
        table_definition_id: sheet.tableDefinitionId,
        is_duplicate_table_definition: sheet.isDuplicateTableDefinition ? 1 : 0,
        sort_order: index,
      }));

      try {
        runInTransaction(database, () => {
          insertSourceStatement.run(toSourceRecord(sourceRow));

          for (const sheet of sheetRows) {
            insertSheetStatement.run(toSheetRecord(sheet));
          }
        });
      } catch (error) {
        throw mapExcelSourceDatabaseError(error);
      }

      return {
        source: mapExcelSourceRow(sourceRow, sheetRows.map(mapExcelSheetRow)),
        isDuplicateSource: false,
      };
    },
    deleteSource: (projectId: string, sourceId: string) => {
      // Throws if not found
      const _source = getSourceStatement.get(projectId, sourceId) as ExcelSourceRow | undefined;

      if (!_source) {
        throw new Error('Excel 来源不存在。');
      }

      deleteSourceStatement.run(projectId, sourceId);
    },
    close: () => {
      if (isClosed) {
        return;
      }

      database.close();
      isClosed = true;
    },
  };
};

interface ExcelSourceRow {
  id: string;
  project_id: string;
  file_name: string;
  file_path: string;
  file_size: number;
  sheet_count: number;
  summary_hash: string;
  imported_at: string;
  status: ExcelSource['status'];
}

interface SheetRow {
  id: string;
  source_id: string;
  name: string;
  row_count: number;
  column_count: number;
  headers_json: string;
  table_definition_id: string;
  is_duplicate_table_definition: number;
  sort_order: number;
}

interface SheetInsertRow extends SheetRow {}

const listSheetsForSource = (
  statement: { all: (...anonymousParameters: SQLInputValue[]) => unknown },
  sourceId: string,
): ExcelSheet[] => {
  const sheetRows = statement.all(sourceId) as SheetRow[];
  return sheetRows.map(mapExcelSheetRow);
};

const ensureProjectExists = (statement: { get: (...anonymousParameters: SQLInputValue[]) => unknown }, projectId: string) => {
  const projectRow = statement.get(projectId) as { id: string } | undefined;

  if (!projectRow) {
    throw new Error('项目不存在。');
  }
};

const toSourceRecord = (row: ExcelSourceRow): Record<string, SQLInputValue> => {
  return {
    id: row.id,
    project_id: row.project_id,
    file_name: row.file_name,
    file_path: row.file_path,
    file_size: row.file_size,
    sheet_count: row.sheet_count,
    summary_hash: row.summary_hash,
    imported_at: row.imported_at,
    status: row.status,
  };
};

const toSheetRecord = (row: SheetInsertRow): Record<string, SQLInputValue> => {
  return {
    id: row.id,
    source_id: row.source_id,
    name: row.name,
    row_count: row.row_count,
    column_count: row.column_count,
    headers_json: row.headers_json,
    table_definition_id: row.table_definition_id,
    is_duplicate_table_definition: row.is_duplicate_table_definition,
    sort_order: row.sort_order,
  };
};

const normalizeFilePath = (filePath: string): string => {
  const normalizedFilePath = filePath.trim();

  if (!normalizedFilePath) {
    throw new Error('Excel 文件路径不能为空。');
  }

  return normalizedFilePath;
};

const mapExcelSourceRow = (row: ExcelSourceRow, sheets: ExcelSheet[]): ExcelSource => {
  return {
    id: row.id,
    projectId: row.project_id,
    fileName: row.file_name,
    filePath: row.file_path,
    fileSize: row.file_size,
    sheetCount: row.sheet_count,
    sheets,
    summaryHash: row.summary_hash,
    importedAt: row.imported_at,
    status: row.status,
  };
};

const mapExcelSheetRow = (row: SheetRow): ExcelSheet => {
  return {
    id: row.id,
    name: row.name,
    rowCount: row.row_count,
    columnCount: row.column_count,
    headers: parseHeaders(row.headers_json),
    tableDefinitionId: row.table_definition_id,
    isDuplicateTableDefinition: Boolean(row.is_duplicate_table_definition),
  };
};

const parseHeaders = (value: string): string[] => {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

const mapExcelSourceDatabaseError = (error: unknown): Error => {
  if (
    error instanceof Error &&
    error.message.includes('UNIQUE constraint failed: excel_sources.project_id, excel_sources.summary_hash')
  ) {
    return new Error('该 Excel 来源已存在于当前项目中。');
  }

  return error instanceof Error ? error : new Error('Excel 来源保存失败。');
};