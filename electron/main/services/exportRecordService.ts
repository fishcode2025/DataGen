import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';

import type { ExportRecord } from '@/types/models';

import { openDatabase } from './sqlite';

export interface ExportRecordService {
  listRecentRecords: (limit?: number) => ExportRecord[];
  createRecord: (input: Omit<ExportRecord, 'id' | 'exportedAt'>) => ExportRecord;
  close: () => void;
}

export interface ExportRecordServiceOptions {
  dbPath: string;
}

export const createExportRecordService = ({
  dbPath,
}: ExportRecordServiceOptions): ExportRecordService => {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = openDatabase(dbPath);
  let isClosed = false;

  database.exec(`
    CREATE TABLE IF NOT EXISTS export_records (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      project_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      record_count INTEGER NOT NULL,
      exported_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('success', 'failed'))
    );
  `);

  const insertRecordStatement = database.prepare(`
    INSERT INTO export_records (
      id, plan_id, plan_name, project_id, file_name,
      file_path, file_size, record_count, exported_at, status
    )
    VALUES (
      @id, @plan_id, @plan_name, @project_id, @file_name,
      @file_path, @file_size, @record_count, @exported_at, @status
    )
  `);

  const listRecentRecordsStatement = database.prepare(`
    SELECT
      id, plan_id, plan_name, project_id, file_name,
      file_path, file_size, record_count, exported_at, status
    FROM export_records
    ORDER BY exported_at DESC
    LIMIT @limit
  `);

  return {
    listRecentRecords: (limit = 10) => {
      const rows = listRecentRecordsStatement.all({ limit }) as Array<Record<string, SQLOutputValue>>;
      return rows.map((row) => mapExportRecordRow(row as unknown as ExportRecordRow));
    },

    createRecord: (input) => {
      const now = new Date().toISOString();
      const recordId = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

      insertRecordStatement.run({
        id: recordId,
        plan_id: input.planId,
        plan_name: input.planName,
        project_id: input.projectId,
        file_name: input.fileName,
        file_path: input.filePath,
        file_size: input.fileSize,
        record_count: input.recordCount,
        exported_at: now,
        status: input.status,
      });

      const record: ExportRecord = {
        id: recordId,
        planId: input.planId,
        planName: input.planName,
        projectId: input.projectId,
        fileName: input.fileName,
        filePath: input.filePath,
        fileSize: input.fileSize,
        recordCount: input.recordCount,
        exportedAt: now,
        status: input.status,
      };

      return record;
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

interface ExportRecordRow {
  id: string;
  plan_id: string;
  plan_name: string;
  project_id: string;
  file_name: string;
  file_path: string;
  file_size: number;
  record_count: number;
  exported_at: string;
  status: ExportRecord['status'];
}

const mapExportRecordRow = (row: ExportRecordRow): ExportRecord => {
  return {
    id: row.id,
    planId: row.plan_id,
    planName: row.plan_name,
    projectId: row.project_id,
    fileName: row.file_name,
    filePath: row.file_path,
    fileSize: row.file_size,
    recordCount: row.record_count,
    exportedAt: row.exported_at,
    status: row.status,
  };
};
