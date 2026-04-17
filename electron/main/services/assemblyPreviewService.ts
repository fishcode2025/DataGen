import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import ExcelJS from 'exceljs';

import type { AssemblyPlan, DetailTable, FieldRule, MasterTable, MasterTableRecord } from '@/types/models';

import {
  assembleWorkbookPreview,
  generateAssemblyPreviewFile,
  type AssemblyDataset,
  type WorkbookAssemblyPlan,
  type WorkbookPreview,
} from './workbookAssemblyService';

export interface GenerateAssemblyPlanPreviewInput {
  projectId: string;
  planId: string;
}

export interface GenerateAssemblyPlanPreviewResult {
  filePath: string;
  opened: boolean;
  sheetCount: number;
  recordCount: number;
}

export interface GenerateAssemblyPlanExportInput {
  projectId: string;
  planId: string;
  exportDirectory: string;
  fileName: string;
}

export interface GenerateAssemblyPlanExportResult {
  filePath: string;
  sheetCount: number;
  recordCount: number;
}

export interface AssemblyPreviewService {
  generatePreview: (input: GenerateAssemblyPlanPreviewInput) => Promise<GenerateAssemblyPlanPreviewResult>;
  exportFile: (input: GenerateAssemblyPlanExportInput) => Promise<GenerateAssemblyPlanExportResult>;
}

interface AssemblyPreviewServiceOptions {
  assemblyPlanService: {
    getAssemblyPlan: (projectId: string, planId: string) => AssemblyPlan;
  };
  tableDefinitionService: {
    listMasterTables: (projectId: string) => MasterTable[];
    listDetailTables: (projectId: string) => DetailTable[];
    listMasterTableRecords: (projectId: string, tableId: string) => MasterTableRecord[];
    previewMasterTableRecord: (input: { fields: FieldRule[]; keyConstraints?: MasterTable['keyConstraints'] }) => MasterTableRecord;
  };
  openFile: (filePath: string) => Promise<void>;
  tempDirectory?: string;
}

export const createAssemblyPreviewService = ({
  assemblyPlanService,
  tableDefinitionService,
  openFile,
  tempDirectory,
}: AssemblyPreviewServiceOptions): AssemblyPreviewService => {
  return {
    generatePreview: async ({ projectId, planId }) => {
      const workbookOutput = await buildAssemblyWorkbookOutput({
        projectId,
        planId,
        assemblyPlanService,
        tableDefinitionService,
      });
      const fileResult = await generateAssemblyPreviewFile({
        workbook: workbookOutput.workbook,
        writeTempFile: async (nextWorkbook) => writePreviewWorkbook(nextWorkbook, tempDirectory),
        openFile,
      });

      return {
        ...fileResult,
        sheetCount: workbookOutput.sheetCount,
        recordCount: workbookOutput.recordCount,
      };
    },
    exportFile: async ({ projectId, planId, exportDirectory, fileName }) => {
      const workbookOutput = await buildAssemblyWorkbookOutput({
        projectId,
        planId,
        assemblyPlanService,
        tableDefinitionService,
      });
      const filePath = await writeExportWorkbook(workbookOutput.workbook, exportDirectory, fileName);

      return {
        filePath,
        sheetCount: workbookOutput.sheetCount,
        recordCount: workbookOutput.recordCount,
      };
    },
  };
};

