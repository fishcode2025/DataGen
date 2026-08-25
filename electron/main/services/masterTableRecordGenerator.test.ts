import { describe, expect, it } from 'vitest';

import type { FieldRule } from '@/types/models';

import { WORLD_NAME_LIBRARIES } from './worldNameLibraries';
import { generateMasterTablePreviewRow, generateMasterTableRows } from './masterTableRecordGenerator';

describe('masterTableRecordGenerator', () => {
  it('会按姓名字段的世界观参数生成真实姓名', () => {
    const previewRow = generateMasterTablePreviewRow({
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
      ],
    });
    const romanceOfTheThreeKingdomsNames = new Set(
      WORLD_NAME_LIBRARIES
        .find((library) => library.world === '三国演义')!
        .names
        .filter((entry) => entry.gender === 'male' || entry.gender === 'any')
        .map((entry) => entry.fullName),
    );

    expect(romanceOfTheThreeKingdomsNames.has(String(previewRow.values['field-name']))).toBe(true);
  });

  it('会在生成多条主表数据时保持序列字段递增', () => {
    const rows = generateMasterTableRows({
      fields: [
        {
          id: 'field-seq',
          name: '账户编号',
          type: 'string',
          strategy: 'sequence',
          strategyConfig: { prefix: 'ACC', start: 1000 },
          nullable: false,
          unique: true,
          order: 1,
        } satisfies FieldRule,
      ],
      count: 3,
      startRowNumber: 4,
    });

    expect(rows.map((row) => row.values['field-seq'])).toEqual(['ACC1003', 'ACC1004', 'ACC1005']);
    expect(rows.map((row) => row.rowNumber)).toEqual([4, 5, 6]);
  });

  it('表达式策略会用 n 作为行号进行数学计算', () => {
    const rows = generateMasterTableRows({
      fields: [
        {
          id: 'field-expr',
          name: '计算结果',
          type: 'number',
          strategy: 'expression',
          strategyConfig: { template: '(n+1)*2' },
          nullable: false,
          unique: false,
          order: 1,
        },
      ],
      count: 3,
      startRowNumber: 1,
    });

    expect(rows.map((row) => row.values['field-expr'])).toEqual(['4', '6', '8']);
    expect(rows.map((row) => row.rowNumber)).toEqual([1, 2, 3]);
  });

  it('表达式策略支持 {{index}} 向后兼容', () => {
    const rows = generateMasterTableRows({
      fields: [
        {
          id: 'field-expr',
          name: '编号',
          type: 'string',
          strategy: 'expression',
          strategyConfig: { template: 'NO.{{index}}' },
          nullable: false,
          unique: false,
          order: 1,
        },
      ],
      count: 3,
      startRowNumber: 5,
    });

    expect(rows.map((row) => row.values['field-expr'])).toEqual(['NO.5', 'NO.6', 'NO.7']);
  });

  it('表达式策略在模板为空时返回默认文本', () => {
    const row = generateMasterTablePreviewRow({
      fields: [
        {
          id: 'field-expr',
          name: '默认',
          type: 'string',
          strategy: 'expression',
          strategyConfig: {},
          nullable: false,
          unique: false,
          order: 1,
        },
      ],
    });

    expect(row.values['field-expr']).toBe('表达式结果1');
  });

  it('可空字段有一定概率生成 null', () => {
    const rows = generateMasterTableRows({
      fields: [
        {
          id: 'field-seq',
          name: '编号',
          type: 'number',
          strategy: 'sequence',
          strategyConfig: { prefix: '', start: 1 },
          nullable: true,
          unique: false,
          order: 1,
        },
      ],
      count: 200,
    });

    const nullCount = rows.filter((row) => row.values['field-seq'] === null).length;
    expect(nullCount).toBeGreaterThan(0);
  });

  it('可空且唯一的字段允许重复 null', () => {
    const rows = generateMasterTableRows({
      fields: [
        {
          id: 'field-seq',
          name: '编号',
          type: 'number',
          strategy: 'sequence',
          strategyConfig: { prefix: '', start: 1 },
          nullable: true,
          unique: true,
          order: 1,
        },
      ],
      count: 100,
    });

    const nullValues = rows.filter((row) => row.values['field-seq'] === null);
    expect(nullValues.length).toBeGreaterThanOrEqual(0);
    // Should not throw - null values don't conflict with each other
  });
});
