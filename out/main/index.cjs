"use strict";
const electron = require("electron");
const path = require("node:path");
const node_crypto = require("node:crypto");
const node_fs = require("node:fs");
const node_sqlite = require("node:sqlite");
const promises = require("node:fs/promises");
const ExcelJS = require("exceljs");
const faker = require("@faker-js/faker");
const openDatabase = (dbPath, pragmas = []) => {
  const database = new node_sqlite.DatabaseSync(dbPath);
  for (const pragma of ["journal_mode = WAL", ...pragmas]) {
    database.exec(`PRAGMA ${pragma};`);
  }
  return database;
};
const runInTransaction = (database, operation) => {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      database.exec("ROLLBACK");
    } catch {
    }
    throw error;
  }
};
const createAssemblyPlanService = ({ dbPath }) => {
  node_fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = openDatabase(dbPath, ["foreign_keys = ON"]);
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
  const getProjectStatement = database.prepare("SELECT id FROM projects WHERE id = ? LIMIT 1");
  const getMasterTableStatement = database.prepare("SELECT id FROM master_tables WHERE project_id = ? AND id = ? LIMIT 1");
  const getDetailTableStatement = database.prepare("SELECT id FROM detail_tables WHERE project_id = ? AND id = ? LIMIT 1");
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
  const deleteAssemblyPlanStatement = database.prepare("DELETE FROM assembly_plans WHERE project_id = ? AND id = ?");
  return {
    listAssemblyPlans: (projectId) => {
      ensureProjectExists$2(getProjectStatement, projectId);
      const rows = listAssemblyPlansStatement.all(projectId);
      return rows.map(mapAssemblyPlanRow);
    },
    getAssemblyPlan: (projectId, planId) => {
      ensureProjectExists$2(getProjectStatement, projectId);
      const row = getAssemblyPlanStatement.get(projectId, planId);
      if (!row) {
        throw new Error("装配计划不存在。");
      }
      return mapAssemblyPlanRow(row);
    },
    createAssemblyPlan: (input) => {
      ensureProjectExists$2(getProjectStatement, input.projectId);
      const plan = buildAssemblyPlan(input);
      validateAssemblyPlanReferences({
        plan,
        getMasterTableStatement,
        getDetailTableStatement
      });
      try {
        insertAssemblyPlanStatement.run(toAssemblyPlanRecord(plan));
      } catch (error) {
        throw mapDatabaseError$1(error, plan.name);
      }
      return plan;
    },
    updateAssemblyPlan: (input) => {
      ensureProjectExists$2(getProjectStatement, input.projectId);
      const existingRow = getAssemblyPlanStatement.get(input.projectId, input.planId);
      if (!existingRow) {
        throw new Error("装配计划不存在。");
      }
      const existingPlan = mapAssemblyPlanRow(existingRow);
      const nextPlan = {
        ...existingPlan,
        name: normalizeName$1(input.name),
        description: (input.description ?? "").trim(),
        status: input.status ?? existingPlan.status,
        sheets: normalizePlanSheets(input.sheets ?? existingPlan.sheets),
        sharedGroups: normalizeSharedGroups(input.sharedGroups ?? existingPlan.sharedGroups),
        lastPreviewAt: input.lastPreviewAt ?? existingPlan.lastPreviewAt,
        lastExportAt: input.lastExportAt ?? existingPlan.lastExportAt,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      validateAssemblyPlanReferences({
        plan: nextPlan,
        getMasterTableStatement,
        getDetailTableStatement
      });
      try {
        const result = updateAssemblyPlanStatement.run(toAssemblyPlanUpdateRecord(nextPlan));
        if (result.changes === 0) {
          throw new Error("装配计划不存在。");
        }
      } catch (error) {
        throw mapDatabaseError$1(error, nextPlan.name);
      }
      return nextPlan;
    },
    deleteAssemblyPlan: (projectId, planId) => {
      ensureProjectExists$2(getProjectStatement, projectId);
      const result = deleteAssemblyPlanStatement.run(projectId, planId);
      if (result.changes === 0) {
        throw new Error("装配计划不存在。");
      }
    },
    close: () => {
      if (isClosed) {
        return;
      }
      database.close();
      isClosed = true;
    }
  };
};
const buildAssemblyPlan = (input) => {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: `plan-${node_crypto.randomUUID()}`,
    projectId: input.projectId,
    name: normalizeName$1(input.name),
    description: (input.description ?? "").trim(),
    status: input.status ?? "draft",
    sheets: normalizePlanSheets(input.sheets ?? []),
    sharedGroups: normalizeSharedGroups(input.sharedGroups ?? []),
    lastPreviewAt: input.lastPreviewAt,
    lastExportAt: input.lastExportAt,
    createdAt: now,
    updatedAt: now
  };
};
const validateAssemblyPlanReferences = ({
  plan,
  getMasterTableStatement,
  getDetailTableStatement
}) => {
  const sheetIds = /* @__PURE__ */ new Set();
  for (const sheet of plan.sheets) {
    if (sheetIds.has(sheet.id)) {
      throw new Error("装配计划中的 sheet 标识不能重复。");
    }
    sheetIds.add(sheet.id);
    if (sheet.tableType === "master") {
      const row2 = getMasterTableStatement.get(plan.projectId, sheet.tableId);
      if (!row2) {
        throw new Error("装配计划引用了不存在的主表。");
      }
      continue;
    }
    const row = getDetailTableStatement.get(plan.projectId, sheet.tableId);
    if (!row) {
      throw new Error("装配计划引用了不存在的明细表。");
    }
  }
  for (const sharedGroup of plan.sharedGroups) {
    for (const sheetId of sharedGroup.sheetIds) {
      if (!sheetIds.has(sheetId)) {
        throw new Error("共享组引用了不存在的 sheet。");
      }
    }
  }
};
const normalizeName$1 = (value) => {
  const normalizedValue = value.trim();
  if (!normalizedValue) {
    throw new Error("装配计划名称不能为空。");
  }
  return normalizedValue;
};
const normalizePlanSheets = (sheets) => {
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
    slotSampling: Array.isArray(sheet.slotSampling) ? sheet.slotSampling.map((slotConfig) => ({
      slot: slotConfig.slot.trim(),
      slotLabel: (slotConfig.slotLabel || "").trim(),
      sampleCount: Math.max(1, Math.trunc(slotConfig.sampleCount)),
      distribution: slotConfig.distribution,
      sharedGroup: slotConfig.sharedGroup?.trim()
    })) : void 0
  }));
};
const normalizeSharedGroups = (sharedGroups) => {
  return sharedGroups.map((sharedGroup) => ({
    ...sharedGroup,
    id: sharedGroup.id.trim(),
    name: sharedGroup.name.trim(),
    description: sharedGroup.description.trim(),
    sheetIds: sharedGroup.sheetIds.map((sheetId) => sheetId.trim()).filter(Boolean)
  }));
};
const toAssemblyPlanRecord = (plan) => ({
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
  updated_at: plan.updatedAt
});
const toAssemblyPlanUpdateRecord = (plan) => ({
  id: plan.id,
  project_id: plan.projectId,
  name: plan.name,
  description: plan.description,
  status: plan.status,
  sheets_json: JSON.stringify(plan.sheets),
  shared_groups_json: JSON.stringify(plan.sharedGroups),
  last_preview_at: plan.lastPreviewAt ?? null,
  last_export_at: plan.lastExportAt ?? null,
  updated_at: plan.updatedAt
});
const mapAssemblyPlanRow = (row) => ({
  id: row.id,
  projectId: row.project_id,
  name: row.name,
  description: row.description,
  status: row.status,
  sheets: parsePlanSheets(row.sheets_json),
  sharedGroups: parseSharedGroups(row.shared_groups_json),
  lastPreviewAt: row.last_preview_at ?? void 0,
  lastExportAt: row.last_export_at ?? void 0,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});
