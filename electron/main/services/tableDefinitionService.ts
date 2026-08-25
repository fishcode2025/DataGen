import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { type SQLInputValue } from 'node:sqlite';

import type { DetailTable, FieldRule, KeyConstraint, MasterTable, DetailTableReference, MasterTableRecord } from '@/types/models';

import { openDatabase, runInTransaction } from './sqlite';
import { generateMasterTablePreviewRow, generateMasterTableRows } from './masterTableRecordGenerator';
import { validateDetailTableReferences } from './relationBindingService';

export interface CreateTableDefinitionInput {
  projectId: string;
  name: string;
  description?: string;
}

export interface UpdateMasterTableInput {
  projectId: string;
  tableId: string;
  name: string;
  description?: string;
  status: MasterTable['status'];
  fields: FieldRule[];
  keyConstraints: KeyConstraint[];
}

export interface UpdateDetailTableInput {
  projectId: string;
  tableId: string;
  name: string;
  description?: string;
  status: DetailTable['status'];
  fields: FieldRule[];
  references: DetailTableReference[];
}

export interface DeriveTableDefinitionInput {
  projectId: string;
  sourceId: string;
  sheetId: string;
}

export interface DeriveTableDefinitionResult<TTable> {
  table: TTable;
  isExisting: boolean;
}

export interface PreviewMasterTableRecordInput {
  fields: FieldRule[];
  keyConstraints?: KeyConstraint[];
  rowNumber?: number;
}

export interface GenerateMasterTableDataInput {
  projectId: string;
  tableId: string;
  mode: 'replace' | 'append';
  count: number;
}

export interface GenerateMasterTableDataResult {
  table: MasterTable;
  records: MasterTableRecord[];
}

export interface TableDefinitionService {
  listMasterTables: (projectId: string) => MasterTable[];
  getMasterTable: (projectId: string, tableId: string) => MasterTable;
  createMasterTable: (input: CreateTableDefinitionInput) => MasterTable;
  updateMasterTable: (input: UpdateMasterTableInput) => MasterTable;
  deriveMasterTable: (input: DeriveTableDefinitionInput) => DeriveTableDefinitionResult<MasterTable>;
  previewMasterTableRecord: (input: PreviewMasterTableRecordInput) => MasterTableRecord;
  generateMasterTableData: (input: GenerateMasterTableDataInput) => GenerateMasterTableDataResult;
  listMasterTableRecords: (projectId: string, tableId: string) => MasterTableRecord[];
  deleteMasterTable: (projectId: string, tableId: string) => void;
  deleteDetailTable: (projectId: string, tableId: string) => void;
  listDetailTables: (projectId: string) => DetailTable[];
  getDetailTable: (projectId: string, tableId: string) => DetailTable;
  createDetailTable: (input: CreateTableDefinitionInput) => DetailTable;
  updateDetailTable: (input: UpdateDetailTableInput) => DetailTable;
  deriveDetailTable: (input: DeriveTableDefinitionInput) => DeriveTableDefinitionResult<DetailTable>;
  close: () => void;
}

export interface TableDefinitionServiceOptions {
  dbPath: string;
}

