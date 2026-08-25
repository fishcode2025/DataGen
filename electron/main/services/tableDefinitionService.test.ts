import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';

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

describe('createTableDefinitionService', () => {
  it('首次派生主表时创建 draft 草稿并按表头初始化字段', async () => {
    const { sourceService, tableDefinitionService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号', '身份证号'],
          ['张三', '13800000001', '110101199001011234'],
        ],
      },
    ]);

    const imported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const sheet = imported.source.sheets[0];
    const result = tableDefinitionService.deriveMasterTable({
      projectId: 'proj-001',
      sourceId: imported.source.id,
      sheetId: sheet.id,
    });

    expect(result.isExisting).toBe(false);
    expect(result.table.status).toBe('draft');
    expect(result.table.name).toBe('fixture.xlsx-人员基础主表');
    expect(result.table.description).toBe('从 Excel fixture.xlsx 的 人员基础 派生的主表草稿');
    expect(result.table.sourceId).toBe(imported.source.id);
    expect(result.table.sourceSheetId).toBe(sheet.id);
    expect(result.table.sourceSheetDefinitionId).toBe(sheet.tableDefinitionId);
    expect(result.table.fields.map((field) => field.name)).toEqual(['姓名', '手机号', '身份证号']);
    expect(result.table.fields.map((field) => field.strategy)).toEqual(['faker', 'faker', 'faker']);
    expect(result.table.fields.map((field) => field.strategyConfig)).toEqual([
      { subtype: 'address' },
      { subtype: 'address' },
      { subtype: 'address' },
    ]);
    expect(tableDefinitionService.listMasterTables('proj-001')).toHaveLength(1);
  });

  it('同项目下相同 sheet md5 再次派生主表时直接复用已有表', async () => {
    const { sourceService, tableDefinitionService } = await createServices();
    const firstFilePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号'],
          ['张三', '13800000001'],
        ],
      },
    ]);
    const secondFilePath = await createWorkbook([
      {
        name: '客户名单',
        rows: [
          ['姓名', '手机号'],
          ['李四', '13800000002'],
        ],
      },
    ]);

    const firstImported = await sourceService.importSource({ projectId: 'proj-001', filePath: firstFilePath });
    const firstResult = tableDefinitionService.deriveMasterTable({
      projectId: 'proj-001',
      sourceId: firstImported.source.id,
      sheetId: firstImported.source.sheets[0].id,
    });

    const secondImported = await sourceService.importSource({ projectId: 'proj-001', filePath: secondFilePath });
    const secondResult = tableDefinitionService.deriveMasterTable({
      projectId: 'proj-001',
      sourceId: secondImported.source.id,
      sheetId: secondImported.source.sheets[0].id,
    });

    expect(secondResult.isExisting).toBe(true);
    expect(secondResult.table.id).toBe(firstResult.table.id);
    expect(tableDefinitionService.listMasterTables('proj-001')).toHaveLength(1);
  });

  it('同项目下相同 sheet md5 再次派生明细表时直接复用已有表', async () => {
    const { sourceService, tableDefinitionService } = await createServices();
    const firstFilePath = await createWorkbook([
      {
        name: '通话记录',
        rows: [
          ['通话ID', '主叫号码', '被叫号码'],
          ['CALL001', '13800000001', '13800000002'],
        ],
      },
    ]);
    const secondFilePath = await createWorkbook([
      {
        name: '呼叫清单',
        rows: [
          ['通话ID', '主叫号码', '被叫号码'],
          ['CALL002', '13800000003', '13800000004'],
        ],
      },
    ]);

    const firstImported = await sourceService.importSource({ projectId: 'proj-001', filePath: firstFilePath });
    const firstResult = tableDefinitionService.deriveDetailTable({
      projectId: 'proj-001',
      sourceId: firstImported.source.id,
      sheetId: firstImported.source.sheets[0].id,
    });

    const secondImported = await sourceService.importSource({ projectId: 'proj-001', filePath: secondFilePath });
    const secondResult = tableDefinitionService.deriveDetailTable({
      projectId: 'proj-001',
      sourceId: secondImported.source.id,
      sheetId: secondImported.source.sheets[0].id,
    });

    expect(firstResult.isExisting).toBe(false);
    expect(firstResult.table.name).toBe('fixture.xlsx-通话记录明细表');
    expect(firstResult.table.description).toBe('从 Excel fixture.xlsx 的 通话记录 派生的明细表草稿');
    expect(secondResult.isExisting).toBe(true);
    expect(secondResult.table.id).toBe(firstResult.table.id);
    expect(tableDefinitionService.listDetailTables('proj-001')).toHaveLength(1);
  });

  it('支持更新主表名称描述字段规则与键约束', async () => {
    const { sourceService, tableDefinitionService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号'],
          ['张三', '13800000001'],
        ],
      },
    ]);

    const imported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const derived = tableDefinitionService.deriveMasterTable({
      projectId: 'proj-001',
      sourceId: imported.source.id,
      sheetId: imported.source.sheets[0].id,
    });

    const [nameField, mobileField] = derived.table.fields;
    const updated = tableDefinitionService.updateMasterTable({
      projectId: 'proj-001',
      tableId: derived.table.id,
      name: '人员档案主表',
      description: '允许手工维护的主表',
      status: 'draft',
      fields: [
        {
          ...mobileField,
          order: 1,
          unique: true,
          strategy: 'faker',
          strategyConfig: { subtype: 'mobile' },
        },
        {
          ...nameField,
          order: 2,
          strategy: 'name',
          strategyConfig: { category: 'custom', gender: 'male' },
        },
        {
          id: 'field-created-at',
          name: '注册日期',
          type: 'string',
          strategy: 'date_range',
          strategyConfig: { from: '2026-01-01', to: '2026-01-31' },
          nullable: false,
          unique: false,
          order: 3,
        },
      ],
      keyConstraints: [
        { id: 'pk-1', type: 'primary', fields: [mobileField.id] },
        { id: 'uq-1', type: 'unique', fields: [nameField.id, 'field-created-at'] },
      ],
    });

    const persisted = tableDefinitionService.getMasterTable('proj-001', derived.table.id);

    expect(updated.name).toBe('人员档案主表');
    expect(updated.description).toBe('允许手工维护的主表');
    expect(updated.fields.map((field) => field.name)).toEqual(['手机号', '姓名', '注册日期']);
    expect(updated.fields[0]?.strategy).toBe('faker');
    expect(updated.fields[1]?.strategy).toBe('name');
    expect(updated.keyConstraints).toEqual([
      { id: 'pk-1', type: 'primary', fields: [mobileField.id] },
      { id: 'uq-1', type: 'unique', fields: [nameField.id, 'field-created-at'] },
    ]);
    expect(persisted).toEqual(updated);
  });

  it('更新主表时会将旧版 mock 和 random 策略归一化后持久化', async () => {
    const { sourceService, tableDefinitionService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号', '账户类型', '交易金额'],
          ['张三', '13800000001', '储蓄', 12.5],
        ],
      },
    ]);

    const imported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const derived = tableDefinitionService.deriveMasterTable({
      projectId: 'proj-001',
      sourceId: imported.source.id,
      sheetId: imported.source.sheets[0].id,
    });

    const updated = tableDefinitionService.updateMasterTable({
      projectId: 'proj-001',
      tableId: derived.table.id,
      name: derived.table.name,
      description: derived.table.description,
      status: 'draft',
      fields: [
        {
          ...derived.table.fields[0]!,
          name: '姓名',
          order: 1,
          strategy: 'mock',
          strategyConfig: { provider: 'name' },
        },
        {
          ...derived.table.fields[1]!,
          name: '手机号',
          order: 2,
          strategy: 'mock',
          strategyConfig: { provider: 'phone' },
        },
        {
          ...derived.table.fields[2]!,
          name: '账户类型',
          type: 'string',
          order: 3,
          strategy: 'random',
          strategyConfig: { values: ['储蓄', '信用卡'] },
        },
        {
          ...derived.table.fields[3]!,
          name: '交易金额',
          type: 'number',
          order: 4,
          strategy: 'random',
          strategyConfig: { min: 1, max: 1000, decimals: 2 },
        },
      ],
      keyConstraints: [],
    });

    const persisted = tableDefinitionService.getMasterTable('proj-001', derived.table.id);

    expect(updated.fields.map((field) => ({ name: field.name, strategy: field.strategy, strategyConfig: field.strategyConfig }))).toEqual([
      { name: '姓名', strategy: 'name', strategyConfig: { category: 'custom', gender: 'any', world: 'any' } },
      { name: '手机号', strategy: 'faker', strategyConfig: { subtype: 'mobile' } },
      { name: '账户类型', strategy: 'enum_pick', strategyConfig: { values: ['储蓄', '信用卡'] } },
      { name: '交易金额', strategy: 'random_decimal', strategyConfig: { min: 1, max: 1000, precision: 2 } },
    ]);
    expect(persisted).toEqual(updated);
  });

  it('支持更新明细表名称描述字段规则与引用配置', async () => {
    const { sourceService, tableDefinitionService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '通话记录',
        rows: [
          ['主叫号码', '被叫号码', '通话时长'],
          ['13800000001', '13800000002', 120],
        ],
      },
    ]);

    const imported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const derivedDetail = tableDefinitionService.deriveDetailTable({
      projectId: 'proj-001',
      sourceId: imported.source.id,
      sheetId: imported.source.sheets[0].id,
    });
    const masterTable = tableDefinitionService.createMasterTable({
      projectId: 'proj-001',
      name: '人员主表',
      description: '人员基础档案',
    });

    const [callerField, calleeField, durationField] = derivedDetail.table.fields;
    const updated = tableDefinitionService.updateDetailTable({
      projectId: 'proj-001',
      tableId: derivedDetail.table.id,
      name: '通话明细表',
      description: '记录双方号码和通话时长',
      status: 'ready',
      fields: [
        {
          ...callerField,
          order: 1,
          strategy: 'reference',
          strategyConfig: {},
        },
        {
          ...calleeField,
          order: 2,
          strategy: 'reference',
          strategyConfig: {},
        },
        {
          ...durationField,
          order: 3,
          type: 'number',
          strategy: 'random_int',
          strategyConfig: { min: 30, max: 600 },
        },
      ],
      references: [
        {
          masterTableId: masterTable.id,
          masterTableName: masterTable.name,
          excludeSelfAssociation: true,
          slots: [
            {
              slotKey: 'caller',
              slotLabel: '主叫',
              fieldMappings: [
                {
                  detailFieldId: callerField.id,
                  detailFieldName: '不会被保留',
                  masterFieldId: 'master-mobile',
                  masterFieldName: '手机号',
                },
              ],
            },
            {
              slotKey: 'callee',
              slotLabel: '被叫',
              fieldMappings: [
                {
                  detailFieldId: calleeField.id,
                  detailFieldName: '也会被归一化',
                  masterFieldId: 'master-mobile',
                  masterFieldName: '手机号',
                },
              ],
            },
          ],
        },
      ],
    });

    const persisted = tableDefinitionService.getDetailTable('proj-001', derivedDetail.table.id);

    expect(updated.name).toBe('通话明细表');
    expect(updated.description).toBe('记录双方号码和通话时长');
    expect(updated.status).toBe('ready');
    expect(updated.fields.map((field) => field.name)).toEqual(['主叫号码', '被叫号码', '通话时长']);
    expect(updated.references).toEqual([
      {
        masterTableId: masterTable.id,
        masterTableName: '人员主表',
        excludeSelfAssociation: true,
        slots: [
          {
            slotKey: 'caller',
            slotLabel: '主叫',
            fieldMappings: [
              {
                detailFieldId: callerField.id,
                detailFieldName: '主叫号码',
                masterFieldId: 'master-mobile',
                masterFieldName: '手机号',
              },
            ],
          },
          {
            slotKey: 'callee',
            slotLabel: '被叫',
            fieldMappings: [
              {
                detailFieldId: calleeField.id,
                detailFieldName: '被叫号码',
                masterFieldId: 'master-mobile',
                masterFieldName: '手机号',
              },
            ],
          },
        ],
      },
    ]);
    expect(persisted).toEqual(updated);
  });

  it('sheet md5 复用范围仅限当前项目', async () => {
    const { projectService, sourceService, tableDefinitionService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号'],
          ['张三', '13800000001'],
        ],
      },
    ]);

    const anotherProject = projectService.createProject({ name: '另一个项目', description: '' });

    const firstImported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const secondImported = await sourceService.importSource({ projectId: anotherProject.id, filePath });

    const firstResult = tableDefinitionService.deriveMasterTable({
      projectId: 'proj-001',
      sourceId: firstImported.source.id,
      sheetId: firstImported.source.sheets[0].id,
    });
    const secondResult = tableDefinitionService.deriveMasterTable({
      projectId: anotherProject.id,
      sourceId: secondImported.source.id,
      sheetId: secondImported.source.sheets[0].id,
    });

    expect(firstResult.isExisting).toBe(false);
    expect(secondResult.isExisting).toBe(false);
    expect(secondResult.table.id).not.toBe(firstResult.table.id);
  });

  it('支持按字段真实策略预览主表单条记录', async () => {
    const { tableDefinitionService } = await createServices();

    const previewRecord = tableDefinitionService.previewMasterTableRecord({
      fields: [
        {
          id: 'field-name',
          name: '姓名',
          type: 'string',
          strategy: 'name',
          strategyConfig: { category: 'world', world: '三国演义', gender: 'male' },
          nullable: false,
          unique: false,
          order: 1,
        },
        {
          id: 'field-mobile',
          name: '手机号',
          type: 'string',
          strategy: 'faker',
          strategyConfig: { subtype: 'mobile' },
          nullable: false,
          unique: true,
          order: 2,
        },
      ],
      keyConstraints: [],
    });

    expect(String(previewRecord.values['field-name'])).not.toBe('赵建国');
    expect(String(previewRecord.values['field-mobile'])).toMatch(/^1[3-9]\d{9}$/);
  });

  it('支持生成并查询主表数据，且追加模式会保留已有记录', async () => {
    const { tableDefinitionService } = await createServices();

    const table = tableDefinitionService.createMasterTable({
      projectId: 'proj-001',
      name: '人员主表',
      description: '用于测试生成数据',
    });
    const updatedTable = tableDefinitionService.updateMasterTable({
      projectId: 'proj-001',
      tableId: table.id,
      name: table.name,
      description: table.description,
      status: 'ready',
      fields: [
        {
          id: 'field-seq',
          name: '人员编号',
          type: 'string',
          strategy: 'sequence',
          strategyConfig: { prefix: 'P', start: 1 },
          nullable: false,
          unique: true,
          order: 1,
        },
        {
          id: 'field-name',
          name: '姓名',
          type: 'string',
          strategy: 'name',
          strategyConfig: { category: 'world', world: '三国演义', gender: 'male' },
          nullable: false,
          unique: false,
          order: 2,
        },
      ],
      keyConstraints: [{ id: 'pk-people', type: 'primary', fields: ['field-seq'] }],
    });

    const replaceResult = tableDefinitionService.generateMasterTableData({
      projectId: 'proj-001',
      tableId: updatedTable.id,
      mode: 'replace',
      count: 2,
    });

    expect(replaceResult.table.recordCount).toBe(2);
    expect(replaceResult.records).toHaveLength(2);
    expect(replaceResult.records.map((record) => record.values['field-seq'])).toEqual(['P1', 'P2']);

    const appendResult = tableDefinitionService.generateMasterTableData({
      projectId: 'proj-001',
      tableId: updatedTable.id,
      mode: 'append',
      count: 2,
    });

    expect(appendResult.table.recordCount).toBe(4);
    expect(appendResult.records).toHaveLength(4);
    expect(appendResult.records.map((record) => record.values['field-seq'])).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(tableDefinitionService.listMasterTableRecords('proj-001', updatedTable.id)).toHaveLength(4);
  });
});

const createServices = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-tables-'));
  tempDirectories.push(directory);

  const dbPath = path.join(directory, 'data-gen.sqlite');
  const projectService = createProjectService({ dbPath });
  const sourceService = createExcelSourceService({ dbPath });
  const tableDefinitionService = createTableDefinitionService({ dbPath });
  cleanupCallbacks.push(() => tableDefinitionService.close());
  cleanupCallbacks.push(() => sourceService.close());
  cleanupCallbacks.push(() => projectService.close());

  return {
    projectService,
    sourceService,
    tableDefinitionService,
  };
};

const createWorkbook = async (
  sheets: Array<{
    name: string;
    rows: Array<Array<string | number>>;
  }>,
): Promise<string> => {
  const workbook = new ExcelJS.Workbook();

  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);

    for (const row of sheet.rows) {
      worksheet.addRow(row);
    }
  }

  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-table-fixture-'));
  tempDirectories.push(directory);

  const filePath = path.join(directory, 'fixture.xlsx');
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};
