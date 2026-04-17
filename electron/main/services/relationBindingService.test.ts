import { describe, expect, it } from 'vitest';

import type { DetailTableReference } from '@/types/models';

import { compileDetailTableRelationBindings, validateDetailTableReferences } from './relationBindingService';

describe('relationBindingService', () => {
  it('会把显式槽位配置编译成扁平的 RelationBinding 列表', () => {
    const bindings = compileDetailTableRelationBindings({
      detailTableId: 'detail-call',
      references: [
        {
          masterTableId: 'master-person',
          masterTableName: '人员主表',
          excludeSelfAssociation: true,
          slots: [
            {
              slotKey: 'person1',
              slotLabel: '人员1',
              fieldMappings: [
                { detailFieldId: 'caller-name', detailFieldName: '主叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
                { detailFieldId: 'caller-mobile', detailFieldName: '主叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
              ],
            },
            {
              slotKey: 'person2',
              slotLabel: '人员2',
              fieldMappings: [
                { detailFieldId: 'callee-name', detailFieldName: '被叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
                { detailFieldId: 'callee-mobile', detailFieldName: '被叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
              ],
            },
          ],
        },
      ],
    });

    expect(bindings).toEqual([
      {
        id: 'detail-call:master-person:person1',
        detailTableId: 'detail-call',
        masterTableId: 'master-person',
        masterTableName: '人员主表',
        slotKey: 'person1',
        slotLabel: '人员1',
        selectionMode: 'single',
        excludeSelfAssociation: true,
        fieldMappings: [
          { detailFieldId: 'caller-name', detailFieldName: '主叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
          { detailFieldId: 'caller-mobile', detailFieldName: '主叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
        ],
      },
      {
        id: 'detail-call:master-person:person2',
        detailTableId: 'detail-call',
        masterTableId: 'master-person',
        masterTableName: '人员主表',
        slotKey: 'person2',
        slotLabel: '人员2',
        selectionMode: 'single',
        excludeSelfAssociation: true,
        fieldMappings: [
          { detailFieldId: 'callee-name', detailFieldName: '被叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
          { detailFieldId: 'callee-mobile', detailFieldName: '被叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
        ],
      },
    ]);
  });

  it('会拒绝同一来源主表配置超过两个槽位', () => {
    const reference = {
      masterTableId: 'master-person',
      masterTableName: '人员主表',
      slots: [
        { slotKey: 'person1', slotLabel: '人员1', fieldMappings: [{ detailFieldId: 'f1', detailFieldName: '字段1', masterFieldId: 'm1', masterFieldName: '字段1' }] },
        { slotKey: 'person2', slotLabel: '人员2', fieldMappings: [{ detailFieldId: 'f2', detailFieldName: '字段2', masterFieldId: 'm2', masterFieldName: '字段2' }] },
        { slotKey: 'person3', slotLabel: '人员3', fieldMappings: [{ detailFieldId: 'f3', detailFieldName: '字段3', masterFieldId: 'm3', masterFieldName: '字段3' }] },
      ],
    } satisfies DetailTableReference;

    expect(() => validateDetailTableReferences([reference])).toThrow(
      'Reference 人员主表 can define at most 2 slots.',
    );
  });

  it('会拒绝同一来源主表内重复使用 slotKey', () => {
    const reference = {
      masterTableId: 'master-person',
      masterTableName: '人员主表',
      slots: [
        { slotKey: 'person1', slotLabel: '人员1', fieldMappings: [{ detailFieldId: 'f1', detailFieldName: '字段1', masterFieldId: 'm1', masterFieldName: '字段1' }] },
        { slotKey: 'person1', slotLabel: '人员一副本', fieldMappings: [{ detailFieldId: 'f2', detailFieldName: '字段2', masterFieldId: 'm2', masterFieldName: '字段2' }] },
      ],
    } satisfies DetailTableReference;

    expect(() => validateDetailTableReferences([reference])).toThrow(
      'Reference 人员主表 contains duplicate slotKey person1.',
    );
  });

  it('会拒绝同一明细字段被多个槽位重复映射', () => {
    const reference = {
      masterTableId: 'master-person',
      masterTableName: '人员主表',
      slots: [
        { slotKey: 'person1', slotLabel: '人员1', fieldMappings: [{ detailFieldId: 'mobile', detailFieldName: '号码', masterFieldId: 'm1', masterFieldName: '手机号' }] },
        { slotKey: 'person2', slotLabel: '人员2', fieldMappings: [{ detailFieldId: 'mobile', detailFieldName: '号码', masterFieldId: 'm2', masterFieldName: '手机号' }] },
      ],
    } satisfies DetailTableReference;

    expect(() => validateDetailTableReferences([reference])).toThrow(
      'Detail field mobile is mapped more than once across reference slots.',
    );
  });
});