const parsePlanSheets = (value) => {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item, index) => {
      if (!isRecord$1(item)) {
        return [];
      }
      const slotSampling = parseSlotSamplingConfig(item.slotSampling);
      if (typeof item.id !== "string" || typeof item.tableId !== "string" || typeof item.tableName !== "string" || typeof item.sheetName !== "string" || !isTableType(item.tableType) || !isExpandMode(item.expandMode)) {
        return [];
      }
      return [{
        id: item.id,
        tableId: item.tableId,
        tableName: item.tableName,
        tableType: item.tableType,
        sheetName: item.sheetName,
        order: typeof item.order === "number" ? item.order : index + 1,
        expandMode: item.expandMode,
        // generationCount 在 sheet 级别，默认为 20
        generationCount: typeof item.generationCount === "number" ? Math.max(1, Math.trunc(item.generationCount)) : 20,
        slotSampling
      }];
    });
  } catch {
    return [];
  }
};
const parseSharedGroups = (value) => {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.flatMap((item) => {
      if (!isRecord$1(item) || typeof item.id !== "string" || typeof item.name !== "string" || typeof item.description !== "string" || !Array.isArray(item.sheetIds)) {
        return [];
      }
      return [{
        id: item.id,
        name: item.name,
        description: item.description,
        sheetIds: item.sheetIds.filter((sheetId) => typeof sheetId === "string")
      }];
    });
  } catch {
    return [];
  }
};
const isRecord$1 = (value) => typeof value === "object" && value !== null;
const isTableType = (value) => value === "master" || value === "detail";
const isExpandMode = (value) => value === "flat" || value === "nested" || value === "grouped";
const isDistribution = (value) => {
  return value === "uniform" || value === "normal" || value === "random";
};
const parseSlotSamplingConfig = (value) => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => {
      if (!isRecord$1(item) || typeof item.slot !== "string" || !isDistribution(item.distribution)) {
        return [];
      }
      return [{
        slot: item.slot,
        slotLabel: typeof item.slotLabel === "string" ? item.slotLabel : "",
        sampleCount: typeof item.sampleCount === "number" ? Math.max(1, Math.trunc(item.sampleCount)) : 1,
        distribution: item.distribution,
        sharedGroup: typeof item.sharedGroup === "string" ? item.sharedGroup : void 0
      }];
    });
  }
  if (!isRecord$1(value) || !isDistribution(value.distribution)) {
    return void 0;
  }
  if (typeof value.generationCount === "number" && typeof value.sampleCount === "number") {
    return [{
      slot: "default",
      slotLabel: "默认槽位",
      sampleCount: Math.max(1, Math.trunc(value.sampleCount)),
      distribution: value.distribution
    }];
  }
  if (typeof value.minRecords === "number" && typeof value.maxRecords === "number") {
    return [{
      slot: "default",
      slotLabel: "默认槽位",
      sampleCount: Math.max(1, Math.trunc(value.maxRecords)),
      distribution: value.distribution
    }];
  }
  return void 0;
};
const ensureProjectExists$2 = (statement, projectId) => {
  const projectRow = statement.get(projectId);
  if (!projectRow) {
    throw new Error("项目不存在。");
  }
};
const mapDatabaseError$1 = (error, planName) => {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed: assembly_plans.project_id, assembly_plans.name")) {
    return new Error(`装配计划名称“${planName}”已存在。`);
  }
  return error instanceof Error ? error : new Error("装配计划保存失败。");
};
class WorkbookAssemblyError extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "WorkbookAssemblyError";
  }
}
const validateWorkbookAssemblyPlan = ({
  plan,
  datasets
}) => {
  const datasetMap = new Map(datasets.map((dataset) => [dataset.id, dataset]));
  const sheetNames = /* @__PURE__ */ new Set();
  const sharedGroupBindings = /* @__PURE__ */ new Map();
  const errors = [];
  for (const sheetPlan of plan.sheetPlans) {
    if (sheetNames.has(sheetPlan.sheetName)) {
      errors.push({
        code: "DUPLICATE_SHEET_NAME",
        message: `Sheet ${sheetPlan.sheetName} is duplicated in the same assembly plan.`,
        sheetName: sheetPlan.sheetName
      });
    }
    sheetNames.add(sheetPlan.sheetName);
    const dataset = datasetMap.get(sheetPlan.datasetId);
    if (!dataset) {
      errors.push({
        code: "DATASET_NOT_FOUND",
        message: `Dataset ${sheetPlan.datasetId} does not exist.`,
        datasetId: sheetPlan.datasetId,
        sheetName: sheetPlan.sheetName
      });
      continue;
    }
    if (dataset.status !== "ready") {
      errors.push({
        code: "DATASET_NOT_READY",
        message: `Dataset ${dataset.id} must be ready before joining an assembly plan.`,
        datasetId: dataset.id,
        sheetName: sheetPlan.sheetName
      });
    }
    if (dataset.type === "master") {
      if (sheetPlan.sampling?.sharedGroup) {
        registerSharedGroupBinding({
          bindings: sharedGroupBindings,
          errors,
          sharedGroup: sheetPlan.sampling.sharedGroup,
          masterTableId: dataset.id,
          sampleCount: sheetPlan.sampling.sampleCount,
          datasetId: dataset.id,
          sheetName: sheetPlan.sheetName
        });
      }
      continue;
    }
    if (!sheetPlan.slotSampling?.length) {
      continue;
    }
    const slotMasterTableIds = buildSlotMasterTableIdMap(dataset.references ?? []);
    for (const slotSampling of sheetPlan.slotSampling) {
      console.log("[DEBUG] Validating slot sampling:", {
        sheetName: sheetPlan.sheetName,
        datasetId: sheetPlan.datasetId,
        slot: slotSampling.slot,
        slotLabel: slotSampling.slotLabel,
        sampleCount: slotSampling.sampleCount,
        sharedGroup: slotSampling.sharedGroup
      });
      const masterTableId = slotMasterTableIds.get(slotSampling.slot);
      if (!masterTableId) {
        errors.push({
          code: "UNKNOWN_SLOT",
          message: `Slot ${slotSampling.slot} is not defined on dataset ${dataset.id}.`,
          datasetId: dataset.id,
          sheetName: sheetPlan.sheetName,
          slot: slotSampling.slot
        });
        continue;
      }
      if (!slotSampling.sharedGroup) {
        continue;
      }
      registerSharedGroupBinding({
        bindings: sharedGroupBindings,
        errors,
        sharedGroup: slotSampling.sharedGroup,
        masterTableId,
        sampleCount: slotSampling.sampleCount,
        datasetId: dataset.id,
        sheetName: sheetPlan.sheetName,
        slot: slotSampling.slot,
        slotLabel: slotSampling.slotLabel
      });
    }
  }
  return {
    ok: errors.length === 0,
    errors
  };
};
const assembleWorkbookPreview = ({
  plan,
  datasets,
  masterRowsByDataset,
  random,
  randomSeed
}) => {
  const validationResult = validateWorkbookAssemblyPlan({ plan, datasets });
  if (!validationResult.ok) {
    throw new WorkbookAssemblyError("INVALID_ASSEMBLY_PLAN", validationResult.errors[0]?.message ?? "Assembly plan is invalid.");
  }
  const datasetMap = new Map(datasets.map((dataset) => [dataset.id, dataset]));
  const randomSource = random ?? createSeededRandom(randomSeed ?? 1);
  const sharedPools = /* @__PURE__ */ new Map();
  const sheets = {};
  for (const sheetPlan of plan.sheetPlans) {
    const dataset = datasetMap.get(sheetPlan.datasetId);
    if (!dataset) {
      continue;
    }
    if (dataset.type === "master") {
      const records = masterRowsByDataset[dataset.id] ?? [];
      const samplePool = resolveSamplePool({
        poolKey: sheetPlan.sampling?.sharedGroup ? `${sheetPlan.sampling.sharedGroup}:${dataset.id}` : `${sheetPlan.sheetName}:${dataset.id}:master`,
        records,
        sampleCount: sheetPlan.sampling?.sampleCount ?? Math.max(sheetPlan.targetRowCount, 1),
        sharedPools,
        random: randomSource
      });
      const rows2 = Array.from({ length: Math.max(sheetPlan.targetRowCount, 0) }, () => stringifyRecordValues(pickRecord(samplePool, randomSource).values));
      sheets[sheetPlan.sheetName] = {
        datasetId: dataset.id,
        rows: rows2
      };
      continue;
    }
    const localPools = /* @__PURE__ */ new Map();
    const rows = [];
    for (let index = 0; index < Math.max(sheetPlan.targetRowCount, 0); index += 1) {
      rows.push(
        buildDetailPreviewRow({
          dataset,
          sheetPlan,
          masterRowsByDataset,
          sharedPools,
          localPools,
          random: randomSource
        })
      );
    }
    sheets[sheetPlan.sheetName] = {
      datasetId: dataset.id,
      rows
    };
  }
  return { sheets };
};
const generateAssemblyPreviewFile = async (input) => {
  const filePath = await input.writeTempFile(input.workbook, {
    kind: "preview",
    exportDirectory: input.exportDirectory
  });
  try {
    await input.openFile(filePath);
    return { filePath, opened: true };
  } catch {
    return { filePath, opened: false };
  }
};
const buildDetailPreviewRow = ({
  dataset,
  sheetPlan,
  masterRowsByDataset,
  sharedPools,
  localPools,
  random
}) => {
  const detailValues = {};
  const slotSamplingMap = new Map((sheetPlan.slotSampling ?? []).map((slotSampling) => [slotSampling.slot, slotSampling]));
  for (const reference of dataset.references ?? []) {
    const records = masterRowsByDataset[reference.masterTableId] ?? [];
    const usedRowIds = /* @__PURE__ */ new Set();
    for (const slot of reference.slots) {
      const slotSampling = slotSamplingMap.get(slot.slotKey);
      const selectedRecord = selectMasterRecord({
        reference,
        slotKey: slot.slotKey,
        slotSampling,
        records,
        usedRowIds,
        sharedPools,
        localPools,
        random
      });
      usedRowIds.add(selectedRecord.rowId);
      for (const mapping of slot.fieldMappings) {
        detailValues[mapping.detailFieldId] = getMappedFieldValue(reference.masterTableName, slot.slotKey, mapping, selectedRecord);
      }
    }
  }
  return detailValues;
};
const selectMasterRecord = ({
  reference,
  slotKey,
  slotSampling,
  records,
  usedRowIds,
  sharedPools,
  localPools,
  random
}) => {
  const samplePool = resolveSamplePool({
    poolKey: slotSampling?.sharedGroup ? `${slotSampling.sharedGroup}:${reference.masterTableId}` : `${reference.masterTableId}:${slotKey}`,
    records,
    sampleCount: slotSampling?.sampleCount ?? records.length,
    sharedPools,
    localPools,
    random
  });
  const candidates = reference.excludeSelfAssociation ?? false ? samplePool.filter((record) => !usedRowIds.has(record.rowId)) : samplePool;
  if (candidates.length === 0) {
    throw new WorkbookAssemblyError(
      "NO_VALID_ASSOCIATION_CANDIDATE",
      `Reference ${reference.masterTableName} slot ${slotKey} could not find a candidate record.`
    );
  }
  return pickRecord(candidates, random);
};
const pickRecord = (records, random) => {
  const ratio = random();
  if (!Number.isFinite(ratio) || ratio < 0 || ratio >= 1) {
    throw new Error("random dependency must return a finite number in the range [0, 1).");
  }
  return records[Math.floor(ratio * records.length)];
};
const resolveSamplePool = ({
  poolKey,
  records,
  sampleCount,
  sharedPools,
  localPools,
  random
}) => {
  const targetPools = localPools ? [localPools, sharedPools] : [sharedPools];
  for (const poolMap of targetPools) {
    const existingPool = poolMap.get(poolKey);
    if (existingPool) {
      return existingPool;
    }
  }
  if (records.length === 0) {
    throw new WorkbookAssemblyError("NO_VALID_ASSOCIATION_CANDIDATE", `Sample pool ${poolKey} has no candidate records.`);
  }
  const normalizedCount = Math.max(1, Math.trunc(sampleCount));
  const pool = buildSamplePool(records, normalizedCount, random);
  (localPools ?? sharedPools).set(poolKey, pool);
  return pool;
};
const buildSamplePool = (records, sampleCount, random) => {
  if (sampleCount >= records.length) {
    return [...records];
  }
  const remaining = [...records];
  const pool = [];
  while (pool.length < sampleCount && remaining.length > 0) {
    const nextIndex = Math.floor(random() * remaining.length);
    pool.push(remaining.splice(nextIndex, 1)[0]);
  }
  return pool;
};
const getMappedFieldValue = (masterTableName, slotKey, mapping, record) => {
  const value = record.values[mapping.masterFieldId];
  if (value === void 0) {
    throw new WorkbookAssemblyError(
      "MASTER_FIELD_MISSING",
      `Reference ${masterTableName} slot ${slotKey} is missing master field ${mapping.masterFieldId} on row ${record.rowId}.`
    );
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return String(value);
};
const stringifyRecordValues = (values) => {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : String(value)])
  );
};
const buildSlotMasterTableIdMap = (references) => {
  const slotMasterTableIds = /* @__PURE__ */ new Map();
  for (const reference of references) {
    for (const slot of reference.slots) {
      slotMasterTableIds.set(slot.slotKey, reference.masterTableId);
    }
  }
  return slotMasterTableIds;
};
const registerSharedGroupBinding = ({
  bindings,
  errors,
  sharedGroup,
  masterTableId,
  sampleCount,
  datasetId,
  sheetName,
  slot,
  slotLabel
}) => {
  console.log("[DEBUG] registerSharedGroupBinding:", {
    sharedGroup,
    slot,
    slotLabel,
    sampleCount,
    datasetId,
    sheetName
  });
  if (sampleCount !== 1) {
    console.error("[ERROR] SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE:", {
      sharedGroup,
      slot,
      slotLabel,
      sampleCount,
      datasetId,
      sheetName
    });
    errors.push({
      code: "SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE",
      message: `只有取样数量为 1 的槽位才能加入共享组，槽位 ${slotLabel ?? slot ?? "undefined"} 的取样数量为 ${sampleCount}。`,
      datasetId,
      sheetName,
      sharedGroup,
      slot
    });
    return;
  }
  const existingBinding = bindings.get(sharedGroup);
  if (existingBinding && existingBinding.masterTableId !== masterTableId) {
    errors.push({
      code: "SHARED_GROUP_MASTER_DATASET_MISMATCH",
      message: `共享组 ${sharedGroup} 必须绑定到同一个主表。`,
      datasetId,
      sheetName,
      sharedGroup,
      slot
    });
    return;
  }
  if (existingBinding && existingBinding.sampleCount !== sampleCount) {
    errors.push({
      code: "SHARED_GROUP_SAMPLE_COUNT_MISMATCH",
      message: `共享组 ${sharedGroup} 在所有关联的 sheet 和槽位中必须使用相同的 sampleCount。`,
      datasetId,
      sheetName,
      sharedGroup,
      slot
    });
    return;
  }
  bindings.set(sharedGroup, { masterTableId, sampleCount });
};
const createSeededRandom = (seed) => {
  let state = normalizeSeed(seed);
  return () => {
    state = state * 1664525 + 1013904223 >>> 0;
    return state / 4294967296;
  };
};
const normalizeSeed = (seed) => {
  if (!Number.isFinite(seed)) {
    return 1;
  }
  return (Math.abs(Math.trunc(seed)) || 1) >>> 0;
};
const createAssemblyPreviewService = ({
  assemblyPlanService: assemblyPlanService2,
  tableDefinitionService: tableDefinitionService2,
  openFile,
  tempDirectory,
  previewExportDirectory
}) => {
  let lastPreviewPath = null;
  return {
    generatePreview: async ({ projectId, planId }) => {
      const workbookOutput = await buildAssemblyWorkbookOutput({
        projectId,
        planId,
        assemblyPlanService: assemblyPlanService2,
        tableDefinitionService: tableDefinitionService2
      });
      const fileResult = await generateAssemblyPreviewFile({
        workbook: workbookOutput.workbook,
        writeTempFile: async (nextWorkbook) => {
          const filePath = await writePreviewWorkbook(nextWorkbook, { previewExportDirectory, tempDirectory, lastPreviewPath });
          lastPreviewPath = filePath;
          return filePath;
        },
        openFile
      });
      return {
        ...fileResult,
        sheetCount: workbookOutput.sheetCount,
        recordCount: workbookOutput.recordCount
      };
    },
    exportFile: async ({ projectId, planId, exportDirectory, fileName }) => {
      const workbookOutput = await buildAssemblyWorkbookOutput({
        projectId,
        planId,
        assemblyPlanService: assemblyPlanService2,
        tableDefinitionService: tableDefinitionService2
      });
      const filePath = await writeExportWorkbook(workbookOutput.workbook, exportDirectory, fileName);
      return {
        filePath,
        sheetCount: workbookOutput.sheetCount,
        recordCount: workbookOutput.recordCount
      };
    }
  };
};
const buildAssemblyWorkbookOutput = async ({
  projectId,
  planId,
  assemblyPlanService: assemblyPlanService2,
  tableDefinitionService: tableDefinitionService2
}) => {
  const plan = assemblyPlanService2.getAssemblyPlan(projectId, planId);
  const masterTables = tableDefinitionService2.listMasterTables(projectId);
  const detailTables = tableDefinitionService2.listDetailTables(projectId);
  const masterTableMap = new Map(masterTables.map((table) => [table.id, table]));
  const detailTableMap = new Map(detailTables.map((table) => [table.id, table]));
  const orderedSheets = [...plan.sheets].sort((left, right) => left.order - right.order);
  const requiredMasterRowCounts = buildRequiredMasterRowCounts(orderedSheets, detailTableMap, masterTableMap);
  const referencedMasterTableIds = Array.from(requiredMasterRowCounts.keys());
  const masterRowsByDataset = Object.fromEntries(
    await Promise.all(
      referencedMasterTableIds.map(async (masterTableId) => {
        const masterTable = masterTableMap.get(masterTableId);
        if (!masterTable) {
          throw new Error("装配计划引用了不存在的主表。");
        }
        const existingRecords = tableDefinitionService2.listMasterTableRecords(projectId, masterTableId);
        const requiredCount = requiredMasterRowCounts.get(masterTableId) ?? 1;
        const records = existingRecords.length > 0 ? existingRecords.map(mapMasterTableRecord) : buildPreviewMasterRows(masterTable, requiredCount, tableDefinitionService2.previewMasterTableRecord);
        return [masterTableId, records];
      })
    )
  );
  const workbookPlan = buildWorkbookAssemblyPlan(plan, orderedSheets, detailTableMap);
  const datasets = buildAssemblyDatasets(orderedSheets, masterTableMap, detailTableMap);
  const preview = assembleWorkbookPreview({
    plan: workbookPlan,
    datasets,
    masterRowsByDataset
  });
  hydrateDetailOwnFields(preview, orderedSheets, detailTableMap, tableDefinitionService2.previewMasterTableRecord);
  return {
    workbook: buildPreviewWorkbook(preview, orderedSheets, masterTableMap, detailTableMap),
    sheetCount: orderedSheets.length,
    recordCount: sumPreviewRecordCount(preview)
  };
};
const buildWorkbookAssemblyPlan = (plan, orderedSheets, detailTableMap) => {
  const sharedGroupNamesBySheetId = /* @__PURE__ */ new Map();
  for (const group of plan.sharedGroups) {
    for (const sheetId of group.sheetIds) {
      const existingGroups = sharedGroupNamesBySheetId.get(sheetId) ?? [];
      sharedGroupNamesBySheetId.set(sheetId, [...existingGroups, group.name]);
    }
  }
  console.log("[DEBUG] buildWorkbookAssemblyPlan - Full plan data:", JSON.stringify(plan, null, 2));
  return {
    id: plan.id,
    projectId: plan.projectId,
    name: plan.name,
    sheetPlans: orderedSheets.map((sheet) => {
      const detailTable = sheet.tableType === "detail" ? detailTableMap.get(sheet.tableId) : void 0;
      const sharedGroupName = sharedGroupNamesBySheetId.get(sheet.id)?.[0];
      console.log("[DEBUG] buildWorkbookAssemblyPlan sheet:", {
        sheetId: sheet.id,
        sheetName: sheet.sheetName,
        tableType: sheet.tableType,
        sharedGroupName,
        slotSampling: sheet.slotSampling
      });
      return {
        sheetName: sheet.sheetName,
        datasetId: sheet.tableId,
        expansionMode: mapExpansionMode(sheet.expandMode),
        // generationCount 现在在 sheet 级别
        targetRowCount: sheet.generationCount ?? 20,
        sampling: {
          // 主表的 sampleCount 应该等于 generationCount（它生成的数据量）
          // 明细表的 sampleCount 从第一个槽位获取
          sampleCount: sheet.tableType === "master" ? sheet.generationCount ?? 1 : resolveSampleCount(sheet),
          distribution: sheet.slotSampling?.[0]?.distribution ?? "random",
          sharedGroup: sheet.tableType === "master" ? sharedGroupName : void 0
        },
        // slotSampling 现在是数组，每个槽位独立配置
        // 注意：只有 sampleCount=1 的槽位才能应用 sharedGroup
        slotSampling: detailTable && sheet.slotSampling ? sheet.slotSampling.map((slotConfig) => {
          const shouldHaveSharedGroup = slotConfig.sampleCount === 1;
          const finalSharedGroup = shouldHaveSharedGroup ? slotConfig.sharedGroup : void 0;
          console.log("[DEBUG] Slot sampling config:", {
            slot: slotConfig.slot,
            slotLabel: slotConfig.slotLabel,
            sampleCount: slotConfig.sampleCount,
            originalSharedGroup: slotConfig.sharedGroup,
            shouldHaveSharedGroup,
            finalSharedGroup
          });
          return {
            slot: slotConfig.slot,
            slotLabel: slotConfig.slotLabel,
            sampleCount: slotConfig.sampleCount,
            distribution: slotConfig.distribution,
            // 只有 sampleCount=1 时才允许有 sharedGroup
            sharedGroup: finalSharedGroup
          };
        }) : void 0
      };
    })
  };
};
const buildAssemblyDatasets = (orderedSheets, masterTableMap, detailTableMap) => {
  return orderedSheets.map((sheet) => {
    if (sheet.tableType === "master") {
      const masterTable = masterTableMap.get(sheet.tableId);
      if (!masterTable) {
        throw new Error("装配计划引用了不存在的主表。");
      }
      return {
        id: masterTable.id,
        name: masterTable.name,
        type: "master",
        status: masterTable.status
      };
    }
    const detailTable = detailTableMap.get(sheet.tableId);
    if (!detailTable) {
      throw new Error("装配计划引用了不存在的明细表。");
    }
    return {
      id: detailTable.id,
      name: detailTable.name,
      type: "detail",
      status: detailTable.status,
      references: detailTable.references
    };
  });
};
const buildRequiredMasterRowCounts = (orderedSheets, detailTableMap, masterTableMap) => {
  const counts = /* @__PURE__ */ new Map();
  for (const sheet of orderedSheets) {
    resolveTargetRowCount(sheet);
    const slotSampleCounts = sheet.slotSampling?.map((s) => s.sampleCount) ?? [];
    const maxSampleCount = slotSampleCounts.length > 0 ? Math.max(...slotSampleCounts) : 20;
    if (sheet.tableType === "master") {
      const masterTable = masterTableMap.get(sheet.tableId);
      if (!masterTable) {
        throw new Error("装配计划引用了不存在的主表。");
      }
      counts.set(sheet.tableId, Math.max(counts.get(sheet.tableId) ?? 0, maxSampleCount, 1));
      continue;
    }
    const detailTable = detailTableMap.get(sheet.tableId);
    if (!detailTable) {
      throw new Error("装配计划引用了不存在的明细表。");
    }
    for (const reference of detailTable.references) {
      const minimumCandidateCount = reference.excludeSelfAssociation ? Math.max(reference.slots.length, 2) : 1;
      counts.set(
        reference.masterTableId,
        Math.max(counts.get(reference.masterTableId) ?? 0, maxSampleCount, minimumCandidateCount)
      );
    }
  }
  return counts;
};
const buildPreviewMasterRows = (table, count, previewMasterTableRecord) => {
  return Array.from({ length: Math.max(1, count) }, (_item, index) => {
    const row = previewMasterTableRecord({
      fields: table.fields,
      keyConstraints: table.keyConstraints
    });
    return {
      rowId: row.rowId || `preview-${table.id}-${index + 1}`,
      values: row.values
    };
  });
};
const hydrateDetailOwnFields = (preview, orderedSheets, detailTableMap, previewMasterTableRecord) => {
  for (const sheet of orderedSheets) {
    if (sheet.tableType !== "detail") {
      continue;
    }
    const detailTable = detailTableMap.get(sheet.tableId);
    const previewSheet = preview.sheets[sheet.sheetName];
    if (!detailTable || !previewSheet) {
      continue;
    }
    const mappedFieldIds = new Set(
      detailTable.references.flatMap(
        (reference) => reference.slots.flatMap((slot) => slot.fieldMappings.map((mapping) => mapping.detailFieldId))
      )
    );
    const ownFields = detailTable.fields.filter((field) => !mappedFieldIds.has(field.id));
    if (ownFields.length === 0) {
      continue;
    }
    for (const row of previewSheet.rows) {
      const generatedRecord = previewMasterTableRecord({
        fields: ownFields,
        keyConstraints: []
      });
      for (const field of ownFields) {
        row[field.id] = formatCellValue(generatedRecord.values[field.id]);
      }
    }
  }
};
const buildPreviewWorkbook = (preview, orderedSheets, masterTableMap, detailTableMap) => {
  const workbook = new ExcelJS.Workbook();
  for (const sheet of orderedSheets) {
    const worksheet = workbook.addWorksheet(sheet.sheetName);
    const previewRows = preview.sheets[sheet.sheetName]?.rows ?? [];
    const table = sheet.tableType === "master" ? masterTableMap.get(sheet.tableId) : detailTableMap.get(sheet.tableId);
    const orderedFields = table?.fields ? [...table.fields].sort((left, right) => left.order - right.order) : [];
    const headerKeys = orderedFields.length > 0 ? orderedFields.map((field) => field.id) : collectRowKeys(previewRows);
    const headerNames = orderedFields.length > 0 ? orderedFields.map((field) => field.name) : headerKeys;
    if (headerNames.length > 0) {
      worksheet.addRow(headerNames);
    }
    const masterFieldIds = sheet.tableType === "detail" ? getMasterFieldIdsFromRefs(detailTableMap.get(sheet.tableId)) : /* @__PURE__ */ new Set();
    if (sheet.expandMode === "flat" || masterFieldIds.size === 0) {
      for (const row of previewRows) {
        worksheet.addRow(headerKeys.map((key) => row[key] ?? ""));
      }
    } else if (sheet.expandMode === "nested") {
      writeGroupedRows(worksheet, previewRows, headerKeys, masterFieldIds, false);
    } else if (sheet.expandMode === "grouped") {
      const sortedRows = [...previewRows].sort((left, right) => {
        const leftKey = computeMasterKey(left, masterFieldIds);
        const rightKey = computeMasterKey(right, masterFieldIds);
        return leftKey.localeCompare(rightKey);
      });
      writeGroupedRows(worksheet, sortedRows, headerKeys, masterFieldIds, true);
    }
  }
  return workbook;
};
const getMasterFieldIdsFromRefs = (detailTable) => {
  const ids = /* @__PURE__ */ new Set();
  if (!detailTable) {
    return ids;
  }
  for (const ref of detailTable.references) {
    for (const slot of ref.slots) {
      for (const mapping of slot.fieldMappings) {
        ids.add(mapping.detailFieldId);
      }
    }
  }
  return ids;
};
const computeMasterKey = (row, masterFieldIds) => {
  return Array.from(masterFieldIds).map((id) => row[id] ?? "").join("|");
};
const writeGroupedRows = (worksheet, rows, headerKeys, masterFieldIds, useRowMerge) => {
  let lastMasterKey = "";
  let mergeStartRow = -1;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const masterKey = masterFieldIds.size > 0 ? computeMasterKey(row, masterFieldIds) : String(index);
    if (index === 0) {
      worksheet.addRow(headerKeys.map((key) => row[key] ?? ""));
      lastMasterKey = masterKey;
      mergeStartRow = worksheet.rowCount;
    } else if (masterKey === lastMasterKey) {
      const values = headerKeys.map((key) => masterFieldIds.has(key) ? "" : row[key] ?? "");
      worksheet.addRow(values);
    } else {
      if (useRowMerge && mergeStartRow > 0) {
        const mergeEndRow = worksheet.rowCount;
        const mergeColumnCount = headerKeys.filter((key) => masterFieldIds.has(key)).length;
        if (mergeColumnCount > 0 && mergeEndRow > mergeStartRow) {
          for (let col = 0; col < headerKeys.length; col++) {
            if (masterFieldIds.has(headerKeys[col])) {
              worksheet.mergeCells(mergeStartRow, col + 1, mergeEndRow, col + 1);
            }
          }
        }
      }
      worksheet.addRow(headerKeys.map((key) => row[key] ?? ""));
      lastMasterKey = masterKey;
      mergeStartRow = worksheet.rowCount;
    }
  }
  if (useRowMerge && mergeStartRow > 0) {
    const mergeEndRow = worksheet.rowCount;
    if (mergeEndRow > mergeStartRow) {
      for (let col = 0; col < headerKeys.length; col++) {
        if (masterFieldIds.has(headerKeys[col])) {
          worksheet.mergeCells(mergeStartRow, col + 1, mergeEndRow, col + 1);
        }
      }
    }
  }
};
const writePreviewWorkbook = async (workbook, options) => {
  const { previewExportDirectory: exportDir, tempDirectory: tmpDir, lastPreviewPath: lastPath } = options ?? {};
  if (exportDir) {
    await promises.mkdir(exportDir, { recursive: true });
    if (lastPath) {
      await promises.rm(lastPath, { force: true }).catch(() => {
      });
    }
    const filePath2 = path.join(exportDir, `assembly-preview-${Date.now()}.xlsx`);
    await workbook.xlsx.writeFile(filePath2);
    return filePath2;
  }
  const rootDirectory = tmpDir ?? require("node:os").tmpdir();
  await promises.mkdir(rootDirectory, { recursive: true });
  const previewDirectory = path.join(rootDirectory, `data-gen-preview-${Date.now()}`);
  await promises.mkdir(previewDirectory, { recursive: true });
  const filePath = path.join(previewDirectory, `assembly-preview-${Date.now()}.xlsx`);
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};
const writeExportWorkbook = async (workbook, exportDirectory, fileName) => {
  const normalizedDirectory = exportDirectory.trim();
  if (!normalizedDirectory) {
    throw new Error("导出目录不能为空。");
  }
  await promises.mkdir(normalizedDirectory, { recursive: true });
  const normalizedFileName = ensureExcelFileName(fileName);
  const filePath = path.join(normalizedDirectory, normalizedFileName);
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};
const mapExpansionMode = (expandMode) => {
  if (expandMode === "flat") {
    return "one_to_one";
  }
  if (expandMode === "grouped") {
    return "many_to_many";
  }
  return "one_to_many";
};
const resolveTargetRowCount = (sheet) => {
  return sheet.generationCount ?? 20;
};
const resolveSampleCount = (sheet) => {
  if (sheet.slotSampling && sheet.slotSampling.length > 0) {
    const firstSlot = sheet.slotSampling[0];
    if (firstSlot && Number.isFinite(firstSlot.sampleCount)) {
      return Math.max(1, Math.trunc(firstSlot.sampleCount));
    }
  }
  return 20;
};
const mapMasterTableRecord = (record) => ({
  rowId: record.rowId,
  values: record.values
});
const collectRowKeys = (rows) => {
  const keys = /* @__PURE__ */ new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      keys.add(key);
    }
  }
  return Array.from(keys);
};
const sumPreviewRecordCount = (preview) => {
  return Object.values(preview.sheets).reduce((total, sheet) => total + sheet.rows.length, 0);
};
const formatCellValue = (value) => {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value === void 0 || value === null ? "" : String(value);
};
const ensureExcelFileName = (fileName) => {
  const normalizedName = path.basename(fileName.trim() || `assembly-export-${Date.now()}.xlsx`);
  return normalizedName.toLowerCase().endsWith(".xlsx") ? normalizedName : `${normalizedName}.xlsx`;
};
const createDashboardMetricsService = ({
  dbPath
}) => {
  node_fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = openDatabase(dbPath);
  let isClosed = false;
  const getProjectCountStatement = database.prepare(`
    SELECT COUNT(*) as count FROM projects
  `);
  const getSourceCountStatement = database.prepare(`
    SELECT COUNT(*) as count FROM excel_sources
  `);
  const getPlanCountStatement = database.prepare(`
    SELECT COUNT(*) as count FROM assembly_plans
  `);
  const getExportStatsStatement = database.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_count
    FROM export_records
  `);
  return {
    getMetrics: () => {
      const projectRow = getProjectCountStatement.get();
      const sourceRow = getSourceCountStatement.get();
      const planRow = getPlanCountStatement.get();
      const exportRow = getExportStatsStatement.get();
      const totalExports = exportRow.total;
      const successfulExports = exportRow.success_count;
      const exportSuccessRate = totalExports > 0 ? Math.round(successfulExports / totalExports * 100) : 0;
      return {
        totalProjects: projectRow.count,
        totalSources: sourceRow.count,
        totalPlans: planRow.count,
        exportSuccessRate
      };
    },
    close: () => {
      if (isClosed) {
        return;
      }
      database.close();
      isClosed = true;
    }
  };
};
const HASH_SEPARATOR = "";
const createTableDefinitionId = (headers) => {
  const normalizedHeaders = normalizeHeaders(headers);
  if (normalizedHeaders.length === 0) {
    throw new Error("Cannot create a table definition ID from empty headers.");
  }
  return md5(normalizedHeaders.join(HASH_SEPARATOR));
};
const createSourceId = (sheetHeadersList) => {
  const sheetDefinitionIds = sheetHeadersList.map((headers) => createTableDefinitionId(headers)).sort();
  if (sheetDefinitionIds.length === 0) {
    throw new Error("Cannot create a source ID without valid sheets.");
  }
  return md5(sheetDefinitionIds.join(HASH_SEPARATOR));
};
const inspectExcelSource = async ({
  filePath,
  existingSourceIds = [],
  existingTableDefinitionIds = []
}) => {
  await promises.access(filePath);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const existingSourceIdSet = new Set(existingSourceIds);
  const seenTableDefinitionIds = new Set(existingTableDefinitionIds);
  const sheets = [];
  for (const worksheet of workbook.worksheets) {
    const sheet = inspectWorksheet(worksheet, seenTableDefinitionIds);
    if (!sheet) {
      continue;
    }
    sheets.push(sheet);
    seenTableDefinitionIds.add(sheet.tableDefinitionId);
  }
  if (sheets.length === 0) {
    throw new Error("The workbook does not contain any valid sheets.");
  }
  const sourceId = createSourceId(sheets.map((sheet) => sheet.headers));
  return {
    sourceId,
    isDuplicateSource: existingSourceIdSet.has(sourceId),
    sheets
  };
};
const inspectWorksheet = (worksheet, existingTableDefinitionIds) => {
  const nonEmptyRows = worksheet.getRows(1, worksheet.rowCount)?.flatMap((row) => {
    const values = getRowValues(row);
    return values.some(Boolean) ? [values] : [];
  }) ?? [];
  if (nonEmptyRows.length === 0) {
    return null;
  }
  const headers = normalizeHeaders(nonEmptyRows[0]);
  if (headers.length === 0) {
    return null;
  }
  const columnCount = nonEmptyRows.reduce((maxCount, row) => Math.max(maxCount, getLastNonEmptyColumnIndex(row)), 0);
  const tableDefinitionId = createTableDefinitionId(headers);
  return {
    name: worksheet.name,
    rowCount: nonEmptyRows.length,
    columnCount,
    headers,
    tableDefinitionId,
    isDuplicateTableDefinition: existingTableDefinitionIds.has(tableDefinitionId)
  };
};
const getRowValues = (row) => {
  return Array.from({ length: row.cellCount }, (_, index) => normalizeCellValue(row.getCell(index + 1).value));
};
const getLastNonEmptyColumnIndex = (row) => {
  for (let index = row.length - 1; index >= 0; index -= 1) {
    if (row[index]) {
      return index + 1;
    }
  }
  return 0;
};
const normalizeHeaders = (headers) => {
  return headers.map((header) => normalizeText(header)).filter(Boolean);
};
const normalizeCellValue = (value) => {
  if (value === void 0 || value === null) {
    return "";
  }
  if (typeof value === "string") {
    return normalizeText(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return normalizeText(String(value));
  }
  if (value instanceof Date) {
    return normalizeText(value.toISOString());
  }
  if (typeof value === "object") {
    if ("richText" in value) {
      return normalizeText(value.richText.map((segment) => segment.text).join(""));
    }
    if ("text" in value && typeof value.text === "string") {
      return normalizeText(value.text);
    }
    if ("result" in value) {
      return normalizeCellValue(value.result ?? null);
    }
    if ("formula" in value && typeof value.formula === "string") {
      return normalizeText(value.formula);
    }
    if ("hyperlink" in value && typeof value.hyperlink === "string") {
      return normalizeText(value.hyperlink);
    }
  }
  return normalizeText(String(value));
};
const normalizeText = (value) => value.normalize("NFKC").trim();
const md5 = (value) => node_crypto.createHash("md5").update(value).digest("hex");
const createExcelSourceService = ({ dbPath }) => {
  node_fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = openDatabase(dbPath, ["foreign_keys = ON"]);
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
  const deleteSourceStatement = database.prepare("DELETE FROM excel_sources WHERE project_id = ? AND id = ?");
  const getProjectStatement = database.prepare("SELECT id FROM projects WHERE id = ? LIMIT 1");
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
    listSources: (projectId) => {
      const sourceRows = listSourcesStatement.all(projectId);
      return sourceRows.map((sourceRow) => mapExcelSourceRow(sourceRow, listSheetsForSource(listSheetsStatement, sourceRow.id)));
    },
    getSource: (projectId, sourceId) => {
      const sourceRow = getSourceStatement.get(projectId, sourceId);
      if (!sourceRow) {
        throw new Error("Excel 来源不存在。");
      }
      return mapExcelSourceRow(sourceRow, listSheetsForSource(listSheetsStatement, sourceId));
    },
    importSource: async ({ projectId, filePath }) => {
      ensureProjectExists$1(getProjectStatement, projectId);
      const normalizedFilePath = normalizeFilePath(filePath);
      const existingSummaryHashRows = listExistingSummaryHashesStatement.all(projectId);
      const existingSummaryHashes = existingSummaryHashRows.map((row) => row.summary_hash);
      const existingTableDefinitionIds = listExistingTableDefinitionIdsStatement.all(projectId).map((row) => row.table_definition_id);
      const inspection = await inspectExcelSource({
        filePath: normalizedFilePath,
        existingSourceIds: existingSummaryHashes,
        existingTableDefinitionIds
      });
      if (inspection.isDuplicateSource) {
        const existingSourceRow = getSourceBySummaryHashStatement.get(projectId, inspection.sourceId);
        if (!existingSourceRow) {
          throw new Error("检测到重复来源，但未找到现有档案。");
        }
        return {
          source: mapExcelSourceRow(existingSourceRow, listSheetsForSource(listSheetsStatement, existingSourceRow.id)),
          isDuplicateSource: true
        };
      }
      const fileStat = await promises.stat(normalizedFilePath);
      const importedAt = (/* @__PURE__ */ new Date()).toISOString();
      const sourceId = `src-${node_crypto.randomUUID()}`;
      const sourceRow = {
        id: sourceId,
        project_id: projectId,
        file_name: path.basename(normalizedFilePath),
        file_path: normalizedFilePath,
        file_size: fileStat.size,
        sheet_count: inspection.sheets.length,
        summary_hash: inspection.sourceId,
        imported_at: importedAt,
        status: "active"
      };
      const sheetRows = inspection.sheets.map((sheet, index) => ({
        id: `sheet-${node_crypto.randomUUID()}`,
        source_id: sourceId,
        name: sheet.name,
        row_count: sheet.rowCount,
        column_count: sheet.columnCount,
        headers_json: JSON.stringify(sheet.headers),
        table_definition_id: sheet.tableDefinitionId,
        is_duplicate_table_definition: sheet.isDuplicateTableDefinition ? 1 : 0,
        sort_order: index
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
        isDuplicateSource: false
      };
    },
    deleteSource: (projectId, sourceId) => {
      const _source = getSourceStatement.get(projectId, sourceId);
      if (!_source) {
        throw new Error("Excel 来源不存在。");
      }
      deleteSourceStatement.run(projectId, sourceId);
    },
    close: () => {
      if (isClosed) {
        return;
      }
      database.close();
      isClosed = true;
    }
  };
};
const listSheetsForSource = (statement, sourceId) => {
  const sheetRows = statement.all(sourceId);
  return sheetRows.map(mapExcelSheetRow);
};
const ensureProjectExists$1 = (statement, projectId) => {
  const projectRow = statement.get(projectId);
  if (!projectRow) {
    throw new Error("项目不存在。");
  }
};
const toSourceRecord = (row) => {
  return {
    id: row.id,
    project_id: row.project_id,
    file_name: row.file_name,
    file_path: row.file_path,
    file_size: row.file_size,
    sheet_count: row.sheet_count,
    summary_hash: row.summary_hash,
    imported_at: row.imported_at,
    status: row.status
  };
};
const toSheetRecord = (row) => {
  return {
    id: row.id,
    source_id: row.source_id,
    name: row.name,
    row_count: row.row_count,
    column_count: row.column_count,
    headers_json: row.headers_json,
    table_definition_id: row.table_definition_id,
    is_duplicate_table_definition: row.is_duplicate_table_definition,
    sort_order: row.sort_order
  };
};
const normalizeFilePath = (filePath) => {
  const normalizedFilePath = filePath.trim();
  if (!normalizedFilePath) {
    throw new Error("Excel 文件路径不能为空。");
  }
  return normalizedFilePath;
};
const mapExcelSourceRow = (row, sheets) => {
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
    status: row.status
  };
};
const mapExcelSheetRow = (row) => {
  return {
    id: row.id,
    name: row.name,
    rowCount: row.row_count,
    columnCount: row.column_count,
    headers: parseHeaders(row.headers_json),
    tableDefinitionId: row.table_definition_id,
    isDuplicateTableDefinition: Boolean(row.is_duplicate_table_definition)
  };
};
const parseHeaders = (value) => {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
};
const mapExcelSourceDatabaseError = (error) => {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed: excel_sources.project_id, excel_sources.summary_hash")) {
    return new Error("该 Excel 来源已存在于当前项目中。");
  }
  return error instanceof Error ? error : new Error("Excel 来源保存失败。");
};
const createExportRecordService = ({
  dbPath
}) => {
  node_fs.mkdirSync(path.dirname(dbPath), { recursive: true });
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
      const rows = listRecentRecordsStatement.all({ limit });
      return rows.map((row) => mapExportRecordRow(row));
    },
    createRecord: (input) => {
      const now = (/* @__PURE__ */ new Date()).toISOString();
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
        status: input.status
      });
      const record = {
        id: recordId,
        planId: input.planId,
        planName: input.planName,
        projectId: input.projectId,
        fileName: input.fileName,
        filePath: input.filePath,
        fileSize: input.fileSize,
        recordCount: input.recordCount,
        exportedAt: now,
        status: input.status
      };
      return record;
    },
    close: () => {
      if (isClosed) {
        return;
      }
      database.close();
      isClosed = true;
    }
  };
};
const mapExportRecordRow = (row) => {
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
    status: row.status
  };
};
const DEFAULT_PROJECTS = [
  {
    id: "proj-001",
    name: "人员通话模拟",
    description: "模拟人员基础信息与通话记录的关联数据生成",
    createdAt: "2024-01-15T10:30:00.000Z",
    updatedAt: "2024-01-20T14:20:00.000Z",
    status: "active"
  },
  {
    id: "proj-002",
    name: "交易与风控样本",
    description: "交易流水与风控指标的模拟数据",
    createdAt: "2024-01-18T09:00:00.000Z",
    updatedAt: "2024-01-19T11:08:00.000Z",
    status: "active"
  },
  {
    id: "proj-003",
    name: "客服工单画像",
    description: "客服人员与工单处理的模拟数据",
    createdAt: "2024-01-10T16:45:00.000Z",
    updatedAt: "2024-01-12T20:31:00.000Z",
    status: "active"
  }
];
const getProjectDatabasePath = (userDataPath) => {
  return path.join(userDataPath, "data-gen.sqlite");
};
const createProjectService = ({
  dbPath,
  seedProjects = DEFAULT_PROJECTS
}) => {
  node_fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = openDatabase(dbPath);
  let isClosed = false;
  database.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('active', 'archived')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  seedProjectsIfNeeded(database, seedProjects);
  const listProjectsStatement = database.prepare(`
    SELECT
      id,
      name,
      description,
      status,
      created_at,
      updated_at
    FROM projects
    ORDER BY updated_at DESC, created_at DESC, name ASC
  `);
  const insertProjectStatement = database.prepare(`
    INSERT INTO projects (id, name, description, status, created_at, updated_at)
    VALUES (@id, @name, @description, @status, @created_at, @updated_at)
  `);
  const getProjectStatement = database.prepare(`
    SELECT
      id,
      name,
      description,
      status,
      created_at,
      updated_at
    FROM projects
    WHERE id = ?
    LIMIT 1
  `);
  const deleteProjectStatement = database.prepare("DELETE FROM projects WHERE id = ?");
  const updateProjectStatement = database.prepare(`
    UPDATE projects
    SET name = @name,
        description = @description,
        updated_at = @updated_at
    WHERE id = @id
  `);
  return {
    listProjects: () => {
      const rows = listProjectsStatement.all();
      return rows.map(mapProjectRow);
    },
    getProject: (projectId) => {
      const row = getProjectStatement.get(projectId);
      if (!row) {
        throw new Error("项目不存在。");
      }
      return mapProjectRow(row);
    },
    createProject: ({ name, description = "" }) => {
      const normalizedName = normalizeProjectName(name);
      const normalizedDescription = description.trim();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const project = {
        id: `proj-${node_crypto.randomUUID()}`,
        name: normalizedName,
        description: normalizedDescription,
        status: "active",
        created_at: now,
        updated_at: now
      };
      const projectRecord = {
        id: project.id,
        name: project.name,
        description: project.description,
        status: project.status,
        created_at: project.created_at,
        updated_at: project.updated_at
      };
      try {
        insertProjectStatement.run(projectRecord);
      } catch (error) {
        throw mapDatabaseError(error, normalizedName);
      }
      return mapProjectRow(project);
    },
    deleteProject: (projectId) => {
      const result = deleteProjectStatement.run(projectId);
      if (result.changes === 0) {
        throw new Error("项目不存在或已被删除。");
      }
    },
    updateProject: (projectId, { name, description = "" }) => {
      const normalizedName = normalizeProjectName(name);
      const normalizedDescription = description.trim();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const projectRecord = {
        id: projectId,
        name: normalizedName,
        description: normalizedDescription,
        updated_at: now
      };
      try {
        const result = updateProjectStatement.run(projectRecord);
        if (result.changes === 0) {
          throw new Error("项目不存在。");
        }
      } catch (error) {
        throw mapDatabaseError(error, normalizedName);
      }
      const row = getProjectStatement.get(projectId);
      if (!row) {
        throw new Error("项目不存在。");
      }
      return mapProjectRow(row);
    },
    close: () => {
      if (isClosed) {
        return;
      }
      database.close();
      isClosed = true;
    }
  };
};
const seedProjectsIfNeeded = (database, seedProjects) => {
  const countRow = database.prepare("SELECT COUNT(*) as count FROM projects").get();
  if (countRow.count > 0 || seedProjects.length === 0) {
    return;
  }
  const insertSeedStatement = database.prepare(`
    INSERT INTO projects (id, name, description, status, created_at, updated_at)
    VALUES (@id, @name, @description, @status, @created_at, @updated_at)
  `);
  runInTransaction(database, () => {
    for (const project of seedProjects) {
      const projectRecord = {
        id: project.id,
        name: normalizeProjectName(project.name),
        description: project.description.trim(),
        status: project.status,
        created_at: project.createdAt,
        updated_at: project.updatedAt
      };
      insertSeedStatement.run(projectRecord);
    }
  });
};
const normalizeProjectName = (name) => {
  const normalizedName = name.trim();
  if (!normalizedName) {
    throw new Error("项目名称不能为空。");
  }
  if (normalizedName.length > 100) {
    throw new Error("项目名称不能超过 100 个字符。");
  }
  return normalizedName;
};
const mapProjectRow = (row) => {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};
const mapDatabaseError = (error, projectName) => {
  if (error instanceof Error && error.message.includes("UNIQUE constraint failed: projects.name")) {
    return new Error(`项目名称“${projectName}”已存在。`);
  }
  return error instanceof Error ? error : new Error("项目保存失败。");
};
const defaultFaker$1 = faker.fakerZH_CN;
const defaultRandom = () => Math.random();
const CHINA_REGION_CODES = [
  "110101",
  "120101",
  "130102",
  "140105",
  "150102",
  "210102",
  "220103",
  "230102",
  "310101",
  "320102",
  "330106",
  "340104",
  "350102",
  "360102",
  "370102",
  "410102",
  "420102",
  "430102",
  "440103",
  "450103",
  "460105",
  "500103",
  "510104",
  "520103",
  "530102",
  "540102",
  "610104",
  "620102",
  "630103",
  "640104",
  "650102"
];
const PLATE_PROVINCE_CODES = ["京", "津", "沪", "渝", "冀", "豫", "云", "辽", "黑", "湘", "皖", "鲁", "新", "苏", "浙", "赣", "鄂", "桂", "甘", "晋", "蒙", "陕", "吉", "闽", "贵", "粤", "青", "藏", "川", "宁", "琼"];
const MOBILE_PREFIXES = ["130", "131", "132", "133", "135", "136", "137", "138", "139", "147", "150", "151", "152", "157", "158", "159", "165", "166", "167", "170", "171", "172", "173", "175", "176", "177", "178", "180", "181", "182", "183", "185", "186", "187", "188", "189", "190", "191", "193", "195", "196", "197", "198", "199"];
const ADDRESS_DATA = [
  { province: "北京市", cities: ["北京市"], districts: ["朝阳区", "海淀区", "东城区", "西城区"] },
  { province: "上海市", cities: ["上海市"], districts: ["浦东新区", "黄浦区", "徐汇区", "静安区"] },
  { province: "广东省", cities: ["广州市", "深圳市", "佛山市"], districts: ["天河区", "越秀区", "南山区", "福田区"] },
  { province: "浙江省", cities: ["杭州市", "宁波市", "温州市"], districts: ["西湖区", "余杭区", "海曙区", "鹿城区"] },
  { province: "江苏省", cities: ["南京市", "苏州市", "无锡市"], districts: ["玄武区", "鼓楼区", "姑苏区", "滨湖区"] },
  { province: "四川省", cities: ["成都市", "绵阳市", "德阳市"], districts: ["武侯区", "锦江区", "涪城区", "旌阳区"] },
  { province: "湖北省", cities: ["武汉市", "宜昌市", "襄阳市"], districts: ["武昌区", "江汉区", "西陵区", "樊城区"] },
  { province: "山东省", cities: ["济南市", "青岛市", "烟台市"], districts: ["历下区", "市南区", "芝罘区", "崂山区"] }
];
const STREET_SUFFIXES = ["路", "街", "大道", "巷"];
const BUILDING_SUFFIXES = ["号", "弄", "栋"];
const PLATE_ALLOWED_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
const ID_CARD_CHECK_DIGITS = ["1", "0", "X", "9", "8", "7", "6", "5", "4", "3", "2"];
const ID_CARD_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
function generateFieldValue(config, dependencies = {}) {
  const faker2 = dependencies.faker ?? defaultFaker$1;
  const random = dependencies.random ?? defaultRandom;
  switch (config.type) {
    case "faker":
      return generateFakerValue(config, faker2);
    case "random_int":
      return generateRandomInteger(config, random);
    case "random_decimal":
      return generateRandomDecimal(config, random);
    case "fixed_digit":
      return generateFixedDigit(config, random);
    case "enum_pick":
      return generateEnumPick(config, faker2);
    case "date_range":
      return generateDateRange(config, faker2);
    default:
      return assertNever(config);
  }
}
const generateFakerValue = (config, faker2) => {
  switch (config.subtype) {
    case "address":
      return generateChineseAddress(faker2);
    case "mobile":
      return generateChineseMobile(faker2);
    case "id_card":
      return generateChineseIdCard(faker2);
    case "license_plate":
      return generateChineseLicensePlate(faker2);
    default:
      return assertNever(config.subtype);
  }
};
const generateChineseAddress = (faker2) => {
  const region = faker2.helpers.arrayElement(ADDRESS_DATA);
  const province = region.province;
  const city = faker2.helpers.arrayElement(region.cities);
  const district = faker2.helpers.arrayElement(region.districts);
  const roadName = `${faker2.person.lastName()}${faker2.helpers.arrayElement(STREET_SUFFIXES)}`;
  const buildingNumber = faker2.string.numeric({ length: 3, allowLeadingZeros: false });
  const unitNumber = faker2.string.numeric({ length: 1, allowLeadingZeros: false });
  const roomNumber = faker2.string.numeric({ length: 3, allowLeadingZeros: true });
  return `${province}${city}${district}${roadName}${buildingNumber}${faker2.helpers.arrayElement(BUILDING_SUFFIXES)}${unitNumber}单元${roomNumber}室`;
};
const generateChineseMobile = (faker2) => {
  return faker2.helpers.arrayElement(MOBILE_PREFIXES) + faker2.string.numeric({ length: 8, allowLeadingZeros: true });
};
const generateChineseIdCard = (faker2) => {
  const regionCode = faker2.helpers.arrayElement(CHINA_REGION_CODES);
  const birthday = faker2.date.between({ from: /* @__PURE__ */ new Date("1970-01-01T00:00:00.000Z"), to: /* @__PURE__ */ new Date("2010-12-31T00:00:00.000Z") });
  const birthdayText = formatDatePart(birthday);
  const sequenceCode = faker2.string.numeric({ length: 3, allowLeadingZeros: true });
  const firstSeventeenDigits = `${regionCode}${birthdayText}${sequenceCode}`;
  const checkDigit = calculateIdCardCheckDigit(firstSeventeenDigits);
  return `${firstSeventeenDigits}${checkDigit}`;
};
const generateChineseLicensePlate = (faker2) => {
  const provinceCode = faker2.helpers.arrayElement(PLATE_PROVINCE_CODES);
  const cityCode = faker2.string.alpha({ length: 1, casing: "upper", exclude: ["I", "O"] });
  let suffix = "";
  while (suffix.length < 5) {
    suffix += faker2.helpers.arrayElement(PLATE_ALLOWED_CHARS.split(""));
  }
  return `${provinceCode}${cityCode}${suffix}`;
};
const generateRandomInteger = (config, random) => {
  assertFiniteNumber(config.min, "random_int min must be a finite number.");
  assertFiniteNumber(config.max, "random_int max must be a finite number.");
  if (!Number.isInteger(config.min) || !Number.isInteger(config.max)) {
    throw new Error("random_int requires integer min and max values.");
  }
  if (!Number.isSafeInteger(config.min) || !Number.isSafeInteger(config.max)) {
    throw new Error("random_int requires safe integer min and max values.");
  }
  if (config.min > config.max) {
    throw new Error("random_int requires min to be less than or equal to max.");
  }
  return Math.floor(nextRandomRatio(random) * (config.max - config.min + 1)) + config.min;
};
const generateRandomDecimal = (config, random) => {
  assertFiniteNumber(config.min, "random_decimal min must be a finite number.");
  assertFiniteNumber(config.max, "random_decimal max must be a finite number.");
  if (config.min > config.max) {
    throw new Error("random_decimal requires min to be less than or equal to max.");
  }
  const precision = config.precision ?? 2;
  if (!Number.isInteger(precision) || precision < 0 || precision > 8) {
    throw new Error("random_decimal precision must be an integer between 0 and 8.");
  }
  if (config.min === config.max) {
    return config.min.toFixed(precision);
  }
  const factor = 10 ** precision;
  const raw = config.min + nextRandomRatio(random) * (config.max - config.min);
  const rounded = Math.min(config.max, Math.round(raw * factor) / factor);
  return rounded.toFixed(precision);
};
const generateFixedDigit = (config, random) => {
  if (!Number.isInteger(config.digits) || config.digits < 1 || config.digits > 15) {
    throw new Error("fixed_digit requires digits to be an integer between 1 and 15.");
  }
  const min = 10 ** (config.digits - 1);
  const max = 10 ** config.digits - 1;
  return Math.floor(nextRandomRatio(random) * (max - min + 1)) + min;
};
const generateEnumPick = (config, faker2) => {
  if (config.values.length === 0) {
    throw new Error("enum_pick values must not be empty.");
  }
  return faker2.helpers.arrayElement(config.values);
};
const generateDateRange = (config, faker2) => {
  const from = toDateRangeBoundary(config.from, "date_range from must be a valid date.");
  const to = toDateRangeBoundary(config.to, "date_range to must be a valid date.");
  if (from.getTime() > to.getTime()) {
    throw new Error("date_range requires from to be earlier than or equal to to.");
  }
  return formatDate(faker2.date.between({ from, to }));
};
const formatDatePart = (date) => {
  const year = date.getUTCFullYear().toString().padStart(4, "0");
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = date.getUTCDate().toString().padStart(2, "0");
  return `${year}${month}${day}`;
};
const formatDate = (date) => {
  const year = date.getUTCFullYear().toString().padStart(4, "0");
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = date.getUTCDate().toString().padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const calculateIdCardCheckDigit = (firstSeventeenDigits) => {
  const sum = firstSeventeenDigits.split("").reduce((total, digit, index) => total + Number.parseInt(digit, 10) * ID_CARD_WEIGHTS[index], 0);
  return ID_CARD_CHECK_DIGITS[sum % 11];
};
const toDate = (value, errorMessage) => {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(errorMessage);
  }
  return date;
};
const toDateRangeBoundary = (value, errorMessage) => {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new Error(errorMessage);
    }
    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
  }
  const matched = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (matched) {
    const year = Number.parseInt(matched[1], 10);
    const month = Number.parseInt(matched[2], 10);
    const day = Number.parseInt(matched[3], 10);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      throw new Error(errorMessage);
    }
    return date;
  }
  return toDate(value, errorMessage);
};
const assertFiniteNumber = (value, errorMessage) => {
  if (!Number.isFinite(value)) {
    throw new Error(errorMessage);
  }
};
const nextRandomRatio = (random) => {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error("random dependency must return a finite number in the range [0, 1).");
  }
  return value;
};
const assertNever = (value) => {
  throw new Error(`Unsupported generator config: ${JSON.stringify(value)}`);
};
const WORLD_NAME_LIBRARIES = [
  {
    world: "西游记",
    names: [
      { fullName: "孙悟空", surname: "孙", givenName: "悟空", gender: "male" },
      { fullName: "唐三藏", surname: "唐", givenName: "三藏", gender: "male" },
      { fullName: "猪悟能", surname: "猪", givenName: "悟能", gender: "male" },
      { fullName: "沙悟净", surname: "沙", givenName: "悟净", gender: "male" },
      { fullName: "李靖", surname: "李", givenName: "靖", gender: "any" },
      { fullName: "金吒", surname: "金", givenName: "吒", gender: "any" },
      { fullName: "广智", surname: "广", givenName: "智", gender: "any" },
      { fullName: "广谋", surname: "广", givenName: "谋", gender: "any" },
      { fullName: "凌虚子", surname: "凌", givenName: "虚子", gender: "any" },
      { fullName: "魏征", surname: "魏", givenName: "征", gender: "any" },
      { fullName: "尉迟恭", surname: "尉迟", givenName: "恭", gender: "any" },
      { fullName: "秦琼", surname: "秦", givenName: "琼", gender: "any" },
      { fullName: "萧瑀", surname: "萧", givenName: "瑀", gender: "any" },
      { fullName: "傅奕", surname: "傅", givenName: "奕", gender: "any" },
      { fullName: "袁天罡", surname: "袁", givenName: "天罡", gender: "any" },
      { fullName: "李淳风", surname: "李", givenName: "淳风", gender: "any" },
      { fullName: "李渊", surname: "李", givenName: "渊", gender: "any" },
      { fullName: "李建成", surname: "李", givenName: "建成", gender: "any" },
      { fullName: "李元吉", surname: "李", givenName: "元吉", gender: "any" },
      { fullName: "许敬宗", surname: "许", givenName: "敬宗", gender: "any" },
      { fullName: "王珪", surname: "王", givenName: "珪", gender: "any" },
      { fullName: "薛仁贵", surname: "薛", givenName: "仁贵", gender: "any" },
      { fullName: "刘弘基", surname: "刘", givenName: "弘基", gender: "any" },
      { fullName: "段志玄", surname: "段", givenName: "志玄", gender: "any" },
      { fullName: "马三宝", surname: "马", givenName: "三宝", gender: "any" },
      { fullName: "程咬金", surname: "程", givenName: "咬金", gender: "any" },
      { fullName: "高士廉", surname: "高", givenName: "士廉", gender: "any" },
      { fullName: "张公谨", surname: "张", givenName: "公谨", gender: "any" },
      { fullName: "房玄龄", surname: "房", givenName: "玄龄", gender: "any" },
      { fullName: "杜如晦", surname: "杜", givenName: "如晦", gender: "any" },
      { fullName: "袁守诚", surname: "袁", givenName: "守诚", gender: "any" },
      { fullName: "刘伯钦", surname: "刘", givenName: "伯钦", gender: "male" }
    ],
    defaultLengthByGender: { male: 3, female: 3, any: 3 }
  },
  {
    world: "三国演义",
    names: [
      { fullName: "刘备", surname: "刘", givenName: "备", gender: "male" },
      { fullName: "张飞", surname: "张", givenName: "飞", gender: "male" },
      { fullName: "关羽", surname: "关", givenName: "羽", gender: "male" },
      { fullName: "赵云", surname: "赵", givenName: "云", gender: "male" },
      { fullName: "司马懿", surname: "司马", givenName: "懿", gender: "male" },
      { fullName: "黄月英", surname: "黄", givenName: "月英", gender: "female" },
      { fullName: "貂蝉", surname: "貂", givenName: "蝉", gender: "female" },
      { fullName: "张让", surname: "张", givenName: "让", gender: "male" },
      { fullName: "张角", surname: "张", givenName: "角", gender: "male" },
      { fullName: "张宝", surname: "张", givenName: "宝", gender: "male" },
      { fullName: "张梁", surname: "张", givenName: "梁", gender: "male" },
      { fullName: "张钧", surname: "张", givenName: "钧", gender: "male" },
      { fullName: "张举", surname: "张", givenName: "举", gender: "male" },
      { fullName: "张纯", surname: "张", givenName: "纯", gender: "male" },
      { fullName: "张济", surname: "张", givenName: "济", gender: "male" },
      { fullName: "张辽", surname: "张", givenName: "辽", gender: "male" },
      { fullName: "张郃", surname: "张", givenName: "郃", gender: "male" },
      { fullName: "张邈", surname: "张", givenName: "邈", gender: "male" },
      { fullName: "张超", surname: "张", givenName: "超", gender: "male" },
      { fullName: "张杨", surname: "张", givenName: "杨", gender: "male" },
      { fullName: "张虎", surname: "张", givenName: "虎", gender: "male" },
      { fullName: "张闿", surname: "张", givenName: "闿", gender: "male" },
      { fullName: "张燕", surname: "张", givenName: "燕", gender: "male" },
      { fullName: "张昭", surname: "张", givenName: "昭", gender: "male" },
      { fullName: "张纮", surname: "张", givenName: "纮", gender: "male" },
      { fullName: "张英", surname: "张", givenName: "英", gender: "male" },
      { fullName: "张勋", surname: "张", givenName: "勋", gender: "male" },
      { fullName: "张绣", surname: "张", givenName: "绣", gender: "male" },
      { fullName: "张鲁", surname: "张", givenName: "鲁", gender: "male" },
      { fullName: "张陵", surname: "张", givenName: "陵", gender: "male" },
      { fullName: "张衡", surname: "张", givenName: "衡", gender: "male" },
      { fullName: "张南", surname: "张", givenName: "南", gender: "male" },
      { fullName: "张武", surname: "张", givenName: "武", gender: "male" },
      { fullName: "张温", surname: "张", givenName: "温", gender: "male" },
      { fullName: "张允", surname: "张", givenName: "允", gender: "male" },
      { fullName: "张横", surname: "张", givenName: "横", gender: "male" },
      { fullName: "张既", surname: "张", givenName: "既", gender: "male" },
      { fullName: "张卫", surname: "张", givenName: "卫", gender: "male" },
      { fullName: "张松", surname: "张", givenName: "松", gender: "male" },
      { fullName: "张任", surname: "张", givenName: "任", gender: "male" },
      { fullName: "张肃", surname: "张", givenName: "肃", gender: "male" },
      { fullName: "张翼", surname: "张", givenName: "翼", gender: "male" },
      { fullName: "张著", surname: "张", givenName: "著", gender: "male" },
      { fullName: "张音", surname: "张", givenName: "音", gender: "male" },
      { fullName: "张爽", surname: "张", givenName: "爽", gender: "male" },
      { fullName: "张裔", surname: "张", givenName: "裔", gender: "male" },
      { fullName: "张达", surname: "张", givenName: "达", gender: "male" },
      { fullName: "张苞", surname: "张", givenName: "苞", gender: "male" },
      { fullName: "张嶷", surname: "张", givenName: "嶷", gender: "male" },
      { fullName: "张韬", surname: "张", givenName: "韬", gender: "female" },
      { fullName: "张普", surname: "张", givenName: "普", gender: "male" },
      { fullName: "张休", surname: "张", givenName: "休", gender: "male" },
      { fullName: "张茂", surname: "张", givenName: "茂", gender: "male" },
      { fullName: "张当", surname: "张", givenName: "当", gender: "male" },
      { fullName: "张特", surname: "张", givenName: "特", gender: "male" },
      { fullName: "张约", surname: "张", givenName: "约", gender: "male" },
      { fullName: "张缉", surname: "张", givenName: "缉", gender: "female" },
      { fullName: "张布", surname: "张", givenName: "布", gender: "male" },
      { fullName: "张遵", surname: "张", givenName: "遵", gender: "male" },
      { fullName: "张绍", surname: "张", givenName: "绍", gender: "male" },
      { fullName: "张峻", surname: "张", givenName: "峻", gender: "male" },
      { fullName: "张悌", surname: "张", givenName: "悌", gender: "male" },
      { fullName: "张尚", surname: "张", givenName: "尚", gender: "male" },
      { fullName: "张华", surname: "张", givenName: "华", gender: "male" },
      { fullName: "张象", surname: "张", givenName: "象", gender: "male" },
      { fullName: "张节", surname: "张", givenName: "节", gender: "male" },
      { fullName: "张明", surname: "张", givenName: "明", gender: "male" },
      { fullName: "张俭", surname: "张", givenName: "俭", gender: "male" },
      { fullName: "张球", surname: "张", givenName: "球", gender: "male" },
      { fullName: "张先", surname: "张", givenName: "先", gender: "male" },
      { fullName: "张承", surname: "张", givenName: "承", gender: "male" },
      { fullName: "张世平", surname: "张", givenName: "世平", gender: "male" },
      { fullName: "张津", surname: "张", givenName: "津", gender: "male" },
      { fullName: "张弥", surname: "张", givenName: "弥", gender: "male" },
      { fullName: "刘焉", surname: "刘", givenName: "焉", gender: "male" },
      { fullName: "刘恢", surname: "刘", givenName: "恢", gender: "male" },
      { fullName: "刘陶", surname: "刘", givenName: "陶", gender: "male" },
      { fullName: "刘虞", surname: "刘", givenName: "虞", gender: "male" },
      { fullName: "刘辩", surname: "刘", givenName: "辩", gender: "male" },
      { fullName: "刘岱", surname: "刘", givenName: "岱", gender: "male" },
      { fullName: "刘表", surname: "刘", givenName: "表", gender: "female" },
      { fullName: "刘范", surname: "刘", givenName: "范", gender: "male" },
      { fullName: "刘晔", surname: "刘", givenName: "晔", gender: "male" },
      { fullName: "刘繇", surname: "刘", givenName: "繇", gender: "male" },
      { fullName: "刘艾", surname: "刘", givenName: "艾", gender: "male" },
      { fullName: "刘璋", surname: "刘", givenName: "璋", gender: "male" },
      { fullName: "刘安", surname: "刘", givenName: "安", gender: "female" },
      { fullName: "刘延", surname: "刘", givenName: "延", gender: "male" },
      { fullName: "刘辟", surname: "刘", givenName: "辟", gender: "male" },
      { fullName: "刘勋", surname: "刘", givenName: "勋", gender: "male" },
      { fullName: "刘禅", surname: "刘", givenName: "禅", gender: "male" },
      { fullName: "刘琦", surname: "刘", givenName: "琦", gender: "male" },
      { fullName: "刘琮", surname: "刘", givenName: "琮", gender: "male" },
      { fullName: "刘泌", surname: "刘", givenName: "泌", gender: "male" },
      { fullName: "刘封", surname: "刘", givenName: "封", gender: "male" },
      { fullName: "刘先", surname: "刘", givenName: "先", gender: "male" },
      { fullName: "刘馥", surname: "刘", givenName: "馥", gender: "male" },
      { fullName: "刘熙", surname: "刘", givenName: "熙", gender: "male" },
      { fullName: "刘度", surname: "刘", givenName: "度", gender: "male" },
      { fullName: "刘贤", surname: "刘", givenName: "贤", gender: "male" },
      { fullName: "刘磐", surname: "刘", givenName: "磐", gender: "male" },
      { fullName: "刘巴", surname: "刘", givenName: "巴", gender: "male" },
      { fullName: "刘循", surname: "刘", givenName: "循", gender: "male" },
      { fullName: "刘瑁", surname: "刘", givenName: "瑁", gender: "male" },
      { fullName: "刘永", surname: "刘", givenName: "永", gender: "male" },
      { fullName: "刘理", surname: "刘", givenName: "理", gender: "male" },
      { fullName: "刘廙", surname: "刘", givenName: "廙", gender: "male" },
      { fullName: "刘豹", surname: "刘", givenName: "豹", gender: "male" },
      { fullName: "刘宁", surname: "刘", givenName: "宁", gender: "male" },
      { fullName: "刘琰", surname: "刘", givenName: "琰", gender: "male" },
      { fullName: "刘敏", surname: "刘", givenName: "敏", gender: "male" },
      { fullName: "刘劭", surname: "刘", givenName: "劭", gender: "male" },
      { fullName: "刘放", surname: "刘", givenName: "放", gender: "male" },
      { fullName: "刘丞", surname: "刘", givenName: "丞", gender: "male" },
      { fullName: "刘谌", surname: "刘", givenName: "谌", gender: "male" },
      { fullName: "刘璇", surname: "刘", givenName: "璇", gender: "male" },
      { fullName: "刘瑶", surname: "刘", givenName: "瑶", gender: "male" },
      { fullName: "刘瓒", surname: "刘", givenName: "瓒", gender: "male" },
      { fullName: "刘恂", surname: "刘", givenName: "恂", gender: "male" },
      { fullName: "刘璩", surname: "刘", givenName: "璩", gender: "male" },
      { fullName: "刘达", surname: "刘", givenName: "达", gender: "male" },
      { fullName: "刘寔", surname: "刘", givenName: "寔", gender: "male" },
      { fullName: "刘苌", surname: "刘", givenName: "苌", gender: "male" },
      { fullName: "刘宠", surname: "刘", givenName: "宠", gender: "male" },
      { fullName: "刘郃", surname: "刘", givenName: "郃", gender: "male" },
      { fullName: "刘邠", surname: "刘", givenName: "邠", gender: "male" },
      { fullName: "刘晙", surname: "刘", givenName: "晙", gender: "male" },
      { fullName: "刘弘", surname: "刘", givenName: "弘", gender: "male" },
      { fullName: "刘雄", surname: "刘", givenName: "雄", gender: "male" },
      { fullName: "刘元起", surname: "刘", givenName: "元起", gender: "male" },
      { fullName: "刘略", surname: "刘", givenName: "略", gender: "male" },
      { fullName: "刘纂", surname: "刘", givenName: "纂", gender: "male" },
      { fullName: "王允", surname: "王", givenName: "允", gender: "male" },
      { fullName: "王匡", surname: "王", givenName: "匡", gender: "male" },
      { fullName: "王方", surname: "王", givenName: "方", gender: "male" },
      { fullName: "王颀", surname: "王", givenName: "颀", gender: "male" },
      { fullName: "王昌", surname: "王", givenName: "昌", gender: "male" },
      { fullName: "王邑", surname: "王", givenName: "邑", gender: "male" },
      { fullName: "王立", surname: "王", givenName: "立", gender: "male" },
      { fullName: "王朗", surname: "王", givenName: "朗", gender: "male" },
      { fullName: "王则", surname: "王", givenName: "则", gender: "male" },
      { fullName: "王垕", surname: "王", givenName: "垕", gender: "male" },
      { fullName: "王楷", surname: "王", givenName: "楷", gender: "male" },
      { fullName: "王忠", surname: "王", givenName: "忠", gender: "male" },
      { fullName: "王植", surname: "王", givenName: "植", gender: "male" },
      { fullName: "王修", surname: "王", givenName: "修", gender: "male" },
      { fullName: "王琰", surname: "王", givenName: "琰", gender: "male" },
      { fullName: "王威", surname: "王", givenName: "威", gender: "male" },
      { fullName: "王粲", surname: "王", givenName: "粲", gender: "male" },
      { fullName: "王累", surname: "王", givenName: "累", gender: "male" },
      { fullName: "王平", surname: "王", givenName: "平", gender: "male" },
      { fullName: "王甫", surname: "王", givenName: "甫", gender: "male" },
      { fullName: "王谋", surname: "王", givenName: "谋", gender: "male" },
      { fullName: "王双", surname: "王", givenName: "双", gender: "male" },
      { fullName: "王连", surname: "王", givenName: "连", gender: "male" },
      { fullName: "王伉", surname: "王", givenName: "伉", gender: "male" },
      { fullName: "王肃", surname: "王", givenName: "肃", gender: "male" },
      { fullName: "王建", surname: "王", givenName: "建", gender: "male" },
      { fullName: "王昶", surname: "王", givenName: "昶", gender: "male" },
      { fullName: "王韬", surname: "王", givenName: "韬", gender: "male" },
      { fullName: "王基", surname: "王", givenName: "基", gender: "male" },
      { fullName: "王经", surname: "王", givenName: "经", gender: "male" },
      { fullName: "王真", surname: "王", givenName: "真", gender: "male" },
      { fullName: "王含", surname: "王", givenName: "含", gender: "male" },
      { fullName: "王沈", surname: "王", givenName: "沈", gender: "male" },
      { fullName: "王业", surname: "王", givenName: "业", gender: "male" },
      { fullName: "王惇", surname: "王", givenName: "惇", gender: "male" },
      { fullName: "王瓘", surname: "王", givenName: "瓘", gender: "male" },
      { fullName: "王买", surname: "王", givenName: "买", gender: "male" },
      { fullName: "王祥", surname: "王", givenName: "祥", gender: "male" },
      { fullName: "王濬", surname: "王", givenName: "濬", gender: "male" },
      { fullName: "王浑", surname: "王", givenName: "浑", gender: "male" },
      { fullName: "王戎", surname: "王", givenName: "戎", gender: "male" },
      { fullName: "王必", surname: "王", givenName: "必", gender: "male" },
      { fullName: "王子服", surname: "王", givenName: "子服", gender: "male" },
      { fullName: "孙钟", surname: "孙", givenName: "钟", gender: "male" },
      { fullName: "孙仲", surname: "孙", givenName: "仲", gender: "male" },
      { fullName: "孙坚", surname: "孙", givenName: "坚", gender: "male" },
      { fullName: "孙策", surname: "孙", givenName: "策", gender: "male" },
      { fullName: "孙权", surname: "孙", givenName: "权", gender: "male" },
      { fullName: "孙夫人", surname: "孙", givenName: "夫人", gender: "female" },
      { fullName: "孙翊", surname: "孙", givenName: "翊", gender: "male" },
      { fullName: "孙匡", surname: "孙", givenName: "匡", gender: "female" },
      { fullName: "孙朗", surname: "孙", givenName: "朗", gender: "female" },
      { fullName: "孙韶", surname: "孙", givenName: "韶", gender: "male" },
      { fullName: "孙静", surname: "孙", givenName: "静", gender: "male" },
      { fullName: "孙干", surname: "孙", givenName: "干", gender: "male" },
      { fullName: "孙瑜", surname: "孙", givenName: "瑜", gender: "male" },
      { fullName: "孙高", surname: "孙", givenName: "高", gender: "male" },
      { fullName: "孙皎", surname: "孙", givenName: "皎", gender: "male" },
      { fullName: "孙桓", surname: "孙", givenName: "桓", gender: "male" },
      { fullName: "孙礼", surname: "孙", givenName: "礼", gender: "male" },
      { fullName: "孙资", surname: "孙", givenName: "资", gender: "male" },
      { fullName: "孙登", surname: "孙", givenName: "登", gender: "male" },
      { fullName: "孙和", surname: "孙", givenName: "和", gender: "male" },
      { fullName: "孙亮", surname: "孙", givenName: "亮", gender: "male" },
      { fullName: "孙峻", surname: "孙", givenName: "峻", gender: "male" },
      { fullName: "孙据", surname: "孙", givenName: "据", gender: "male" },
      { fullName: "孙恩", surname: "孙", givenName: "恩", gender: "male" },
      { fullName: "孙闿", surname: "孙", givenName: "闿", gender: "male" },
      { fullName: "孙谦", surname: "孙", givenName: "谦", gender: "male" },
      { fullName: "孙恭", surname: "孙", givenName: "恭", gender: "male" },
      { fullName: "孙楷", surname: "孙", givenName: "楷", gender: "male" },
      { fullName: "孙休", surname: "孙", givenName: "休", gender: "male" },
      { fullName: "孙皓", surname: "孙", givenName: "皓", gender: "male" },
      { fullName: "孙异", surname: "孙", givenName: "异", gender: "male" },
      { fullName: "孙冀", surname: "孙", givenName: "冀", gender: "male" },
      { fullName: "孙歆", surname: "孙", givenName: "歆", gender: "male" },
      { fullName: "孙秀", surname: "孙", givenName: "秀", gender: "male" },
      { fullName: "曹节", surname: "曹", givenName: "节", gender: "male" },
      { fullName: "曹操", surname: "曹", givenName: "操", gender: "male" },
      { fullName: "曹嵩", surname: "曹", givenName: "嵩", gender: "male" },
      { fullName: "曹仁", surname: "曹", givenName: "仁", gender: "male" },
      { fullName: "曹洪", surname: "曹", givenName: "洪", gender: "male" },
      { fullName: "曹德", surname: "曹", givenName: "德", gender: "male" },
      { fullName: "曹豹", surname: "曹", givenName: "豹", gender: "female" },
      { fullName: "曹性", surname: "曹", givenName: "性", gender: "male" },
      { fullName: "曹昂", surname: "曹", givenName: "昂", gender: "male" },
      { fullName: "曹丕", surname: "曹", givenName: "丕", gender: "male" },
      { fullName: "曹植", surname: "曹", givenName: "植", gender: "male" },
      { fullName: "曹纯", surname: "曹", givenName: "纯", gender: "male" },
      { fullName: "曹休", surname: "曹", givenName: "休", gender: "male" },
      { fullName: "曹永", surname: "曹", givenName: "永", gender: "male" },
      { fullName: "曹彰", surname: "曹", givenName: "彰", gender: "male" },
      { fullName: "曹熊", surname: "曹", givenName: "熊", gender: "male" },
      { fullName: "曹叡", surname: "曹", givenName: "叡", gender: "male" },
      { fullName: "曹真", surname: "曹", givenName: "真", gender: "male" },
      { fullName: "曹遵", surname: "曹", givenName: "遵", gender: "male" },
      { fullName: "曹宇", surname: "曹", givenName: "宇", gender: "male" },
      { fullName: "曹芳", surname: "曹", givenName: "芳", gender: "male" },
      { fullName: "曹爽", surname: "曹", givenName: "爽", gender: "male" },
      { fullName: "曹羲", surname: "曹", givenName: "羲", gender: "male" },
      { fullName: "曹训", surname: "曹", givenName: "训", gender: "male" },
      { fullName: "曹彦", surname: "曹", givenName: "彦", gender: "male" },
      { fullName: "曹据", surname: "曹", givenName: "据", gender: "male" },
      { fullName: "曹髦", surname: "曹", givenName: "髦", gender: "male" },
      { fullName: "曹奂", surname: "曹", givenName: "奂", gender: "male" },
      { fullName: "曹霖", surname: "曹", givenName: "霖", gender: "male" },
      { fullName: "曹安民", surname: "曹", givenName: "安民", gender: "male" },
      { fullName: "曹腾", surname: "曹", givenName: "腾", gender: "male" },
      { fullName: "曹文叔", surname: "曹", givenName: "文叔", gender: "male" },
      { fullName: "李傕", surname: "李", givenName: "傕", gender: "male" },
      { fullName: "李儒", surname: "李", givenName: "儒", gender: "male" },
      { fullName: "李肃", surname: "李", givenName: "肃", gender: "male" },
      { fullName: "李典", surname: "李", givenName: "典", gender: "male" },
      { fullName: "李蒙", surname: "李", givenName: "蒙", gender: "male" },
      { fullName: "李利", surname: "李", givenName: "利", gender: "male" },
      { fullName: "李膺", surname: "李", givenName: "膺", gender: "male" },
      { fullName: "李封", surname: "李", givenName: "封", gender: "male" },
      { fullName: "李乐", surname: "李", givenName: "乐", gender: "male" },
      { fullName: "李暹", surname: "李", givenName: "暹", gender: "male" },
      { fullName: "李通", surname: "李", givenName: "通", gender: "male" },
      { fullName: "李孚", surname: "李", givenName: "孚", gender: "male" },
      { fullName: "李珪", surname: "李", givenName: "珪", gender: "male" },
      { fullName: "李堪", surname: "李", givenName: "堪", gender: "male" },
      { fullName: "李恢", surname: "李", givenName: "恢", gender: "male" },
      { fullName: "李严", surname: "李", givenName: "严", gender: "male" },
      { fullName: "李丰", surname: "李", givenName: "丰", gender: "male" },
      { fullName: "李伏", surname: "李", givenName: "伏", gender: "male" },
      { fullName: "李意其", surname: "李", givenName: "意其", gender: "male" },
      { fullName: "李异", surname: "李", givenName: "异", gender: "male" },
      { fullName: "李辅", surname: "李", givenName: "辅", gender: "male" },
      { fullName: "李福", surname: "李", givenName: "福", gender: "male" },
      { fullName: "李胜", surname: "李", givenName: "胜", gender: "male" },
      { fullName: "李韶", surname: "李", givenName: "韶", gender: "male" },
      { fullName: "李鹏", surname: "李", givenName: "鹏", gender: "male" },
      { fullName: "李崇", surname: "李", givenName: "崇", gender: "male" },
      { fullName: "李球", surname: "李", givenName: "球", gender: "male" },
      { fullName: "李虎", surname: "李", givenName: "虎", gender: "male" },
      { fullName: "李譔", surname: "李", givenName: "譔", gender: "male" },
      { fullName: "杨彪", surname: "杨", givenName: "彪", gender: "male" },
      { fullName: "杨密", surname: "杨", givenName: "密", gender: "male" },
      { fullName: "杨琦", surname: "杨", givenName: "琦", gender: "male" },
      { fullName: "杨奉", surname: "杨", givenName: "奉", gender: "male" },
      { fullName: "杨丑", surname: "杨", givenName: "丑", gender: "male" },
      { fullName: "杨龄", surname: "杨", givenName: "龄", gender: "male" },
      { fullName: "杨秋", surname: "杨", givenName: "秋", gender: "male" },
      { fullName: "杨阜", surname: "杨", givenName: "阜", gender: "male" },
      { fullName: "杨修", surname: "杨", givenName: "修", gender: "male" },
      { fullName: "杨怀", surname: "杨", givenName: "怀", gender: "male" },
      { fullName: "杨白", surname: "杨", givenName: "白", gender: "male" },
      { fullName: "杨松", surname: "杨", givenName: "松", gender: "male" },
      { fullName: "杨洪", surname: "杨", givenName: "洪", gender: "male" },
      { fullName: "杨昂", surname: "杨", givenName: "昂", gender: "male" },
      { fullName: "杨任", surname: "杨", givenName: "任", gender: "male" },
      { fullName: "杨锋", surname: "杨", givenName: "锋", gender: "male" },
      { fullName: "杨仪", surname: "杨", givenName: "仪", gender: "male" },
      { fullName: "杨陵", surname: "杨", givenName: "陵", gender: "male" },
      { fullName: "杨暨", surname: "杨", givenName: "暨", gender: "male" },
      { fullName: "杨颙", surname: "杨", givenName: "颙", gender: "male" },
      { fullName: "杨祚", surname: "杨", givenName: "祚", gender: "male" },
      { fullName: "杨综", surname: "杨", givenName: "综", gender: "male" },
      { fullName: "杨欣", surname: "杨", givenName: "欣", gender: "male" },
      { fullName: "杨济", surname: "杨", givenName: "济", gender: "male" },
      { fullName: "杨弘", surname: "杨", givenName: "弘", gender: "male" },
      { fullName: "陈蕃", surname: "陈", givenName: "蕃", gender: "male" },
      { fullName: "陈琳", surname: "陈", givenName: "琳", gender: "male" },
      { fullName: "陈耽", surname: "陈", givenName: "耽", gender: "male" },
      { fullName: "陈翔", surname: "陈", givenName: "翔", gender: "male" },
      { fullName: "陈生", surname: "陈", givenName: "生", gender: "male" },
      { fullName: "陈登", surname: "陈", givenName: "登", gender: "male" },
      { fullName: "陈武", surname: "陈", givenName: "武", gender: "male" },
      { fullName: "陈横", surname: "陈", givenName: "横", gender: "male" },
      { fullName: "陈兰", surname: "陈", givenName: "兰", gender: "male" },
      { fullName: "陈珪", surname: "陈", givenName: "珪", gender: "male" },
      { fullName: "陈纪", surname: "陈", givenName: "纪", gender: "male" },
      { fullName: "陈震", surname: "陈", givenName: "震", gender: "male" },
      { fullName: "陈孙", surname: "陈", givenName: "孙", gender: "male" },
      { fullName: "陈就", surname: "陈", givenName: "就", gender: "male" },
      { fullName: "陈应", surname: "陈", givenName: "应", gender: "male" },
      { fullName: "陈修", surname: "陈", givenName: "修", gender: "male" },
      { fullName: "陈群", surname: "陈", givenName: "群", gender: "male" },
      { fullName: "陈矫", surname: "陈", givenName: "矫", gender: "male" },
      { fullName: "陈式", surname: "陈", givenName: "式", gender: "male" },
      { fullName: "陈泰", surname: "陈", givenName: "泰", gender: "male" },
      { fullName: "陈炜", surname: "陈", givenName: "炜", gender: "male" },
      { fullName: "陈骞", surname: "陈", givenName: "骞", gender: "male" },
      { fullName: "陈俊", surname: "陈", givenName: "俊", gender: "male" },
      { fullName: "陈造", surname: "陈", givenName: "造", gender: "male" },
      { fullName: "陈元", surname: "陈", givenName: "元", gender: "male" },
      { fullName: "赵忠", surname: "赵", givenName: "忠", gender: "male" },
      { fullName: "赵弘", surname: "赵", givenName: "弘", gender: "male" },
      { fullName: "赵萌", surname: "赵", givenName: "萌", gender: "male" },
      { fullName: "赵岑", surname: "赵", givenName: "岑", gender: "male" },
      { fullName: "赵岐", surname: "赵", givenName: "岐", gender: "male" },
      { fullName: "赵彦", surname: "赵", givenName: "彦", gender: "male" },
      { fullName: "赵叡", surname: "赵", givenName: "叡", gender: "male" },
      { fullName: "赵范", surname: "赵", givenName: "范", gender: "male" },
      { fullName: "赵衢", surname: "赵", givenName: "衢", gender: "male" },
      { fullName: "赵昂", surname: "赵", givenName: "昂", gender: "male" },
      { fullName: "赵月", surname: "赵", givenName: "月", gender: "male" },
      { fullName: "赵累", surname: "赵", givenName: "累", gender: "male" },
      { fullName: "赵祚", surname: "赵", givenName: "祚", gender: "male" },
      { fullName: "赵融", surname: "赵", givenName: "融", gender: "male" },
      { fullName: "赵咨", surname: "赵", givenName: "咨", gender: "male" },
      { fullName: "赵统", surname: "赵", givenName: "统", gender: "male" },
      { fullName: "赵广", surname: "赵", givenName: "广", gender: "male" },
      { fullName: "赵直", surname: "赵", givenName: "直", gender: "male" },
      { fullName: "赵颜", surname: "赵", givenName: "颜", gender: "male" },
      { fullName: "赵韪", surname: "赵", givenName: "韪", gender: "male" },
      { fullName: "马腾", surname: "马", givenName: "腾", gender: "male" },
      { fullName: "马宇", surname: "马", givenName: "宇", gender: "male" },
      { fullName: "马超", surname: "马", givenName: "超", gender: "male" },
      { fullName: "马元义", surname: "马", givenName: "元义", gender: "male" },
      { fullName: "马延", surname: "马", givenName: "延", gender: "male" },
      { fullName: "马良", surname: "马", givenName: "良", gender: "male" },
      { fullName: "马谡", surname: "马", givenName: "谡", gender: "male" },
      { fullName: "马岱", surname: "马", givenName: "岱", gender: "male" },
      { fullName: "马休", surname: "马", givenName: "休", gender: "male" },
      { fullName: "马铁", surname: "马", givenName: "铁", gender: "male" },
      { fullName: "马玩", surname: "马", givenName: "玩", gender: "male" },
      { fullName: "马忠", surname: "马", givenName: "忠", gender: "male" },
      { fullName: "马遵", surname: "马", givenName: "遵", gender: "male" },
      { fullName: "马钧", surname: "马", givenName: "钧", gender: "male" },
      { fullName: "马邈", surname: "马", givenName: "邈", gender: "male" },
      { fullName: "马玉", surname: "马", givenName: "玉", gender: "male" },
      { fullName: "马汉", surname: "马", givenName: "汉", gender: "male" },
      { fullName: "马融", surname: "马", givenName: "融", gender: "male" },
      { fullName: "韩忠", surname: "韩", givenName: "忠", gender: "male" },
      { fullName: "韩馥", surname: "韩", givenName: "馥", gender: "male" },
      { fullName: "韩当", surname: "韩", givenName: "当", gender: "male" },
      { fullName: "韩遂", surname: "韩", givenName: "遂", gender: "male" },
      { fullName: "韩暹", surname: "韩", givenName: "暹", gender: "male" },
      { fullName: "韩融", surname: "韩", givenName: "融", gender: "male" },
      { fullName: "韩胤", surname: "韩", givenName: "胤", gender: "male" },
      { fullName: "韩嵩", surname: "韩", givenName: "嵩", gender: "male" },
      { fullName: "韩福", surname: "韩", givenName: "福", gender: "male" },
      { fullName: "韩猛", surname: "韩", givenName: "猛", gender: "male" },
      { fullName: "韩珩", surname: "韩", givenName: "珩", gender: "male" },
      { fullName: "韩浩", surname: "韩", givenName: "浩", gender: "male" },
      { fullName: "韩玄", surname: "韩", givenName: "玄", gender: "male" },
      { fullName: "韩德", surname: "韩", givenName: "德", gender: "male" },
      { fullName: "韩瑛", surname: "韩", givenName: "瑛", gender: "male" },
      { fullName: "韩瑶", surname: "韩", givenName: "瑶", gender: "male" },
      { fullName: "韩琼", surname: "韩", givenName: "琼", gender: "male" },
      { fullName: "韩琪", surname: "韩", givenName: "琪", gender: "male" },
      { fullName: "韩暨", surname: "韩", givenName: "暨", gender: "male" },
      { fullName: "韩综", surname: "韩", givenName: "综", gender: "male" },
      { fullName: "韩祯", surname: "韩", givenName: "祯", gender: "male" },
      { fullName: "韩莒子", surname: "韩", givenName: "莒子", gender: "male" },
      { fullName: "夏侯惇", surname: "夏侯", givenName: "惇", gender: "male" },
      { fullName: "夏侯渊", surname: "夏侯", givenName: "渊", gender: "male" },
      { fullName: "夏侯兰", surname: "夏侯", givenName: "兰", gender: "male" },
      { fullName: "夏侯恩", surname: "夏侯", givenName: "恩", gender: "male" },
      { fullName: "夏侯杰", surname: "夏侯", givenName: "杰", gender: "male" },
      { fullName: "夏侯德", surname: "夏侯", givenName: "德", gender: "male" },
      { fullName: "夏侯存", surname: "夏侯", givenName: "存", gender: "male" },
      { fullName: "夏侯楙", surname: "夏侯", givenName: "楙", gender: "male" },
      { fullName: "夏侯霸", surname: "夏侯", givenName: "霸", gender: "male" },
      { fullName: "夏侯威", surname: "夏侯", givenName: "威", gender: "male" },
      { fullName: "夏侯惠", surname: "夏侯", givenName: "惠", gender: "male" },
      { fullName: "夏侯和", surname: "夏侯", givenName: "和", gender: "male" },
      { fullName: "夏侯玄", surname: "夏侯", givenName: "玄", gender: "male" },
      { fullName: "夏侯咸", surname: "夏侯", givenName: "咸", gender: "male" },
      { fullName: "吕布", surname: "吕", givenName: "布", gender: "male" },
      { fullName: "吕玲绮", surname: "吕", givenName: "玲绮", gender: "female" },
      { fullName: "吕公", surname: "吕", givenName: "公", gender: "male" },
      { fullName: "吕虔", surname: "吕", givenName: "虔", gender: "male" },
      { fullName: "吕伯奢", surname: "吕", givenName: "伯奢", gender: "male" },
      { fullName: "吕范", surname: "吕", givenName: "范", gender: "male" },
      { fullName: "吕旷", surname: "吕", givenName: "旷", gender: "male" },
      { fullName: "吕翔", surname: "吕", givenName: "翔", gender: "male" },
      { fullName: "吕蒙", surname: "吕", givenName: "蒙", gender: "male" },
      { fullName: "吕通", surname: "吕", givenName: "通", gender: "male" },
      { fullName: "吕义", surname: "吕", givenName: "义", gender: "male" },
      { fullName: "吕常", surname: "吕", givenName: "常", gender: "male" },
      { fullName: "吕建", surname: "吕", givenName: "建", gender: "male" },
      { fullName: "吕凯", surname: "吕", givenName: "凯", gender: "male" },
      { fullName: "吕岱", surname: "吕", givenName: "岱", gender: "male" },
      { fullName: "吕霸", surname: "吕", givenName: "霸", gender: "male" },
      { fullName: "吕据", surname: "吕", givenName: "据", gender: "male" },
      { fullName: "吕威璜", surname: "吕", givenName: "威璜", gender: "male" },
      { fullName: "董卓", surname: "董", givenName: "卓", gender: "male" },
      { fullName: "董重", surname: "董", givenName: "重", gender: "male" },
      { fullName: "董旻", surname: "董", givenName: "旻", gender: "male" },
      { fullName: "董璜", surname: "董", givenName: "璜", gender: "male" },
      { fullName: "董承", surname: "董", givenName: "承", gender: "female" },
      { fullName: "董昭", surname: "董", givenName: "昭", gender: "male" },
      { fullName: "董袭", surname: "董", givenName: "袭", gender: "male" },
      { fullName: "董和", surname: "董", givenName: "和", gender: "male" },
      { fullName: "董祀", surname: "董", givenName: "祀", gender: "male" },
      { fullName: "董衡", surname: "董", givenName: "衡", gender: "male" },
      { fullName: "董超", surname: "董", givenName: "超", gender: "male" },
      { fullName: "董允", surname: "董", givenName: "允", gender: "male" },
      { fullName: "董厥", surname: "董", givenName: "厥", gender: "male" },
      { fullName: "董禧", surname: "董", givenName: "禧", gender: "male" },
      { fullName: "董寻", surname: "董", givenName: "寻", gender: "male" },
      { fullName: "董朝", surname: "董", givenName: "朝", gender: "male" },
      { fullName: "胡轸", surname: "胡", givenName: "轸", gender: "male" },
      { fullName: "胡赤儿", surname: "胡", givenName: "赤儿", gender: "male" },
      { fullName: "胡才", surname: "胡", givenName: "才", gender: "male" },
      { fullName: "胡华", surname: "胡", givenName: "华", gender: "male" },
      { fullName: "胡班", surname: "胡", givenName: "班", gender: "male" },
      { fullName: "胡济", surname: "胡", givenName: "济", gender: "male" },
      { fullName: "胡质", surname: "胡", givenName: "质", gender: "male" },
      { fullName: "胡忠", surname: "胡", givenName: "忠", gender: "male" },
      { fullName: "胡遵", surname: "胡", givenName: "遵", gender: "male" },
      { fullName: "胡烈", surname: "胡", givenName: "烈", gender: "male" },
      { fullName: "胡渊", surname: "胡", givenName: "渊", gender: "male" },
      { fullName: "胡奋", surname: "胡", givenName: "奋", gender: "male" },
      { fullName: "胡冲", surname: "胡", givenName: "冲", gender: "male" },
      { fullName: "胡邈", surname: "胡", givenName: "邈", gender: "male" },
      { fullName: "胡车儿", surname: "胡", givenName: "车儿", gender: "male" },
      { fullName: "周毖", surname: "周", givenName: "毖", gender: "male" },
      { fullName: "周奂", surname: "周", givenName: "奂", gender: "male" },
      { fullName: "周瑜", surname: "周", givenName: "瑜", gender: "male" },
      { fullName: "周尚", surname: "周", givenName: "尚", gender: "male" },
      { fullName: "周泰", surname: "周", givenName: "泰", gender: "male" },
      { fullName: "周昕", surname: "周", givenName: "昕", gender: "male" },
      { fullName: "周仓", surname: "周", givenName: "仓", gender: "male" },
      { fullName: "周循", surname: "周", givenName: "循", gender: "male" },
      { fullName: "周胤", surname: "周", givenName: "胤", gender: "male" },
      { fullName: "周善", surname: "周", givenName: "善", gender: "male" },
      { fullName: "周群", surname: "周", givenName: "群", gender: "male" },
      { fullName: "周平", surname: "周", givenName: "平", gender: "male" },
      { fullName: "周鲂", surname: "周", givenName: "鲂", gender: "male" },
      { fullName: "周旨", surname: "周", givenName: "旨", gender: "male" },
      { fullName: "许劭", surname: "许", givenName: "劭", gender: "male" },
      { fullName: "许昌", surname: "许", givenName: "昌", gender: "male" },
      { fullName: "许韶", surname: "许", givenName: "韶", gender: "male" },
      { fullName: "许攸", surname: "许", givenName: "攸", gender: "male" },
      { fullName: "许褚", surname: "许", givenName: "褚", gender: "male" },
      { fullName: "许定", surname: "许", givenName: "定", gender: "male" },
      { fullName: "许汜", surname: "许", givenName: "汜", gender: "male" },
      { fullName: "许贡", surname: "许", givenName: "贡", gender: "male" },
      { fullName: "许靖", surname: "许", givenName: "靖", gender: "male" },
      { fullName: "许芝", surname: "许", givenName: "芝", gender: "male" },
      { fullName: "许慈", surname: "许", givenName: "慈", gender: "male" },
      { fullName: "许允", surname: "许", givenName: "允", gender: "male" },
      { fullName: "许晏", surname: "许", givenName: "晏", gender: "male" },
      { fullName: "许仪", surname: "许", givenName: "仪", gender: "male" },
      { fullName: "邓茂", surname: "邓", givenName: "茂", gender: "male" },
      { fullName: "邓龙", surname: "邓", givenName: "龙", gender: "male" },
      { fullName: "邓义", surname: "邓", givenName: "义", gender: "male" },
      { fullName: "邓贤", surname: "邓", givenName: "贤", gender: "male" },
      { fullName: "邓芝", surname: "邓", givenName: "芝", gender: "male" },
      { fullName: "邓艾", surname: "邓", givenName: "艾", gender: "male" },
      { fullName: "邓忠", surname: "邓", givenName: "忠", gender: "male" },
      { fullName: "邓程", surname: "邓", givenName: "程", gender: "male" },
      { fullName: "邓敦", surname: "邓", givenName: "敦", gender: "male" },
      { fullName: "邓良", surname: "邓", givenName: "良", gender: "male" },
      { fullName: "邓飏", surname: "邓", givenName: "飏", gender: "male" },
      { fullName: "邓铜", surname: "邓", givenName: "铜", gender: "male" },
      { fullName: "诸葛亮", surname: "诸葛", givenName: "亮", gender: "male" },
      { fullName: "诸葛瑾", surname: "诸葛", givenName: "瑾", gender: "male" },
      { fullName: "诸葛均", surname: "诸葛", givenName: "均", gender: "male" },
      { fullName: "诸葛虔", surname: "诸葛", givenName: "虔", gender: "male" },
      { fullName: "诸葛恪", surname: "诸葛", givenName: "恪", gender: "male" },
      { fullName: "诸葛瞻", surname: "诸葛", givenName: "瞻", gender: "male" },
      { fullName: "诸葛诞", surname: "诸葛", givenName: "诞", gender: "male" },
      { fullName: "诸葛靓", surname: "诸葛", givenName: "靓", gender: "male" },
      { fullName: "诸葛绪", surname: "诸葛", givenName: "绪", gender: "male" },
      { fullName: "诸葛尚", surname: "诸葛", givenName: "尚", gender: "male" },
      { fullName: "诸葛原", surname: "诸葛", givenName: "原", gender: "male" },
      { fullName: "吴匡", surname: "吴", givenName: "匡", gender: "male" },
      { fullName: "吴景", surname: "吴", givenName: "景", gender: "male" },
      { fullName: "吴子兰", surname: "吴", givenName: "子兰", gender: "male" },
      { fullName: "吴敦", surname: "吴", givenName: "敦", gender: "male" },
      { fullName: "吴硕", surname: "吴", givenName: "硕", gender: "male" },
      { fullName: "吴臣", surname: "吴", givenName: "臣", gender: "male" },
      { fullName: "吴懿", surname: "吴", givenName: "懿", gender: "male" },
      { fullName: "吴兰", surname: "吴", givenName: "兰", gender: "male" },
      { fullName: "吴质", surname: "吴", givenName: "质", gender: "male" },
      { fullName: "吴班", surname: "吴", givenName: "班", gender: "male" },
      { fullName: "吴纲", surname: "吴", givenName: "纲", gender: "male" },
      { fullName: "吴押狱", surname: "吴", givenName: "押狱", gender: "male" },
      { fullName: "朱俊", surname: "朱", givenName: "俊", gender: "male" },
      { fullName: "朱治", surname: "朱", givenName: "治", gender: "male" },
      { fullName: "朱灵", surname: "朱", givenName: "灵", gender: "male" },
      { fullName: "朱桓", surname: "朱", givenName: "桓", gender: "male" },
      { fullName: "朱光", surname: "朱", givenName: "光", gender: "male" },
      { fullName: "朱然", surname: "朱", givenName: "然", gender: "male" },
      { fullName: "朱褒", surname: "朱", givenName: "褒", gender: "male" },
      { fullName: "朱赞", surname: "朱", givenName: "赞", gender: "male" },
      { fullName: "朱恩", surname: "朱", givenName: "恩", gender: "male" },
      { fullName: "朱异", surname: "朱", givenName: "异", gender: "male" },
      { fullName: "朱芳", surname: "朱", givenName: "芳", gender: "male" },
      { fullName: "司马徽", surname: "司马", givenName: "徽", gender: "male" },
      { fullName: "司马朗", surname: "司马", givenName: "朗", gender: "male" },
      { fullName: "司马孚", surname: "司马", givenName: "孚", gender: "male" },
      { fullName: "司马馗", surname: "司马", givenName: "馗", gender: "male" },
      { fullName: "司马恂", surname: "司马", givenName: "恂", gender: "male" },
      { fullName: "司马进", surname: "司马", givenName: "进", gender: "male" },
      { fullName: "司马通", surname: "司马", givenName: "通", gender: "male" },
      { fullName: "司马师", surname: "司马", givenName: "师", gender: "male" },
      { fullName: "司马昭", surname: "司马", givenName: "昭", gender: "male" },
      { fullName: "司马望", surname: "司马", givenName: "望", gender: "male" },
      { fullName: "司马炎", surname: "司马", givenName: "炎", gender: "male" },
      { fullName: "司马攸", surname: "司马", givenName: "攸", gender: "male" },
      { fullName: "司马伷", surname: "司马", givenName: "伷", gender: "female" },
      { fullName: "蒋钦", surname: "蒋", givenName: "钦", gender: "male" },
      { fullName: "蒋奇", surname: "蒋", givenName: "奇", gender: "male" },
      { fullName: "蒋干", surname: "蒋", givenName: "干", gender: "male" },
      { fullName: "蒋琬", surname: "蒋", givenName: "琬", gender: "male" },
      { fullName: "蒋济", surname: "蒋", givenName: "济", gender: "male" },
      { fullName: "蒋班", surname: "蒋", givenName: "班", gender: "male" },
      { fullName: "蒋舒", surname: "蒋", givenName: "舒", gender: "male" },
      { fullName: "蒋斌", surname: "蒋", givenName: "斌", gender: "male" },
      { fullName: "蒋显", surname: "蒋", givenName: "显", gender: "male" },
      { fullName: "蒋延", surname: "蒋", givenName: "延", gender: "male" },
      { fullName: "蒋义渠", surname: "蒋", givenName: "义渠", gender: "male" },
      { fullName: "丁原", surname: "丁", givenName: "原", gender: "male" },
      { fullName: "丁管", surname: "丁", givenName: "管", gender: "male" },
      { fullName: "丁奉", surname: "丁", givenName: "奉", gender: "male" },
      { fullName: "丁斐", surname: "丁", givenName: "斐", gender: "male" },
      { fullName: "丁仪", surname: "丁", givenName: "仪", gender: "male" },
      { fullName: "丁廙", surname: "丁", givenName: "廙", gender: "male" },
      { fullName: "丁咸", surname: "丁", givenName: "咸", gender: "male" },
      { fullName: "丁谧", surname: "丁", givenName: "谧", gender: "male" },
      { fullName: "丁封", surname: "丁", givenName: "封", gender: "male" },
      { fullName: "丁立", surname: "丁", givenName: "立", gender: "male" },
      { fullName: "黄盖", surname: "黄", givenName: "盖", gender: "male" },
      { fullName: "黄琬", surname: "黄", givenName: "琬", gender: "male" },
      { fullName: "黄祖", surname: "黄", givenName: "祖", gender: "male" },
      { fullName: "黄邵", surname: "黄", givenName: "邵", gender: "male" },
      { fullName: "黄忠", surname: "黄", givenName: "忠", gender: "male" },
      { fullName: "黄奎", surname: "黄", givenName: "奎", gender: "male" },
      { fullName: "黄权", surname: "黄", givenName: "权", gender: "male" },
      { fullName: "黄皓", surname: "黄", givenName: "皓", gender: "male" },
      { fullName: "黄崇", surname: "黄", givenName: "崇", gender: "male" },
      { fullName: "黄承彦", surname: "黄", givenName: "承彦", gender: "male" },
      { fullName: "郭胜", surname: "郭", givenName: "胜", gender: "male" },
      { fullName: "郭汜", surname: "郭", givenName: "汜", gender: "male" },
      { fullName: "郭嘉", surname: "郭", givenName: "嘉", gender: "male" },
      { fullName: "郭图", surname: "郭", givenName: "图", gender: "male" },
      { fullName: "郭常", surname: "郭", givenName: "常", gender: "male" },
      { fullName: "郭奕", surname: "郭", givenName: "奕", gender: "male" },
      { fullName: "郭淮", surname: "郭", givenName: "淮", gender: "male" },
      { fullName: "郭恩", surname: "郭", givenName: "恩", gender: "male" },
      { fullName: "郭永", surname: "郭", givenName: "永", gender: "male" },
      { fullName: "郭攸之", surname: "郭", givenName: "攸之", gender: "male" },
      { fullName: "袁绍", surname: "袁", givenName: "绍", gender: "male" },
      { fullName: "袁术", surname: "袁", givenName: "术", gender: "male" },
      { fullName: "袁隗", surname: "袁", givenName: "隗", gender: "male" },
      { fullName: "袁遗", surname: "袁", givenName: "遗", gender: "male" },
      { fullName: "袁逢", surname: "袁", givenName: "逢", gender: "male" },
      { fullName: "袁谭", surname: "袁", givenName: "谭", gender: "male" },
      { fullName: "袁熙", surname: "袁", givenName: "熙", gender: "male" },
      { fullName: "袁尚", surname: "袁", givenName: "尚", gender: "male" },
      { fullName: "袁胤", surname: "袁", givenName: "胤", gender: "male" },
      { fullName: "何进", surname: "何", givenName: "进", gender: "female" },
      { fullName: "何颙", surname: "何", givenName: "颙", gender: "male" },
      { fullName: "何苗", surname: "何", givenName: "苗", gender: "male" },
      { fullName: "何仪", surname: "何", givenName: "仪", gender: "male" },
      { fullName: "何宗", surname: "何", givenName: "宗", gender: "male" },
      { fullName: "何平", surname: "何", givenName: "平", gender: "male" },
      { fullName: "何晏", surname: "何", givenName: "晏", gender: "male" },
      { fullName: "何曾", surname: "何", givenName: "曾", gender: "male" },
      { fullName: "何植", surname: "何", givenName: "植", gender: "male" },
      { fullName: "何曼", surname: "何", givenName: "曼", gender: "male" },
      { fullName: "荀攸", surname: "荀", givenName: "攸", gender: "male" },
      { fullName: "荀爽", surname: "荀", givenName: "爽", gender: "male" },
      { fullName: "荀谌", surname: "荀", givenName: "谌", gender: "male" },
      { fullName: "荀彧", surname: "荀", givenName: "彧", gender: "male" },
      { fullName: "荀绲", surname: "荀", givenName: "绲", gender: "male" },
      { fullName: "荀正", surname: "荀", givenName: "正", gender: "male" },
      { fullName: "荀恽", surname: "荀", givenName: "恽", gender: "male" },
      { fullName: "荀恺", surname: "荀", givenName: "恺", gender: "male" },
      { fullName: "荀勗", surname: "荀", givenName: "勗", gender: "male" },
      { fullName: "程普", surname: "程", givenName: "普", gender: "male" },
      { fullName: "程旷", surname: "程", givenName: "旷", gender: "male" },
      { fullName: "程昱", surname: "程", givenName: "昱", gender: "male" },
      { fullName: "程远志", surname: "程", givenName: "远志", gender: "male" },
      { fullName: "程秉", surname: "程", givenName: "秉", gender: "male" },
      { fullName: "程咨", surname: "程", givenName: "咨", gender: "male" },
      { fullName: "程银", surname: "程", givenName: "银", gender: "male" },
      { fullName: "程畿", surname: "程", givenName: "畿", gender: "male" },
      { fullName: "程武", surname: "程", givenName: "武", gender: "male" },
      { fullName: "杜远", surname: "杜", givenName: "远", gender: "male" },
      { fullName: "杜袭", surname: "杜", givenName: "袭", gender: "male" },
      { fullName: "杜琼", surname: "杜", givenName: "琼", gender: "male" },
      { fullName: "杜路", surname: "杜", givenName: "路", gender: "male" },
      { fullName: "杜微", surname: "杜", givenName: "微", gender: "male" },
      { fullName: "杜义", surname: "杜", givenName: "义", gender: "male" },
      { fullName: "杜祺", surname: "杜", givenName: "祺", gender: "male" },
      { fullName: "杜预", surname: "杜", givenName: "预", gender: "male" },
      { fullName: "公孙瓒", surname: "公孙", givenName: "瓒", gender: "male" },
      { fullName: "公孙越", surname: "公孙", givenName: "越", gender: "male" },
      { fullName: "公孙康", surname: "公孙", givenName: "康", gender: "male" },
      { fullName: "公孙渊", surname: "公孙", givenName: "渊", gender: "male" },
      { fullName: "公孙度", surname: "公孙", givenName: "度", gender: "male" },
      { fullName: "公孙晃", surname: "公孙", givenName: "晃", gender: "male" },
      { fullName: "公孙恭", surname: "公孙", givenName: "恭", gender: "male" },
      { fullName: "公孙修", surname: "公孙", givenName: "修", gender: "male" },
      { fullName: "孟坦", surname: "孟", givenName: "坦", gender: "male" },
      { fullName: "孟达", surname: "孟", givenName: "达", gender: "male" },
      { fullName: "孟光", surname: "孟", givenName: "光", gender: "male" },
      { fullName: "孟获", surname: "孟", givenName: "获", gender: "male" },
      { fullName: "孟优", surname: "孟", givenName: "优", gender: "male" },
      { fullName: "孟节", surname: "孟", givenName: "节", gender: "male" },
      { fullName: "孟宗", surname: "孟", givenName: "宗", gender: "male" },
      { fullName: "孟建", surname: "孟", givenName: "建", gender: "male" },
      { fullName: "庞舒", surname: "庞", givenName: "舒", gender: "male" },
      { fullName: "庞统", surname: "庞", givenName: "统", gender: "male" },
      { fullName: "庞德", surname: "庞", givenName: "德", gender: "male" },
      { fullName: "庞羲", surname: "庞", givenName: "羲", gender: "male" },
      { fullName: "庞义", surname: "庞", givenName: "义", gender: "male" },
      { fullName: "庞柔", surname: "庞", givenName: "柔", gender: "male" },
      { fullName: "庞会", surname: "庞", givenName: "会", gender: "male" },
      { fullName: "庞德公", surname: "庞", givenName: "德公", gender: "male" },
      { fullName: "关纯", surname: "关", givenName: "纯", gender: "male" },
      { fullName: "关定", surname: "关", givenName: "定", gender: "male" },
      { fullName: "关宁", surname: "关", givenName: "宁", gender: "male" },
      { fullName: "关平", surname: "关", givenName: "平", gender: "male" },
      { fullName: "关兴", surname: "关", givenName: "兴", gender: "male" },
      { fullName: "关索", surname: "关", givenName: "索", gender: "male" },
      { fullName: "关彝", surname: "关", givenName: "彝", gender: "male" },
      { fullName: "薛兰", surname: "薛", givenName: "兰", gender: "male" },
      { fullName: "薛礼", surname: "薛", givenName: "礼", gender: "male" },
      { fullName: "薛综", surname: "薛", givenName: "综", gender: "male" },
      { fullName: "薛悌", surname: "薛", givenName: "悌", gender: "male" },
      { fullName: "薛则", surname: "薛", givenName: "则", gender: "male" },
      { fullName: "薛乔", surname: "薛", givenName: "乔", gender: "male" },
      { fullName: "薛莹", surname: "薛", givenName: "莹", gender: "male" },
      { fullName: "薛珝", surname: "薛", givenName: "珝", gender: "male" },
      { fullName: "徐荣", surname: "徐", givenName: "荣", gender: "male" },
      { fullName: "徐庶", surname: "徐", givenName: "庶", gender: "female" },
      { fullName: "徐晃", surname: "徐", givenName: "晃", gender: "male" },
      { fullName: "徐璆", surname: "徐", givenName: "璆", gender: "male" },
      { fullName: "徐康", surname: "徐", givenName: "康", gender: "male" },
      { fullName: "徐盛", surname: "徐", givenName: "盛", gender: "male" },
      { fullName: "徐商", surname: "徐", givenName: "商", gender: "male" },
      { fullName: "徐质", surname: "徐", givenName: "质", gender: "male" },
      { fullName: "徐勋", surname: "徐", givenName: "勋", gender: "male" },
      { fullName: "蔡邕", surname: "蔡", givenName: "邕", gender: "female" },
      { fullName: "蔡瑁", surname: "蔡", givenName: "瑁", gender: "male" },
      { fullName: "蔡阳", surname: "蔡", givenName: "阳", gender: "male" },
      { fullName: "蔡和", surname: "蔡", givenName: "和", gender: "male" },
      { fullName: "蔡中", surname: "蔡", givenName: "中", gender: "male" },
      { fullName: "蔡勋", surname: "蔡", givenName: "勋", gender: "male" },
      { fullName: "高升", surname: "高", givenName: "升", gender: "male" },
      { fullName: "高顺", surname: "高", givenName: "顺", gender: "male" },
      { fullName: "高览", surname: "高", givenName: "览", gender: "male" },
      { fullName: "高干", surname: "高", givenName: "干", gender: "male" },
      { fullName: "高沛", surname: "高", givenName: "沛", gender: "male" },
      { fullName: "高定", surname: "高", givenName: "定", gender: "male" },
      { fullName: "高柔", surname: "高", givenName: "柔", gender: "male" },
      { fullName: "陆康", surname: "陆", givenName: "康", gender: "male" },
      { fullName: "陆绩", surname: "陆", givenName: "绩", gender: "male" },
      { fullName: "陆逊", surname: "陆", givenName: "逊", gender: "male" },
      { fullName: "陆抗", surname: "陆", givenName: "抗", gender: "male" },
      { fullName: "陆凯", surname: "陆", givenName: "凯", gender: "male" },
      { fullName: "陆景", surname: "陆", givenName: "景", gender: "male" },
      { fullName: "陆纡", surname: "陆", givenName: "纡", gender: "male" },
      { fullName: "陆骏", surname: "陆", givenName: "骏", gender: "male" },
      { fullName: "傅婴", surname: "傅", givenName: "婴", gender: "male" },
      { fullName: "傅巽", surname: "傅", givenName: "巽", gender: "male" },
      { fullName: "傅干", surname: "傅", givenName: "干", gender: "male" },
      { fullName: "傅彤", surname: "傅", givenName: "彤", gender: "male" },
      { fullName: "傅嘏", surname: "傅", givenName: "嘏", gender: "male" },
      { fullName: "傅佥", surname: "傅", givenName: "佥", gender: "male" },
      { fullName: "傅士仁", surname: "傅", givenName: "士仁", gender: "male" },
      { fullName: "崔烈", surname: "崔", givenName: "烈", gender: "male" },
      { fullName: "崔毅", surname: "崔", givenName: "毅", gender: "male" },
      { fullName: "崔勇", surname: "崔", givenName: "勇", gender: "male" },
      { fullName: "崔琰", surname: "崔", givenName: "琰", gender: "male" },
      { fullName: "崔钧", surname: "崔", givenName: "钧", gender: "male" },
      { fullName: "崔禹", surname: "崔", givenName: "禹", gender: "male" },
      { fullName: "崔谅", surname: "崔", givenName: "谅", gender: "male" },
      { fullName: "田丰", surname: "田", givenName: "丰", gender: "male" },
      { fullName: "田楷", surname: "田", givenName: "楷", gender: "male" },
      { fullName: "田氏", surname: "田", givenName: "氏", gender: "male" },
      { fullName: "田畴", surname: "田", givenName: "畴", gender: "male" },
      { fullName: "田豫", surname: "田", givenName: "豫", gender: "male" },
      { fullName: "田续", surname: "田", givenName: "续", gender: "male" },
      { fullName: "田章", surname: "田", givenName: "章", gender: "male" },
      { fullName: "郑泰", surname: "郑", givenName: "泰", gender: "male" },
      { fullName: "郑玄", surname: "郑", givenName: "玄", gender: "male" },
      { fullName: "郑度", surname: "郑", givenName: "度", gender: "male" },
      { fullName: "郑文", surname: "郑", givenName: "文", gender: "male" },
      { fullName: "郑伦", surname: "郑", givenName: "伦", gender: "male" },
      { fullName: "郑袤", surname: "郑", givenName: "袤", gender: "male" },
      { fullName: "郑宝", surname: "郑", givenName: "宝", gender: "male" },
      { fullName: "尹礼", surname: "尹", givenName: "礼", gender: "male" },
      { fullName: "尹楷", surname: "尹", givenName: "楷", gender: "male" },
      { fullName: "尹奉", surname: "尹", givenName: "奉", gender: "male" },
      { fullName: "尹默", surname: "尹", givenName: "默", gender: "male" },
      { fullName: "尹赏", surname: "尹", givenName: "赏", gender: "male" },
      { fullName: "尹大目", surname: "尹", givenName: "大目", gender: "male" },
      { fullName: "秦琪", surname: "秦", givenName: "琪", gender: "male" },
      { fullName: "秦宓", surname: "秦", givenName: "宓", gender: "male" },
      { fullName: "秦良", surname: "秦", givenName: "良", gender: "male" },
      { fullName: "秦明", surname: "秦", givenName: "明", gender: "male" },
      { fullName: "秦朗", surname: "秦", givenName: "朗", gender: "male" },
      { fullName: "秦庆童", surname: "秦", givenName: "庆童", gender: "male" },
      { fullName: "全琮", surname: "全", givenName: "琮", gender: "male" },
      { fullName: "全端", surname: "全", givenName: "端", gender: "male" },
      { fullName: "全怿", surname: "全", givenName: "怿", gender: "male" },
      { fullName: "全纪", surname: "全", givenName: "纪", gender: "male" },
      { fullName: "全尚", surname: "全", givenName: "尚", gender: "male" },
      { fullName: "全祎", surname: "全", givenName: "祎", gender: "male" },
      { fullName: "钟缙", surname: "钟", givenName: "缙", gender: "male" },
      { fullName: "钟绅", surname: "钟", givenName: "绅", gender: "male" },
      { fullName: "钟繇", surname: "钟", givenName: "繇", gender: "male" },
      { fullName: "钟进", surname: "钟", givenName: "进", gender: "male" },
      { fullName: "钟会", surname: "钟", givenName: "会", gender: "male" },
      { fullName: "钟毓", surname: "钟", givenName: "毓", gender: "male" },
      { fullName: "严政", surname: "严", givenName: "政", gender: "male" },
      { fullName: "严纲", surname: "严", givenName: "纲", gender: "male" },
      { fullName: "严舆", surname: "严", givenName: "舆", gender: "male" },
      { fullName: "严畯", surname: "严", givenName: "畯", gender: "male" },
      { fullName: "严象", surname: "严", givenName: "象", gender: "male" },
      { fullName: "严颜", surname: "严", givenName: "颜", gender: "male" },
      { fullName: "严白虎", surname: "严", givenName: "白虎", gender: "male" },
      { fullName: "潘隐", surname: "潘", givenName: "隐", gender: "male" },
      { fullName: "潘凤", surname: "潘", givenName: "凤", gender: "male" },
      { fullName: "潘璋", surname: "潘", givenName: "璋", gender: "male" },
      { fullName: "潘濬", surname: "潘", givenName: "濬", gender: "male" },
      { fullName: "潘举", surname: "潘", givenName: "举", gender: "male" },
      { fullName: "潘遂", surname: "潘", givenName: "遂", gender: "male" },
      { fullName: "文丑", surname: "文", givenName: "丑", gender: "male" },
      { fullName: "文聘", surname: "文", givenName: "聘", gender: "male" },
      { fullName: "文钦", surname: "文", givenName: "钦", gender: "male" },
      { fullName: "文虎", surname: "文", givenName: "虎", gender: "male" },
      { fullName: "文鸯", surname: "文", givenName: "鸯", gender: "male" },
      { fullName: "苏双", surname: "苏", givenName: "双", gender: "male" },
      { fullName: "苏由", surname: "苏", givenName: "由", gender: "male" },
      { fullName: "苏飞", surname: "苏", givenName: "飞", gender: "male" },
      { fullName: "苏越", surname: "苏", givenName: "越", gender: "male" },
      { fullName: "苏颙", surname: "苏", givenName: "颙", gender: "male" },
      { fullName: "贾诩", surname: "贾", givenName: "诩", gender: "male" },
      { fullName: "贾华", surname: "贾", givenName: "华", gender: "male" },
      { fullName: "贾逵", surname: "贾", givenName: "逵", gender: "male" },
      { fullName: "贾范", surname: "贾", givenName: "范", gender: "male" },
      { fullName: "贾充", surname: "贾", givenName: "充", gender: "male" },
      { fullName: "宋果", surname: "宋", givenName: "果", gender: "male" },
      { fullName: "宋宪", surname: "宋", givenName: "宪", gender: "male" },
      { fullName: "宋忠", surname: "宋", givenName: "忠", gender: "male" },
      { fullName: "宋谦", surname: "宋", givenName: "谦", gender: "male" },
      { fullName: "宋白", surname: "宋", givenName: "白", gender: "male" },
      { fullName: "成廉", surname: "成", givenName: "廉", gender: "male" },
      { fullName: "成宜", surname: "成", givenName: "宜", gender: "male" },
      { fullName: "成济", surname: "成", givenName: "济", gender: "male" },
      { fullName: "成倅", surname: "成", givenName: "倅", gender: "male" },
      { fullName: "成何", surname: "成", givenName: "何", gender: "male" },
      { fullName: "阎圃", surname: "阎", givenName: "圃", gender: "male" },
      { fullName: "阎晏", surname: "阎", givenName: "晏", gender: "male" },
      { fullName: "阎宇", surname: "阎", givenName: "宇", gender: "male" },
      { fullName: "阎象", surname: "阎", givenName: "象", gender: "male" },
      { fullName: "阎芝", surname: "阎", givenName: "芝", gender: "male" },
      { fullName: "范滂", surname: "范", givenName: "滂", gender: "male" },
      { fullName: "范康", surname: "范", givenName: "康", gender: "male" },
      { fullName: "范成", surname: "范", givenName: "成", gender: "male" },
      { fullName: "范方", surname: "范", givenName: "方", gender: "male" },
      { fullName: "范疆", surname: "范", givenName: "疆", gender: "male" },
      { fullName: "卫兹", surname: "卫", givenName: "兹", gender: "male" },
      { fullName: "卫凯", surname: "卫", givenName: "凯", gender: "male" },
      { fullName: "卫道玠", surname: "卫", givenName: "道玠", gender: "female" },
      { fullName: "卫演", surname: "卫", givenName: "演", gender: "male" },
      { fullName: "卫瓘", surname: "卫", givenName: "瓘", gender: "male" },
      { fullName: "左丰", surname: "左", givenName: "丰", gender: "male" },
      { fullName: "左灵", surname: "左", givenName: "灵", gender: "male" },
      { fullName: "左慈", surname: "左", givenName: "慈", gender: "male" },
      { fullName: "左咸", surname: "左", givenName: "咸", gender: "male" },
      { fullName: "樊稠", surname: "樊", givenName: "稠", gender: "male" },
      { fullName: "樊能", surname: "樊", givenName: "能", gender: "male" },
      { fullName: "樊建", surname: "樊", givenName: "建", gender: "male" },
      { fullName: "樊岐", surname: "樊", givenName: "岐", gender: "male" },
      { fullName: "彭伯", surname: "彭", givenName: "伯", gender: "male" },
      { fullName: "彭安", surname: "彭", givenName: "安", gender: "male" },
      { fullName: "彭羕", surname: "彭", givenName: "羕", gender: "male" },
      { fullName: "彭和", surname: "彭", givenName: "和", gender: "male" },
      { fullName: "辛评", surname: "辛", givenName: "评", gender: "male" },
      { fullName: "辛毗", surname: "辛", givenName: "毗", gender: "male" },
      { fullName: "辛敞", surname: "辛", givenName: "敞", gender: "male" },
      { fullName: "辛明", surname: "辛", givenName: "明", gender: "male" },
      { fullName: "鲍信", surname: "鲍", givenName: "信", gender: "male" },
      { fullName: "鲍忠", surname: "鲍", givenName: "忠", gender: "male" },
      { fullName: "鲍隆", surname: "鲍", givenName: "隆", gender: "male" },
      { fullName: "鲍素", surname: "鲍", givenName: "素", gender: "male" },
      { fullName: "伍琼", surname: "伍", givenName: "琼", gender: "male" },
      { fullName: "伍孚", surname: "伍", givenName: "孚", gender: "male" },
      { fullName: "伍习", surname: "伍", givenName: "习", gender: "male" },
      { fullName: "伍延", surname: "伍", givenName: "延", gender: "male" },
      { fullName: "陶谦", surname: "陶", givenName: "谦", gender: "male" },
      { fullName: "陶商", surname: "陶", givenName: "商", gender: "male" },
      { fullName: "陶应", surname: "陶", givenName: "应", gender: "male" },
      { fullName: "陶濬", surname: "陶", givenName: "濬", gender: "male" },
      { fullName: "华雄", surname: "华", givenName: "雄", gender: "male" },
      { fullName: "华佗", surname: "华", givenName: "佗", gender: "male" },
      { fullName: "华歆", surname: "华", givenName: "歆", gender: "male" },
      { fullName: "华核", surname: "华", givenName: "核", gender: "male" },
      { fullName: "桓阶", surname: "桓", givenName: "阶", gender: "male" },
      { fullName: "桓范", surname: "桓", givenName: "范", gender: "male" },
      { fullName: "桓嘉", surname: "桓", givenName: "嘉", gender: "male" },
      { fullName: "桓彝", surname: "桓", givenName: "彝", gender: "male" },
      { fullName: "岑眰", surname: "岑", givenName: "眰", gender: "male" },
      { fullName: "岑璧", surname: "岑", givenName: "璧", gender: "male" },
      { fullName: "岑威", surname: "岑", givenName: "威", gender: "male" },
      { fullName: "岑昏", surname: "岑", givenName: "昏", gender: "male" },
      { fullName: "于禁", surname: "于", givenName: "禁", gender: "male" },
      { fullName: "于糜", surname: "于", givenName: "糜", gender: "male" },
      { fullName: "于吉", surname: "于", givenName: "吉", gender: "male" },
      { fullName: "于诠", surname: "于", givenName: "诠", gender: "male" },
      { fullName: "焦触", surname: "焦", givenName: "触", gender: "male" },
      { fullName: "焦炳", surname: "焦", givenName: "炳", gender: "male" },
      { fullName: "焦彝", surname: "焦", givenName: "彝", gender: "male" },
      { fullName: "焦伯", surname: "焦", givenName: "伯", gender: "male" },
      { fullName: "费祎", surname: "费", givenName: "祎", gender: "male" },
      { fullName: "费诗", surname: "费", givenName: "诗", gender: "male" },
      { fullName: "费耀", surname: "费", givenName: "耀", gender: "male" },
      { fullName: "冯礼", surname: "冯", givenName: "礼", gender: "male" },
      { fullName: "冯习", surname: "冯", givenName: "习", gender: "male" },
      { fullName: "冯方", surname: "冯", givenName: "方", gender: "male" },
      { fullName: "孔伷", surname: "孔", givenName: "伷", gender: "male" },
      { fullName: "孔融", surname: "孔", givenName: "融", gender: "male" },
      { fullName: "孔昱", surname: "孔", givenName: "昱", gender: "male" },
      { fullName: "孔宙", surname: "孔", givenName: "宙", gender: "male" },
      { fullName: "孔秀", surname: "孔", givenName: "秀", gender: "male" },
      { fullName: "魏续", surname: "魏", givenName: "续", gender: "male" },
      { fullName: "魏延", surname: "魏", givenName: "延", gender: "male" },
      { fullName: "魏邈", surname: "魏", givenName: "邈", gender: "male" },
      { fullName: "魏平", surname: "魏", givenName: "平", gender: "male" },
      { fullName: "皇甫嵩", surname: "皇甫", givenName: "嵩", gender: "male" },
      { fullName: "皇甫闿", surname: "皇甫", givenName: "闿", gender: "male" },
      { fullName: "皇甫郦", surname: "皇甫", givenName: "郦", gender: "male" },
      { fullName: "淳于琼", surname: "淳于", givenName: "琼", gender: "male" },
      { fullName: "淳于导", surname: "淳于", givenName: "导", gender: "male" },
      { fullName: "淳于丹", surname: "淳于", givenName: "丹", gender: "male" },
      { fullName: "裴景", surname: "裴", givenName: "景", gender: "male" },
      { fullName: "裴秀", surname: "裴", givenName: "秀", gender: "male" },
      { fullName: "裴元绍", surname: "裴", givenName: "元绍", gender: "male" },
      { fullName: "管亥", surname: "管", givenName: "亥", gender: "male" },
      { fullName: "管宁", surname: "管", givenName: "宁", gender: "male" },
      { fullName: "管辂", surname: "管", givenName: "辂", gender: "male" },
      { fullName: "管邈", surname: "管", givenName: "邈", gender: "male" },
      { fullName: "向宠", surname: "向", givenName: "宠", gender: "male" },
      { fullName: "向朗", surname: "向", givenName: "朗", gender: "male" },
      { fullName: "向举", surname: "向", givenName: "举", gender: "male" },
      { fullName: "唐周", surname: "唐", givenName: "周", gender: "male" },
      { fullName: "唐咨", surname: "唐", givenName: "咨", gender: "male" },
      { fullName: "唐彬", surname: "唐", givenName: "彬", gender: "male" },
      { fullName: "侯览", surname: "侯", givenName: "览", gender: "male" },
      { fullName: "侯成", surname: "侯", givenName: "成", gender: "male" },
      { fullName: "侯音", surname: "侯", givenName: "音", gender: "male" },
      { fullName: "侯选", surname: "侯", givenName: "选", gender: "male" },
      { fullName: "龚景", surname: "龚", givenName: "景", gender: "male" },
      { fullName: "龚都", surname: "龚", givenName: "都", gender: "male" },
      { fullName: "龚起", surname: "龚", givenName: "起", gender: "male" },
      { fullName: "祖茂", surname: "祖", givenName: "茂", gender: "male" },
      { fullName: "祖郎", surname: "祖", givenName: "郎", gender: "male" },
      { fullName: "祖弼", surname: "祖", givenName: "弼", gender: "male" },
      { fullName: "吉本", surname: "吉", givenName: "本", gender: "male" },
      { fullName: "吉邈", surname: "吉", givenName: "邈", gender: "male" },
      { fullName: "吉穆", surname: "吉", givenName: "穆", gender: "male" },
      { fullName: "乐进", surname: "乐", givenName: "进", gender: "male" },
      { fullName: "乐就", surname: "乐", givenName: "就", gender: "male" },
      { fullName: "乐肇", surname: "乐", givenName: "肇", gender: "male" },
      { fullName: "凌操", surname: "凌", givenName: "操", gender: "male" },
      { fullName: "凌统", surname: "凌", givenName: "统", gender: "male" },
      { fullName: "凌烈", surname: "凌", givenName: "烈", gender: "male" },
      { fullName: "凌封", surname: "凌", givenName: "封", gender: "male" },
      { fullName: "鲁馗", surname: "鲁", givenName: "馗", gender: "male" },
      { fullName: "鲁肃", surname: "鲁", givenName: "肃", gender: "male" },
      { fullName: "鲁芝", surname: "鲁", givenName: "芝", gender: "male" },
      { fullName: "廖化", surname: "廖", givenName: "化", gender: "male" },
      { fullName: "廖淳", surname: "廖", givenName: "淳", gender: "male" },
      { fullName: "廖立", surname: "廖", givenName: "立", gender: "male" },
      { fullName: "金旋", surname: "金", givenName: "旋", gender: "male" },
      { fullName: "金祎", surname: "金", givenName: "祎", gender: "male" },
      { fullName: "金尚", surname: "金", givenName: "尚", gender: "male" },
      { fullName: "姜叙", surname: "姜", givenName: "叙", gender: "male" },
      { fullName: "姜维", surname: "姜", givenName: "维", gender: "male" },
      { fullName: "姜冏", surname: "姜", givenName: "冏", gender: "male" },
      { fullName: "卢植", surname: "卢", givenName: "植", gender: "male" },
      { fullName: "卢逊", surname: "卢", givenName: "逊", gender: "male" },
      { fullName: "卢毓", surname: "卢", givenName: "毓", gender: "male" },
      { fullName: "乔瑁", surname: "乔", givenName: "瑁", gender: "male" },
      { fullName: "乔玄", surname: "乔", givenName: "玄", gender: "male" },
      { fullName: "乔国老", surname: "乔", givenName: "国老", gender: "male" },
      { fullName: "太史慈", surname: "太史", givenName: "慈", gender: "male" },
      { fullName: "太史享", surname: "太史", givenName: "享", gender: "male" },
      { fullName: "牛辅", surname: "牛", givenName: "辅", gender: "male" },
      { fullName: "牛金", surname: "牛", givenName: "金", gender: "male" },
      { fullName: "史涣", surname: "史", givenName: "涣", gender: "male" },
      { fullName: "史迹", surname: "史", givenName: "迹", gender: "male" },
      { fullName: "甘宁", surname: "甘", givenName: "宁", gender: "male" },
      { fullName: "甘瑰", surname: "甘", givenName: "瑰", gender: "male" },
      { fullName: "申耽", surname: "申", givenName: "耽", gender: "male" },
      { fullName: "申仪", surname: "申", givenName: "仪", gender: "male" },
      { fullName: "石苞", surname: "石", givenName: "苞", gender: "male" },
      { fullName: "石广元", surname: "石", givenName: "广元", gender: "male" },
      { fullName: "伏完", surname: "伏", givenName: "完", gender: "male" },
      { fullName: "伏德", surname: "伏", givenName: "德", gender: "male" },
      { fullName: "任峻", surname: "任", givenName: "峻", gender: "male" },
      { fullName: "任夔", surname: "任", givenName: "夔", gender: "male" },
      { fullName: "步骘", surname: "步", givenName: "骘", gender: "male" },
      { fullName: "步协", surname: "步", givenName: "协", gender: "male" },
      { fullName: "步阐", surname: "步", givenName: "阐", gender: "male" },
      { fullName: "邢贞", surname: "邢", givenName: "贞", gender: "male" },
      { fullName: "邢道荣", surname: "邢", givenName: "道荣", gender: "male" },
      { fullName: "宗宝", surname: "宗", givenName: "宝", gender: "male" },
      { fullName: "宗预", surname: "宗", givenName: "预", gender: "male" },
      { fullName: "尚弘", surname: "尚", givenName: "弘", gender: "male" },
      { fullName: "尚广", surname: "尚", givenName: "广", gender: "male" },
      { fullName: "昌豨", surname: "昌", givenName: "豨", gender: "male" },
      { fullName: "昌奇", surname: "昌", givenName: "奇", gender: "male" },
      { fullName: "段珪", surname: "段", givenName: "珪", gender: "male" },
      { fullName: "段煨", surname: "段", givenName: "煨", gender: "male" },
      { fullName: "韦康", surname: "韦", givenName: "康", gender: "male" },
      { fullName: "韦晃", surname: "韦", givenName: "晃", gender: "male" },
      { fullName: "夏恽", surname: "夏", givenName: "恽", gender: "male" },
      { fullName: "夏恂", surname: "夏", givenName: "恂", gender: "male" },
      { fullName: "耿武", surname: "耿", givenName: "武", gender: "male" },
      { fullName: "耿纪", surname: "耿", givenName: "纪", gender: "male" },
      { fullName: "郝萌", surname: "郝", givenName: "萌", gender: "male" },
      { fullName: "郝昭", surname: "郝", givenName: "昭", gender: "male" },
      { fullName: "万政", surname: "万", givenName: "政", gender: "male" },
      { fullName: "万彧", surname: "万", givenName: "彧", gender: "male" },
      { fullName: "虞翻", surname: "虞", givenName: "翻", gender: "male" },
      { fullName: "虞汜", surname: "虞", givenName: "汜", gender: "male" },
      { fullName: "虞松", surname: "虞", givenName: "松", gender: "male" },
      { fullName: "雷薄", surname: "雷", givenName: "薄", gender: "male" },
      { fullName: "雷铜", surname: "雷", givenName: "铜", gender: "male" },
      { fullName: "臧旻", surname: "臧", givenName: "旻", gender: "male" },
      { fullName: "臧霸", surname: "臧", givenName: "霸", gender: "male" },
      { fullName: "蒯良", surname: "蒯", givenName: "良", gender: "male" },
      { fullName: "蒯越", surname: "蒯", givenName: "越", gender: "male" },
      { fullName: "滕胤", surname: "滕", givenName: "胤", gender: "male" },
      { fullName: "滕修", surname: "滕", givenName: "修", gender: "male" },
      { fullName: "穆顺", surname: "穆", givenName: "顺", gender: "male" },
      { fullName: "霍峻", surname: "霍", givenName: "峻", gender: "male" },
      { fullName: "霍弋", surname: "霍", givenName: "弋", gender: "male" },
      { fullName: "戴员", surname: "戴", givenName: "员", gender: "male" },
      { fullName: "戴陵", surname: "戴", givenName: "陵", gender: "male" },
      { fullName: "糜竺", surname: "糜", givenName: "竺", gender: "female" },
      { fullName: "糜芳", surname: "糜", givenName: "芳", gender: "male" },
      { fullName: "糜威", surname: "糜", givenName: "威", gender: "male" },
      { fullName: "边让", surname: "边", givenName: "让", gender: "male" },
      { fullName: "边洪", surname: "边", givenName: "洪", gender: "male" },
      { fullName: "窦武", surname: "窦", givenName: "武", gender: "male" },
      { fullName: "封谞", surname: "封", givenName: "谞", gender: "male" },
      { fullName: "邹靖", surname: "邹", givenName: "靖", gender: "male" },
      { fullName: "闵贡", surname: "闵", givenName: "贡", gender: "male" },
      { fullName: "俞涉", surname: "俞", givenName: "涉", gender: "male" },
      { fullName: "颜良", surname: "颜", givenName: "良", gender: "male" },
      { fullName: "方悦", surname: "方", givenName: "悦", gender: "male" },
      { fullName: "曲义", surname: "曲", givenName: "义", gender: "male" },
      { fullName: "满宠", surname: "满", givenName: "宠", gender: "male" },
      { fullName: "毛玠", surname: "毛", givenName: "玠", gender: "male" },
      { fullName: "应劭", surname: "应", givenName: "劭", gender: "male" },
      { fullName: "和洽", surname: "和", givenName: "洽", gender: "male" },
      { fullName: "伊籍", surname: "伊", givenName: "籍", gender: "male" },
      { fullName: "邴原", surname: "邴", givenName: "原", gender: "male" },
      { fullName: "谷利", surname: "谷", givenName: "利", gender: "male" },
      { fullName: "纪灵", surname: "纪", givenName: "灵", gender: "male" },
      { fullName: "简雍", surname: "简", givenName: "雍", gender: "male" },
      { fullName: "阴夔", surname: "阴", givenName: "夔", gender: "male" },
      { fullName: "卞喜", surname: "卞", givenName: "喜", gender: "male" },
      { fullName: "路昭", surname: "路", givenName: "昭", gender: "male" },
      { fullName: "车胄", surname: "车", givenName: "胄", gender: "male" },
      { fullName: "郗虑", surname: "郗", givenName: "虑", gender: "male" },
      { fullName: "顾雍", surname: "顾", givenName: "雍", gender: "male" },
      { fullName: "顾谭", surname: "顾", givenName: "谭", gender: "male" },
      { fullName: "阚泽", surname: "阚", givenName: "泽", gender: "male" },
      { fullName: "骆统", surname: "骆", givenName: "统", gender: "male" },
      { fullName: "晏明", surname: "晏", givenName: "明", gender: "male" },
      { fullName: "曾宣", surname: "曾", givenName: "宣", gender: "male" },
      { fullName: "施朔", surname: "施", givenName: "朔", gender: "male" },
      { fullName: "党均", surname: "党", givenName: "均", gender: "male" },
      { fullName: "邵悌", surname: "邵", givenName: "悌", gender: "male" },
      { fullName: "郤正", surname: "郤", givenName: "正", gender: "male" },
      { fullName: "干休", surname: "干", givenName: "休", gender: "male" },
      { fullName: "羊祜", surname: "羊", givenName: "祜", gender: "male" },
      { fullName: "雍闿", surname: "雍", givenName: "闿", gender: "male" },
      { fullName: "沈莹", surname: "沈", givenName: "莹", gender: "male" },
      { fullName: "山涛", surname: "山", givenName: "涛", gender: "male" },
      { fullName: "仇连", surname: "仇", givenName: "连", gender: "male" },
      { fullName: "花永", surname: "花", givenName: "永", gender: "male" },
      { fullName: "巩志", surname: "巩", givenName: "志", gender: "male" },
      { fullName: "鄂焕", surname: "鄂", givenName: "焕", gender: "male" },
      { fullName: "戈定", surname: "戈", givenName: "定", gender: "male" },
      { fullName: "苗泽", surname: "苗", givenName: "泽", gender: "male" },
      { fullName: "冷苞", surname: "冷", givenName: "苞", gender: "male" },
      { fullName: "赖恭", surname: "赖", givenName: "恭", gender: "male" },
      { fullName: "卓膺", surname: "卓", givenName: "膺", gender: "male" },
      { fullName: "翟元", surname: "翟", givenName: "元", gender: "male" },
      { fullName: "殷纯", surname: "殷", givenName: "纯", gender: "male" },
      { fullName: "谭雄", surname: "谭", givenName: "雄", gender: "male" },
      { fullName: "靳祥", surname: "靳", givenName: "祥", gender: "male" },
      { fullName: "常雕", surname: "常", givenName: "雕", gender: "male" },
      { fullName: "盛勃", surname: "盛", givenName: "勃", gender: "male" },
      { fullName: "柳甫", surname: "柳", givenName: "甫", gender: "male" },
      { fullName: "毕轨", surname: "毕", givenName: "轨", gender: "male" },
      { fullName: "司蕃", surname: "司", givenName: "蕃", gender: "male" },
      { fullName: "葛雍", surname: "葛", givenName: "雍", gender: "male" },
      { fullName: "师纂", surname: "师", givenName: "纂", gender: "male" },
      { fullName: "白寿", surname: "白", givenName: "寿", gender: "male" },
      { fullName: "汪昭", surname: "汪", givenName: "昭", gender: "male" },
      { fullName: "娄子伯", surname: "娄", givenName: "子伯", gender: "male" },
      { fullName: "娄圭", surname: "娄", givenName: "圭", gender: "male" },
      { fullName: "慕容烈", surname: "慕容", givenName: "烈", gender: "male" },
      { fullName: "濮阳兴", surname: "濮阳", givenName: "兴", gender: "male" },
      { fullName: "单子春", surname: "单", givenName: "子春", gender: "male" },
      { fullName: "王异", surname: "王", givenName: "异", gender: "female" },
      { fullName: "伏寿", surname: "伏", givenName: "寿", gender: "female" },
      { fullName: "郭女王", surname: "郭", givenName: "女王", gender: "female" },
      { fullName: "潘淑", surname: "潘", givenName: "淑", gender: "female" },
      { fullName: "祝融夫人", surname: "祝", givenName: "融夫人", gender: "female" },
      { fullName: "云英", surname: "云", givenName: "英", gender: "female" },
      { fullName: "李春香", surname: "李", givenName: "春香", gender: "female" },
      { fullName: "蔡琰", surname: "蔡", givenName: "琰", gender: "female" },
      { fullName: "蔡文姬", surname: "蔡", givenName: "文姬", gender: "female" },
      { fullName: "辛宪英", surname: "辛", givenName: "宪英", gender: "female" },
      { fullName: "王元姬", surname: "王", givenName: "元姬", gender: "female" },
      { fullName: "金环三结", surname: "金", givenName: "环三结", gender: "any" },
      { fullName: "董荼那", surname: "董", givenName: "荼那", gender: "any" },
      { fullName: "奚泥", surname: "奚", givenName: "泥", gender: "any" },
      { fullName: "沙摩柯", surname: "沙", givenName: "摩柯", gender: "any" },
      { fullName: "越吉", surname: "越", givenName: "吉", gender: "any" },
      { fullName: "乌桓触", surname: "乌", givenName: "桓触", gender: "any" },
      { fullName: "祝融", surname: "祝", givenName: "融", gender: "any" }
    ],
    defaultLengthByGender: { male: 2, female: 3, any: 2 }
  },
  {
    world: "水浒传",
    names: [
      { fullName: "宋江", surname: "宋", givenName: "江", gender: "male" },
      { fullName: "林冲", surname: "林", givenName: "冲", gender: "male" },
      { fullName: "武松", surname: "武", givenName: "松", gender: "male" },
      { fullName: "卢俊义", surname: "卢", givenName: "俊义", gender: "male" },
      { fullName: "公孙胜", surname: "公孙", givenName: "胜", gender: "male" },
      { fullName: "扈三娘", surname: "扈", givenName: "三娘", gender: "female" },
      { fullName: "孙二娘", surname: "孙", givenName: "二娘", gender: "female" },
      { fullName: "顾大嫂", surname: "顾", givenName: "大嫂", gender: "female" },
      { fullName: "花荣", surname: "花", givenName: "荣", gender: "any" },
      { fullName: "李逵", surname: "李", givenName: "逵", gender: "any" },
      { fullName: "张顺", surname: "张", givenName: "顺", gender: "any" },
      { fullName: "尚鲁智深", surname: "尚", givenName: "鲁智深", gender: "male" },
      { fullName: "鲁智深", surname: "鲁", givenName: "智深", gender: "male" },
      { fullName: "张节", surname: "张", givenName: "节", gender: "male" },
      { fullName: "孙孝", surname: "孙", givenName: "孝", gender: "male" },
      { fullName: "宋安亮", surname: "宋", givenName: "安亮", gender: "male" },
      { fullName: "安亮", surname: "安", givenName: "亮", gender: "male" },
      { fullName: "索志", surname: "索", givenName: "志", gender: "male" },
      { fullName: "刘守义", surname: "刘", givenName: "守义", gender: "male" },
      { fullName: "解开天", surname: "解", givenName: "开天", gender: "male" },
      { fullName: "解开地", surname: "解", givenName: "开地", gender: "male" },
      { fullName: "张宾", surname: "张", givenName: "宾", gender: "male" },
      { fullName: "施天凤", surname: "施", givenName: "天凤", gender: "male" },
      { fullName: "段文强", surname: "段", givenName: "文强", gender: "male" },
      { fullName: "文强", surname: "文", givenName: "强", gender: "male" },
      { fullName: "石俊", surname: "石", givenName: "俊", gender: "male" },
      { fullName: "张云", surname: "张", givenName: "云", gender: "male" },
      { fullName: "裴成", surname: "裴", givenName: "成", gender: "male" },
      { fullName: "白俊", surname: "白", givenName: "俊", gender: "male" },
      { fullName: "蔡绍文", surname: "蔡", givenName: "绍文", gender: "male" },
      { fullName: "黄元光", surname: "黄", givenName: "元光", gender: "male" },
      { fullName: "元光", surname: "元", givenName: "光", gender: "male" },
      { fullName: "戴方", surname: "戴", givenName: "方", gender: "male" },
      { fullName: "戴园", surname: "戴", givenName: "园", gender: "male" },
      { fullName: "阮良", surname: "阮", givenName: "良", gender: "male" },
      { fullName: "韩起龙", surname: "韩", givenName: "起龙", gender: "any" },
      { fullName: "韩起凤", surname: "韩", givenName: "起凤", gender: "any" },
      { fullName: "王伦", surname: "王", givenName: "伦", gender: "any" },
      { fullName: "晁盖", surname: "晁", givenName: "盖", gender: "any" },
      { fullName: "韩伯龙", surname: "韩", givenName: "伯龙", gender: "any" },
      { fullName: "武大郎", surname: "武", givenName: "大郎", gender: "female" },
      { fullName: "潘金莲", surname: "潘", givenName: "金莲", gender: "female" },
      { fullName: "金莲", surname: "金", givenName: "莲", gender: "female" },
      { fullName: "李达", surname: "李", givenName: "达", gender: "male" },
      { fullName: "潘巧云", surname: "潘", givenName: "巧云", gender: "female" },
      { fullName: "扈成", surname: "扈", givenName: "成", gender: "male" },
      { fullName: "宋徽宗", surname: "宋", givenName: "徽宗", gender: "male" },
      { fullName: "高俅", surname: "高", givenName: "俅", gender: "male" },
      { fullName: "蔡京", surname: "蔡", givenName: "京", gender: "any" },
      { fullName: "童贯", surname: "童", givenName: "贯", gender: "any" },
      { fullName: "杨戬", surname: "杨", givenName: "戬", gender: "any" },
      { fullName: "宿元景", surname: "宿", givenName: "元景", gender: "male" },
      { fullName: "元景", surname: "元", givenName: "景", gender: "male" },
      { fullName: "王进", surname: "王", givenName: "进", gender: "male" },
      { fullName: "刘光世", surname: "刘", givenName: "光世", gender: "any" },
      { fullName: "王禀", surname: "王", givenName: "禀", gender: "any" },
      { fullName: "赵谭", surname: "赵", givenName: "谭", gender: "any" },
      { fullName: "荆忠", surname: "荆", givenName: "忠", gender: "any" },
      { fullName: "洪信", surname: "洪", givenName: "信", gender: "male" },
      { fullName: "陆谦", surname: "陆", givenName: "谦", gender: "any" },
      { fullName: "梁世杰", surname: "梁", givenName: "世杰", gender: "any" },
      { fullName: "李成", surname: "李", givenName: "成", gender: "male" },
      { fullName: "闻达", surname: "闻", givenName: "达", gender: "male" },
      { fullName: "周瑾", surname: "周", givenName: "瑾", gender: "any" },
      { fullName: "时文彬", surname: "时", givenName: "文彬", gender: "any" },
      { fullName: "文彬", surname: "文", givenName: "彬", gender: "any" },
      { fullName: "何涛", surname: "何", givenName: "涛", gender: "any" },
      { fullName: "黄安", surname: "黄", givenName: "安", gender: "any" },
      { fullName: "张文远", surname: "张", givenName: "文远", gender: "female" },
      { fullName: "文远", surname: "文", givenName: "远", gender: "female" },
      { fullName: "陈文昭", surname: "陈", givenName: "文昭", gender: "male" },
      { fullName: "文昭", surname: "文", givenName: "昭", gender: "male" },
      { fullName: "张蒙方", surname: "张", givenName: "蒙方", gender: "male" },
      { fullName: "蒙方", surname: "蒙", givenName: "方", gender: "male" },
      { fullName: "蔡得章", surname: "蔡", givenName: "得章", gender: "male" },
      { fullName: "黄文炳", surname: "黄", givenName: "文炳", gender: "any" },
      { fullName: "文炳", surname: "文", givenName: "炳", gender: "any" },
      { fullName: "高廉", surname: "高", givenName: "廉", gender: "male" },
      { fullName: "程万里", surname: "程", givenName: "万里", gender: "female" },
      { fullName: "万里", surname: "万", givenName: "里", gender: "female" },
      { fullName: "张叔夜", surname: "张", givenName: "叔夜", gender: "male" },
      { fullName: "金翠莲", surname: "金", givenName: "翠莲", gender: "any" },
      { fullName: "郑屠", surname: "郑", givenName: "屠", gender: "female" },
      { fullName: "崔道成", surname: "崔", givenName: "道成", gender: "any" },
      { fullName: "邱小乙", surname: "邱", givenName: "小乙", gender: "any" },
      { fullName: "张三", surname: "张", givenName: "三", gender: "any" },
      { fullName: "李四", surname: "李", givenName: "四", gender: "any" },
      { fullName: "富安", surname: "富", givenName: "安", gender: "any" },
      { fullName: "邓龙", surname: "邓", givenName: "龙", gender: "any" },
      { fullName: "何清", surname: "何", givenName: "清", gender: "male" },
      { fullName: "阎婆惜", surname: "阎", givenName: "婆惜", gender: "female" },
      { fullName: "唐牛儿", surname: "唐", givenName: "牛儿", gender: "female" },
      { fullName: "牛儿", surname: "牛", givenName: "儿", gender: "female" },
      { fullName: "西门庆", surname: "西门", givenName: "庆", gender: "female" },
      { fullName: "蒋忠", surname: "蒋", givenName: "忠", gender: "any" },
      { fullName: "宋玉莲", surname: "宋", givenName: "玉莲", gender: "any" },
      { fullName: "黄文烨", surname: "黄", givenName: "文烨", gender: "male" },
      { fullName: "文烨", surname: "文", givenName: "烨", gender: "male" },
      { fullName: "李鬼", surname: "李", givenName: "鬼", gender: "female" },
      { fullName: "裴如海", surname: "裴", givenName: "如海", gender: "any" },
      { fullName: "祝朝奉", surname: "祝", givenName: "朝奉", gender: "male" },
      { fullName: "祝龙", surname: "祝", givenName: "龙", gender: "male" },
      { fullName: "祝虎", surname: "祝", givenName: "虎", gender: "any" },
      { fullName: "祝彪", surname: "祝", givenName: "彪", gender: "any" },
      { fullName: "栾廷玉", surname: "栾", givenName: "廷玉", gender: "male" },
      { fullName: "毛太公", surname: "毛", givenName: "太公", gender: "any" },
      { fullName: "毛仲义", surname: "毛", givenName: "仲义", gender: "male" },
      { fullName: "仲义", surname: "仲", givenName: "义", gender: "male" },
      { fullName: "白秀英", surname: "白", givenName: "秀英", gender: "male" },
      { fullName: "殷天锡", surname: "殷", givenName: "天锡", gender: "any" },
      { fullName: "王义", surname: "王", givenName: "义", gender: "female" },
      { fullName: "曾弄", surname: "曾", givenName: "弄", gender: "any" },
      { fullName: "曾涂", surname: "曾", givenName: "涂", gender: "any" },
      { fullName: "曾密", surname: "曾", givenName: "密", gender: "any" },
      { fullName: "曾索", surname: "曾", givenName: "索", gender: "any" },
      { fullName: "曾魁", surname: "曾", givenName: "魁", gender: "any" },
      { fullName: "曾升", surname: "曾", givenName: "升", gender: "any" },
      { fullName: "史文恭", surname: "史", givenName: "文恭", gender: "any" },
      { fullName: "文恭", surname: "文", givenName: "恭", gender: "any" },
      { fullName: "苏定", surname: "苏", givenName: "定", gender: "any" },
      { fullName: "李固", surname: "李", givenName: "固", gender: "any" },
      { fullName: "张旺", surname: "张", givenName: "旺", gender: "any" },
      { fullName: "孙五", surname: "孙", givenName: "五", gender: "any" },
      { fullName: "李巧奴", surname: "李", givenName: "巧奴", gender: "any" },
      { fullName: "李瑞兰", surname: "李", givenName: "瑞兰", gender: "any" },
      { fullName: "何玄通", surname: "何", givenName: "玄通", gender: "any" },
      { fullName: "耶律辉", surname: "耶律", givenName: "辉", gender: "any" },
      { fullName: "田虎", surname: "田", givenName: "虎", gender: "any" },
      { fullName: "田定", surname: "田", givenName: "定", gender: "any" },
      { fullName: "田豹", surname: "田", givenName: "豹", gender: "any" },
      { fullName: "田彪", surname: "田", givenName: "彪", gender: "any" },
      { fullName: "田实", surname: "田", givenName: "实", gender: "any" },
      { fullName: "山士奇", surname: "山", givenName: "士奇", gender: "any" },
      { fullName: "唐斌", surname: "唐", givenName: "斌", gender: "any" },
      { fullName: "文仲容", surname: "文", givenName: "仲容", gender: "any" },
      { fullName: "仲容", surname: "仲", givenName: "容", gender: "any" },
      { fullName: "崔埜", surname: "崔", givenName: "埜", gender: "any" },
      { fullName: "乔冽", surname: "乔", givenName: "冽", gender: "any" },
      { fullName: "孙安", surname: "孙", givenName: "安", gender: "any" },
      { fullName: "卞祥", surname: "卞", givenName: "祥", gender: "any" },
      { fullName: "马灵", surname: "马", givenName: "灵", gender: "any" },
      { fullName: "邬梨", surname: "邬", givenName: "梨", gender: "male" },
      { fullName: "叶清", surname: "叶", givenName: "清", gender: "any" },
      { fullName: "寇孚", surname: "寇", givenName: "孚", gender: "any" },
      { fullName: "沈骥", surname: "沈", givenName: "骥", gender: "any" },
      { fullName: "董澄", surname: "董", givenName: "澄", gender: "any" },
      { fullName: "费珍", surname: "费", givenName: "珍", gender: "any" },
      { fullName: "陈凯", surname: "陈", givenName: "凯", gender: "any" },
      { fullName: "竺敬", surname: "竺", givenName: "敬", gender: "any" },
      { fullName: "张礼", surname: "张", givenName: "礼", gender: "any" },
      { fullName: "赵能", surname: "赵", givenName: "能", gender: "any" },
      { fullName: "伍肃", surname: "伍", givenName: "肃", gender: "any" },
      { fullName: "王庆", surname: "王", givenName: "庆", gender: "any" },
      { fullName: "段三娘", surname: "段", givenName: "三娘", gender: "female" },
      { fullName: "李助", surname: "李", givenName: "助", gender: "any" },
      { fullName: "段二", surname: "段", givenName: "二", gender: "any" },
      { fullName: "段五", surname: "段", givenName: "五", gender: "any" },
      { fullName: "龚端", surname: "龚", givenName: "端", gender: "any" },
      { fullName: "龚正", surname: "龚", givenName: "正", gender: "any" },
      { fullName: "范全", surname: "范", givenName: "全", gender: "any" },
      { fullName: "酆泰", surname: "酆", givenName: "泰", gender: "any" },
      { fullName: "马犟", surname: "马", givenName: "犟", gender: "any" },
      { fullName: "袁朗", surname: "袁", givenName: "朗", gender: "any" },
      { fullName: "杜博", surname: "杜", givenName: "博", gender: "any" },
      { fullName: "胡显", surname: "胡", givenName: "显", gender: "male" },
      { fullName: "毕先", surname: "毕", givenName: "先", gender: "any" },
      { fullName: "李雄", surname: "李", givenName: "雄", gender: "any" },
      { fullName: "潘忠", surname: "潘", givenName: "忠", gender: "any" },
      { fullName: "柳元", surname: "柳", givenName: "元", gender: "any" },
      { fullName: "刘以敬", surname: "刘", givenName: "以敬", gender: "any" },
      { fullName: "上官义", surname: "上官", givenName: "义", gender: "any" },
      { fullName: "方腊", surname: "方", givenName: "腊", gender: "any" },
      { fullName: "方貌", surname: "方", givenName: "貌", gender: "any" },
      { fullName: "金节", surname: "金", givenName: "节", gender: "any" },
      { fullName: "方天定", surname: "方", givenName: "天定", gender: "any" },
      { fullName: "娄敏中", surname: "娄", givenName: "敏中", gender: "any" },
      { fullName: "祖士远", surname: "祖", givenName: "士远", gender: "any" },
      { fullName: "邓元觉", surname: "邓", givenName: "元觉", gender: "male" },
      { fullName: "元觉", surname: "元", givenName: "觉", gender: "male" },
      { fullName: "石宝", surname: "石", givenName: "宝", gender: "any" },
      { fullName: "厉天闰", surname: "厉", givenName: "天闰", gender: "any" },
      { fullName: "司行方", surname: "司", givenName: "行方", gender: "any" },
      { fullName: "夏侯成", surname: "夏侯", givenName: "成", gender: "any" },
      { fullName: "侯成", surname: "侯", givenName: "成", gender: "any" },
      { fullName: "郑彪", surname: "郑", givenName: "彪", gender: "male" },
      { fullName: "包道乙", surname: "包", givenName: "道乙", gender: "any" },
      { fullName: "庞万春", surname: "庞", givenName: "万春", gender: "any" },
      { fullName: "万春", surname: "万", givenName: "春", gender: "any" },
      { fullName: "方垕", surname: "方", givenName: "垕", gender: "any" },
      { fullName: "王寅", surname: "王", givenName: "寅", gender: "any" },
      { fullName: "方杰", surname: "方", givenName: "杰", gender: "any" },
      { fullName: "伍应星", surname: "伍", givenName: "应星", gender: "any" },
      { fullName: "应星", surname: "应", givenName: "星", gender: "any" },
      { fullName: "钱振鹏", surname: "钱", givenName: "振鹏", gender: "any" },
      { fullName: "吴升", surname: "吴", givenName: "升", gender: "any" },
      { fullName: "段恺", surname: "段", givenName: "恺", gender: "any" },
      { fullName: "弓温", surname: "弓", givenName: "温", gender: "any" },
      { fullName: "家余庆", surname: "家", givenName: "余庆", gender: "any" },
      { fullName: "余庆", surname: "余", givenName: "庆", gender: "any" },
      { fullName: "严勇", surname: "严", givenName: "勇", gender: "any" },
      { fullName: "谭高", surname: "谭", givenName: "高", gender: "any" },
      { fullName: "刘斌", surname: "刘", givenName: "斌", gender: "male" },
      { fullName: "元兴", surname: "元", givenName: "兴", gender: "any" },
      { fullName: "米泉", surname: "米", givenName: "泉", gender: "any" },
      { fullName: "凤仪", surname: "凤", givenName: "仪", gender: "any" },
      { fullName: "薛斗南", surname: "薛", givenName: "斗南", gender: "any" },
      { fullName: "廉明", surname: "廉", givenName: "明", gender: "any" },
      { fullName: "汤逢士", surname: "汤", givenName: "逢士", gender: "any" },
      { fullName: "茅迪", surname: "茅", givenName: "迪", gender: "any" },
      { fullName: "王仁", surname: "王", givenName: "仁", gender: "any" },
      { fullName: "徐白", surname: "徐", givenName: "白", gender: "any" },
      { fullName: "黄爱", surname: "黄", givenName: "爱", gender: "any" },
      { fullName: "苏泾", surname: "苏", givenName: "泾", gender: "any" },
      { fullName: "冷恭", surname: "冷", givenName: "恭", gender: "any" },
      { fullName: "姚义", surname: "姚", givenName: "义", gender: "any" },
      { fullName: "王绩", surname: "王", givenName: "绩", gender: "any" },
      { fullName: "温克让", surname: "温", givenName: "克让", gender: "any" },
      { fullName: "吴值", surname: "吴", givenName: "值", gender: "any" },
      { fullName: "沈刚", surname: "沈", givenName: "刚", gender: "any" },
      { fullName: "崔彧", surname: "崔", givenName: "彧", gender: "any" },
      { fullName: "晁中", surname: "晁", givenName: "中", gender: "any" },
      { fullName: "张道原", surname: "张", givenName: "道原", gender: "any" },
      { fullName: "吕师囊", surname: "吕", givenName: "师囊", gender: "any" },
      { fullName: "师囊", surname: "师", givenName: "囊", gender: "any" },
      { fullName: "潘文得", surname: "潘", givenName: "文得", gender: "any" },
      { fullName: "文得", surname: "文", givenName: "得", gender: "any" },
      { fullName: "应明", surname: "应", givenName: "明", gender: "any" },
      { fullName: "徐统", surname: "徐", givenName: "统", gender: "any" },
      { fullName: "张近仁", surname: "张", givenName: "近仁", gender: "any" },
      { fullName: "沈泽", surname: "沈", givenName: "泽", gender: "any" },
      { fullName: "赵毅", surname: "赵", givenName: "毅", gender: "any" },
      { fullName: "高可立", surname: "高", givenName: "可立", gender: "any" },
      { fullName: "范畴", surname: "范", givenName: "畴", gender: "any" },
      { fullName: "卓万里", surname: "卓", givenName: "万里", gender: "any" },
      { fullName: "李师师", surname: "李", givenName: "师师", gender: "female" },
      { fullName: "师师", surname: "师", givenName: "师", gender: "any" },
      { fullName: "费保", surname: "费", givenName: "保", gender: "any" },
      { fullName: "倪云", surname: "倪", givenName: "云", gender: "any" },
      { fullName: "狄成", surname: "狄", givenName: "成", gender: "any" },
      { fullName: "任原", surname: "任", givenName: "原", gender: "any" }
    ],
    defaultLengthByGender: { male: 2, female: 3, any: 2 }
  },
  {
    world: "红楼梦",
    names: [
      { fullName: "贾宝玉", surname: "贾", givenName: "宝玉", gender: "male" },
      { fullName: "贾雨村", surname: "贾", givenName: "雨村", gender: "male" },
      { fullName: "林黛玉", surname: "林", givenName: "黛玉", gender: "female" },
      { fullName: "薛宝钗", surname: "薛", givenName: "宝钗", gender: "female" },
      { fullName: "史湘云", surname: "史", givenName: "湘云", gender: "female" },
      { fullName: "妙玉", surname: "妙", givenName: "玉", gender: "female" },
      { fullName: "贾探春", surname: "贾", givenName: "探春", gender: "female" },
      { fullName: "贾惜春", surname: "贾", givenName: "惜春", gender: "female" },
      { fullName: "贾演", surname: "贾", givenName: "演", gender: "any" },
      { fullName: "贾源", surname: "贾", givenName: "源", gender: "any" },
      { fullName: "贾代化", surname: "贾", givenName: "代化", gender: "male" },
      { fullName: "贾代善", surname: "贾", givenName: "代善", gender: "any" },
      { fullName: "贾代儒", surname: "贾", givenName: "代儒", gender: "any" },
      { fullName: "贾代修", surname: "贾", givenName: "代修", gender: "any" },
      { fullName: "贾敷", surname: "贾", givenName: "敷", gender: "male" },
      { fullName: "贾敬", surname: "贾", givenName: "敬", gender: "male" },
      { fullName: "贾赦", surname: "贾", givenName: "赦", gender: "female" },
      { fullName: "贾政", surname: "贾", givenName: "政", gender: "female" },
      { fullName: "贾敏", surname: "贾", givenName: "敏", gender: "any" },
      { fullName: "贾敕", surname: "贾", givenName: "敕", gender: "any" },
      { fullName: "贾效", surname: "贾", givenName: "效", gender: "any" },
      { fullName: "贾敦", surname: "贾", givenName: "敦", gender: "any" },
      { fullName: "贾珍", surname: "贾", givenName: "珍", gender: "male" },
      { fullName: "贾琏", surname: "贾", givenName: "琏", gender: "male" },
      { fullName: "贾琮", surname: "贾", givenName: "琮", gender: "male" },
      { fullName: "贾珠", surname: "贾", givenName: "珠", gender: "any" },
      { fullName: "贾环", surname: "贾", givenName: "环", gender: "any" },
      { fullName: "贾瑞", surname: "贾", givenName: "瑞", gender: "any" },
      { fullName: "贾璜", surname: "贾", givenName: "璜", gender: "any" },
      { fullName: "贾珩", surname: "贾", givenName: "珩", gender: "any" },
      { fullName: "贾珖", surname: "贾", givenName: "珖", gender: "any" },
      { fullName: "贾琛", surname: "贾", givenName: "琛", gender: "any" },
      { fullName: "贾琼", surname: "贾", givenName: "琼", gender: "any" },
      { fullName: "贾璘", surname: "贾", givenName: "璘", gender: "any" },
      { fullName: "贾元春", surname: "贾", givenName: "元春", gender: "female" },
      { fullName: "贾迎春", surname: "贾", givenName: "迎春", gender: "female" },
      { fullName: "贾蓉", surname: "贾", givenName: "蓉", gender: "male" },
      { fullName: "贾兰", surname: "贾", givenName: "兰", gender: "male" },
      { fullName: "贾蔷", surname: "贾", givenName: "蔷", gender: "any" },
      { fullName: "贾菌", surname: "贾", givenName: "菌", gender: "male" },
      { fullName: "贾芸", surname: "贾", givenName: "芸", gender: "any" },
      { fullName: "贾芹", surname: "贾", givenName: "芹", gender: "male" },
      { fullName: "贾萍", surname: "贾", givenName: "萍", gender: "any" },
      { fullName: "贾菖", surname: "贾", givenName: "菖", gender: "any" },
      { fullName: "贾菱", surname: "贾", givenName: "菱", gender: "any" },
      { fullName: "贾蓁", surname: "贾", givenName: "蓁", gender: "any" },
      { fullName: "贾藻", surname: "贾", givenName: "藻", gender: "any" },
      { fullName: "贾蘅", surname: "贾", givenName: "蘅", gender: "any" },
      { fullName: "贾芬", surname: "贾", givenName: "芬", gender: "any" },
      { fullName: "贾芳", surname: "贾", givenName: "芳", gender: "any" },
      { fullName: "贾芝", surname: "贾", givenName: "芝", gender: "any" },
      { fullName: "贾荇", surname: "贾", givenName: "荇", gender: "any" },
      { fullName: "贾芷", surname: "贾", givenName: "芷", gender: "any" },
      { fullName: "贾葛", surname: "贾", givenName: "葛", gender: "any" },
      { fullName: "贾巧姐", surname: "贾", givenName: "巧姐", gender: "female" },
      { fullName: "贾母", surname: "贾", givenName: "母", gender: "female" },
      { fullName: "史鼐", surname: "史", givenName: "鼐", gender: "any" },
      { fullName: "史鼎", surname: "史", givenName: "鼎", gender: "male" },
      { fullName: "王子腾", surname: "王", givenName: "子腾", gender: "male" },
      { fullName: "王子胜", surname: "王", givenName: "子胜", gender: "male" },
      { fullName: "王仁", surname: "王", givenName: "仁", gender: "male" },
      { fullName: "王熙凤", surname: "王", givenName: "熙凤", gender: "female" },
      { fullName: "薛蟠", surname: "薛", givenName: "蟠", gender: "male" },
      { fullName: "薛蝌", surname: "薛", givenName: "蝌", gender: "male" },
      { fullName: "薛宝琴", surname: "薛", givenName: "宝琴", gender: "female" },
      { fullName: "李纨", surname: "李", givenName: "纨", gender: "female" },
      { fullName: "秦可卿", surname: "秦", givenName: "可卿", gender: "female" },
      { fullName: "甄宝玉", surname: "甄", givenName: "宝玉", gender: "any" },
      { fullName: "袭人", surname: "袭", givenName: "人", gender: "female" },
      { fullName: "晴雯", surname: "晴", givenName: "雯", gender: "female" },
      { fullName: "麝月", surname: "麝", givenName: "月", gender: "female" },
      { fullName: "秋纹", surname: "秋", givenName: "纹", gender: "female" },
      { fullName: "司棋", surname: "司", givenName: "棋", gender: "female" },
      { fullName: "紫鹃", surname: "紫", givenName: "鹃", gender: "female" },
      { fullName: "鸳鸯", surname: "鸳", givenName: "鸯", gender: "female" },
      { fullName: "文杏", surname: "文", givenName: "杏", gender: "female" },
      { fullName: "平儿", surname: "平", givenName: "儿", gender: "female" },
      { fullName: "丰儿", surname: "丰", givenName: "儿", gender: "female" },
      { fullName: "金钏", surname: "金", givenName: "钏", gender: "female" },
      { fullName: "焦大", surname: "焦", givenName: "大", gender: "any" },
      { fullName: "李贵", surname: "李", givenName: "贵", gender: "male" },
      { fullName: "双瑞", surname: "双", givenName: "瑞", gender: "any" },
      { fullName: "双寿", surname: "双", givenName: "寿", gender: "any" },
      { fullName: "王荣", surname: "王", givenName: "荣", gender: "any" },
      { fullName: "钱启", surname: "钱", givenName: "启", gender: "any" },
      { fullName: "张若锦", surname: "张", givenName: "若锦", gender: "any" },
      { fullName: "赵亦华", surname: "赵", givenName: "亦华", gender: "any" },
      { fullName: "钱槐", surname: "钱", givenName: "槐", gender: "female" },
      { fullName: "寿儿", surname: "寿", givenName: "儿", gender: "any" },
      { fullName: "王信", surname: "王", givenName: "信", gender: "any" },
      { fullName: "文官", surname: "文", givenName: "官", gender: "female" },
      { fullName: "艾官", surname: "艾", givenName: "官", gender: "female" },
      { fullName: "甄士隐", surname: "甄", givenName: "士隐", gender: "any" },
      { fullName: "霍启", surname: "霍", givenName: "启", gender: "any" },
      { fullName: "封肃", surname: "封", givenName: "肃", gender: "any" },
      { fullName: "冷子兴", surname: "冷", givenName: "子兴", gender: "any" },
      { fullName: "林如海", surname: "林", givenName: "如海", gender: "any" },
      { fullName: "李守中", surname: "李", givenName: "守中", gender: "any" },
      { fullName: "冯渊", surname: "冯", givenName: "渊", gender: "male" },
      { fullName: "王成", surname: "王", givenName: "成", gender: "female" },
      { fullName: "周瑞", surname: "周", givenName: "瑞", gender: "female" },
      { fullName: "余信", surname: "余", givenName: "信", gender: "any" },
      { fullName: "秦钟", surname: "秦", givenName: "钟", gender: "male" },
      { fullName: "赖二", surname: "赖", givenName: "二", gender: "any" },
      { fullName: "詹光", surname: "詹", givenName: "光", gender: "any" },
      { fullName: "戴良", surname: "戴", givenName: "良", gender: "any" },
      { fullName: "钱华", surname: "钱", givenName: "华", gender: "any" },
      { fullName: "吴新登", surname: "吴", givenName: "新登", gender: "any" },
      { fullName: "秦业", surname: "秦", givenName: "业", gender: "any" },
      { fullName: "冯唐", surname: "冯", givenName: "唐", gender: "male" },
      { fullName: "张友士", surname: "张", givenName: "友士", gender: "any" },
      { fullName: "戴权", surname: "戴", givenName: "权", gender: "any" },
      { fullName: "牛清", surname: "牛", givenName: "清", gender: "any" },
      { fullName: "牛继宗", surname: "牛", givenName: "继宗", gender: "any" },
      { fullName: "柳彪", surname: "柳", givenName: "彪", gender: "any" },
      { fullName: "柳芳", surname: "柳", givenName: "芳", gender: "any" },
      { fullName: "陈翼", surname: "陈", givenName: "翼", gender: "any" },
      { fullName: "陈瑞文", surname: "陈", givenName: "瑞文", gender: "male" },
      { fullName: "马魁", surname: "马", givenName: "魁", gender: "any" },
      { fullName: "马尚", surname: "马", givenName: "尚", gender: "male" },
      { fullName: "侯晓明", surname: "侯", givenName: "晓明", gender: "any" },
      { fullName: "侯孝康", surname: "侯", givenName: "孝康", gender: "any" },
      { fullName: "石光珠", surname: "石", givenName: "光珠", gender: "any" },
      { fullName: "蒋子宁", surname: "蒋", givenName: "子宁", gender: "any" },
      { fullName: "谢鲸", surname: "谢", givenName: "鲸", gender: "any" },
      { fullName: "戚建辉", surname: "戚", givenName: "建辉", gender: "any" },
      { fullName: "裘良", surname: "裘", givenName: "良", gender: "any" },
      { fullName: "冯紫英", surname: "冯", givenName: "紫英", gender: "male" },
      { fullName: "陈也俊", surname: "陈", givenName: "也俊", gender: "any" },
      { fullName: "卫若兰", surname: "卫", givenName: "若兰", gender: "any" },
      { fullName: "水溶", surname: "水", givenName: "溶", gender: "any" },
      { fullName: "金哥", surname: "金", givenName: "哥", gender: "female" },
      { fullName: "云光", surname: "云", givenName: "光", gender: "any" },
      { fullName: "夏守忠", surname: "夏", givenName: "守忠", gender: "any" },
      { fullName: "赖大", surname: "赖", givenName: "大", gender: "any" },
      { fullName: "吴天佑", surname: "吴", givenName: "天佑", gender: "female" },
      { fullName: "山子野", surname: "山", givenName: "子野", gender: "any" },
      { fullName: "林之孝", surname: "林", givenName: "之孝", gender: "any" },
      { fullName: "程日兴", surname: "程", givenName: "日兴", gender: "any" },
      { fullName: "花自芳", surname: "花", givenName: "自芳", gender: "male" },
      { fullName: "倪二", surname: "倪", givenName: "二", gender: "any" },
      { fullName: "王短腿", surname: "王", givenName: "短腿", gender: "any" },
      { fullName: "方椿", surname: "方", givenName: "椿", gender: "any" },
      { fullName: "胡斯来", surname: "胡", givenName: "斯来", gender: "any" },
      { fullName: "王济仁", surname: "王", givenName: "济仁", gender: "any" },
      { fullName: "蒋玉菡", surname: "蒋", givenName: "玉菡", gender: "any" },
      { fullName: "云儿", surname: "云", givenName: "儿", gender: "any" },
      { fullName: "傅试", surname: "傅", givenName: "试", gender: "female" },
      { fullName: "王君效", surname: "王", givenName: "君效", gender: "any" },
      { fullName: "金彩", surname: "金", givenName: "彩", gender: "any" },
      { fullName: "金文翔", surname: "金", givenName: "文翔", gender: "any" },
      { fullName: "柳湘莲", surname: "柳", givenName: "湘莲", gender: "any" },
      { fullName: "赖尚荣", surname: "赖", givenName: "尚荣", gender: "male" },
      { fullName: "邢岫烟", surname: "邢", givenName: "岫烟", gender: "female" },
      { fullName: "邢忠", surname: "邢", givenName: "忠", gender: "female" },
      { fullName: "李婶娘", surname: "李", givenName: "婶娘", gender: "female" },
      { fullName: "李纹", surname: "李", givenName: "纹", gender: "female" },
      { fullName: "李绮", surname: "李", givenName: "绮", gender: "female" },
      { fullName: "胡君荣", surname: "胡", givenName: "君荣", gender: "any" },
      { fullName: "乌进孝", surname: "乌", givenName: "进孝", gender: "any" },
      { fullName: "单大良", surname: "单", givenName: "大良", gender: "any" },
      { fullName: "赵国基", surname: "赵", givenName: "国基", gender: "female" },
      { fullName: "柳五儿", surname: "柳", givenName: "五儿", gender: "female" },
      { fullName: "尤二姐", surname: "尤", givenName: "二姐", gender: "female" },
      { fullName: "尤三姐", surname: "尤", givenName: "三姐", gender: "female" },
      { fullName: "张华", surname: "张", givenName: "华", gender: "any" },
      { fullName: "俞禄", surname: "俞", givenName: "禄", gender: "any" },
      { fullName: "秋桐", surname: "秋", givenName: "桐", gender: "female" },
      { fullName: "潘又安", surname: "潘", givenName: "又安", gender: "any" },
      { fullName: "邢德全", surname: "邢", givenName: "德全", gender: "female" },
      { fullName: "文花", surname: "文", givenName: "花", gender: "any" },
      { fullName: "孙绍祖", surname: "孙", givenName: "绍祖", gender: "any" },
      { fullName: "夏金桂", surname: "夏", givenName: "金桂", gender: "female" },
      { fullName: "王一贴", surname: "王", givenName: "一贴", gender: "any" }
    ],
    defaultLengthByGender: { male: 3, female: 3, any: 3 }
  }
];
const COMMON_CUSTOM_SURNAMES = `
赵 钱 孙 李 周 吴 郑 王 冯 陈 褚 卫 蒋 沈 韩 杨
朱 秦 尤 许 何 吕 施 张 孔 曹 严 华 金 魏 陶 姜
戚 谢 邹 喻 柏 水 窦 章 云 苏 潘 葛 奚 范 彭 郎
鲁 韦 昌 马 苗 凤 花 方 俞 任 袁 柳 酆 鲍 史 唐
费 廉 岑 薛 雷 贺 倪 汤 滕 殷 罗 毕 郝 邬 安 常
乐 于 时 傅 皮 卞 齐 康 伍 余 元 卜 顾 孟 平 黄
和 穆 萧 尹 姚 邵 湛 汪 祁 毛 禹 狄 米 贝 明 臧
计 伏 成 戴 谈 宋 茅 庞 熊 纪 舒 屈 项 祝 董 梁
杜 阮 蓝 闵 席 季 麻 强 贾 路 娄 危 江 童 颜 郭
梅 盛 林 刁 钟 徐 邱 骆 高 夏 蔡 田 樊 胡 凌 霍
虞 万 支 柯 管 卢 莫 经 房 裘 缪 干 解 应 宗 丁
宣 贲 邓 郁 单 杭 洪 包 诸 左 石 崔 吉 钮 龚 程
嵇 邢 滑 裴 陆 荣 翁 荀 羊 於 惠 甄 麴 家 封 芮
羿 储 靳 汲 邴 糜 松 井 段 富 巫 乌 焦 巴 弓 牧
隗 山 谷 车 侯 宓 蓬 全 郗 班 仰 秋 仲 伊 宫 宁
仇 栾 暴 甘 钭 厉 戎 祖 武 符 刘 景 詹 束 龙 叶
幸 司 韶 郜 黎 蓟 薄 印 宿 白 怀 蒲 邰 从 鄂 索
咸 籍 赖 卓 蔺 屠 蒙 池 乔 阴 郁 胥 能 苍 双 闻
莘 党 翟 谭 贡 劳 逄 姬 申 扶 堵 冉 宰 郦 雍 郤
璩 桑 桂 濮 牛 寿 通 边 扈 燕 冀 郏 浦 尚 农 温
别 庄 晏 柴 瞿 阎 充 慕 连 茹 习 宦 艾 鱼 容 向
古 易 慎 戈 廖 庾 终 暨 居 衡 步 都 耿 满 弘 匡
国 文 寇 广 禄 阙 东 殴 沃 利 蔚 越 夔 隆 师 巩
厍 聂 晁 勾 敖 融 冷 訾 辛 阚 那 简 饶 空 曾 毋
沙 乜 养 鞠 须 丰 巢 关 蒯 相 查 后 荆 红 游 竺
权 逯 盖 益 桓 公 万俟 司马 上官 欧阳 夏侯 诸葛
闻人 东方 赫连 皇甫 尉迟 公羊 澹台 公冶 宗政 濮阳 淳于
单于 太叔 申屠 公孙 仲孙 轩辕 令狐 钟离 宇文 长孙 慕容
鲜于 闾丘 司徒 司空 亓官 司寇 仉督 子车 颛孙 端木 巫马
公西 漆雕 乐正 壤驷 公良 拓拔 夹谷 宰父 谷梁 段干 百里
东郭 南门 呼延 归海 羊舌 微生 岳 帅 缑 亢 况 后 有琴
梁丘 左丘 东门 西门 商牟 佘佴 伯赏 南宫 墨 哈 谯 笪
年 爱 阳 佟 第五 言 福
`.trim().split(/\s+/);
const COMMON_CUSTOM_GIVEN_NAMES_BY_DECADE = {
  "1959年（含）以前": {
    male: ["建国", "建华", "国华", "和平", "明", "建平", "军", "平", "志明", "德明"],
    female: ["秀英", "桂英", "秀兰", "玉兰", "桂兰", "秀珍", "凤英", "玉珍", "玉英", "兰英"]
  },
  "1960年至1969年": {
    male: ["军", "勇", "伟", "建国", "建华", "建军", "平", "建平", "强", "斌"],
    female: ["秀英", "桂英", "英", "玉兰", "萍", "秀兰", "玉梅", "红", "丽", "敏"]
  },
  "1970年至1979年": {
    male: ["勇", "军", "伟", "强", "刚", "建军", "涛", "斌", "波", "辉"],
    female: ["丽", "艳", "敏", "芳", "静", "霞", "红梅", "燕", "红", "英"]
  },
  "1980年至1989年": {
    male: ["伟", "磊", "勇", "涛", "超", "强", "鹏", "军", "波", "杰"],
    female: ["静", "丽", "娟", "艳", "燕", "敏", "娜", "芳", "丹", "玲"]
  },
  "1990年至1999年": {
    male: ["伟", "超", "涛", "杰", "鹏", "磊", "强", "浩", "鑫", "帅"],
    female: ["静", "婷", "敏", "婷婷", "丹", "雪", "丽", "倩", "艳", "娟"]
  },
  "2000年至2009年": {
    male: ["涛", "浩", "杰", "鑫", "俊杰", "磊", "帅", "宇", "浩然", "鹏"],
    female: ["婷", "欣怡", "婷婷", "静", "悦", "敏", "佳怡", "雪", "颖", "雨欣"]
  },
  "2010年至2019年": {
    male: ["浩宇", "浩然", "宇轩", "子轩", "宇航", "皓轩", "子豪", "浩轩", "俊杰", "子涵"],
    female: ["欣怡", "梓涵", "诗涵", "梓宣", "子涵", "紫涵", "佳怡", "雨涵", "雨欣", "一诺"]
  }
};
const COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER = {
  male: Array.from(new Set(Object.values(COMMON_CUSTOM_GIVEN_NAMES_BY_DECADE).flatMap((group) => group.male))),
  female: Array.from(new Set(Object.values(COMMON_CUSTOM_GIVEN_NAMES_BY_DECADE).flatMap((group) => group.female)))
};
const defaultFaker = faker.fakerZH_CN;
const FAKER_SAMPLE_COUNT = 32;
const defaultPick = (items) => {
  if (items.length === 0) {
    throw new Error("Cannot pick from an empty collection.");
  }
  return items[Math.floor(Math.random() * items.length)];
};
const generateName = (options = {}, dependencies = {}) => {
  const gender = options.gender ?? "any";
  const world = options.world ?? "any";
  const surnameOnly = options.surname_only ?? false;
  const nameOnly = options.name_only ?? false;
  const category = options.category ?? "world";
  const pick = dependencies.pick ?? defaultPick;
  const faker2 = dependencies.faker ?? defaultFaker;
  if (surnameOnly && nameOnly) {
    throw new Error("surname_only and name_only cannot both be true.");
  }
  if (options.length !== void 0 && (!Number.isInteger(options.length) || options.length < 1 || options.length > 20)) {
    throw new Error("length must be an integer between 1 and 20.");
  }
  if (category === "custom") {
    const source = createCustomSource(options, faker2);
    if (surnameOnly) {
      return buildTextToLength(source.surnames, options.length ?? source.defaultSurnameLength, pick);
    }
    if (nameOnly) {
      return buildTextToLength(source.givenNames, options.length ?? source.defaultGivenNameLength, pick);
    }
    const targetLength = options.length ?? pick([2, 3, 4]);
    const minGivenNameLength = getShortestLength(source.givenNames);
    const maxSurnameLength = targetLength > minGivenNameLength ? targetLength - minGivenNameLength : targetLength;
    const surnameCandidates = source.surnames.filter((candidate) => candidate.length <= maxSurnameLength);
    const surname = pick(surnameCandidates.length > 0 ? surnameCandidates : source.surnames);
    if (targetLength <= surname.length) {
      return surname.slice(0, targetLength);
    }
    return surname + buildTextToLength(source.givenNames, targetLength - surname.length, pick);
  }
  return createWorldName(world, gender, options.length, surnameOnly, nameOnly, pick);
};
const createCustomSource = (options, faker2) => {
  const surnames = mergeCandidates(
    sanitizeList(options.customSurnameList),
    COMMON_CUSTOM_SURNAMES,
    createFakerSurnamePool(options.gender ?? "any", faker2)
  );
  const givenNames = mergeCandidates(
    sanitizeList(options.customNameList),
    getDefaultCustomGivenNames(options.gender ?? "any"),
    createFakerGivenNamePool(options.gender ?? "any", faker2)
  );
  return {
    surnames,
    givenNames,
    defaultSurnameLength: Math.max(1, surnames[0].length),
    defaultGivenNameLength: Math.max(1, givenNames[0].length),
    defaultFullNameLength: surnames[0].length + givenNames[0].length
  };
};
const createFakerSurnamePool = (gender, faker2) => {
  return collectUniqueValues(() => faker2.person.lastName(toFakerSex(gender)), FAKER_SAMPLE_COUNT);
};
const createFakerGivenNamePool = (gender, faker2) => {
  if (gender === "any") {
    return collectUniqueValues((index) => faker2.person.firstName(index % 2 === 0 ? "male" : "female"), FAKER_SAMPLE_COUNT);
  }
  return collectUniqueValues(() => faker2.person.firstName(toFakerSex(gender)), FAKER_SAMPLE_COUNT);
};
const collectUniqueValues = (factory, desiredCount) => {
  const values = /* @__PURE__ */ new Set();
  const maxAttempts = desiredCount * 4;
  for (let attempt = 0; attempt < maxAttempts && values.size < desiredCount; attempt += 1) {
    const nextValue = factory(attempt).trim();
    if (nextValue) {
      values.add(nextValue);
    }
  }
  return [...values];
};
const toFakerSex = (gender) => {
  if (gender === "male" || gender === "female") {
    return gender;
  }
  return void 0;
};
const getDefaultCustomGivenNames = (gender) => {
  if (gender === "male") {
    return [...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.male];
  }
  if (gender === "female") {
    return [...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.female];
  }
  return Array.from(/* @__PURE__ */ new Set([...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.male, ...COMMON_CUSTOM_GIVEN_NAMES_BY_GENDER.female]));
};
const createWorldSource = (world, gender, pick) => {
  const candidates = world === "any" ? WORLD_NAME_LIBRARIES : WORLD_NAME_LIBRARIES.filter((library) => library.world === world);
  return pick(candidates);
};
const createWorldName = (world, gender, length, surnameOnly, nameOnly, pick) => {
  const library = createWorldSource(world, gender, pick);
  const candidates = filterWorldNameEntries(library.names, gender, length, surnameOnly, nameOnly);
  if (candidates.length === 0) {
    throw new Error("No matching world names found for the provided filters.");
  }
  const selected = pick(candidates);
  if (surnameOnly) {
    return selected.surname;
  }
  if (nameOnly) {
    return selected.givenName;
  }
  return selected.fullName;
};
const filterWorldNameEntries = (entries, gender, length, surnameOnly, nameOnly) => {
  return entries.filter((entry) => {
    if (gender !== "any" && entry.gender !== gender) {
      return false;
    }
    if (length === void 0) {
      return true;
    }
    if (surnameOnly) {
      return entry.surname.length === length;
    }
    if (nameOnly) {
      return entry.givenName.length === length;
    }
    return entry.fullName.length === length;
  });
};
const sanitizeList = (items) => {
  return (items ?? []).map((item) => item.trim()).filter(Boolean);
};
const mergeCandidates = (...candidateGroups) => {
  const merged = candidateGroups.flatMap((group) => group.map((item) => item.trim()).filter(Boolean));
  return Array.from(new Set(merged));
};
const getShortestLength = (candidates) => {
  return candidates.reduce((shortest, candidate) => Math.min(shortest, candidate.length), Number.POSITIVE_INFINITY);
};
const buildTextToLength = (candidates, targetLength, pick) => {
  if (targetLength <= 0) {
    return "";
  }
  let remainingLength = targetLength;
  let result = "";
  while (remainingLength > 0) {
    const availableCandidates = candidates.filter((candidate) => candidate.length <= remainingLength);
    if (availableCandidates.length > 0) {
      const fragment = pick(availableCandidates);
      result += fragment;
      remainingLength -= fragment.length;
      continue;
    }
    result += pick(candidates).slice(0, remainingLength);
    remainingLength = 0;
  }
  return result;
};
const NULLABLE_PROBABILITY = 0.1;
const generateMasterTablePreviewRow = ({
  fields,
  keyConstraints = []
}) => {
  return generateMasterTableRows({
    fields,
    keyConstraints,
    count: 1,
    startRowNumber: 1
  })[0];
};
const generateMasterTableRows = ({
  fields,
  keyConstraints = [],
  count,
  existingRecords = [],
  startRowNumber = 1
}) => {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("生成数量必须是大于 0 的整数。");
  }
  if (!Number.isInteger(startRowNumber) || startRowNumber < 1) {
    throw new Error("起始行号必须是大于 0 的整数。");
  }
  const orderedFields = [...fields].sort((left, right) => left.order - right.order);
  const uniqueFieldValues = /* @__PURE__ */ new Map();
  const uniqueConstraints = keyConstraints.filter((constraint) => constraint.type === "primary" || constraint.type === "unique");
  const uniqueConstraintSignatures = /* @__PURE__ */ new Map();
  for (const field of orderedFields) {
    if (field.unique) {
      uniqueFieldValues.set(field.id, /* @__PURE__ */ new Set());
    }
  }
  for (const constraint of uniqueConstraints) {
    uniqueConstraintSignatures.set(constraint.id, /* @__PURE__ */ new Set());
  }
  for (const record of existingRecords) {
    registerUniqueValues({
      values: record.values,
      orderedFields,
      uniqueFieldValues,
      uniqueConstraints,
      uniqueConstraintSignatures
    });
  }
  return Array.from({ length: count }, (_, index) => {
    const rowNumber = startRowNumber + index;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const values = {};
      for (const field of orderedFields) {
        values[field.id] = field.nullable && Math.random() < NULLABLE_PROBABILITY ? null : generateValueForField(field, rowNumber);
      }
      if (!isRowUnique({
        values,
        orderedFields,
        uniqueFieldValues,
        uniqueConstraints,
        uniqueConstraintSignatures
      })) {
        continue;
      }
      registerUniqueValues({
        values,
        orderedFields,
        uniqueFieldValues,
        uniqueConstraints,
        uniqueConstraintSignatures
      });
      return {
        rowId: `master-row-${node_crypto.randomUUID()}`,
        rowNumber,
        values
      };
    }
    throw new Error(`字段约束过于严格，无法生成第 ${rowNumber} 条唯一主表数据。请调整唯一约束、枚举值或生成数量。`);
  });
};
const generateValueForField = (field, rowNumber) => {
  if (field.strategy === "name") {
    return generateName(buildNameOptions(field.strategyConfig));
  }
  if (field.strategy === "faker") {
    return generateFieldValue({
      type: "faker",
      subtype: toFakerSubtype(field.strategyConfig.subtype)
    });
  }
  if (field.strategy === "fixed_digit") {
    return generateFieldValue({
      type: "fixed_digit",
      digits: Math.max(1, Math.min(15, toPositiveInteger(field.strategyConfig.digits) ?? 4))
    });
  }
  if (field.strategy === "random_int") {
    return generateFieldValue({
      type: "random_int",
      min: toFiniteNumber$1(field.strategyConfig.min) ?? 0,
      max: toFiniteNumber$1(field.strategyConfig.max) ?? 100
    });
  }
  if (field.strategy === "random_decimal") {
    return generateFieldValue({
      type: "random_decimal",
      min: toFiniteNumber$1(field.strategyConfig.min) ?? 0,
      max: toFiniteNumber$1(field.strategyConfig.max) ?? 100,
      precision: toFiniteNumber$1(field.strategyConfig.precision) ?? 2
    });
  }
  if (field.strategy === "enum_pick") {
    return generateFieldValue({
      type: "enum_pick",
      values: toStringArray$1(field.strategyConfig.values)
    });
  }
  if (field.strategy === "date_range") {
    return generateFieldValue({
      type: "date_range",
      from: toStringValue$1(field.strategyConfig.from) || "2026-01-01",
      to: toStringValue$1(field.strategyConfig.to) || "2026-01-31"
    });
  }
  if (field.strategy === "sequence") {
    const prefix = toStringValue$1(field.strategyConfig.prefix);
    const start = toFiniteNumber$1(field.strategyConfig.start) ?? 1;
    return `${prefix}${Math.trunc(start) + rowNumber - 1}`;
  }
  if (field.strategy === "expression") {
    const template = toStringValue$1(field.strategyConfig.template);
    if (!template) return `表达式结果${rowNumber}`;
    try {
      const fn = new Function("n", `return (${template})`);
      return String(fn(rowNumber));
    } catch {
      return template.replaceAll("{{index}}", String(rowNumber));
    }
  }
  if (field.strategy === "chinese_seq_text") {
    const template = toStringValue$1(field.strategyConfig.template);
    const chineseRow = numToChinese(rowNumber);
    return template ? template.replaceAll("[n]", chineseRow) : chineseRow;
  }
  if (field.strategy === "boolean") {
    const probability = toFiniteNumber$1(field.strategyConfig.probability) ?? 50;
    const clamped = Math.max(0, Math.min(100, probability));
    return BooleanToString(Math.random() * 100 < clamped);
  }
  if (field.strategy === "reference" || field.strategy === "mock" || field.strategy === "random") {
    throw new Error(`字段 ${field.name} 仍使用旧版策略，请先保存后再预览或生成。`);
  }
  return "-";
};
const isRowUnique = ({
  values,
  orderedFields,
  uniqueFieldValues,
  uniqueConstraints,
  uniqueConstraintSignatures
}) => {
  for (const field of orderedFields) {
    const usedValues = uniqueFieldValues.get(field.id);
    if (!usedValues) {
      continue;
    }
    const value = values[field.id];
    if (value === null || value === void 0) {
      continue;
    }
    const signature = toUniqueSignature([value]);
    if (usedValues.has(signature)) {
      return false;
    }
  }
  for (const constraint of uniqueConstraints) {
    const usedSignatures = uniqueConstraintSignatures.get(constraint.id);
    if (!usedSignatures) {
      continue;
    }
    const signature = toUniqueSignature(constraint.fields.map((fieldId) => values[fieldId]));
    if (usedSignatures.has(signature)) {
      return false;
    }
  }
  return true;
};
const registerUniqueValues = ({
  values,
  orderedFields,
  uniqueFieldValues,
  uniqueConstraints,
  uniqueConstraintSignatures
}) => {
  for (const field of orderedFields) {
    const usedValues = uniqueFieldValues.get(field.id);
    if (!usedValues) {
      continue;
    }
    const value = values[field.id];
    if (value === null || value === void 0) {
      continue;
    }
    usedValues.add(toUniqueSignature([value]));
  }
  for (const constraint of uniqueConstraints) {
    const usedSignatures = uniqueConstraintSignatures.get(constraint.id);
    if (!usedSignatures) {
      continue;
    }
    usedSignatures.add(toUniqueSignature(constraint.fields.map((fieldId) => values[fieldId])));
  }
};
const toUniqueSignature = (values) => {
  return JSON.stringify(values.map((value) => value === void 0 ? null : value));
};
const buildNameOptions = (config) => {
  const category = toNameCategory(config.category);
  return {
    category,
    gender: toNameGender(config.gender),
    world: category === "world" ? toNameWorld(config.world) : "any",
    length: toPositiveInteger(config.length),
    surname_only: toBoolean(config.surname_only),
    name_only: toBoolean(config.name_only),
    customSurnameList: toStringArray$1(config.customSurnameList),
    customNameList: toStringArray$1(config.customNameList)
  };
};
const toStringValue$1 = (value) => {
  return typeof value === "string" ? value : "";
};
const toFiniteNumber$1 = (value) => {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};
const toPositiveInteger = (value) => {
  const numericValue = toFiniteNumber$1(value);
  if (numericValue === null || !Number.isInteger(numericValue) || numericValue < 1) {
    return void 0;
  }
  return numericValue;
};
const toBoolean = (value) => {
  return typeof value === "boolean" ? value : void 0;
};
const toStringArray$1 = (value) => {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string").map((item) => item.trim()).filter(Boolean) : [];
};
const toNameCategory = (value) => {
  return value === "world" ? "world" : "custom";
};
const toNameGender = (value) => {
  return value === "male" || value === "female" ? value : "any";
};
const toNameWorld = (value) => {
  return value === "西游记" || value === "三国演义" || value === "水浒传" || value === "红楼梦" ? value : "any";
};
const toFakerSubtype = (value) => {
  return value === "mobile" || value === "id_card" || value === "license_plate" ? value : "address";
};
const CHINESE_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
const CHINESE_UNITS = ["", "十", "百", "千", "万", "十", "百", "千", "亿"];
const numToChinese = (num) => {
  if (num === 0) return "零";
  const digits = String(num).split("").map(Number);
  const len = digits.length;
  let result = "";
  for (let i = 0; i < len; i++) {
    const d = digits[i];
    const pos = len - 1 - i;
    if (d === 0) {
      if (pos === 4 || pos === 8) {
        result += CHINESE_UNITS[pos];
      } else if (i > 0 && digits[i - 1] !== 0 && pos !== 0) {
        result += "零";
      }
    } else {
      result += CHINESE_DIGITS[d] + CHINESE_UNITS[pos];
    }
  }
  if (result.startsWith("一十")) {
    result = result.slice(1);
  }
  return result;
};
const BooleanToString = (value) => value ? "是" : "否";
const validateDetailTableReferences = (references) => {
  const mappedDetailFieldIds = /* @__PURE__ */ new Set();
  for (const reference of references) {
    if (reference.slots.length === 0) {
      throw new Error(`Reference ${reference.masterTableName} must define at least 1 slot.`);
    }
    if (reference.slots.length > 2) {
      throw new Error(`Reference ${reference.masterTableName} can define at most 2 slots.`);
    }
    const slotKeys = /* @__PURE__ */ new Set();
    for (const slot of reference.slots) {
      if (!slot.slotKey.trim()) {
        throw new Error(`Reference ${reference.masterTableName} contains an empty slotKey.`);
      }
      if (slotKeys.has(slot.slotKey)) {
        throw new Error(`Reference ${reference.masterTableName} contains duplicate slotKey ${slot.slotKey}.`);
      }
      slotKeys.add(slot.slotKey);
      if (!slot.slotLabel.trim()) {
        throw new Error(`Reference ${reference.masterTableName} slot ${slot.slotKey} must define a slotLabel.`);
      }
      if (slot.fieldMappings.length === 0) {
        throw new Error(`Reference ${reference.masterTableName} slot ${slot.slotKey} must define at least 1 field mapping.`);
      }
      for (const mapping of slot.fieldMappings) {
        if (mappedDetailFieldIds.has(mapping.detailFieldId)) {
          throw new Error(`Detail field ${mapping.detailFieldId} is mapped more than once across reference slots.`);
        }
        mappedDetailFieldIds.add(mapping.detailFieldId);
      }
    }
  }
};
const createTableDefinitionService = ({ dbPath }) => {
  node_fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const database = openDatabase(dbPath, ["foreign_keys = ON"]);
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
  const getProjectStatement = database.prepare("SELECT id FROM projects WHERE id = ? LIMIT 1");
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
    listMasterTables: (projectId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const rows = listMasterTablesStatement.all(projectId);
      return rows.map(mapMasterTableRow);
    },
    getMasterTable: (projectId, tableId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const row = getMasterTableStatement.get(projectId, tableId);
      if (!row) {
        throw new Error("主表不存在。");
      }
      return mapMasterTableRow(row);
    },
    createMasterTable: ({ projectId, name, description = "" }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const table = buildMasterTable({
        projectId,
        name,
        description
      });
      insertMasterTableStatement.run(toMasterTableRecord(table));
      return table;
    },
    updateMasterTable: ({ projectId, tableId, name, description = "", status, fields, keyConstraints }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const existingRow = getMasterTableStatement.get(projectId, tableId);
      if (!existingRow) {
        throw new Error("主表不存在。");
      }
      const existingTable = mapMasterTableRow(existingRow);
      const updatedTable = {
        ...existingTable,
        name: normalizeName(name),
        description: description.trim(),
        status,
        fields: normalizeFieldRules(fields),
        keyConstraints: normalizeKeyConstraints(keyConstraints),
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      validateKeyConstraints(updatedTable.fields, updatedTable.keyConstraints);
      const result = updateMasterTableStatement.run(toMasterTableUpdateRecord(updatedTable));
      if (result.changes === 0) {
        throw new Error("主表不存在。");
      }
      return updatedTable;
    },
    deriveMasterTable: ({ projectId, sourceId, sheetId }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const sheet = getSourceSheet(getSourceSheetStatement, projectId, sourceId, sheetId);
      const existingRow = getExistingMasterBySheetDefinitionStatement.get(
        projectId,
        sheet.table_definition_id
      );
      if (existingRow) {
        return {
          table: mapMasterTableRow(existingRow),
          isExisting: true
        };
      }
      const table = buildMasterTable({
        projectId,
        name: `${sheet.file_name}-${sheet.name}主表`,
        description: `从 Excel ${sheet.file_name} 的 ${sheet.name} 派生的主表草稿`,
        sourceId,
        sourceSheetId: sheet.id,
        sourceSheetDefinitionId: sheet.table_definition_id,
        headers: parseStringArray(sheet.headers_json)
      });
      runInTransaction(database, () => {
        insertMasterTableStatement.run(toMasterTableRecord(table));
      });
      return {
        table,
        isExisting: false
      };
    },
    previewMasterTableRecord: ({ fields, keyConstraints = [] }) => {
      const normalizedFields = normalizeFieldRules(fields);
      const normalizedConstraints = normalizeKeyConstraints(keyConstraints);
      return generateMasterTablePreviewRow({ fields: normalizedFields, keyConstraints: normalizedConstraints });
    },
    generateMasterTableData: ({ projectId, tableId, mode, count }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const existingRow = getMasterTableStatement.get(projectId, tableId);
      if (!existingRow) {
        throw new Error("主表不存在。");
      }
      const table = mapMasterTableRow(existingRow);
      const existingRecords = mode === "append" ? listMasterTableRecordsStatement.all(projectId, tableId).map(mapMasterTableRecordRow) : [];
      const nextRows = generateMasterTableRows({
        fields: table.fields,
        keyConstraints: table.keyConstraints,
        count,
        existingRecords,
        startRowNumber: mode === "append" ? existingRecords.length + 1 : 1
      });
      const persistedRows = mode === "append" ? [...existingRecords, ...nextRows] : nextRows;
      const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const updatedTable = {
        ...table,
        recordCount: persistedRows.length,
        lastGeneratedAt: generatedAt,
        updatedAt: generatedAt
      };
      runInTransaction(database, () => {
        if (mode === "replace") {
          deleteMasterTableRecordsStatement.run(projectId, tableId);
        }
        for (const row of nextRows) {
          insertMasterTableRecordStatement.run(toMasterTableRecordRow(row, projectId, tableId, generatedAt));
        }
        const updateResult = updateMasterTableGenerationStatement.run(toMasterTableGenerationRecord(updatedTable));
        if (updateResult.changes === 0) {
          throw new Error("主表不存在。");
        }
      });
      return {
        table: updatedTable,
        records: persistedRows
      };
    },
    listMasterTableRecords: (projectId, tableId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const existingRow = getMasterTableStatement.get(projectId, tableId);
      if (!existingRow) {
        throw new Error("主表不存在。");
      }
      const rows = listMasterTableRecordsStatement.all(projectId, tableId);
      return rows.map(mapMasterTableRecordRow);
    },
    deleteMasterTable: (projectId, tableId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const existingRow = getMasterTableStatement.get(projectId, tableId);
      if (!existingRow) {
        throw new Error("主表不存在。");
      }
      runInTransaction(database, () => {
        deleteMasterTableRecordsStatement.run(projectId, tableId);
        deleteMasterTableStatement.run(projectId, tableId);
      });
    },
    deleteDetailTable: (projectId, tableId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const existingRow = getDetailTableStatement.get(projectId, tableId);
      if (!existingRow) {
        throw new Error("明细表不存在。");
      }
      runInTransaction(database, () => {
        deleteDetailTableStatement.run(projectId, tableId);
      });
    },
    listDetailTables: (projectId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const rows = listDetailTablesStatement.all(projectId);
      return rows.map(mapDetailTableRow);
    },
    getDetailTable: (projectId, tableId) => {
      ensureProjectExists(getProjectStatement, projectId);
      const row = getDetailTableStatement.get(projectId, tableId);
      if (!row) {
        throw new Error("明细表不存在。");
      }
      return mapDetailTableRow(row);
    },
    createDetailTable: ({ projectId, name, description = "" }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const table = buildDetailTable({
        projectId,
        name,
        description
      });
      insertDetailTableStatement.run(toDetailTableRecord(table));
      return table;
    },
    updateDetailTable: ({ projectId, tableId, name, description = "", status, fields, references }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const existingRow = getDetailTableStatement.get(projectId, tableId);
      if (!existingRow) {
        throw new Error("明细表不存在。");
      }
      const existingTable = mapDetailTableRow(existingRow);
      const normalizedFields = normalizeFieldRules(fields);
      const normalizedReferences = normalizeDetailTableReferences(references, normalizedFields);
      const updatedTable = {
        ...existingTable,
        name: normalizeName(name),
        description: description.trim(),
        status,
        fields: normalizedFields,
        references: normalizedReferences,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      validateDetailTableForPersistence(updatedTable);
      const result = updateDetailTableStatement.run(toDetailTableUpdateRecord(updatedTable));
      if (result.changes === 0) {
        throw new Error("明细表不存在。");
      }
      return updatedTable;
    },
    deriveDetailTable: ({ projectId, sourceId, sheetId }) => {
      ensureProjectExists(getProjectStatement, projectId);
      const sheet = getSourceSheet(getSourceSheetStatement, projectId, sourceId, sheetId);
      const existingRow = getExistingDetailBySheetDefinitionStatement.get(
        projectId,
        sheet.table_definition_id
      );
      if (existingRow) {
        return {
          table: mapDetailTableRow(existingRow),
          isExisting: true
        };
      }
      const table = buildDetailTable({
        projectId,
        name: `${sheet.file_name}-${sheet.name}明细表`,
        description: `从 Excel ${sheet.file_name} 的 ${sheet.name} 派生的明细表草稿`,
        sourceId,
        sourceSheetId: sheet.id,
        sourceSheetDefinitionId: sheet.table_definition_id,
        headers: parseStringArray(sheet.headers_json)
      });
      runInTransaction(database, () => {
        insertDetailTableStatement.run(toDetailTableRecord(table));
      });
      return {
        table,
        isExisting: false
      };
    },
    close: () => {
      if (isClosed) {
        return;
      }
      database.close();
      isClosed = true;
    }
  };
};
const ensureProjectExists = (statement, projectId) => {
  const projectRow = statement.get(projectId);
  if (!projectRow) {
    throw new Error("项目不存在。");
  }
};
const getSourceSheet = (statement, projectId, sourceId, sheetId) => {
  const row = statement.get(projectId, sourceId, sheetId);
  if (!row) {
    throw new Error("来源 Sheet 不存在。");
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
  headers = []
}) => {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: `master-${node_crypto.randomUUID()}`,
    projectId,
    sourceId,
    sourceSheetId,
    sourceSheetDefinitionId,
    name: normalizeName(name),
    description: description.trim(),
    status: "draft",
    fields: buildFields(headers),
    keyConstraints: [],
    recordCount: 0,
    createdAt: now,
    updatedAt: now
  };
};
const buildDetailTable = ({
  projectId,
  name,
  description,
  sourceId,
  sourceSheetId,
  sourceSheetDefinitionId,
  headers = []
}) => {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return {
    id: `detail-${node_crypto.randomUUID()}`,
    projectId,
    sourceId,
    sourceSheetId,
    sourceSheetDefinitionId,
    name: normalizeName(name),
    description: description.trim(),
    status: "draft",
    fields: buildFields(headers),
    references: [],
    createdAt: now,
    updatedAt: now
  };
};
const buildFields = (headers) => {
  return normalizeFieldRules(
    headers.map((header, index) => ({
      id: `field-${node_crypto.randomUUID()}`,
      name: header,
      type: "string",
      strategy: "faker",
      strategyConfig: { subtype: "address" },
      nullable: true,
      unique: false,
      order: index + 1
    }))
  );
};
const toMasterTableRecord = (table) => {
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
    updated_at: table.updatedAt
  };
};
const toMasterTableRecordRow = (row, projectId, tableId, createdAt) => {
  return {
    id: row.rowId,
    project_id: projectId,
    table_id: tableId,
    row_number: row.rowNumber,
    values_json: JSON.stringify(row.values),
    created_at: createdAt
  };
};
const toDetailTableUpdateRecord = (table) => {
  const normalizedFields = normalizeFieldRules(table.fields);
  return {
    id: table.id,
    project_id: table.projectId,
    name: table.name,
    description: table.description,
    status: table.status,
    fields_json: JSON.stringify(normalizedFields),
    references_json: JSON.stringify(table.references),
    updated_at: table.updatedAt
  };
};
const toDetailTableRecord = (table) => {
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
    updated_at: table.updatedAt
  };
};
const toMasterTableUpdateRecord = (table) => {
  const normalizedFields = normalizeFieldRules(table.fields);
  return {
    id: table.id,
    project_id: table.projectId,
    name: table.name,
    description: table.description,
    status: table.status,
    fields_json: JSON.stringify(normalizedFields),
    key_constraints_json: JSON.stringify(table.keyConstraints),
    updated_at: table.updatedAt
  };
};
const toMasterTableGenerationRecord = (table) => {
  return {
    id: table.id,
    project_id: table.projectId,
    record_count: table.recordCount,
    last_generated_at: table.lastGeneratedAt ?? null,
    updated_at: table.updatedAt
  };
};
const mapMasterTableRow = (row) => {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceId: row.source_id ?? void 0,
    sourceSheetId: row.source_sheet_id ?? void 0,
    sourceSheetDefinitionId: row.source_sheet_definition_id ?? void 0,
    name: row.name,
    description: row.description,
    status: row.status,
    fields: parseFieldRules(row.fields_json),
    keyConstraints: parseKeyConstraints(row.key_constraints_json),
    recordCount: row.record_count,
    lastGeneratedAt: row.last_generated_at ?? void 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};
const mapMasterTableRecordRow = (row) => {
  return {
    rowId: row.id,
    rowNumber: row.row_number,
    values: parseJsonObject(row.values_json)
  };
};
const mapDetailTableRow = (row) => {
  return {
    id: row.id,
    projectId: row.project_id,
    sourceId: row.source_id ?? void 0,
    sourceSheetId: row.source_sheet_id ?? void 0,
    sourceSheetDefinitionId: row.source_sheet_definition_id ?? void 0,
    name: row.name,
    description: row.description,
    status: row.status,
    fields: parseFieldRules(row.fields_json),
    references: parseDetailTableReferences(row.references_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};
const parseFieldRules = (value) => {
  const parsed = parseJsonArray(value);
  return normalizeFieldRules(parsed.flatMap((item, index) => {
    if (!isRecord(item) || typeof item.name !== "string") {
      return [];
    }
    return [
      {
        id: typeof item.id === "string" ? item.id : `field-${index}`,
        name: item.name,
        type: isFieldType(item.type) ? item.type : "string",
        strategy: isFieldStrategy(item.strategy) ? item.strategy : "faker",
        strategyConfig: isRecord(item.strategyConfig) ? item.strategyConfig : {},
        nullable: typeof item.nullable === "boolean" ? item.nullable : true,
        unique: typeof item.unique === "boolean" ? item.unique : false,
        order: typeof item.order === "number" ? item.order : index + 1
      }
    ];
  }));
};
const parseKeyConstraints = (value) => {
  const parsed = parseJsonArray(value);
  return normalizeKeyConstraints(parsed.flatMap((item, index) => {
    if (!isRecord(item) || !Array.isArray(item.fields)) {
      return [];
    }
    return [
      {
        id: typeof item.id === "string" ? item.id : `constraint-${index}`,
        type: isKeyConstraintType(item.type) ? item.type : "index",
        fields: item.fields.filter((field) => typeof field === "string")
      }
    ];
  }));
};
const normalizeFieldRules = (fields) => {
  return [...fields].map((field) => ({
    ...normalizeLegacyFieldRule(field),
    id: field.id.trim() || `field-${node_crypto.randomUUID()}`,
    name: field.name.trim()
  })).filter((field) => field.name).sort((left, right) => left.order - right.order).map((field, index) => ({
    ...field,
    order: index + 1
  }));
};
const normalizeKeyConstraints = (constraints) => {
  return constraints.flatMap((constraint, index) => {
    const fields = Array.from(new Set(constraint.fields.map((field) => field.trim()).filter(Boolean)));
    if (fields.length === 0) {
      return [];
    }
    return [
      {
        id: constraint.id.trim() || `constraint-${index + 1}`,
        type: constraint.type,
        fields
      }
    ];
  });
};
const normalizeDetailTableReferences = (references, fields) => {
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
            masterFieldName
          }
        ];
      });
      return [
        {
          slotKey,
          slotLabel,
          fieldMappings: normalizedMappings
        }
      ];
    });
    return [
      {
        masterTableId,
        masterTableName,
        excludeSelfAssociation: reference.excludeSelfAssociation === true ? true : void 0,
        slots: normalizedSlots
      }
    ];
  });
};
const normalizeLegacyFieldRule = (field) => {
  if (field.strategy === "mock") {
    const provider = toStringValue(field.strategyConfig.provider);
    if (provider === "name") {
      return {
        ...field,
        strategy: "name",
        strategyConfig: { category: "custom", gender: "any", world: "any" }
      };
    }
    if (provider === "phone") {
      return {
        ...field,
        strategy: "faker",
        strategyConfig: { subtype: "mobile" }
      };
    }
    if (provider === "idCard") {
      return {
        ...field,
        strategy: "faker",
        strategyConfig: { subtype: "id_card" }
      };
    }
    return {
      ...field,
      strategy: "faker",
      strategyConfig: { subtype: "address" }
    };
  }
  if (field.strategy === "random") {
    const values = toStringArray(field.strategyConfig.values);
    const decimals = toFiniteNumber(field.strategyConfig.decimals);
    const precision = toFiniteNumber(field.strategyConfig.precision);
    if (values.length > 0) {
      return {
        ...field,
        strategy: "enum_pick",
        strategyConfig: { values }
      };
    }
    if (decimals !== null || precision !== null) {
      return {
        ...field,
        strategy: "random_decimal",
        strategyConfig: {
          min: toFiniteNumber(field.strategyConfig.min) ?? 0,
          max: toFiniteNumber(field.strategyConfig.max) ?? 100,
          precision: precision ?? decimals ?? 2
        }
      };
    }
    return {
      ...field,
      strategy: "random_int",
      strategyConfig: {
        min: toFiniteNumber(field.strategyConfig.min) ?? 0,
        max: toFiniteNumber(field.strategyConfig.max) ?? 100
      }
    };
  }
  if (field.strategy === "faker") {
    const subtype = toStringValue(field.strategyConfig.subtype);
    return {
      ...field,
      strategyConfig: {
        ...field.strategyConfig,
        subtype: isFakerSubtype(subtype) ? subtype : "address"
      }
    };
  }
  return field;
};
const validateKeyConstraints = (fields, constraints) => {
  const fieldIds = new Set(fields.map((field) => field.id));
  const primaryConstraints = constraints.filter((constraint) => constraint.type === "primary");
  const uniqueConstraints = constraints.filter((constraint) => constraint.type === "unique");
  if (primaryConstraints.length > 1) {
    throw new Error("主表最多只能定义一个主键约束。");
  }
  if (uniqueConstraints.length > 1) {
    throw new Error("主表最多只能定义一个唯一键约束。");
  }
  for (const constraint of constraints) {
    for (const fieldId of constraint.fields) {
      if (!fieldIds.has(fieldId)) {
        throw new Error("键约束引用了不存在的字段。");
      }
    }
  }
};
const validateDetailTableForPersistence = (table) => {
  if (table.status !== "ready") {
    return;
  }
  if (table.fields.length === 0) {
    throw new Error("至少保留一个字段后再转为正式表。");
  }
  if (table.references.length === 0) {
    return;
  }
  validateDetailTableReferences(table.references);
};
const parseDetailTableReferences = (value) => {
  const parsed = parseJsonArray(value);
  return parsed.flatMap((item) => {
    if (!isRecord(item) || typeof item.masterTableId !== "string" || typeof item.masterTableName !== "string") {
      return [];
    }
    const slots = Array.isArray(item.slots) ? item.slots.flatMap((slot) => {
      if (!isRecord(slot) || typeof slot.slotKey !== "string" || typeof slot.slotLabel !== "string") {
        return [];
      }
      const fieldMappings = Array.isArray(slot.fieldMappings) ? slot.fieldMappings.flatMap((mapping) => {
        if (!isRecord(mapping) || typeof mapping.detailFieldId !== "string" || typeof mapping.detailFieldName !== "string" || typeof mapping.masterFieldId !== "string" || typeof mapping.masterFieldName !== "string") {
          return [];
        }
        return [
          {
            detailFieldId: mapping.detailFieldId,
            detailFieldName: mapping.detailFieldName,
            masterFieldId: mapping.masterFieldId,
            masterFieldName: mapping.masterFieldName
          }
        ];
      }) : [];
      return [
        {
          slotKey: slot.slotKey,
          slotLabel: slot.slotLabel,
          fieldMappings
        }
      ];
    }) : [];
    return [
      {
        masterTableId: item.masterTableId,
        masterTableName: item.masterTableName,
        excludeSelfAssociation: typeof item.excludeSelfAssociation === "boolean" ? item.excludeSelfAssociation : void 0,
        slots
      }
    ];
  });
};
const parseStringArray = (value) => {
  return parseJsonArray(value).filter((item) => typeof item === "string");
};
const parseJsonArray = (value) => {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
const parseJsonObject = (value) => {
  try {
    const parsed = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};
const normalizeName = (value) => {
  const normalizedValue = value.trim();
  if (!normalizedValue) {
    throw new Error("表名不能为空。");
  }
  return normalizedValue;
};
const isRecord = (value) => {
  return typeof value === "object" && value !== null;
};
const toStringValue = (value) => {
  return typeof value === "string" ? value : "";
};
const toFiniteNumber = (value) => {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};
const toStringArray = (value) => {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
};
const isFakerSubtype = (value) => {
  return value === "address" || value === "mobile" || value === "id_card" || value === "license_plate";
};
const isFieldType = (value) => {
  return value === "string" || value === "number" || value === "date" || value === "boolean";
};
const isFieldStrategy = (value) => {
  return value === "name" || value === "faker" || value === "random_int" || value === "random_decimal" || value === "enum_pick" || value === "date_range" || value === "sequence" || value === "reference" || value === "mock" || value === "random" || value === "expression" || value === "chinese_seq_text" || value === "boolean" || value === "fixed_digit";
};
const isKeyConstraintType = (value) => {
  return value === "primary" || value === "unique" || value === "index";
};
const isDev = !electron.app.isPackaged;
const shouldQuitOnLastWindowClosed = isDev || process.platform !== "darwin";
let projectService = null;
let excelSourceService = null;
let tableDefinitionService = null;
let assemblyPlanService = null;
let assemblyPreviewService = null;
let exportRecordService = null;
let dashboardMetricsService = null;
const createWindow = () => {
  const mainWindow = new electron.BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (isDev) {
    if (!rendererUrl) {
      throw new Error(
        "Missing ELECTRON_RENDERER_URL in development mode. Refusing to fall back to a stale dist build."
      );
    }
    void mainWindow.loadURL(rendererUrl);
    return;
  }
  void mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
};
electron.app.whenReady().then(() => {
  const dbPath = getProjectDatabasePath(electron.app.getPath("userData"));
  projectService = createProjectService({
    dbPath
  });
  excelSourceService = createExcelSourceService({ dbPath });
  tableDefinitionService = createTableDefinitionService({ dbPath });
  assemblyPlanService = createAssemblyPlanService({ dbPath });
  assemblyPreviewService = createAssemblyPreviewService({
    assemblyPlanService,
    tableDefinitionService,
    openFile: async (filePath) => {
      const errorMessage = await electron.shell.openPath(filePath);
      if (errorMessage) {
        throw new Error(errorMessage);
      }
    },
    tempDirectory: electron.app.getPath("temp"),
    previewExportDirectory: path.join(electron.app.getAppPath(), "Preview_Exports")
  });
  exportRecordService = createExportRecordService({ dbPath });
  dashboardMetricsService = createDashboardMetricsService({ dbPath });
  electron.ipcMain.handle("projects:list", () => {
    return projectService?.listProjects() ?? [];
  });
  electron.ipcMain.handle("projects:get", (_event, projectId) => {
    if (!projectService) {
      throw new Error("项目服务尚未初始化。");
    }
    return projectService.getProject(projectId);
  });
  electron.ipcMain.handle("projects:create", (_event, input) => {
    if (!projectService) {
      throw new Error("项目服务尚未初始化。");
    }
    return projectService.createProject(input);
  });
  electron.ipcMain.handle("projects:delete", (_event, projectId) => {
    if (!projectService) {
      throw new Error("项目服务尚未初始化。");
    }
    projectService.deleteProject(projectId);
  });
  electron.ipcMain.handle("projects:update", (_event, projectId, input) => {
    if (!projectService) {
      throw new Error("项目服务尚未初始化。");
    }
    return projectService.updateProject(projectId, input);
  });
  electron.ipcMain.handle("sources:list", (_event, projectId) => {
    if (!excelSourceService) {
      throw new Error("Excel 来源服务尚未初始化。");
    }
    return excelSourceService.listSources(projectId);
  });
  electron.ipcMain.handle("sources:get", (_event, projectId, sourceId) => {
    if (!excelSourceService) {
      throw new Error("Excel 来源服务尚未初始化。");
    }
    return excelSourceService.getSource(projectId, sourceId);
  });
  electron.ipcMain.handle("sources:import", async (_event, input) => {
    if (!excelSourceService) {
      throw new Error("Excel 来源服务尚未初始化。");
    }
    return excelSourceService.importSource(input);
  });
  electron.ipcMain.handle("sources:delete", (_event, projectId, sourceId) => {
    if (!excelSourceService) {
      throw new Error("Excel 来源服务尚未初始化。");
    }
    excelSourceService.deleteSource(projectId, sourceId);
  });
  electron.ipcMain.handle("masters:list", (_event, projectId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.listMasterTables(projectId);
  });
  electron.ipcMain.handle("masters:get", (_event, projectId, tableId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.getMasterTable(projectId, tableId);
  });
  electron.ipcMain.handle("masters:create", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.createMasterTable(input);
  });
  electron.ipcMain.handle("masters:update", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.updateMasterTable(input);
  });
  electron.ipcMain.handle("masters:preview-record", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.previewMasterTableRecord(input);
  });
  electron.ipcMain.handle("masters:generate-data", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.generateMasterTableData(input);
  });
  electron.ipcMain.handle("masters:list-records", (_event, projectId, tableId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.listMasterTableRecords(projectId, tableId);
  });
  electron.ipcMain.handle("masters:delete", (_event, projectId, tableId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.deleteMasterTable(projectId, tableId);
  });
  electron.ipcMain.handle("masters:derive", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.deriveMasterTable(input);
  });
  electron.ipcMain.handle("details:list", (_event, projectId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.listDetailTables(projectId);
  });
  electron.ipcMain.handle("details:get", (_event, projectId, tableId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.getDetailTable(projectId, tableId);
  });
  electron.ipcMain.handle("details:create", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.createDetailTable(input);
  });
  electron.ipcMain.handle("details:update", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.updateDetailTable(input);
  });
  electron.ipcMain.handle("details:delete", (_event, projectId, tableId) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.deleteDetailTable(projectId, tableId);
  });
  electron.ipcMain.handle("details:derive", (_event, input) => {
    if (!tableDefinitionService) {
      throw new Error("表定义服务尚未初始化。");
    }
    return tableDefinitionService.deriveDetailTable(input);
  });
  electron.ipcMain.handle("assembly-plans:list", (_event, projectId) => {
    if (!assemblyPlanService) {
      throw new Error("装配计划服务尚未初始化。");
    }
    return assemblyPlanService.listAssemblyPlans(projectId);
  });
  electron.ipcMain.handle("assembly-plans:get", (_event, projectId, planId) => {
    if (!assemblyPlanService) {
      throw new Error("装配计划服务尚未初始化。");
    }
    return assemblyPlanService.getAssemblyPlan(projectId, planId);
  });
  electron.ipcMain.handle("assembly-plans:create", (_event, input) => {
    if (!assemblyPlanService) {
      throw new Error("装配计划服务尚未初始化。");
    }
    return assemblyPlanService.createAssemblyPlan(input);
  });
  electron.ipcMain.handle("assembly-plans:update", (_event, input) => {
    if (!assemblyPlanService) {
      throw new Error("装配计划服务尚未初始化。");
    }
    return assemblyPlanService.updateAssemblyPlan(input);
  });
  electron.ipcMain.handle("assembly-plans:delete", (_event, projectId, planId) => {
    if (!assemblyPlanService) {
      throw new Error("装配计划服务尚未初始化。");
    }
    assemblyPlanService.deleteAssemblyPlan(projectId, planId);
  });
  electron.ipcMain.handle("assembly-plans:preview-file", async (_event, input) => {
    if (!assemblyPreviewService) {
      throw new Error("装配计划预览服务尚未初始化。");
    }
    return assemblyPreviewService.generatePreview(input);
  });
  electron.ipcMain.handle("assembly-plans:export-file", async (_event, input) => {
    if (!assemblyPreviewService) {
      throw new Error("装配计划导出服务尚未初始化。");
    }
    const result = await assemblyPreviewService.exportFile(input);
    if (result && exportRecordService) {
      const plan = assemblyPlanService?.getAssemblyPlan(input.projectId, input.planId);
      exportRecordService.createRecord({
        planId: input.planId,
        planName: plan?.name ?? input.planId,
        projectId: input.projectId,
        fileName: input.fileName,
        filePath: result.filePath,
        fileSize: 0,
        // fileSize not available in export result
        recordCount: result.recordCount,
        status: "success"
      });
    }
    return result;
  });
  electron.ipcMain.handle("dashboard:get-metrics", () => {
    if (!dashboardMetricsService) {
      throw new Error("仪表盘指标服务尚未初始化。");
    }
    return dashboardMetricsService.getMetrics();
  });
  electron.ipcMain.handle("export-records:list-recent", (_event, limit) => {
    if (!exportRecordService) {
      throw new Error("导出记录服务尚未初始化。");
    }
    return exportRecordService.listRecentRecords(limit ?? 10);
  });
  electron.ipcMain.handle("files:open-path", async (_event, targetPath) => {
    const errorMessage = await electron.shell.openPath(targetPath);
    if (errorMessage) {
      throw new Error(errorMessage);
    }
  });
  electron.ipcMain.handle("files:choose-directory", async (_event, defaultPath) => {
    const result = await electron.dialog.showOpenDialog({
      properties: ["openDirectory", "createDirectory"],
      defaultPath
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });
  electron.ipcMain.handle("files:choose-excel", async () => {
    const result = await electron.dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [
        {
          name: "Excel 文件",
          extensions: ["xlsx"]
        }
      ]
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });
  createWindow();
  electron.app.on("activate", () => {
    if (electron.BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});
electron.app.on("window-all-closed", () => {
  if (shouldQuitOnLastWindowClosed) {
    electron.app.quit();
  }
});
electron.app.on("before-quit", () => {
  assemblyPreviewService = null;
  assemblyPlanService?.close();
  assemblyPlanService = null;
  tableDefinitionService?.close();
  tableDefinitionService = null;
  excelSourceService?.close();
  excelSourceService = null;
  projectService?.close();
  projectService = null;
  exportRecordService?.close();
  exportRecordService = null;
  dashboardMetricsService?.close();
  dashboardMetricsService = null;
});
