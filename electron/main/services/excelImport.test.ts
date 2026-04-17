import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';

import { inspectExcelSource } from './excelImport';

// 记录测试过程中创建的临时目录，避免污染工作区。
const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('inspectExcelSource', () => {
  // 验证导入服务可以识别有效 sheet，并正确提取基础结构信息。
  it('可以导入 Excel 并识别有效 sheet 的行列数与表头', async () => {
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号', '城市'],
          ['张三', '13800000001', '上海'],
          ['李四', '13800000002', '杭州'],
        ],
      },
      {
        name: '交易流水',
        rows: [
          ['订单号', '金额'],
          ['A001', 120],
          ['A002', 560],
          ['A003', 880],
        ],
      },
      {
        name: '空白Sheet',
        rows: [],
      },
    ]);

    const result = await inspectExcelSource({ filePath });

    expect(result.sheets).toHaveLength(2);
    expect(result.sheets).toEqual([
      expect.objectContaining({
        name: '人员基础',
        rowCount: 3,
        columnCount: 3,
        headers: ['姓名', '手机号', '城市'],
      }),
      expect.objectContaining({
        name: '交易流水',
        rowCount: 4,
        columnCount: 2,
        headers: ['订单号', '金额'],
      }),
    ]);
  });

  // 验证来源 ID 只由有效 sheet 的表头集合决定，而不受 sheet 名称与数据内容影响。
  it('会基于所有有效 sheet 的表头生成稳定的来源 ID，并识别项目内重复来源', async () => {
    const firstFilePath = await createWorkbook([
      {
        name: 'Sheet-A',
        rows: [
          ['姓名', '手机号', '城市'],
          ['张三', '13800000001', '上海'],
        ],
      },
      {
        name: 'Sheet-B',
        rows: [
          ['订单号', '金额'],
          ['A001', 120],
        ],
      },
    ]);

    const baseline = await inspectExcelSource({ filePath: firstFilePath });

    const duplicatedStructureFilePath = await createWorkbook([
      {
        name: 'Sheet-B-Renamed',
        rows: [
          ['订单号', '金额'],
          ['B998', 999],
        ],
      },
      {
        name: 'Sheet-A-Renamed',
        rows: [
          ['姓名', '手机号', '城市'],
          ['王五', '13800009999', '北京'],
        ],
      },
    ]);

    const duplicated = await inspectExcelSource({
      filePath: duplicatedStructureFilePath,
      existingSourceIds: [baseline.sourceId],
    });

    expect(duplicated.sourceId).toBe(baseline.sourceId);
    expect(duplicated.isDuplicateSource).toBe(true);
  });

  // 验证表定义 ID 只由单个 sheet 的表头决定，并能命中项目内已有定义。
  it('会基于单个 sheet 表头生成稳定的表定义 ID，并识别项目内重复表定义', async () => {
    const baselineFilePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号', '城市'],
          ['张三', '13800000001', '上海'],
        ],
      },
    ]);

    const baseline = await inspectExcelSource({ filePath: baselineFilePath });
    const duplicatedDefinitionId = baseline.sheets[0].tableDefinitionId;

    const secondFilePath = await createWorkbook([
      {
        name: '联系人',
        rows: [
          ['姓名', '手机号', '城市'],
          ['李四', '13800000002', '深圳'],
        ],
      },
      {
        name: '设备清单',
        rows: [
          ['设备编号', '设备类型'],
          ['D-001', '手机'],
        ],
      },
    ]);

    const result = await inspectExcelSource({
      filePath: secondFilePath,
      existingTableDefinitionIds: [duplicatedDefinitionId],
    });

    expect(result.sheets[0].tableDefinitionId).toBe(duplicatedDefinitionId);
    expect(result.sheets[0].isDuplicateTableDefinition).toBe(true);
    expect(result.sheets[1].isDuplicateTableDefinition).toBe(false);
  });

  // 验证同一次导入里的重复表头也会被标记为重复，避免只检查历史数据。
  it('会把同一次导入中后出现的重复表头识别为重复表定义', async () => {
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号', '城市'],
          ['张三', '13800000001', '上海'],
        ],
      },
      {
        name: '人员副本',
        rows: [
          ['姓名', '手机号', '城市'],
          ['李四', '13800000002', '深圳'],
        ],
      },
    ]);

    const result = await inspectExcelSource({ filePath });

    expect(result.sheets[0].isDuplicateTableDefinition).toBe(false);
    expect(result.sheets[1].tableDefinitionId).toBe(result.sheets[0].tableDefinitionId);
    expect(result.sheets[1].isDuplicateTableDefinition).toBe(true);
  });
});

// 使用运行时工作簿构造最小单测输入，隔离文件系统夹具变化带来的影响。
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

  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-'));
  tempDirectories.push(directory);

  const filePath = path.join(directory, 'fixture.xlsx');
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};