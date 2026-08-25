import type { DetailTableReference, ReferenceFieldMapping } from '@/types/models';

export interface AssemblyDataset {
  id: string;
  name: string;
  type: 'master' | 'detail';
  status: 'draft' | 'ready';
  references?: DetailTableReference[];
}

export interface SlotSamplingRule {
  slot: string;
  /** 槽位标签，用于 UI 展示和错误提示 */
  slotLabel?: string;
  sampleCount: number;
  distribution: 'uniform' | 'normal' | 'random';
  sharedGroup?: string;
}

export interface SheetSamplingRule {
  sampleCount: number;
  distribution: 'uniform' | 'normal' | 'random';
  sharedGroup?: string;
}

export interface AssemblySheetPlan {
  sheetName: string;
  datasetId: string;
  expansionMode?: 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many';
  targetRowCount: number;
  sampling?: SheetSamplingRule;
  slotSampling?: SlotSamplingRule[];
}

export interface WorkbookAssemblyPlan {
  id: string;
  projectId: string;
  name: string;
  sheetPlans: AssemblySheetPlan[];
}

export interface AssemblyValidationError {
  code:
    | 'DATASET_NOT_FOUND'
    | 'DATASET_NOT_READY'
    | 'DUPLICATE_SHEET_NAME'
    | 'SHARED_GROUP_MASTER_DATASET_MISMATCH'
    | 'SHARED_GROUP_SAMPLE_COUNT_MISMATCH'
    | 'SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE'
    | 'UNKNOWN_SLOT';
  message: string;
  datasetId?: string;
  sheetName?: string;
  sharedGroup?: string;
  slot?: string;
}

export interface AssemblyValidationResult {
  ok: boolean;
  errors: AssemblyValidationError[];
}

export interface MasterRecord {
  rowId: string;
  values: Record<string, unknown>;
}

export interface AssembleWorkbookPreviewInput {
  plan: WorkbookAssemblyPlan;
  datasets: AssemblyDataset[];
  masterRowsByDataset: Record<string, MasterRecord[]>;
  random?: () => number;
  randomSeed?: number;
}

export interface WorkbookPreviewSheet {
  datasetId: string;
  rows: Record<string, string>[];
}

export interface WorkbookPreview {
  sheets: Record<string, WorkbookPreviewSheet>;
}

export interface GenerateAssemblyPreviewFileInput<TWorkbook = unknown> {
  workbook: TWorkbook;
  writeTempFile: (workbook: TWorkbook, options: { kind: 'preview'; exportDirectory?: string }) => Promise<string>;
  openFile: (filePath: string) => Promise<void>;
  exportDirectory?: string;
}

export interface GenerateAssemblyPreviewFileResult {
  filePath: string;
  opened: boolean;
}

export class WorkbookAssemblyError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'WorkbookAssemblyError';
  }
}

