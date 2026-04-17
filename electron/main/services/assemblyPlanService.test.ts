import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { AssemblyPlan, DetailTable, MasterTable } from '@/types/models';

import { createAssemblyPlanService } from './assemblyPlanService';
import { createExcelSourceService } from './excelSourceService';
import { createProjectService } from './projectService';
import { createTableDefinitionService } from './tableDefinitionService';

const tempDirectories: string[] = [];
const cleanupCallbacks: Array<() => void> = [];

afterEach(async () => {
  while (cleanupCallbacks.length > 0) {
    cleanupCallbacks.pop()?.();
  }

  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('createAssemblyPlanService', () => {
  it('支持创建装配计划并完整读取', async () => {
    const { assemblyPlanService, masterTable, detailTable } = await createServices();

    const created = assemblyPlanService.createAssemblyPlan(
      buildCreateInput({
        sheets: [
          buildMasterSheet(masterTable),
          buildDetailSheet(detailTable),
        ],
        sharedGroups: [
          {
            id: 'sg-001',
            name: 'person_anchor',
            description: '人员锚定组',
            sheetIds: ['sheet-master-001', 'sheet-detail-001'],
          },
        ],
      }),
    );

    const listed = assemblyPlanService.listAssemblyPlans('proj-001');
    const fetched = assemblyPlanService.getAssemblyPlan('proj-001', created.id);

    expect(listed).toHaveLength(1);
    expect(fetched).toEqual(created);
    expect(fetched.sheets).toHaveLength(2);
    expect(fetched.sharedGroups[0]?.sheetIds).toEqual(['sheet-master-001', 'sheet-detail-001']);
  });

  it('重开数据库后仍能读取已保存装配计划', async () => {
    const { dbPath, assemblyPlanService, masterTable, detailTable } = await createServices();

    const created = assemblyPlanService.createAssemblyPlan(
      buildCreateInput({
        sheets: [buildMasterSheet(masterTable), buildDetailSheet(detailTable)],
      }),
    );
    assemblyPlanService.close();

    const reopened = createAssemblyPlanService({ dbPath });
    cleanupCallbacks.push(() => reopened.close());

    expect(reopened.getAssemblyPlan('proj-001', created.id)).toEqual(created);
  });

  it('在项目不存在时拒绝创建装配计划', async () => {
    const { assemblyPlanService } = await createServices();

    expect(() =>
      assemblyPlanService.createAssemblyPlan({
        projectId: 'missing-project',
        name: '不存在项目的计划',
      }),
    ).toThrow('项目不存在。');
  });

  it('同项目下装配计划名称唯一，但不同项目允许重名', async () => {
    const { projectService, tableDefinitionService, assemblyPlanService, masterTable, detailTable } = await createServices();

    assemblyPlanService.createAssemblyPlan(
      buildCreateInput({
        name: '人员装配',
        sheets: [buildMasterSheet(masterTable), buildDetailSheet(detailTable)],
      }),
    );

    expect(() =>
      assemblyPlanService.createAssemblyPlan(
        buildCreateInput({
          name: '人员装配',
          sheets: [buildMasterSheet(masterTable), buildDetailSheet(detailTable)],
        }),
      ),
    ).toThrow('装配计划名称“人员装配”已存在。');

    const anotherProject = projectService.createProject({ name: '另一个装配项目', description: '' });
    const anotherMasterTable = tableDefinitionService.createMasterTable({ projectId: anotherProject.id, name: '人员主表', description: '' });
    const anotherDetailTable = tableDefinitionService.createDetailTable({ projectId: anotherProject.id, name: '通话明细表', description: '' });

    expect(() =>
      assemblyPlanService.createAssemblyPlan({
        projectId: anotherProject.id,
        name: '人员装配',
        sheets: [buildMasterSheet(anotherMasterTable), buildDetailSheet(anotherDetailTable)],
      }),
    ).not.toThrow();
  });

  it('会校验 sheet 引用的数据表必须存在于当前项目', async () => {
    const { projectService, tableDefinitionService, assemblyPlanService, masterTable, detailTable } = await createServices();
    const anotherProject = projectService.createProject({ name: '跨项目引用测试', description: '' });
    const anotherMasterTable = tableDefinitionService.createMasterTable({ projectId: anotherProject.id, name: '跨项目主表', description: '' });
    const anotherDetailTable = tableDefinitionService.createDetailTable({ projectId: anotherProject.id, name: '跨项目明细表', description: '' });

    expect(() =>
      assemblyPlanService.createAssemblyPlan(
        buildCreateInput({
          sheets: [
            buildMasterSheet({ ...masterTable, id: 'missing-master' }),
            buildDetailSheet(detailTable),
          ],
        }),
      ),
    ).toThrow('装配计划引用了不存在的主表。');

    expect(() =>
      assemblyPlanService.createAssemblyPlan(
        buildCreateInput({
          sheets: [
            buildMasterSheet(anotherMasterTable),
            buildDetailSheet(detailTable),
          ],
        }),
      ),
    ).toThrow('装配计划引用了不存在的主表。');

    expect(() =>
      assemblyPlanService.createAssemblyPlan(
        buildCreateInput({
          sheets: [
            buildMasterSheet(masterTable),
            buildDetailSheet(anotherDetailTable),
          ],
        }),
      ),
    ).toThrow('装配计划引用了不存在的明细表。');
  });

  it('更新时会校验 shared group 引用的 sheet 必须存在，且支持删除', async () => {
    const { assemblyPlanService, masterTable, detailTable } = await createServices();
    const created = assemblyPlanService.createAssemblyPlan(
      buildCreateInput({
        sheets: [buildMasterSheet(masterTable), buildDetailSheet(detailTable)],
      }),
    );

    expect(() =>
      assemblyPlanService.updateAssemblyPlan({
        projectId: 'proj-001',
        planId: created.id,
        name: created.name,
        description: created.description,
        status: created.status,
        sheets: created.sheets,
        sharedGroups: [
          {
            id: 'sg-001',
            name: 'broken',
            description: '非法共享组',
            sheetIds: ['missing-sheet'],
          },
        ],
      }),
    ).toThrow('共享组引用了不存在的 sheet。');

    const updated = assemblyPlanService.updateAssemblyPlan({
      projectId: 'proj-001',
      planId: created.id,
      name: '人员装配已更新',
      description: '更新后的描述',
      status: 'ready',
      sheets: created.sheets,
      sharedGroups: [
        {
          id: 'sg-001',
          name: 'person_anchor',
          description: '人员锚定组',
          sheetIds: ['sheet-master-001'],
        },
      ],
      lastPreviewAt: '2026-04-06T10:00:00.000Z',
    });

    expect(updated.name).toBe('人员装配已更新');
    expect(updated.status).toBe('ready');
    expect(updated.sharedGroups[0]?.sheetIds).toEqual(['sheet-master-001']);

    assemblyPlanService.deleteAssemblyPlan('proj-001', created.id);
    expect(assemblyPlanService.listAssemblyPlans('proj-001')).toHaveLength(0);
    expect(() => assemblyPlanService.getAssemblyPlan('proj-001', created.id)).toThrow('装配计划不存在。');
  });
});

const createServices = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-assembly-plans-'));
  tempDirectories.push(directory);

  const dbPath = path.join(directory, 'data-gen.sqlite');
  const projectService = createProjectService({ dbPath });
  const excelSourceService = createExcelSourceService({ dbPath });
  const tableDefinitionService = createTableDefinitionService({ dbPath });
  const assemblyPlanService = createAssemblyPlanService({ dbPath });
  cleanupCallbacks.push(() => assemblyPlanService.close());
  cleanupCallbacks.push(() => tableDefinitionService.close());
  cleanupCallbacks.push(() => excelSourceService.close());
  cleanupCallbacks.push(() => projectService.close());

  const masterTable = tableDefinitionService.createMasterTable({ projectId: 'proj-001', name: '人员主表', description: '' });
  const detailTable = tableDefinitionService.createDetailTable({ projectId: 'proj-001', name: '通话明细表', description: '' });

  return {
    dbPath,
    projectService,
    tableDefinitionService,
    assemblyPlanService,
    masterTable,
    detailTable,
  };
};

const buildCreateInput = (overrides: Partial<{
  projectId: string;
  name: string;
  description: string;
  status: AssemblyPlan['status'];
  sheets: AssemblyPlan['sheets'];
  sharedGroups: AssemblyPlan['sharedGroups'];
  lastPreviewAt?: string;
  lastExportAt?: string;
}> = {}) => ({
  projectId: 'proj-001',
  name: '人员-通话装配',
  description: '装配计划测试用例',
  status: 'draft' as const,
  sheets: [] as AssemblyPlan['sheets'],
  sharedGroups: [] as AssemblyPlan['sharedGroups'],
  ...overrides,
});

const buildMasterSheet = (masterTable: MasterTable): AssemblyPlan['sheets'][number] => ({
  id: 'sheet-master-001',
  tableId: masterTable.id,
  tableName: masterTable.name,
  tableType: 'master',
  sheetName: '人员信息',
  order: 1,
  expandMode: 'flat',
  generationCount: 1,
});

const buildDetailSheet = (detailTable: DetailTable): AssemblyPlan['sheets'][number] => ({
  id: 'sheet-detail-001',
  tableId: detailTable.id,
  tableName: detailTable.name,
  tableType: 'detail',
  sheetName: '通话记录',
  order: 2,
  expandMode: 'nested',
  generationCount: 20,
  slotSampling: detailTable.references.flatMap((ref) =>
    ref.slots.map((slot) => ({
      slot: slot.slotKey,
      slotLabel: slot.slotLabel,
      sampleCount: 3,
      distribution: 'random',
    }))
  ),
});