const buildAssemblyWorkbookOutput = async ({
  projectId,
  planId,
  assemblyPlanService,
  tableDefinitionService,
}: {
  projectId: string;
  planId: string;
  assemblyPlanService: AssemblyPreviewServiceOptions['assemblyPlanService'];
  tableDefinitionService: AssemblyPreviewServiceOptions['tableDefinitionService'];
}): Promise<{
  workbook: ExcelJS.Workbook;
  sheetCount: number;
  recordCount: number;
}> => {
  const plan = assemblyPlanService.getAssemblyPlan(projectId, planId);
  const masterTables = tableDefinitionService.listMasterTables(projectId);
  const detailTables = tableDefinitionService.listDetailTables(projectId);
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
          throw new Error('装配计划引用了不存在的主表。');
        }

        const existingRecords = tableDefinitionService.listMasterTableRecords(projectId, masterTableId);
        const requiredCount = requiredMasterRowCounts.get(masterTableId) ?? 1;
        const records = existingRecords.length > 0
          ? existingRecords.map(mapMasterTableRecord)
          : buildPreviewMasterRows(masterTable, requiredCount, tableDefinitionService.previewMasterTableRecord);

        return [masterTableId, records] as const;
      }),
    ),
  );

  const workbookPlan = buildWorkbookAssemblyPlan(plan, orderedSheets, detailTableMap);
  const datasets = buildAssemblyDatasets(orderedSheets, masterTableMap, detailTableMap);
  const preview = assembleWorkbookPreview({
    plan: workbookPlan,
    datasets,
    masterRowsByDataset,
  });

  hydrateDetailOwnFields(preview, orderedSheets, detailTableMap, tableDefinitionService.previewMasterTableRecord);

  return {
    workbook: buildPreviewWorkbook(preview, orderedSheets, masterTableMap, detailTableMap),
    sheetCount: orderedSheets.length,
    recordCount: sumPreviewRecordCount(preview),
  };
};

const buildWorkbookAssemblyPlan = (
  plan: AssemblyPlan,
  orderedSheets: AssemblyPlan['sheets'],
  detailTableMap: Map<string, DetailTable>,
): WorkbookAssemblyPlan => {
  const sharedGroupNamesBySheetId = new Map<string, string[]>();

  for (const group of plan.sharedGroups) {
    for (const sheetId of group.sheetIds) {
      const existingGroups = sharedGroupNamesBySheetId.get(sheetId) ?? [];
      sharedGroupNamesBySheetId.set(sheetId, [...existingGroups, group.name]);
    }
  }

  // 调试日志：打印完整的 plan 数据
  console.log('[DEBUG] buildWorkbookAssemblyPlan - Full plan data:', JSON.stringify(plan, null, 2));

  return {
    id: plan.id,
    projectId: plan.projectId,
    name: plan.name,
    sheetPlans: orderedSheets.map((sheet) => {
      const detailTable = sheet.tableType === 'detail' ? detailTableMap.get(sheet.tableId) : undefined;
      const sharedGroupName = sharedGroupNamesBySheetId.get(sheet.id)?.[0];

      // 调试日志：打印 sheet 级别的共享组信息
      console.log('[DEBUG] buildWorkbookAssemblyPlan sheet:', {
        sheetId: sheet.id,
        sheetName: sheet.sheetName,
        tableType: sheet.tableType,
        sharedGroupName,
        slotSampling: sheet.slotSampling,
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
          sampleCount: sheet.tableType === 'master'
            ? (sheet.generationCount ?? 1)
            : resolveSampleCount(sheet),
          distribution: sheet.slotSampling?.[0]?.distribution ?? 'random',
          sharedGroup: sheet.tableType === 'master' ? sharedGroupName : undefined,
        },
        // slotSampling 现在是数组，每个槽位独立配置
        // 注意：只有 sampleCount=1 的槽位才能应用 sharedGroup
        slotSampling: detailTable && sheet.slotSampling
          ? sheet.slotSampling.map((slotConfig) => {
              const shouldHaveSharedGroup = slotConfig.sampleCount === 1;
              const finalSharedGroup = shouldHaveSharedGroup ? slotConfig.sharedGroup : undefined;
              
              // 调试日志：打印每个槽位的最终配置
              console.log('[DEBUG] Slot sampling config:', {
                slot: slotConfig.slot,
                slotLabel: slotConfig.slotLabel,
                sampleCount: slotConfig.sampleCount,
                originalSharedGroup: slotConfig.sharedGroup,
                shouldHaveSharedGroup,
                finalSharedGroup,
              });
              
              return {
                slot: slotConfig.slot,
                slotLabel: slotConfig.slotLabel,
                sampleCount: slotConfig.sampleCount,
                distribution: slotConfig.distribution,
                // 只有 sampleCount=1 时才允许有 sharedGroup
                sharedGroup: finalSharedGroup,
              };
            })
          : undefined,
      };
    }),
  };
};