export const validateWorkbookAssemblyPlan = ({
  plan,
  datasets,
}: {
  plan: WorkbookAssemblyPlan;
  datasets: AssemblyDataset[];
}): AssemblyValidationResult => {
  const datasetMap = new Map(datasets.map((dataset) => [dataset.id, dataset]));
  const sheetNames = new Set<string>();
  const sharedGroupBindings = new Map<string, { masterTableId: string; sampleCount: number }>();
  const errors: AssemblyValidationError[] = [];

  for (const sheetPlan of plan.sheetPlans) {
    if (sheetNames.has(sheetPlan.sheetName)) {
      errors.push({
        code: 'DUPLICATE_SHEET_NAME',
        message: `Sheet ${sheetPlan.sheetName} is duplicated in the same assembly plan.`,
        sheetName: sheetPlan.sheetName,
      });
    }
    sheetNames.add(sheetPlan.sheetName);

    const dataset = datasetMap.get(sheetPlan.datasetId);
    if (!dataset) {
      errors.push({
        code: 'DATASET_NOT_FOUND',
        message: `Dataset ${sheetPlan.datasetId} does not exist.`,
        datasetId: sheetPlan.datasetId,
        sheetName: sheetPlan.sheetName,
      });
      continue;
    }

    if (dataset.status !== 'ready') {
      errors.push({
        code: 'DATASET_NOT_READY',
        message: `Dataset ${dataset.id} must be ready before joining an assembly plan.`,
        datasetId: dataset.id,
        sheetName: sheetPlan.sheetName,
      });
    }

    if (dataset.type === 'master') {
      if (sheetPlan.sampling?.sharedGroup) {
        registerSharedGroupBinding({
          bindings: sharedGroupBindings,
          errors,
          sharedGroup: sheetPlan.sampling.sharedGroup,
          masterTableId: dataset.id,
          sampleCount: sheetPlan.sampling.sampleCount,
          datasetId: dataset.id,
          sheetName: sheetPlan.sheetName,
        });
      }

      continue;
    }

    if (!sheetPlan.slotSampling?.length) {
      continue;
    }

    const slotMasterTableIds = buildSlotMasterTableIdMap(dataset.references ?? []);

    for (const slotSampling of sheetPlan.slotSampling) {
      const masterTableId = slotMasterTableIds.get(slotSampling.slot);
      if (!masterTableId) {
        errors.push({
          code: 'UNKNOWN_SLOT',
          message: `Slot ${slotSampling.slot} is not defined on dataset ${dataset.id}.`,
          datasetId: dataset.id,
          sheetName: sheetPlan.sheetName,
          slot: slotSampling.slot,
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
        slotLabel: slotSampling.slotLabel,
      });
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
};

export const assembleWorkbookPreview = ({
  plan,
  datasets,
  masterRowsByDataset,
  random,
  randomSeed,
}: AssembleWorkbookPreviewInput): WorkbookPreview => {
  const validationResult = validateWorkbookAssemblyPlan({ plan, datasets });
  if (!validationResult.ok) {
    throw new WorkbookAssemblyError('INVALID_ASSEMBLY_PLAN', validationResult.errors[0]?.message ?? 'Assembly plan is invalid.');
  }

  const datasetMap = new Map(datasets.map((dataset) => [dataset.id, dataset]));
  const randomSource = random ?? createSeededRandom(randomSeed ?? 1);
  const sharedPools = new Map<string, MasterRecord[]>();
  const sheets: Record<string, WorkbookPreviewSheet> = {};

  for (const sheetPlan of plan.sheetPlans) {
    const dataset = datasetMap.get(sheetPlan.datasetId);
    if (!dataset) {
      continue;
    }

    if (dataset.type === 'master') {
      const records = masterRowsByDataset[dataset.id] ?? [];
      const samplePool = resolveSamplePool({
        poolKey: sheetPlan.sampling?.sharedGroup ? `${sheetPlan.sampling.sharedGroup}:${dataset.id}` : `${sheetPlan.sheetName}:${dataset.id}:master`,
        records,
        sampleCount: sheetPlan.sampling?.sampleCount ?? Math.max(sheetPlan.targetRowCount, 1),
        sharedPools,
        random: randomSource,
        useFullRecords: sheetPlan.sampling?.distribution === 'random' && !sheetPlan.sampling?.sharedGroup,
      });
      const rows = Array.from({ length: Math.max(sheetPlan.targetRowCount, 0) }, () => stringifyRecordValues(pickRecord(samplePool, randomSource, sheetPlan.sampling?.distribution ?? 'uniform').values));
      sheets[sheetPlan.sheetName] = {
        datasetId: dataset.id,
        rows,
      };
      continue;
    }

    const localPools = new Map<string, MasterRecord[]>();
    const rows: Record<string, string>[] = [];
    for (let index = 0; index < Math.max(sheetPlan.targetRowCount, 0); index += 1) {
      rows.push(
        buildDetailPreviewRow({
          dataset,
          sheetPlan,
          masterRowsByDataset,
          sharedPools,
          localPools,
          random: randomSource,
        }),
      );
    }

    sheets[sheetPlan.sheetName] = {
      datasetId: dataset.id,
      rows,
    };
  }

  return { sheets };
};

export const generateAssemblyPreviewFile = async <TWorkbook>(
  input: GenerateAssemblyPreviewFileInput<TWorkbook>,
): Promise<GenerateAssemblyPreviewFileResult> => {
  const filePath = await input.writeTempFile(input.workbook, {
    kind: 'preview',
    exportDirectory: input.exportDirectory,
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
  random,
}: {
  dataset: AssemblyDataset;
  sheetPlan: AssemblySheetPlan;
  masterRowsByDataset: Record<string, MasterRecord[]>;
  sharedPools: Map<string, MasterRecord[]>;
  localPools: Map<string, MasterRecord[]>;
  random: () => number;
}): Record<string, string> => {
  const detailValues: Record<string, string> = {};
  const slotSamplingMap = new Map((sheetPlan.slotSampling ?? []).map((slotSampling) => [slotSampling.slot, slotSampling]));

  for (const reference of dataset.references ?? []) {
    const records = masterRowsByDataset[reference.masterTableId] ?? [];
    const usedRowIds = new Set<string>();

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
        random,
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
  random,
}: {
  reference: DetailTableReference;
  slotKey: string;
  slotSampling: SlotSamplingRule | undefined;
  records: MasterRecord[];
  usedRowIds: Set<string>;
  sharedPools: Map<string, MasterRecord[]>;
  localPools: Map<string, MasterRecord[]>;
  random: () => number;
}): MasterRecord => {
  const samplePool = resolveSamplePool({
    poolKey: slotSampling?.sharedGroup
      ? `${slotSampling.sharedGroup}:${reference.masterTableId}`
      : `${reference.masterTableId}:${slotKey}`,
    records,
    sampleCount: slotSampling?.sampleCount ?? records.length,
    sharedPools,
    localPools,
    random,
    useFullRecords: slotSampling?.distribution === 'random' && !slotSampling?.sharedGroup,
  });

  const candidates = (reference.excludeSelfAssociation ?? false)
    ? samplePool.filter((record) => !usedRowIds.has(record.rowId))
    : samplePool;

  if (candidates.length === 0) {
    throw new WorkbookAssemblyError(
      'NO_VALID_ASSOCIATION_CANDIDATE',
      `Reference ${reference.masterTableName} slot ${slotKey} could not find a candidate record.`,
    );
  }

  return pickRecord(candidates, random, slotSampling?.distribution ?? 'uniform');
};

type Distribution = 'uniform' | 'normal' | 'random';

const pickRecord = (
  records: MasterRecord[],
  random: () => number,
  distribution: Distribution = 'uniform',
): MasterRecord => {
  const ratio = random();
  if (!Number.isFinite(ratio) || ratio < 0 || ratio >= 1) {
    throw new Error('random dependency must return a finite number in the range [0, 1).');
  }

  if (records.length === 0) {
    throw new Error('pickRecord requires at least one record.');
  }

  let index: number;

  if (distribution === 'normal') {
    // Box-Muller: map uniform ratio + a second uniform to standard normal z
    const u2 = random();
    const z = Math.sqrt(-2 * Math.log(ratio || Number.EPSILON))
      * Math.cos(2 * Math.PI * u2);
    // z ~ N(0,1), map [-3.5, 3.5] to [0, 1], clamp, then scale to index
    const clamped = Math.max(0, Math.min(1, z / 3.5 + 0.5));
    index = Math.floor(clamped * records.length);
    if (index >= records.length) {
      index = records.length - 1;
    }
  } else {
    index = Math.floor(ratio * records.length);
  }

  return records[index] as MasterRecord;
};

const resolveSamplePool = ({
  poolKey,
  records,
  sampleCount,
  sharedPools,
  localPools,
  random,
  useFullRecords,
}: {
  poolKey: string;
  records: MasterRecord[];
  sampleCount: number;
  sharedPools: Map<string, MasterRecord[]>;
  localPools?: Map<string, MasterRecord[]>;
  random: () => number;
  useFullRecords?: boolean;
}): MasterRecord[] => {
  const targetPools = localPools ? [localPools, sharedPools] : [sharedPools];

  for (const poolMap of targetPools) {
    const existingPool = poolMap.get(poolKey);
    if (existingPool) {
      return existingPool;
    }
  }

  if (records.length === 0) {
    throw new WorkbookAssemblyError('NO_VALID_ASSOCIATION_CANDIDATE', `Sample pool ${poolKey} has no candidate records.`);
  }

  if (useFullRecords) {
    const pool = [...records];
    (localPools ?? sharedPools).set(poolKey, pool);
    return pool;
  }

  const normalizedCount = Math.max(1, Math.trunc(sampleCount));
  const pool = buildSamplePool(records, normalizedCount, random);
  (localPools ?? sharedPools).set(poolKey, pool);
  return pool;
};

const buildSamplePool = (records: MasterRecord[], sampleCount: number, random: () => number): MasterRecord[] => {
  if (sampleCount >= records.length) {
    return [...records];
  }

  const remaining = [...records];
  const pool: MasterRecord[] = [];

  while (pool.length < sampleCount && remaining.length > 0) {
    const nextIndex = Math.floor(random() * remaining.length);
    pool.push(remaining.splice(nextIndex, 1)[0] as MasterRecord);
  }

  return pool;
};

const getMappedFieldValue = (
  masterTableName: string,
  slotKey: string,
  mapping: ReferenceFieldMapping,
  record: MasterRecord,
): string => {
  const value = record.values[mapping.masterFieldId];
  if (value === undefined) {
    throw new WorkbookAssemblyError(
      'MASTER_FIELD_MISSING',
      `Reference ${masterTableName} slot ${slotKey} is missing master field ${mapping.masterFieldId} on row ${record.rowId}.`,
    );
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value);
};

const stringifyRecordValues = (values: Record<string, unknown>): Record<string, string> => {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : String(value)]),
  );
};

const buildSlotMasterTableIdMap = (references: DetailTableReference[]): Map<string, string> => {
  const slotMasterTableIds = new Map<string, string>();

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
  slotLabel,
}: {
  bindings: Map<string, { masterTableId: string; sampleCount: number }>;
  errors: AssemblyValidationError[];
  sharedGroup: string;
  masterTableId: string;
  sampleCount: number;
  datasetId: string;
  sheetName: string;
  slot?: string;
  slotLabel?: string;
}): void => {
  if (sampleCount !== 1) {
    errors.push({
      code: 'SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE',
      message: `只有取样数量为 1 的槽位才能加入共享组，槽位 ${slotLabel ?? slot ?? 'undefined'} 的取样数量为 ${sampleCount}。`,
      datasetId,
      sheetName,
      sharedGroup,
      slot,
    });
    return;
  }

  const existingBinding = bindings.get(sharedGroup);

  if (existingBinding && existingBinding.masterTableId !== masterTableId) {
    errors.push({
      code: 'SHARED_GROUP_MASTER_DATASET_MISMATCH',
      message: `共享组 ${sharedGroup} 必须绑定到同一个主表。`,
      datasetId,
      sheetName,
      sharedGroup,
      slot,
    });
    return;
  }

  if (existingBinding && existingBinding.sampleCount !== sampleCount) {
    errors.push({
      code: 'SHARED_GROUP_SAMPLE_COUNT_MISMATCH',
      message: `共享组 ${sharedGroup} 在所有关联的 sheet 和槽位中必须使用相同的 sampleCount。`,
      datasetId,
      sheetName,
      sharedGroup,
      slot,
    });
    return;
  }

  bindings.set(sharedGroup, { masterTableId, sampleCount });
};

const createSeededRandom = (seed: number): (() => number) => {
  let state = normalizeSeed(seed);

  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

const normalizeSeed = (seed: number): number => {
  if (!Number.isFinite(seed)) {
    return 1;
  }

  return (Math.abs(Math.trunc(seed)) || 1) >>> 0;
};