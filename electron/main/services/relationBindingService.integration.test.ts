import { describe, expect, it } from 'vitest';

import { generateDetailRowFromReferences } from './relationBindingService';

describe('generateDetailRowFromReferences', () => {
  it('会保证同一槽位下多个 ref_field 来自同一条主表记录', () => {
    const result = generateDetailRowFromReferences({
      detailTableId: 'detail-call',
      references: [
        {
          masterTableId: 'master-person',
          masterTableName: '人员主表',
          excludeSelfAssociation: true,
          slots: [
            {
              slotKey: 'person1',
              slotLabel: '主叫',
              fieldMappings: [
                { detailFieldId: 'caller-name', detailFieldName: '主叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
                { detailFieldId: 'caller-mobile', detailFieldName: '主叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
              ],
            },
            {
              slotKey: 'person2',
              slotLabel: '被叫',
              fieldMappings: [
                { detailFieldId: 'callee-name', detailFieldName: '被叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
                { detailFieldId: 'callee-mobile', detailFieldName: '被叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
              ],
            },
          ],
        },
      ],
      masterRecordsByTableId: {
        'master-person': [
          { rowId: 'person-001', values: { name: '张三', mobile: '13800000001' } },
          { rowId: 'person-002', values: { name: '李四', mobile: '13800000002' } },
        ],
      },
      random: createRandomSequence([0, 0]),
    });

    expect(result.detailValues).toEqual({
      'caller-name': '张三',
      'caller-mobile': '13800000001',
      'callee-name': '李四',
      'callee-mobile': '13800000002',
    });
    expect(result.selectedSlots.map((slot) => slot.masterRowId)).toEqual(['person-001', 'person-002']);
  });

  it('支持同一明细表同时引用多个主表', () => {
    const result = generateDetailRowFromReferences({
      detailTableId: 'detail-trade',
      references: [
        {
          masterTableId: 'master-account',
          masterTableName: '账户主表',
          slots: [
            {
              slotKey: 'account',
              slotLabel: '账户',
              fieldMappings: [
                { detailFieldId: 'account-id', detailFieldName: '账户ID', masterFieldId: 'accountId', masterFieldName: '账户ID' },
              ],
            },
          ],
        },
        {
          masterTableId: 'master-person',
          masterTableName: '人员主表',
          slots: [
            {
              slotKey: 'owner',
              slotLabel: '持有人',
              fieldMappings: [
                { detailFieldId: 'owner-name', detailFieldName: '持有人姓名', masterFieldId: 'name', masterFieldName: '姓名' },
              ],
            },
          ],
        },
      ],
      masterRecordsByTableId: {
        'master-account': [{ rowId: 'account-001', values: { accountId: 'ACC10001' } }],
        'master-person': [{ rowId: 'person-001', values: { name: '王五' } }],
      },
      random: createRandomSequence([0, 0]),
    });

    expect(result.detailValues).toEqual({
      'account-id': 'ACC10001',
      'owner-name': '王五',
    });
    expect(result.selectedSlots).toEqual([
      expect.objectContaining({ masterTableId: 'master-account', slotKey: 'account', masterRowId: 'account-001' }),
      expect.objectContaining({ masterTableId: 'master-person', slotKey: 'owner', masterRowId: 'person-001' }),
    ]);
  });

  it('在排除自关联但候选记录不足时会报错', () => {
    expect(() =>
      generateDetailRowFromReferences({
        detailTableId: 'detail-call',
        references: [
          {
            masterTableId: 'master-person',
            masterTableName: '人员主表',
            excludeSelfAssociation: true,
            slots: [
              {
                slotKey: 'person1',
                slotLabel: '主叫',
                fieldMappings: [{ detailFieldId: 'caller-mobile', detailFieldName: '主叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' }],
              },
              {
                slotKey: 'person2',
                slotLabel: '被叫',
                fieldMappings: [{ detailFieldId: 'callee-mobile', detailFieldName: '被叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' }],
              },
            ],
          },
        ],
        masterRecordsByTableId: {
          'master-person': [{ rowId: 'person-001', values: { mobile: '13800000001' } }],
        },
        random: () => 0,
      }),
    ).toThrow('Reference 人员主表 slot person2 could not find a candidate record.');
  });
});

const createRandomSequence = (values: number[]) => {
  let index = 0;

  return () => {
    const value = values[Math.min(index, values.length - 1)] ?? 0;
    index += 1;
    return value;
  };
};