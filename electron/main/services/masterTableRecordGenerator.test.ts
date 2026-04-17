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
});