const buildAssemblyDatasets = (
  orderedSheets: AssemblyPlan['sheets'],
  masterTableMap: Map<string, MasterTable>,
  detailTableMap: Map<string, DetailTable>,
): AssemblyDataset[] => {
  return orderedSheets.map((sheet) => {
    if (sheet.tableType === 'master') {
      const masterTable = masterTableMap.get(sheet.tableId);
      if (!masterTable) {
        throw new Error('装配计划引用了不存在的主表。');
      }

      return {
        id: masterTable.id,
        name: masterTable.name,
        type: 'master' as const,
        status: masterTable.status,
      };
    }

    const detailTable = detailTableMap.get(sheet.tableId);
    if (!detailTable) {
      throw new Error('装配计划引用了不存在的明细表。');
    }

    return {
      id: detailTable.id,
      name: detailTable.name,
      type: 'detail' as const,
      status: detailTable.status,
      references: detailTable.references,
    };
  });
};

const buildRequiredMasterRowCounts = (
  orderedSheets: AssemblyPlan['sheets'],
  detailTableMap: Map<string, DetailTable>,
  masterTableMap: Map<string, MasterTable>,
): Map<string, number> => {
  const counts = new Map<string, number>();

  for (const sheet of orderedSheets) {
    const targetRowCount = resolveTargetRowCount(sheet);
    // 对于明细表，需要获取所有槽位的最大 sampleCount
    const slotSampleCounts = sheet.slotSampling?.map(s => s.sampleCount) ?? [];
    const maxSampleCount = slotSampleCounts.length > 0 ? Math.max(...slotSampleCounts) : 20;

    if (sheet.tableType === 'master') {
      const masterTable = masterTableMap.get(sheet.tableId);
      if (!masterTable) {
        throw new Error('装配计划引用了不存在的主表。');
      }

      counts.set(sheet.tableId, Math.max(counts.get(sheet.tableId) ?? 0, maxSampleCount, 1));
      continue;
    }

    const detailTable = detailTableMap.get(sheet.tableId);
    if (!detailTable) {
      throw new Error('装配计划引用了不存在的明细表。');
    }

    for (const reference of detailTable.references) {
      const minimumCandidateCount = reference.excludeSelfAssociation ? Math.max(reference.slots.length, 2) : 1;
      // 使用所有槽位的最大 sampleCount
      counts.set(
        reference.masterTableId,
        Math.max(counts.get(reference.masterTableId) ?? 0, maxSampleCount, minimumCandidateCount),
      );
    }
  }

  return counts;
};

const buildPreviewMasterRows = (
  table: MasterTable,
  count: number,
  previewMasterTableRecord: (input: { fields: FieldRule[]; keyConstraints?: MasterTable['keyConstraints'] }) => MasterTableRecord,
): Array<{ rowId: string; values: Record<string, unknown> }> => {
  return Array.from({ length: Math.max(1, count) }, (_item, index) => {
    const row = previewMasterTableRecord({
      fields: table.fields,
      keyConstraints: table.keyConstraints,
    });

    return {
      rowId: row.rowId || `preview-${table.id}-${index + 1}`,
      values: row.values,
    };
  });
};

const hydrateDetailOwnFields = (
  preview: WorkbookPreview,
  orderedSheets: AssemblyPlan['sheets'],
  detailTableMap: Map<string, DetailTable>,
  previewMasterTableRecord: (input: { fields: FieldRule[]; keyConstraints?: MasterTable['keyConstraints'] }) => MasterTableRecord,
): void => {
  for (const sheet of orderedSheets) {
    if (sheet.tableType !== 'detail') {
      continue;
    }

    const detailTable = detailTableMap.get(sheet.tableId);
    const previewSheet = preview.sheets[sheet.sheetName];
    if (!detailTable || !previewSheet) {
      continue;
    }

    const mappedFieldIds = new Set(
      detailTable.references.flatMap((reference) =>
        reference.slots.flatMap((slot) => slot.fieldMappings.map((mapping) => mapping.detailFieldId)),
      ),
    );
    const ownFields = detailTable.fields.filter((field) => !mappedFieldIds.has(field.id));
    if (ownFields.length === 0) {
      continue;
    }

    for (const row of previewSheet.rows) {
      const generatedRecord = previewMasterTableRecord({
        fields: ownFields,
        keyConstraints: [],
      });

      for (const field of ownFields) {
        row[field.id] = formatCellValue(generatedRecord.values[field.id]);
      }
    }
  }
};

