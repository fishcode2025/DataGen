import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AssemblyPlan, DetailTable, FieldRule, MasterTable, MasterTableRecord } from '@/types/models';

import { createAssemblyPreviewService } from './assemblyPreviewService';

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('createAssemblyPreviewService', () => {
  it('可以基于装配计划生成真实预览文件并返回统计信息', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-assembly-preview-'));
    tempDirectories.push(directory);

    const masterTable = createMasterTable();
    const detailTable = createDetailTable();
    const plan = createAssemblyPlan();
    let previewRowNumber = 0;
    const openFile = vi.fn().mockResolvedValue(undefined);

    const service = createAssemblyPreviewService({
      assemblyPlanService: {
        getAssemblyPlan: vi.fn().mockReturnValue(plan),
      },
      tableDefinitionService: {
        listMasterTables: vi.fn().mockReturnValue([masterTable]),
        listDetailTables: vi.fn().mockReturnValue([detailTable]),
        listMasterTableRecords: vi.fn().mockReturnValue([
          {
            rowId: 'person-001',
            rowNumber: 1,
            values: {
              person_id: 'person-001',
              person_name: '张三',
            },
          },
        ] satisfies MasterTableRecord[]),
        previewMasterTableRecord: vi.fn().mockImplementation(({ fields }: { fields: FieldRule[] }) => {
          previewRowNumber += 1;

          return {
            rowId: `preview-row-${previewRowNumber}`,
            rowNumber: previewRowNumber,
            values: Object.fromEntries(fields.map((field) => [field.id, `${field.name}-${previewRowNumber}`])),
          } satisfies MasterTableRecord;
        }),
      },
      openFile,
      tempDirectory: directory,
    });

    const result = await service.generatePreview({
      projectId: 'proj-001',
      planId: 'plan-001',
    });

    // 1 条主表记录 + 20 条明细表记录（默认值，因为 generationCount 未设置）= 21 条
    expect(result.sheetCount).toBe(2);
    expect(result.recordCount).toBe(21);
    expect(result.opened).toBe(true);
    expect(openFile).toHaveBeenCalledWith(result.filePath);
    await expect(access(result.filePath)).resolves.toBeUndefined();
  });

  it('可以导出正式文件到指定目录', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-assembly-export-'));
    tempDirectories.push(directory);

    const service = createAssemblyPreviewService({
      assemblyPlanService: {
        getAssemblyPlan: vi.fn().mockReturnValue(createAssemblyPlan()),
      },
      tableDefinitionService: {
        listMasterTables: vi.fn().mockReturnValue([createMasterTable()]),
        listDetailTables: vi.fn().mockReturnValue([createDetailTable()]),
        listMasterTableRecords: vi.fn().mockReturnValue([
          {
            rowId: 'person-001',
            rowNumber: 1,
            values: {
              person_id: 'person-001',
              person_name: '张三',
            },
          },
        ] satisfies MasterTableRecord[]),
        previewMasterTableRecord: vi.fn().mockImplementation(({ fields }: { fields: FieldRule[] }) => ({
          rowId: 'preview-row-export',
          rowNumber: 1,
          values: Object.fromEntries(fields.map((field) => [field.id, `${field.name}-导出`])),
        } satisfies MasterTableRecord)),
      },
      openFile: vi.fn().mockResolvedValue(undefined),
      tempDirectory: directory,
    });

    const result = await service.exportFile({
      projectId: 'proj-001',
      planId: 'plan-001',
      exportDirectory: directory,
      fileName: 'result.xlsx',
    });

    // 1 条主表记录 + 20 条明细表记录（默认值）= 21 条
    expect(result.sheetCount).toBe(2);
    expect(result.recordCount).toBe(21);
    expect(result.filePath).toBe(path.join(directory, 'result.xlsx'));
    await expect(access(result.filePath)).resolves.toBeUndefined();
  });
});

const createAssemblyPlan = (): AssemblyPlan => ({
  id: 'plan-001',
  projectId: 'proj-001',
  name: '人员通话预览',
  description: '预览测试',
  status: 'ready',
  sheets: [
    {
      id: 'sheet-master-001',
      tableId: 'master-person',
      tableName: '人员主表',
      tableType: 'master',
      sheetName: '人员主表',
      order: 1,
      expandMode: 'flat',
      generationCount: 1,
    },
    {
      id: 'sheet-detail-001',
      tableId: 'detail-call',
      tableName: '通话明细',
      tableType: 'detail',
      sheetName: '通话明细',
      order: 2,
      expandMode: 'nested',
      generationCount: 20,
      slotSampling: [
        {
          slot: 'caller',
          slotLabel: '主叫',
          sampleCount: 2,
          distribution: 'random',
        },
      ],
    },
  ],
  sharedGroups: [
    {
      id: 'group-001',
      name: 'person_anchor',
      description: '共享人员锚点',
      sheetIds: ['sheet-detail-001'],
    },
  ],
  createdAt: '2026-04-06T12:00:00.000Z',
  updatedAt: '2026-04-06T12:00:00.000Z',
});

const createMasterTable = (): MasterTable => ({
  id: 'master-person',
  projectId: 'proj-001',
  name: '人员主表',
  description: '人员主表',
  status: 'ready',
  fields: [
    createField('person_id', '人员ID', 1),
    createField('person_name', '姓名', 2),
  ],
  keyConstraints: [],
  recordCount: 1,
  createdAt: '2026-04-06T12:00:00.000Z',
  updatedAt: '2026-04-06T12:00:00.000Z',
});

const createDetailTable = (): DetailTable => ({
  id: 'detail-call',
  projectId: 'proj-001',
  name: '通话明细',
  description: '通话明细',
  status: 'ready',
  fields: [
    createField('caller_person_id', '主叫人员ID', 1),
    createField('caller_name', '主叫姓名', 2),
  ],
  references: [
    {
      masterTableId: 'master-person',
      masterTableName: '人员主表',
      slots: [
        {
          slotKey: 'caller',
          slotLabel: '主叫',
          fieldMappings: [
            {
              detailFieldId: 'caller_person_id',
              detailFieldName: '主叫人员ID',
              masterFieldId: 'person_id',
              masterFieldName: '人员ID',
            },
            {
              detailFieldId: 'caller_name',
              detailFieldName: '主叫姓名',
              masterFieldId: 'person_name',
              masterFieldName: '姓名',
            },
          ],
        },
      ],
    },
  ],
  createdAt: '2026-04-06T12:00:00.000Z',
  updatedAt: '2026-04-06T12:00:00.000Z',
});

const createField = (id: string, name: string, order: number): FieldRule => ({
  id,
  name,
  type: 'string',
  strategy: 'mock',
  strategyConfig: {},
  nullable: false,
  unique: false,
  order,
});
