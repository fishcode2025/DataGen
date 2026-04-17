import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { type SQLInputValue } from 'node:sqlite';

import type { AssemblyPlan, PlanSheet, SharedGroup } from '@/types/models';

import { openDatabase } from './sqlite';

export interface CreateAssemblyPlanInput {
  projectId: string;
  name: string;
  description?: string;
  status?: AssemblyPlan['status'];
  sheets?: PlanSheet[];
  sharedGroups?: SharedGroup[];
  lastPreviewAt?: string;
  lastExportAt?: string;
}

export interface UpdateAssemblyPlanInput extends CreateAssemblyPlanInput {
  planId: string;
}

export interface AssemblyPlanService {
  listAssemblyPlans: (projectId: string) => AssemblyPlan[];
  getAssemblyPlan: (projectId: string, planId: string) => AssemblyPlan;
  createAssemblyPlan: (input: CreateAssemblyPlanInput) => AssemblyPlan;
  updateAssemblyPlan: (input: UpdateAssemblyPlanInput) => AssemblyPlan;
  deleteAssemblyPlan: (projectId: string, planId: string) => void;
  close: () => void;
}

export interface AssemblyPlanServiceOptions {
  dbPath: string;
}

export const createAssemblyPlanService = ({ dbPath }: AssemblyPlanServiceOptions): AssemblyPlanService => {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = openDatabase(dbPath, ['foreign_keys = ON']);
  let isClosed = false;

  database.exec(`
    CREATE TABLE IF NOT EXISTS assembly_plans (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('draft', 'ready')),
      sheets_json TEXT NOT NULL,
      shared_groups_json TEXT NOT NULL,
      last_preview_at TEXT,
      last_export_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_assembly_plans_project_name
      ON assembly_plans(project_id, name);

    CREATE INDEX IF NOT EXISTS idx_assembly_plans_project_updated_at
      ON assembly_plans(project_id, updated_at DESC, created_at DESC);
  `);

  const getProjectStatement = database.prepare('SELECT id FROM projects WHERE id = ? LIMIT 1');
  const getMasterTableStatement = database.prepare('SELECT id FROM master_tables WHERE project_id = ? AND id = ? LIMIT 1');
  const getDetailTableStatement = database.prepare('SELECT id FROM detail_tables WHERE project_id = ? AND id = ? LIMIT 1');
  const listAssemblyPlansStatement = database.prepare(`
    SELECT
      id,
      project_id,
      name,
      description,
      status,
      sheets_json,
      shared_groups_json,
      last_preview_at,
      last_export_at,
      created_at,
      updated_at
    FROM assembly_plans
    WHERE project_id = ?
    ORDER BY updated_at DESC, created_at DESC, name COLLATE NOCASE ASC
  `);
  const getAssemblyPlanStatement = database.prepare(`
    SELECT
      id,
      project_id,
      name,
      description,
      status,
      sheets_json,
      shared_groups_json,
      last_preview_at,
      last_export_at,
      created_at,
      updated_at
    FROM assembly_plans
    WHERE project_id = ? AND id = ?
    LIMIT 1
  `);
  const insertAssemblyPlanStatement = database.prepare(`
    INSERT INTO assembly_plans (
      id,
      project_id,
      name,
      description,
      status,
      sheets_json,
      shared_groups_json,
      last_preview_at,
      last_export_at,
      created_at,
      updated_at
    ) VALUES (
      @id,
      @project_id,
      @name,
      @description,
      @status,
      @sheets_json,
      @shared_groups_json,
      @last_preview_at,
      @last_export_at,
      @created_at,
      @updated_at
    )
  `);
  const updateAssemblyPlanStatement = database.prepare(`
    UPDATE assembly_plans
    SET name = @name,
        description = @description,
        status = @status,
        sheets_json = @sheets_json,
        shared_groups_json = @shared_groups_json,
        last_preview_at = @last_preview_at,
        last_export_at = @last_export_at,
        updated_at = @updated_at
    WHERE project_id = @project_id AND id = @id
  `);
  const deleteAssemblyPlanStatement = database.prepare('DELETE FROM assembly_plans WHERE project_id = ? AND id = ?');

  return {
    listAssemblyPlans: (projectId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const rows = listAssemblyPlansStatement.all(projectId) as unknown as AssemblyPlanRow[];
      return rows.map(mapAssemblyPlanRow);
    },
    getAssemblyPlan: (projectId: string, planId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const row = getAssemblyPlanStatement.get(projectId, planId) as AssemblyPlanRow | undefined;

      if (!row) {
        throw new Error('装配计划不存在。');
      }

      return mapAssemblyPlanRow(row);
    },
    createAssemblyPlan: (input: CreateAssemblyPlanInput) => {
      ensureProjectExists(getProjectStatement, input.projectId);

      const plan = buildAssemblyPlan(input);
      validateAssemblyPlanReferences({
        plan,
        getMasterTableStatement,
        getDetailTableStatement,
      });

      try {
        insertAssemblyPlanStatement.run(toAssemblyPlanRecord(plan));
      } catch (error) {
        throw mapDatabaseError(error, plan.name);
      }

      return plan;
    },
    updateAssemblyPlan: (input: UpdateAssemblyPlanInput) => {
      ensureProjectExists(getProjectStatement, input.projectId);

      const existingRow = getAssemblyPlanStatement.get(input.projectId, input.planId) as AssemblyPlanRow | undefined;
      if (!existingRow) {
        throw new Error('装配计划不存在。');
      }

      const existingPlan = mapAssemblyPlanRow(existingRow);
      const nextPlan: AssemblyPlan = {
        ...existingPlan,
        name: normalizeName(input.name),
        description: (input.description ?? '').trim(),
        status: input.status ?? existingPlan.status,
        sheets: normalizePlanSheets(input.sheets ?? existingPlan.sheets),
        sharedGroups: normalizeSharedGroups(input.sharedGroups ?? existingPlan.sharedGroups),
        lastPreviewAt: input.lastPreviewAt ?? existingPlan.lastPreviewAt,
        lastExportAt: input.lastExportAt ?? existingPlan.lastExportAt,
        updatedAt: new Date().toISOString(),
      };

      validateAssemblyPlanReferences({
        plan: nextPlan,
        getMasterTableStatement,
        getDetailTableStatement,
      });

      try {
        const result = updateAssemblyPlanStatement.run(toAssemblyPlanUpdateRecord(nextPlan));
        if (result.changes === 0) {
          throw new Error('装配计划不存在。');
        }
      } catch (error) {
        throw mapDatabaseError(error, nextPlan.name);
      }

      return nextPlan;
    },
    deleteAssemblyPlan: (projectId: string, planId: string) => {
      ensureProjectExists(getProjectStatement, projectId);
      const result = deleteAssemblyPlanStatement.run(projectId, planId);
      if (result.changes === 0) {
        throw new Error('装配计划不存在。');
      }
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

interface AssemblyPlanRow {
  id: string;
  project_id: string;
  name: string;
  description: string;
  status: AssemblyPlan['status'];
  sheets_json: string;
  shared_groups_json: string;
  last_preview_at: string | null;
  last_export_at: string | null;
  created_at: string;
  updated_at: string;
}

const buildAssemblyPlan = (input: CreateAssemblyPlanInput): AssemblyPlan => {
  const now = new Date().toISOString();

  return {
    id: `plan-${randomUUID()}`,
    projectId: input.projectId,
    name: normalizeName(input.name),
    description: (input.description ?? '').trim(),
    status: input.status ?? 'draft',
    sheets: normalizePlanSheets(input.sheets ?? []),
    sharedGroups: normalizeSharedGroups(input.sharedGroups ?? []),
    lastPreviewAt: input.lastPreviewAt,
    lastExportAt: input.lastExportAt,
    createdAt: now,
    updatedAt: now,
  };
};

const validateAssemblyPlanReferences = ({
  plan,
  getMasterTableStatement,
  getDetailTableStatement,
}: {
  plan: AssemblyPlan;
  getMasterTableStatement: { get: (...anonymousParameters: SQLInputValue[]) => unknown };
  getDetailTableStatement: { get: (...anonymousParameters: SQLInputValue[]) => unknown };
}) => {
  const sheetIds = new Set<string>();

  for (const sheet of plan.sheets) {
    if (sheetIds.has(sheet.id)) {
      throw new Error('装配计划中的 sheet 标识不能重复。');
    }
    sheetIds.add(sheet.id);

    if (sheet.tableType === 'master') {
      const row = getMasterTableStatement.get(plan.projectId, sheet.tableId) as { id: string } | undefined;
      if (!row) {
        throw new Error('装配计划引用了不存在的主表。');
      }
      continue;
    }

    const row = getDetailTableStatement.get(plan.projectId, sheet.tableId) as { id: string } | undefined;
    if (!row) {
      throw new Error('装配计划引用了不存在的明细表。');
    }
  }

  for (const sharedGroup of plan.sharedGroups) {
    for (const sheetId of sharedGroup.sheetIds) {
      if (!sheetIds.has(sheetId)) {
        throw new Error('共享组引用了不存在的 sheet。');
      }
    }
  }
};

const normalizeName = (value: string): string => {
  const normalizedValue = value.trim();
  if (!normalizedValue) {
    throw new Error('装配计划名称不能为空。');
  }

  return normalizedValue;
};

const normalizePlanSheets = (sheets: PlanSheet[]): PlanSheet[] => {
  return sheets.map((sheet, index) => ({
    ...sheet,
    id: sheet.id.trim(),
    tableId: sheet.tableId.trim(),
    tableName: sheet.tableName.trim(),
    sheetName: sheet.sheetName.trim(),
    order: Number.isFinite(sheet.order) ? sheet.order : index + 1,
    // generationCount 在 sheet 级别，默认为 20
    generationCount: Number.isFinite(sheet.generationCount) ? Math.max(1, Math.trunc(sheet.generationCount)) : 20,
    // slotSampling 现在是数组，每个槽位独立配置
    slotSampling: Array.isArray(sheet.slotSampling)
      ? sheet.slotSampling.map((slotConfig) => ({
          slot: slotConfig.slot.trim(),
          slotLabel: (slotConfig.slotLabel || '').trim(),
          sampleCount: Math.max(1, Math.trunc(slotConfig.sampleCount)),
          distribution: slotConfig.distribution,
          sharedGroup: slotConfig.sharedGroup?.trim(),
        }))
      : undefined,
  }));
};

const normalizeSharedGroups = (sharedGroups: SharedGroup[]): SharedGroup[] => {
  return sharedGroups.map((sharedGroup) => ({
    ...sharedGroup,
    id: sharedGroup.id.trim(),
    name: sharedGroup.name.trim(),
    description: sharedGroup.description.trim(),
    sheetIds: sharedGroup.sheetIds.map((sheetId) => sheetId.trim()).filter(Boolean),
  }));
};

const toAssemblyPlanRecord = (plan: AssemblyPlan): Record<string, SQLInputValue> => ({
  id: plan.id,
  project_id: plan.projectId,
  name: plan.name,
  description: plan.description,
  status: plan.status,
  sheets_json: JSON.stringify(plan.sheets),
  shared_groups_json: JSON.stringify(plan.sharedGroups),
  last_preview_at: plan.lastPreviewAt ?? null,
  last_export_at: plan.lastExportAt ?? null,
  created_at: plan.createdAt,
  updated_at: plan.updatedAt,
});

const toAssemblyPlanUpdateRecord = (plan: AssemblyPlan): Record<string, SQLInputValue> => ({
  id: plan.id,
  project_id: plan.projectId,
  name: plan.name,
  description: plan.description,
  status: plan.status,
  sheets_json: JSON.stringify(plan.sheets),
  shared_groups_json: JSON.stringify(plan.sharedGroups),
  last_preview_at: plan.lastPreviewAt ?? null,
  last_export_at: plan.lastExportAt ?? null,
  updated_at: plan.updatedAt,
});

const mapAssemblyPlanRow = (row: AssemblyPlanRow): AssemblyPlan => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  description: row.description,
  status: row.status,
  sheets: parsePlanSheets(row.sheets_json),
  sharedGroups: parseSharedGroups(row.shared_groups_json),
  lastPreviewAt: row.last_preview_at ?? undefined,
  lastExportAt: row.last_export_at ?? undefined,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const parsePlanSheets = (value: string): PlanSheet[] => {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.flatMap((item, index) => {
      if (!isRecord(item)) {
        return [];
      }

      // 解析 slotSampling：支持新格式（数组）和旧格式（对象）
      const slotSampling = parseSlotSamplingConfig(item.slotSampling);

      if (
        typeof item.id !== 'string'
        || typeof item.tableId !== 'string'
        || typeof item.tableName !== 'string'
        || typeof item.sheetName !== 'string'
        || !isTableType(item.tableType)
        || !isExpandMode(item.expandMode)
      ) {
        return [];
      }

      return [{
        id: item.id,
        tableId: item.tableId,
        tableName: item.tableName,
        tableType: item.tableType,
        sheetName: item.sheetName,
        order: typeof item.order === 'number' ? item.order : index + 1,
        expandMode: item.expandMode,
        // generationCount 在 sheet 级别，默认为 20
        generationCount: typeof item.generationCount === 'number' ? Math.max(1, Math.trunc(item.generationCount)) : 20,
        slotSampling,
      }];
    });
  } catch {
    return [];
  }
};

const parseSharedGroups = (value: string): SharedGroup[] => {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.flatMap((item) => {
      if (
        !isRecord(item)
        || typeof item.id !== 'string'
        || typeof item.name !== 'string'
        || typeof item.description !== 'string'
        || !Array.isArray(item.sheetIds)
      ) {
        return [];
      }

      return [{
        id: item.id,
        name: item.name,
        description: item.description,
        sheetIds: item.sheetIds.filter((sheetId): sheetId is string => typeof sheetId === 'string'),
      }];
    });
  } catch {
    return [];
  }
};

const isRecord = (value: unknown): value is Record<string, any> => typeof value === 'object' && value !== null;

const isTableType = (value: unknown): value is PlanSheet['tableType'] => value === 'master' || value === 'detail';

const isExpandMode = (value: unknown): value is PlanSheet['expandMode'] => value === 'flat' || value === 'nested' || value === 'grouped';

const isDistribution = (value: unknown): value is NonNullable<PlanSheet['slotSampling']>[number]['distribution'] => {
  return value === 'uniform' || value === 'normal' || value === 'random';
};

/**
 * 解析槽位取样配置
 * 支持三种格式：
 * 1. 新格式：数组 [{ slot, slotLabel, sampleCount, distribution, sharedGroup }]
 * 2. 旧格式（单对象）：{ generationCount, sampleCount, distribution }
 * 3. 更旧格式：{ minRecords, maxRecords, distribution }
 */
const parseSlotSamplingConfig = (value: unknown): PlanSheet['slotSampling'] | undefined => {
  // 新格式：数组
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (!isRecord(item) || typeof item.slot !== 'string' || !isDistribution(item.distribution)) {
        return [];
      }

      return [{
        slot: item.slot,
        slotLabel: typeof item.slotLabel === 'string' ? item.slotLabel : '',
        sampleCount: typeof item.sampleCount === 'number' ? Math.max(1, Math.trunc(item.sampleCount)) : 1,
        distribution: item.distribution,
        sharedGroup: typeof item.sharedGroup === 'string' ? item.sharedGroup : undefined,
      }];
    });
  }

  // 旧格式：单对象（向后兼容）
  if (!isRecord(value) || !isDistribution(value.distribution)) {
    return undefined;
  }

  // 标准旧格式：generationCount + sampleCount
  if (typeof value.generationCount === 'number' && typeof value.sampleCount === 'number') {
    // 转换为新格式：生成一个默认的 slot 配置
    return [{
      slot: 'default',
      slotLabel: '默认槽位',
      sampleCount: Math.max(1, Math.trunc(value.sampleCount)),
      distribution: value.distribution,
    }];
  }

  // 更旧格式：minRecords + maxRecords
  if (typeof value.minRecords === 'number' && typeof value.maxRecords === 'number') {
    return [{
      slot: 'default',
      slotLabel: '默认槽位',
      sampleCount: Math.max(1, Math.trunc(value.maxRecords)),
      distribution: value.distribution,
    }];
  }

  return undefined;
};

const ensureProjectExists = (statement: { get: (...anonymousParameters: SQLInputValue[]) => unknown }, projectId: string) => {
  const projectRow = statement.get(projectId) as { id: string } | undefined;
  if (!projectRow) {
    throw new Error('项目不存在。');
  }
};

const mapDatabaseError = (error: unknown, planName: string): Error => {
  if (error instanceof Error && error.message.includes('UNIQUE constraint failed: assembly_plans.project_id, assembly_plans.name')) {
    return new Error(`装配计划名称“${planName}”已存在。`);
  }

  return error instanceof Error ? error : new Error('装配计划保存失败。');
};