import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { inspectExcelSource } from './excelImport';

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const testDataDirectory = path.resolve(currentDirectory, '../../../test-data');

const getFixturePath = (fileName: string) => path.join(testDataDirectory, fileName);

describe('inspectExcelSource 集成测试', () => {
  // 验证真实 Excel 夹具可以被完整解析，并返回预期的 sheet 元数据。
  it('可以读取主表测试.xlsx 并识别两个有效 sheet', async () => {
    const result = await inspectExcelSource({ filePath: getFixturePath('主表测试.xlsx') });

    expect(result.sheets).toHaveLength(2);
    expect(result.sheets[0]).toEqual(
      expect.objectContaining({
        name: 'Sheet1',
        rowCount: 1,
        columnCount: 7,
        headers: ['姓名', '年龄', '身份证', '手机', '地址', '出生年月日', '车牌'],
      }),
    );
    expect(result.sheets[1]).toEqual(
      expect.objectContaining({
        name: 'Sheet2',
        rowCount: 1,
        columnCount: 4,
        headers: ['姓名', '出入机场', '时间', '港口'],
      }),
    );
  });

  // 验证真实文件在 sheet 改名、数据变化后，只要表头集合不变，来源 ID 仍保持稳定。
  it('可以基于真实文件识别重复来源', async () => {
    const baseline = await inspectExcelSource({ filePath: getFixturePath('主表测试.xlsx') });
    const duplicated = await inspectExcelSource({
      filePath: getFixturePath('来源去重测试.xlsx'),
      existingSourceIds: [baseline.sourceId],
    });

    expect(duplicated.sourceId).toBe(baseline.sourceId);
    expect(duplicated.isDuplicateSource).toBe(true);
  });

  // 验证真实文件中的单个 sheet 可以命中已有表定义，同时保留未重复的新定义。
  it('可以基于真实文件识别重复表定义', async () => {
    const baseline = await inspectExcelSource({ filePath: getFixturePath('主表测试.xlsx') });
    const result = await inspectExcelSource({
      filePath: getFixturePath('表定义去重测试.xlsx'),
      existingTableDefinitionIds: [baseline.sheets[0].tableDefinitionId],
    });

    expect(result.sheets).toHaveLength(2);
    expect(result.sheets[0].tableDefinitionId).toBe(baseline.sheets[0].tableDefinitionId);
    expect(result.sheets[0].isDuplicateTableDefinition).toBe(true);
    expect(result.sheets[1].isDuplicateTableDefinition).toBe(false);
  });

  // 验证同一批次导入时，后出现的重复表头也会被识别为重复表定义。
  it('可以识别同一次导入中的重复表定义', async () => {
    const result = await inspectExcelSource({ filePath: getFixturePath('批次内重复表定义测试.xlsx') });

    expect(result.sheets).toHaveLength(3);
    expect(result.sheets[0].isDuplicateTableDefinition).toBe(false);
    expect(result.sheets[1].tableDefinitionId).toBe(result.sheets[0].tableDefinitionId);
    expect(result.sheets[1].isDuplicateTableDefinition).toBe(true);
    expect(result.sheets[2].isDuplicateTableDefinition).toBe(false);
  });

  // 验证空白 sheet 和仅包含空白内容的行不会被当成有效结构参与导入。
  it('会忽略空白 sheet 与空白行', async () => {
    const result = await inspectExcelSource({ filePath: getFixturePath('空白Sheet过滤测试.xlsx') });

    expect(result.sheets).toHaveLength(1);
    expect(result.sheets[0]).toEqual(
      expect.objectContaining({
        name: '有效数据',
        rowCount: 3,
        columnCount: 3,
        headers: ['姓名', '手机号', '城市'],
      }),
    );
  });

  // 验证没有任何有效 sheet 的工作簿会直接报错，而不是生成空来源记录。
  it('在没有有效 sheet 时会抛出错误', async () => {
    await expect(inspectExcelSource({ filePath: getFixturePath('无有效Sheet测试.xlsx') })).rejects.toThrow(
      'The workbook does not contain any valid sheets.',
    );
  });
});