export const createTableDefinitionService = ({ dbPath }: TableDefinitionServiceOptions): TableDefinitionService => {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = openDatabase(dbPath, ['foreign_keys = ON']);
  let isClosed = false;

  database.exec(`
    CREATE TABLE IF NOT EXISTS master_tables (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      source_id TEXT,
      source_sheet_id TEXT,
      source_sheet_definition_id TEXT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('draft', 'ready')),
      fields_json TEXT NOT NULL,
      key_constraints_json TEXT NOT NULL,
      record_count INTEGER NOT NULL DEFAULT 0,
      last_generated_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (source_id) REFERENCES excel_sources(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS detail_tables (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      source_id TEXT,
      source_sheet_id TEXT,
      source_sheet_definition_id TEXT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('draft', 'ready')),
      fields_json TEXT NOT NULL,
      references_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (source_id) REFERENCES excel_sources(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS master_table_records (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      table_id TEXT NOT NULL,
      row_number INTEGER NOT NULL,
      values_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (table_id) REFERENCES master_tables(id) ON DELETE CASCADE,
      UNIQUE (table_id, row_number)
    );

    CREATE INDEX IF NOT EXISTS idx_master_tables_project_id_updated_at
      ON master_tables(project_id, updated_at DESC, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_master_tables_project_sheet_definition
      ON master_tables(project_id, source_sheet_definition_id);

    CREATE INDEX IF NOT EXISTS idx_detail_tables_project_id_updated_at
      ON detail_tables(project_id, updated_at DESC, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_detail_tables_project_sheet_definition
      ON detail_tables(project_id, source_sheet_definition_id);

    CREATE INDEX IF NOT EXISTS idx_master_table_records_table_id_row_number
      ON master_table_records(table_id, row_number ASC);
  `);

  const getProjectStatement = database.prepare('SELECT id FROM projects WHERE id = ? LIMIT 1');
  const getSourceSheetStatement = database.prepare(`
    SELECT
      sheets.id,
      sheets.source_id,
      sources.file_name,
      sheets.name,
      sheets.headers_json,
      sheets.table_definition_id
    FROM excel_source_sheets AS sheets
    INNER JOIN excel_sources AS sources ON sources.id = sheets.source_id
    WHERE sources.project_id = ?
      AND sources.id = ?
      AND sheets.id = ?
    LIMIT 1
  `);

  const listMasterTablesStatement = database.prepare(`
    SELECT
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      key_constraints_json,
      record_count,
      last_generated_at,
      created_at,
      updated_at
    FROM master_tables
    WHERE project_id = ?
    ORDER BY updated_at DESC, created_at DESC, name COLLATE NOCASE ASC
  `);
  const getMasterTableStatement = database.prepare(`
    SELECT
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      key_constraints_json,
      record_count,
      last_generated_at,
      created_at,
      updated_at
    FROM master_tables
    WHERE project_id = ? AND id = ?
    LIMIT 1
  `);
  const getExistingMasterBySheetDefinitionStatement = database.prepare(`
    SELECT
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      key_constraints_json,
      record_count,
      last_generated_at,
      created_at,
      updated_at
    FROM master_tables
    WHERE project_id = ? AND source_sheet_definition_id = ?
    ORDER BY created_at ASC
    LIMIT 1
  `);
  const insertMasterTableStatement = database.prepare(`
    INSERT INTO master_tables (
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      key_constraints_json,
      record_count,
      last_generated_at,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @project_id,
      @source_id,
      @source_sheet_id,
      @source_sheet_definition_id,
      @name,
      @description,
      @status,
      @fields_json,
      @key_constraints_json,
      @record_count,
      @last_generated_at,
      @created_at,
      @updated_at
    )
  `);
  const updateMasterTableStatement = database.prepare(`
    UPDATE master_tables
    SET name = @name,
        description = @description,
        status = @status,
        fields_json = @fields_json,
        key_constraints_json = @key_constraints_json,
        updated_at = @updated_at
    WHERE project_id = @project_id AND id = @id
  `);
  const listMasterTableRecordsStatement = database.prepare(`
    SELECT
      id,
      project_id,
      table_id,
      row_number,
      values_json,
      created_at
    FROM master_table_records
    WHERE project_id = ? AND table_id = ?
    ORDER BY row_number ASC, created_at ASC
  `);
  const deleteMasterTableStatement = database.prepare(`
    DELETE FROM master_tables
    WHERE project_id = ? AND id = ?
  `);
  const deleteDetailTableStatement = database.prepare(`
    DELETE FROM detail_tables
    WHERE project_id = ? AND id = ?
  `);
  const deleteMasterTableRecordsStatement = database.prepare(`
    DELETE FROM master_table_records
    WHERE project_id = ? AND table_id = ?
  `);
  const insertMasterTableRecordStatement = database.prepare(`
    INSERT INTO master_table_records (
      id,
      project_id,
      table_id,
      row_number,
      values_json,
      created_at
    ) VALUES (
      @id,
      @project_id,
      @table_id,
      @row_number,
      @values_json,
      @created_at
    )
  `);
  const updateMasterTableGenerationStatement = database.prepare(`
    UPDATE master_tables
    SET record_count = @record_count,
        last_generated_at = @last_generated_at,
        updated_at = @updated_at
    WHERE project_id = @project_id AND id = @id
  `);

  const listDetailTablesStatement = database.prepare(`
    SELECT
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      references_json,
      created_at,
      updated_at
    FROM detail_tables
    WHERE project_id = ?
    ORDER BY updated_at DESC, created_at DESC, name COLLATE NOCASE ASC
  `);
  const getDetailTableStatement = database.prepare(`
    SELECT
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      references_json,
      created_at,
      updated_at
    FROM detail_tables
    WHERE project_id = ? AND id = ?
    LIMIT 1
  `);
  const getExistingDetailBySheetDefinitionStatement = database.prepare(`
    SELECT
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      references_json,
      created_at,
      updated_at
    FROM detail_tables
    WHERE project_id = ? AND source_sheet_definition_id = ?
    ORDER BY created_at ASC
    LIMIT 1
  `);
  const insertDetailTableStatement = database.prepare(`
    INSERT INTO detail_tables (
      id,
      project_id,
      source_id,
      source_sheet_id,
      source_sheet_definition_id,
      name,
      description,
      status,
      fields_json,
      references_json,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @project_id,
      @source_id,
      @source_sheet_id,
      @source_sheet_definition_id,
      @name,
      @description,
      @status,
      @fields_json,
      @references_json,
      @created_at,
      @updated_at
    )
  `);
  const updateDetailTableStatement = database.prepare(`
    UPDATE detail_tables
    SET name = @name,
        description = @description,
        status = @status,
        fields_json = @fields_json,
        references_json = @references_json,
        updated_at = @updated_at
    WHERE project_id = @project_id AND id = @id
  `);

  return {
    listMasterTables: (projectId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const rows = listMasterTablesStatement.all(projectId) as unknown as MasterTableRow[];
      return rows.map(mapMasterTableRow);
    },
    getMasterTable: (projectId: string, tableId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const row = getMasterTableStatement.get(projectId, tableId) as MasterTableRow | undefined;

      if (!row) {
        throw new Error('主表不存在。');
      }

      return mapMasterTableRow(row);
    },
    createMasterTable: ({ projectId, name, description = '' }) => {
      ensureProjectExists(getProjectStatement, projectId);

      const table = buildMasterTable({
        projectId,
        name,
        description,
      });

      insertMasterTableStatement.run(toMasterTableRecord(table));
      return table;
    },
    updateMasterTable: ({ projectId, tableId, name, description = '', status, fields, keyConstraints }) => {
      ensureProjectExists(getProjectStatement, projectId);

      const existingRow = getMasterTableStatement.get(projectId, tableId) as MasterTableRow | undefined;
      if (!existingRow) {
        throw new Error('主表不存在。');
      }

      const existingTable = mapMasterTableRow(existingRow);
      const updatedTable: MasterTable = {
        ...existingTable,
        name: normalizeName(name),
        description: description.trim(),
        status,
        fields: normalizeFieldRules(fields),
        keyConstraints: normalizeKeyConstraints(keyConstraints),
        updatedAt: new Date().toISOString(),
      };

      validateKeyConstraints(updatedTable.fields, updatedTable.keyConstraints);

      const result = updateMasterTableStatement.run(toMasterTableUpdateRecord(updatedTable));
      if (result.changes === 0) {
        throw new Error('主表不存在。');
      }

      return updatedTable;
    },
    deriveMasterTable: ({ projectId, sourceId, sheetId }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const sheet = getSourceSheet(getSourceSheetStatement, projectId, sourceId, sheetId);

      const existingRow = getExistingMasterBySheetDefinitionStatement.get(
        projectId,
        sheet.table_definition_id,
      ) as MasterTableRow | undefined;

      if (existingRow) {
        return {
          table: mapMasterTableRow(existingRow),
          isExisting: true,
        };
      }

      const table = buildMasterTable({
        projectId,
        name: `${sheet.file_name}-${sheet.name}主表`,
        description: `从 Excel ${sheet.file_name} 的 ${sheet.name} 派生的主表草稿`,
        sourceId,
        sourceSheetId: sheet.id,
        sourceSheetDefinitionId: sheet.table_definition_id,
        headers: parseStringArray(sheet.headers_json),
      });

      runInTransaction(database, () => {
        insertMasterTableStatement.run(toMasterTableRecord(table));
      });

      return {
        table,
        isExisting: false,
      };
    },
    previewMasterTableRecord: ({ fields, keyConstraints = [], rowNumber }) => {
      const normalizedFields = normalizeFieldRules(fields);
      const normalizedConstraints = normalizeKeyConstraints(keyConstraints);
      return generateMasterTablePreviewRow({ fields: normalizedFields, keyConstraints: normalizedConstraints, rowNumber });
    },
    generateMasterTableData: ({ projectId, tableId, mode, count }) => {
      ensureProjectExists(getProjectStatement, projectId);

      const existingRow = getMasterTableStatement.get(projectId, tableId) as MasterTableRow | undefined;
      if (!existingRow) {
        throw new Error('主表不存在。');
      }

      const table = mapMasterTableRow(existingRow);
      const existingRecords = mode === 'append'
        ? (listMasterTableRecordsStatement.all(projectId, tableId) as unknown as MasterTableRecordRow[]).map(mapMasterTableRecordRow)
        : [];
      const nextRows = generateMasterTableRows({
        fields: table.fields,
        keyConstraints: table.keyConstraints,
        count,
        existingRecords,
        startRowNumber: mode === 'append' ? existingRecords.length + 1 : 1,
      });
      const persistedRows = mode === 'append' ? [...existingRecords, ...nextRows] : nextRows;
      const generatedAt = new Date().toISOString();
      const updatedTable: MasterTable = {
        ...table,
        recordCount: persistedRows.length,
        lastGeneratedAt: generatedAt,
        updatedAt: generatedAt,
      };

      runInTransaction(database, () => {
        if (mode === 'replace') {
          deleteMasterTableRecordsStatement.run(projectId, tableId);
        }

        for (const row of nextRows) {
          insertMasterTableRecordStatement.run(toMasterTableRecordRow(row, projectId, tableId, generatedAt));
        }

        const updateResult = updateMasterTableGenerationStatement.run(toMasterTableGenerationRecord(updatedTable));
        if (updateResult.changes === 0) {
          throw new Error('主表不存在。');
        }
      });

      return {
        table: updatedTable,
        records: persistedRows,
      };
    },
    listMasterTableRecords: (projectId: string, tableId: string) => {
      ensureProjectExists(getProjectStatement, projectId);

      const existingRow = getMasterTableStatement.get(projectId, tableId) as MasterTableRow | undefined;
      if (!existingRow) {
        throw new Error('主表不存在。');
      }

      const rows = listMasterTableRecordsStatement.all(projectId, tableId) as unknown as MasterTableRecordRow[];
      return rows.map(mapMasterTableRecordRow);
    },
    deleteMasterTable: (projectId: string, tableId: string) => {
      ensureProjectExists(getProjectStatement, projectId);

      const existingRow = getMasterTableStatement.get(projectId, tableId) as MasterTableRow | undefined;
      if (!existingRow) {
        throw new Error('主表不存在。');
      }

      runInTransaction(database, () => {
        deleteMasterTableRecordsStatement.run(projectId, tableId);
        deleteMasterTableStatement.run(projectId, tableId);
      });
    },
    deleteDetailTable: (projectId: string, tableId: string) => {
      ensureProjectExists(getProjectStatement, projectId);

      const existingRow = getDetailTableStatement.get(projectId, tableId) as DetailTableRow | undefined;
      if (!existingRow) {
        throw new Error('明细表不存在。');
      }

      runInTransaction(database, () => {
        deleteDetailTableStatement.run(projectId, tableId);
      });
    },
    listDetailTables: (projectId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const rows = listDetailTablesStatement.all(projectId) as unknown as DetailTableRow[];
      return rows.map(mapDetailTableRow);
    },
    getDetailTable: (projectId: string, tableId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const row = getDetailTableStatement.get(projectId, tableId) as DetailTableRow | undefined;

      if (!row) {
        throw new Error('明细表不存在。');
      }

      return mapDetailTableRow(row);
    },
    createDetailTable: ({ projectId, name, description = '' }) => {
      ensureProjectExists(getProjectStatement, projectId);

      const table = buildDetailTable({
        projectId,
        name,
        description,
      });

      insertDetailTableStatement.run(toDetailTableRecord(table));
      return table;
    },
    updateDetailTable: ({ projectId, tableId, name, description = '', status, fields, references }) => {
      ensureProjectExists(getProjectStatement, projectId);

      const existingRow = getDetailTableStatement.get(projectId, tableId) as DetailTableRow | undefined;
      if (!existingRow) {
        throw new Error('明细表不存在。');
      }

      const existingTable = mapDetailTableRow(existingRow);
      const normalizedFields = normalizeFieldRules(fields);
      const normalizedReferences = normalizeDetailTableReferences(references, normalizedFields);
      const updatedTable: DetailTable = {
        ...existingTable,
        name: normalizeName(name),
        description: description.trim(),
        status,
        fields: normalizedFields,
        references: normalizedReferences,
        updatedAt: new Date().toISOString(),
      };

      validateDetailTableForPersistence(updatedTable);

      const result = updateDetailTableStatement.run(toDetailTableUpdateRecord(updatedTable));
      if (result.changes === 0) {
        throw new Error('明细表不存在。');
      }

      return updatedTable;
    },
    deriveDetailTable: ({ projectId, sourceId, sheetId }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const sheet = getSourceSheet(getSourceSheetStatement, projectId, sourceId, sheetId);

      const existingRow = getExistingDetailBySheetDefinitionStatement.get(
        projectId,
        sheet.table_definition_id,
      ) as DetailTableRow | undefined;

      if (existingRow) {
        return {
          table: mapDetailTableRow(existingRow),
          isExisting: true,
        };
      }

      const table = buildDetailTable({
        projectId,
        name: `${sheet.file_name}-${sheet.name}明细表`,
        description: `从 Excel ${sheet.file_name} 的 ${sheet.name} 派生的明细表草稿`,
        sourceId,
        sourceSheetId: sheet.id,
        sourceSheetDefinitionId: sheet.table_definition_id,
        headers: parseStringArray(sheet.headers_json),
      });

      runInTransaction(database, () => {
        insertDetailTableStatement.run(toDetailTableRecord(table));
      });

      return {
        table,
        isExisting: false,
      };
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

interface SourceSheetRow {
  id: string;
  source_id: string;
  file_name: string;
  name: string;
  headers_json: string;
  table_definition_id: string;
}

interface MasterTableRow {
  id: string;
  project_id: string;
  source_id: string | null;
  source_sheet_id: string | null;
  source_sheet_definition_id: string | null;
  name: string;
  description: string;
  status: MasterTable['status'];
  fields_json: string;
  key_constraints_json: string;
  record_count: number;
  last_generated_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MasterTableRecordRow {
  id: string;
  project_id: string;
  table_id: string;
  row_number: number;
  values_json: string;
  created_at: string;
}

interface DetailTableRow {
  id: string;
  project_id: string;
  source_id: string | null;
  source_sheet_id: string | null;
  source_sheet_definition_id: string | null;
  name: string;
  description: string;
  status: DetailTable['status'];
  fields_json: string;
  references_json: string;
  created_at: string;
  updated_at: string;
}

const ensureProjectExists = (statement: { get: (...anonymousParameters: SQLInputValue[]) => unknown }, projectId: string) => {
  const projectRow = statement.get(projectId) as { id: string } | undefined;

  if (!projectRow) {
    throw new Error('项目不存在。');
  }
};

const getSourceSheet = (
  statement: { get: (...anonymousParameters: SQLInputValue[]) => unknown },
  projectId: string,
  sourceId: string,
  sheetId: string,
): SourceSheetRow => {
  const row = statement.get(projectId, sourceId, sheetId) as SourceSheetRow | undefined;

  if (!row) {
    throw new Error('来源 Sheet 不存在。');
  }

  return row;
};

const buildMasterTable = ({
  projectId,
  name,
  description,
  sourceId,
  sourceSheetId,
  sourceSheetDefinitionId,
  headers = [],
}: {
  projectId: string;
  name: string;
  description: string;
  sourceId?: string;
  sourceSheetId?: string;
  sourceSheetDefinitionId?: string;
  headers?: string[];
}): MasterTable => {
  const now = new Date().toISOString();

  return {
    id: `master-${randomUUID()}`,
    projectId,
    sourceId,
    sourceSheetId,
    sourceSheetDefinitionId,
    name: normalizeName(name),
    description: description.trim(),
    status: 'draft',
    fields: buildFields(headers),
    keyConstraints: [],
    recordCount: 0,
    createdAt: now,
    updatedAt: now,
  };
};

const buildDetailTable = ({
  projectId,
  name,
  description,
  sourceId,
  sourceSheetId,
  sourceSheetDefinitionId,
  headers = [],
}: {
  projectId: string;
  name: string;
  description: string;
  sourceId?: string;
  sourceSheetId?: string;
  sourceSheetDefinitionId?: string;
  headers?: string[];
}): DetailTable => {
  const now = new Date().toISOString();

  return {
    id: `detail-${randomUUID()}`,
    projectId,
    sourceId,
    sourceSheetId,
    sourceSheetDefinitionId,
    name: normalizeName(name),
    description: description.trim(),
    status: 'draft',
    fields: buildFields(headers),
    references: [],
    createdAt: now,
    updatedAt: now,
  };
};

const buildFields = (headers: string[]): FieldRule[] => {
  return normalizeFieldRules(
    headers.map((header, index) => ({
      id: `field-${randomUUID()}`,
      name: header,
      type: 'string',
      strategy: 'faker',
      strategyConfig: { subtype: 'address' },
      nullable: true,
      unique: false,
      order: index + 1,
    })),
  );
};

const toMasterTableRecord = (table: MasterTable): Record<string, SQLInputValue> => {
  const normalizedFields = normalizeFieldRules(table.fields);

  return {
    id: table.id,
    project_id: table.projectId,
    source_id: table.sourceId ?? null,
    source_sheet_id: table.sourceSheetId ?? null,
    source_sheet_definition_id: table.sourceSheetDefinitionId ?? null,
    name: table.name,
    description: table.description,
    status: table.status,
    fields_json: JSON.stringify(normalizedFields),
    key_constraints_json: JSON.stringify(table.keyConstraints),
    record_count: table.recordCount,
    last_generated_at: table.lastGeneratedAt ?? null,
    created_at: table.createdAt,
    updated_at: table.updatedAt,
  };
};

const toMasterTableRecordRow = (
  row: MasterTableRecord,
  projectId: string,
  tableId: string,
  createdAt: string,
): Record<string, SQLInputValue> => {
  return {
    id: row.rowId,
    project_id: projectId,
    table_id: tableId,
    row_number: row.rowNumber,
    values_json: JSON.stringify(row.values),
    created_at: createdAt,
  };
};

const toDetailTableUpdateRecord = (table: DetailTable): Record<string, SQLInputValue> => {
  const normalizedFields = normalizeFieldRules(table.fields);

  return {
    id: table.id,
    project_id: table.projectId,
    name: table.name,
    description: table.description,
    status: table.status,
    fields_json: JSON.stringify(normalizedFields),
    references_json: JSON.stringify(table.references),
    updated_at: table.updatedAt,
  };
};

const toDetailTableRecord = (table: DetailTable): Record<string, SQLInputValue> => {
  const normalizedFields = normalizeFieldRules(table.fields);

  return {
    id: table.id,
    project_id: table.projectId,
    source_id: table.sourceId ?? null,
    source_sheet_id: table.sourceSheetId ?? null,
    source_sheet_definition_id: table.sourceSheetDefinitionId ?? null,
    name: table.name,
    description: table.description,
    status: table.status,
    fields_json: JSON.stringify(normalizedFields),
    references_json: JSON.stringify(table.references),
    created_at: table.createdAt,
    updated_at: table.updatedAt,
  };
};

const toMasterTableUpdateRecord = (table: MasterTable): Record<string, SQLInputValue> => {
  const normalizedFields = normalizeFieldRules(table.fields);

  return {
    id: table.id,
    project_id: table.projectId,
    name: table.name,
    description: table.description,
    status: table.status,
    fields_json: JSON.stringify(normalizedFields),
    key_constraints_json: JSON.stringify(table.keyConstraints),
    updated_at: table.updatedAt,
  };
};

const toMasterTableGenerationRecord = (table: MasterTable): Record<string, SQLInputValue> => {
  return {
    id: table.id,
    project_id: table.projectId,
    record_count: table.recordCount,
    last_generated_at: table.lastGeneratedAt ?? null,
    updated_at: table.updatedAt,
  };
};

const mapMasterTableRow = (row: MasterTableRow): MasterTable => {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceId: row.source_id ?? undefined,
    sourceSheetId: row.source_sheet_id ?? undefined,
    sourceSheetDefinitionId: row.source_sheet_definition_id ?? undefined,
    name: row.name,
    description: row.description,
    status: row.status,
    fields: parseFieldRules(row.fields_json),
    keyConstraints: parseKeyConstraints(row.key_constraints_json),
    recordCount: row.record_count,
    lastGeneratedAt: row.last_generated_at ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const mapMasterTableRecordRow = (row: MasterTableRecordRow): MasterTableRecord => {
  return {
    rowId: row.id,
    rowNumber: row.row_number,
    values: parseJsonObject(row.values_json),
  };
};

const mapDetailTableRow = (row: DetailTableRow): DetailTable => {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceId: row.source_id ?? undefined,
    sourceSheetId: row.source_sheet_id ?? undefined,
    sourceSheetDefinitionId: row.source_sheet_definition_id ?? undefined,
    name: row.name,
    description: row.description,
    status: row.status,
    fields: parseFieldRules(row.fields_json),
    references: parseDetailTableReferences(row.references_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const parseFieldRules = (value: string): FieldRule[] => {
  const parsed = parseJsonArray(value);

  return normalizeFieldRules(parsed.flatMap((item, index) => {
    if (!isRecord(item) || typeof item.name !== 'string') {
      return [];
    }

    return [
      {
        id: typeof item.id === 'string' ? item.id : `field-${index}`,
        name: item.name,
        type: isFieldType(item.type) ? item.type : 'string',
        strategy: isFieldStrategy(item.strategy) ? item.strategy : 'faker',
        strategyConfig: isRecord(item.strategyConfig) ? item.strategyConfig : {},
        nullable: typeof item.nullable === 'boolean' ? item.nullable : true,
        unique: typeof item.unique === 'boolean' ? item.unique : false,
        order: typeof item.order === 'number' ? item.order : index + 1,
      },
    ];
  }));
};

const parseKeyConstraints = (value: string): KeyConstraint[] => {
  const parsed = parseJsonArray(value);

  return normalizeKeyConstraints(parsed.flatMap((item, index) => {
    if (!isRecord(item) || !Array.isArray(item.fields)) {
      return [];
    }

    return [
      {
        id: typeof item.id === 'string' ? item.id : `constraint-${index}`,
        type: isKeyConstraintType(item.type) ? item.type : 'index',
        fields: item.fields.filter((field): field is string => typeof field === 'string'),
      },
    ];
  }));
};

const normalizeFieldRules = (fields: FieldRule[]): FieldRule[] => {
  return [...fields]
    .map((field) => ({
      ...normalizeLegacyFieldRule(field),
      id: field.id.trim() || `field-${randomUUID()}`,
      name: field.name.trim(),
    }))
    .filter((field) => field.name)
    .sort((left, right) => left.order - right.order)
    .map((field, index) => ({
      ...field,
      order: index + 1,
    }));
};

const normalizeKeyConstraints = (constraints: KeyConstraint[]): KeyConstraint[] => {
  return constraints.flatMap((constraint, index) => {
    const fields = Array.from(new Set(constraint.fields.map((field) => field.trim()).filter(Boolean)));

    if (fields.length === 0) {
      return [];
    }

    return [
      {
        id: constraint.id.trim() || `constraint-${index + 1}`,
        type: constraint.type,
        fields,
      },
    ];
  });
};

const normalizeDetailTableReferences = (
  references: DetailTableReference[],
  fields: FieldRule[],
): DetailTableReference[] => {
  const fieldById = new Map(fields.map((field) => [field.id, field]));

  return references.flatMap((reference) => {
    const masterTableId = reference.masterTableId.trim();
    const masterTableName = reference.masterTableName.trim();

    if (!masterTableId || !masterTableName) {
      return [];
    }

    const normalizedSlots = reference.slots.flatMap((slot, slotIndex) => {
      const slotKey = slot.slotKey.trim() || `slot${slotIndex + 1}`;
      const slotLabel = slot.slotLabel.trim() || `槽位${slotIndex + 1}`;
      const normalizedMappings = slot.fieldMappings.flatMap((mapping) => {
        const detailField = fieldById.get(mapping.detailFieldId);
        const masterFieldId = mapping.masterFieldId.trim();
        const masterFieldName = mapping.masterFieldName.trim();

        if (!detailField || !masterFieldId || !masterFieldName) {
          return [];
        }

        return [
          {
            detailFieldId: detailField.id,
            detailFieldName: detailField.name,
            masterFieldId,
            masterFieldName,
          },
        ];
      });

      return [
        {
          slotKey,
          slotLabel,
          fieldMappings: normalizedMappings,
        },
      ];
    });

    return [
      {
        masterTableId,
        masterTableName,
        excludeSelfAssociation: reference.excludeSelfAssociation === true ? true : undefined,
        slots: normalizedSlots,
      },
    ];
  });
};

const normalizeLegacyFieldRule = (field: FieldRule): FieldRule => {
  if (field.strategy === 'mock') {
    const provider = toStringValue(field.strategyConfig.provider);

    if (provider === 'name') {
      return {
        ...field,
        strategy: 'name',
        strategyConfig: { category: 'custom', gender: 'any', world: 'any' },
      };
    }

    if (provider === 'phone') {
      return {
        ...field,
        strategy: 'faker',
        strategyConfig: { subtype: 'mobile' },
      };
    }

    if (provider === 'idCard') {
      return {
        ...field,
        strategy: 'faker',
        strategyConfig: { subtype: 'id_card' },
      };
    }

    return {
      ...field,
      strategy: 'faker',
      strategyConfig: { subtype: 'address' },
    };
  }

  if (field.strategy === 'random') {
    const values = toStringArray(field.strategyConfig.values);
    const decimals = toFiniteNumber((field.strategyConfig as Record<string, unknown>).decimals);
    const precision = toFiniteNumber(field.strategyConfig.precision);

    if (values.length > 0) {
      return {
        ...field,
        strategy: 'enum_pick',
        strategyConfig: { values },
      };
    }

    if (decimals !== null || precision !== null) {
      return {
        ...field,
        strategy: 'random_decimal',
        strategyConfig: {
          min: toFiniteNumber(field.strategyConfig.min) ?? 0,
          max: toFiniteNumber(field.strategyConfig.max) ?? 100,
          precision: precision ?? decimals ?? 2,
        },
      };
    }

    return {
      ...field,
      strategy: 'random_int',
      strategyConfig: {
        min: toFiniteNumber(field.strategyConfig.min) ?? 0,
        max: toFiniteNumber(field.strategyConfig.max) ?? 100,
      },
    };
  }

  if (field.strategy === 'faker') {
    const subtype = toStringValue(field.strategyConfig.subtype);

    return {
      ...field,
      strategyConfig: {
        ...field.strategyConfig,
        subtype: isFakerSubtype(subtype) ? subtype : 'address',
      },
    };
  }

  return field;
};

const validateKeyConstraints = (fields: FieldRule[], constraints: KeyConstraint[]): void => {
  const fieldIds = new Set(fields.map((field) => field.id));
  const primaryConstraints = constraints.filter((constraint) => constraint.type === 'primary');
  const uniqueConstraints = constraints.filter((constraint) => constraint.type === 'unique');

  if (primaryConstraints.length > 1) {
    throw new Error('主表最多只能定义一个主键约束。');
  }

  if (uniqueConstraints.length > 1) {
    throw new Error('主表最多只能定义一个唯一键约束。');
  }

  for (const constraint of constraints) {
    for (const fieldId of constraint.fields) {
      if (!fieldIds.has(fieldId)) {
        throw new Error('键约束引用了不存在的字段。');
      }
    }
  }
};

const validateDetailTableForPersistence = (table: DetailTable): void => {
  if (table.status !== 'ready') {
    return;
  }

  if (table.fields.length === 0) {
    throw new Error('至少保留一个字段后再转为正式表。');
  }

  if (table.references.length === 0) {
    return;
  }

  validateDetailTableReferences(table.references);
};

const parseDetailTableReferences = (value: string): DetailTableReference[] => {
  const parsed = parseJsonArray(value);

  return parsed.flatMap((item) => {
    if (!isRecord(item) || typeof item.masterTableId !== 'string' || typeof item.masterTableName !== 'string') {
      return [];
    }

    const slots = Array.isArray(item.slots)
      ? item.slots.flatMap((slot) => {
          if (!isRecord(slot) || typeof slot.slotKey !== 'string' || typeof slot.slotLabel !== 'string') {
            return [];
          }

          const fieldMappings = Array.isArray(slot.fieldMappings)
            ? slot.fieldMappings.flatMap((mapping) => {
                if (
                  !isRecord(mapping)
                  || typeof mapping.detailFieldId !== 'string'
                  || typeof mapping.detailFieldName !== 'string'
                  || typeof mapping.masterFieldId !== 'string'
                  || typeof mapping.masterFieldName !== 'string'
                ) {
                  return [];
                }

                return [
                  {
                    detailFieldId: mapping.detailFieldId,
                    detailFieldName: mapping.detailFieldName,
                    masterFieldId: mapping.masterFieldId,
                    masterFieldName: mapping.masterFieldName,
                  },
                ];
              })
            : [];

          return [
            {
              slotKey: slot.slotKey,
              slotLabel: slot.slotLabel,
              fieldMappings,
            },
          ];
        })
      : [];

    return [
      {
        masterTableId: item.masterTableId,
        masterTableName: item.masterTableName,
        excludeSelfAssociation: typeof item.excludeSelfAssociation === 'boolean' ? item.excludeSelfAssociation : undefined,
        slots,
      },
    ];
  });
};

const parseStringArray = (value: string): string[] => {
  return parseJsonArray(value).filter((item): item is string => typeof item === 'string');
};

const parseJsonArray = (value: string): unknown[] => {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const parseJsonObject = (value: string): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const normalizeName = (value: string): string => {
  const normalizedValue = value.trim();

  if (!normalizedValue) {
    throw new Error('表名不能为空。');
  }

  return normalizedValue;
};

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null;
};

const toStringValue = (value: unknown): string => {
  return typeof value === 'string' ? value : '';
};

const toFiniteNumber = (value: unknown): number | null => {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

const toStringArray = (value: unknown): string[] => {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
};

const isFakerSubtype = (value: string): value is 'address' | 'mobile' | 'id_card' | 'license_plate' => {
  return value === 'address' || value === 'mobile' || value === 'id_card' || value === 'license_plate';
};

const isFieldType = (value: unknown): value is FieldRule['type'] => {
  return value === 'string' || value === 'number' || value === 'date' || value === 'boolean';
};

const isFieldStrategy = (value: unknown): value is FieldRule['strategy'] => {
  return value === 'name'
    || value === 'faker'
    || value === 'random_int'
    || value === 'random_decimal'
    || value === 'enum_pick'
    || value === 'date_range'
    || value === 'sequence'
    || value === 'reference'
    || value === 'mock'
    || value === 'random'
    || value === 'expression'
    || value === 'chinese_seq_text'
    || value === 'boolean'
    || value === 'fixed_digit';
};

const isKeyConstraintType = (value: unknown): value is KeyConstraint['type'] => {
  return value === 'primary' || value === 'unique' || value === 'index';
};