const buildPreviewWorkbook = (
  preview: WorkbookPreview,
  orderedSheets: AssemblyPlan['sheets'],
  masterTableMap: Map<string, MasterTable>,
  detailTableMap: Map<string, DetailTable>,
): ExcelJS.Workbook => {
  const workbook = new ExcelJS.Workbook();

  for (const sheet of orderedSheets) {
    const worksheet = workbook.addWorksheet(sheet.sheetName);
    const previewRows = preview.sheets[sheet.sheetName]?.rows ?? [];
    const table = sheet.tableType === 'master' ? masterTableMap.get(sheet.tableId) : detailTableMap.get(sheet.tableId);
    const orderedFields = table?.fields ? [...table.fields].sort((left, right) => left.order - right.order) : [];
    const headerKeys = orderedFields.length > 0 ? orderedFields.map((field) => field.id) : collectRowKeys(previewRows);
    const headerNames = orderedFields.length > 0 ? orderedFields.map((field) => field.name) : headerKeys;

    if (headerNames.length > 0) {
      worksheet.addRow(headerNames);
    }

    for (const row of previewRows) {
      worksheet.addRow(headerKeys.map((key) => row[key] ?? ''));
    }
  }

  return workbook;
};

const writePreviewWorkbook = async (workbook: ExcelJS.Workbook, baseDirectory?: string): Promise<string> => {
  const rootDirectory = baseDirectory ?? tmpdir();
  await mkdir(rootDirectory, { recursive: true });
  const previewDirectory = await mkdtemp(path.join(rootDirectory, 'data-gen-preview-'));
  const filePath = path.join(previewDirectory, `assembly-preview-${Date.now()}.xlsx`);
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};

const writeExportWorkbook = async (
  workbook: ExcelJS.Workbook,
  exportDirectory: string,
  fileName: string,
): Promise<string> => {
  const normalizedDirectory = exportDirectory.trim();
  if (!normalizedDirectory) {
    throw new Error('导出目录不能为空。');
  }

  await mkdir(normalizedDirectory, { recursive: true });
  const normalizedFileName = ensureExcelFileName(fileName);
  const filePath = path.join(normalizedDirectory, normalizedFileName);
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};

const mapExpansionMode = (expandMode: AssemblyPlan['sheets'][number]['expandMode']): 'one_to_one' | 'one_to_many' | 'many_to_one' | 'many_to_many' => {
  if (expandMode === 'flat') {
    return 'one_to_one';
  }

  if (expandMode === 'grouped') {
    return 'many_to_many';
  }

  return 'one_to_many';
};

const resolveTargetRowCount = (sheet: AssemblyPlan['sheets'][number]): number => {
  // generationCount 现在在 sheet 级别
  return sheet.generationCount ?? 20;
};

const resolveSampleCount = (sheet: AssemblyPlan['sheets'][number]): number => {
  // 对于主表，使用第一个槽位的 sampleCount（如果有）
  // 对于明细表，slotSampling 是数组，取第一个槽位的 sampleCount 作为参考
  if (sheet.slotSampling && sheet.slotSampling.length > 0) {
    const firstSlot = sheet.slotSampling[0];
    if (firstSlot && Number.isFinite(firstSlot.sampleCount)) {
      return Math.max(1, Math.trunc(firstSlot.sampleCount));
    }
  }
  return 20;
};

const mapMasterTableRecord = (record: MasterTableRecord): { rowId: string; values: Record<string, unknown> } => ({
  rowId: record.rowId,
  values: record.values,
});

const collectRowKeys = (rows: Array<Record<string, string>>): string[] => {
  const keys = new Set<string>();

  for (const row of rows) {
    for (const key of Object.keys(row)) {
      keys.add(key);
    }
  }

  return Array.from(keys);
};

const sumPreviewRecordCount = (preview: WorkbookPreview): number => {
  return Object.values(preview.sheets).reduce((total, sheet) => total + sheet.rows.length, 0);
};

const formatCellValue = (value: unknown): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return value === undefined || value === null ? '' : String(value);
};

const ensureExcelFileName = (fileName: string): string => {
  const normalizedName = path.basename(fileName.trim() || `assembly-export-${Date.now()}.xlsx`);
  return normalizedName.toLowerCase().endsWith('.xlsx') ? normalizedName : `${normalizedName}.xlsx`;
};
