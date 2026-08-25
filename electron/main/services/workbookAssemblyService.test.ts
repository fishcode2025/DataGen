import { describe, expect, it, vi } from 'vitest';

import type { DetailTableReference } from '@/types/models';

import {
  assembleWorkbookPreview,
  generateAssemblyPreviewFile,
  type AssemblyDataset,
  type WorkbookAssemblyPlan,
  validateWorkbookAssemblyPlan,
} from './workbookAssemblyService';

describe('validateWorkbookAssemblyPlan', () => {
  it('拒绝把 draft 状态数据表加入装配计划', () => {
    const datasets = [
      createMasterDataset(),
      createDetailDataset({ status: 'draft' }),
    ];
    const plan = createAssemblyPlan();

    const result = validateWorkbookAssemblyPlan({ plan, datasets });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'DATASET_NOT_READY',
        datasetId: 'table_call',
      }),
    );
  });

  it('拒绝重复 sheetName', () => {
    const datasets = [createMasterDataset(), createDetailDataset()];
    const plan = createAssemblyPlan({
      sheetPlans: [
        {
          sheetName: '结果表',
          datasetId: 'table_call',
          expansionMode: 'one_to_many',
          targetRowCount: 3,
          slotSampling: [{ slot: 'person1', slotLabel: '主叫', sampleCount: 1, distribution: 'random' }],
        },
        {
          sheetName: '结果表',
          datasetId: 'table_person',
          targetRowCount: 1,
          sampling: { sampleCount: 1, distribution: 'random' },
        },
      ],
    });

    const result = validateWorkbookAssemblyPlan({ plan, datasets });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'DUPLICATE_SHEET_NAME',
        sheetName: '结果表',
      }),
    );
  });

  it('拒绝同一个 shared group 使用不同的 sampleCount', () => {
    const datasets = [
      createMasterDataset(),
      createDetailDataset(),
      createDetailDataset({
        id: 'table_trade',
        name: '交易表',
        references: [
          {
            masterTableId: 'table_person',
            masterTableName: '人员表',
            slots: [
              {
                slotKey: 'person1',
                slotLabel: '发起人',
                fieldMappings: [
                  { detailFieldId: 'buyer_person_id', detailFieldName: '发起人ID', masterFieldId: 'person_id', masterFieldName: '人员ID' },
                ],
              },
            ],
          },
        ],
      }),
    ];
    const plan = createAssemblyPlan({
      sheetPlans: [
        {
          sheetName: '人员表',
          datasetId: 'table_person',
          targetRowCount: 1,
          sampling: { sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
        },
        {
          sheetName: '通话表',
          datasetId: 'table_call',
          expansionMode: 'one_to_many',
          targetRowCount: 5,
          slotSampling: [
            {
              slot: 'person1',
              slotLabel: '主叫',
              sampleCount: 1, // 必须是 1 才能加入共享组
              distribution: 'random',
              sharedGroup: 'person_anchor',
            },
          ],
        },
        {
          sheetName: '交易表',
          datasetId: 'table_trade',
          expansionMode: 'one_to_many',
          targetRowCount: 3,
          slotSampling: [
            {
              slot: 'person1',
              slotLabel: '发起人',
              sampleCount: 2, // sampleCount 不同，应该报错
              distribution: 'random',
              sharedGroup: 'person_anchor',
            },
          ],
        },
      ],
    });

    const result = validateWorkbookAssemblyPlan({ plan, datasets });

    expect(result.ok).toBe(false);
    // sampleCount=2 不是 1，所以应该报 SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE',
        slot: 'person1',
      }),
    );
  });

  it('拒绝同一个 shared group 绑定不同主表', () => {
    const datasets = [
      createMasterDataset({ id: 'table_person' }),
      createMasterDataset({ id: 'table_account', name: '账户表' }),
      createDetailDataset(),
      createDetailDataset({
        id: 'table_trade',
        name: '交易表',
        references: [
          {
            masterTableId: 'table_account',
            masterTableName: '账户表',
            slots: [
              {
                slotKey: 'account1',
                slotLabel: '账户',
                fieldMappings: [{ detailFieldId: 'account_no', detailFieldName: '账号', masterFieldId: 'account_no', masterFieldName: '账号' }],
              },
            ],
          },
        ],
      }),
    ];
    const plan = createAssemblyPlan({
      sheetPlans: [
        {
          sheetName: '通话表',
          datasetId: 'table_call',
          expansionMode: 'one_to_many',
          targetRowCount: 3,
          slotSampling: [{ slot: 'person1', slotLabel: '主叫', sampleCount: 1, distribution: 'random', sharedGroup: 'anchor' }],
        },
        {
          sheetName: '交易表',
          datasetId: 'table_trade',
          expansionMode: 'one_to_many',
          targetRowCount: 2,
          slotSampling: [{ slot: 'account1', slotLabel: '账户', sampleCount: 1, distribution: 'random', sharedGroup: 'anchor' }],
        },
      ],
    });

    const result = validateWorkbookAssemblyPlan({ plan, datasets });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'SHARED_GROUP_MASTER_DATASET_MISMATCH',
        sharedGroup: 'anchor',
      }),
    );
  });

  it('拒绝 sampleCount>1 的槽位加入共享组', () => {
    const datasets = [createMasterDataset(), createDetailDataset()];
    const plan = createAssemblyPlan({
      sheetPlans: [
        {
          sheetName: '人员表',
          datasetId: 'table_person',
          targetRowCount: 1,
          sampling: { sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
        },
        {
          sheetName: '通话表',
          datasetId: 'table_call',
          expansionMode: 'one_to_many',
          targetRowCount: 10,
          slotSampling: [
            {
              slot: 'person1',
              slotLabel: '主叫',
              sampleCount: 10, // 取样=10，不能加入共享组
              distribution: 'random',
              sharedGroup: 'person_anchor', // 这应该报错
            },
          ],
        },
      ],
    });

    const result = validateWorkbookAssemblyPlan({ plan, datasets });

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        code: 'SHARED_GROUP_SAMPLE_COUNT_MUST_BE_ONE',
        message: expect.stringContaining('只有取样数量为 1 的槽位才能加入共享组'),
        slot: 'person1',
      }),
    );
  });
});

describe('assembleWorkbookPreview', () => {
  it('同一槽位下的所有字段映射必须来自同一条主记录，保证行内数据一致性', () => {
    // 测试意图：验证不管取样数量是多少，同一行内同一槽位的所有字段必须来自同一条主记录
    // 错误示例：第 5 行话单的主叫姓名=张三，主叫手机=李四的手机号 ❌
    // 正确示例：第 5 行话单的主叫姓名=张三，主叫手机=张三的手机号 ✓
    const datasets = [createMasterDataset(), createDetailDataset()];

    const masterRows = [
      { rowId: 'p1', values: { person_id: 'p1', name: '张三', mobile: '13800000001' } },
      { rowId: 'p2', values: { person_id: 'p2', name: '李四', mobile: '13800000002' } },
      { rowId: 'p3', values: { person_id: 'p3', name: '王五', mobile: '13800000003' } },
      { rowId: 'p4', values: { person_id: 'p4', name: '赵六', mobile: '13800000004' } },
      { rowId: 'p5', values: { person_id: 'p5', name: '孙七', mobile: '13800000005' } },
    ];

    const result = assembleWorkbookPreview({
      plan: createAssemblyPlan({
        sheetPlans: [
          {
            sheetName: '通话表',
            datasetId: 'table_call',
            expansionMode: 'one_to_many',
            targetRowCount: 50, // 生成 50 条
            slotSampling: [
              { slot: 'person1', slotLabel: '主叫', sampleCount: 10, distribution: 'random' },
              { slot: 'person2', slotLabel: '被叫', sampleCount: 10, distribution: 'random' },
            ],
          },
        ],
      }),
      datasets,
      masterRowsByDataset: {
        table_person: masterRows,
      },
      randomSeed: 42,
    });

    // 验证：生成了 50 条数据
    expect(result.sheets['通话表'].rows).toHaveLength(50);

    // 验证每一行的行内一致性
    for (const row of result.sheets['通话表'].rows) {
      // 主叫的姓名和手机必须来自同一个人
      const callerName = row.caller_name;
      const callerMobile = row.caller_mobile;
      const matchingCallerRecord = masterRows.find(
        (r) => r.values.name === callerName && r.values.mobile === callerMobile,
      );
      expect(matchingCallerRecord).toBeDefined();

      // 被叫的姓名和手机必须来自同一个人
      const calleeName = row.callee_name;
      const calleeMobile = row.callee_mobile;
      const matchingCalleeRecord = masterRows.find(
        (r) => r.values.name === calleeName && r.values.mobile === calleeMobile,
      );
      expect(matchingCalleeRecord).toBeDefined();
    }
  });

  it('随机分布时，取样数量不影响池大小，每次从全部主记录中有放回独立抽取', () => {
    // 测试意图：验证 random 模式忽略 sampleCount，池子 = 全部主记录
    const datasets = [createMasterDataset(), createDetailDataset()];

    // 准备 50 条主表数据
    const masterRows = Array.from({ length: 50 }, (_, i) => ({
      rowId: `p${i + 1}`,
      values: {
        person_id: `p${i + 1}`,
        name: `用户${i + 1}`,
        mobile: `138${String(i).padStart(8, '0')}`,
      },
    }));

    const result = assembleWorkbookPreview({
      plan: createAssemblyPlan({
        sheetPlans: [
          {
            sheetName: '通话表',
            datasetId: 'table_call',
            expansionMode: 'one_to_many',
            targetRowCount: 100, // 生成 100 条
            slotSampling: [
              { slot: 'person1', slotLabel: '主叫', sampleCount: 10, distribution: 'random' }, // sampleCount 不会限制池大小
              { slot: 'person2', slotLabel: '被叫', sampleCount: 10, distribution: 'random' },
            ],
          },
        ],
      }),
      datasets,
      masterRowsByDataset: {
        table_person: masterRows,
      },
      randomSeed: 42,
    });

    // 验证：生成了 100 条数据
    expect(result.sheets['通话表'].rows).toHaveLength(100);

    // 验证：random 模式可以从全部 50 条主记录中抽取（不受 sampleCount=10 限制）
    const callerIds = new Set(result.sheets['通话表'].rows.map((r) => r.caller_person_id));
    expect(callerIds.size).toBeGreaterThan(10);
    expect(callerIds.size).toBeLessThanOrEqual(50);

    // 验证：使用的 ID 都在主表范围内
    for (const id of callerIds) {
      expect(masterRows.some((r) => r.values.person_id === id)).toBe(true);
    }

    // 验证：确实有重复（100 条从 50 条中独立抽取，必然重复）
    const callerIdList = result.sheets['通话表'].rows.map((r) => r.caller_person_id);
    const hasDuplicates = new Set(callerIdList).size < callerIdList.length;
    expect(hasDuplicates).toBe(true);
  });

  it('随机分布时，取样数量不影响池大小，生成数小于总数时不会超出行数', () => {
    // 测试意图：验证 random 模式使用全部记录，生成数少时不会超过行数
    const datasets = [createMasterDataset(), createDetailDataset()];

    // 准备 200 条主表数据
    const masterRows = Array.from({ length: 200 }, (_, i) => ({
      rowId: `p${i + 1}`,
      values: {
        person_id: `p${i + 1}`,
        name: `用户${i + 1}`,
        mobile: `138${String(i).padStart(8, '0')}`,
      },
    }));

    const result = assembleWorkbookPreview({
      plan: createAssemblyPlan({
        sheetPlans: [
          {
            sheetName: '通话表',
            datasetId: 'table_call',
            expansionMode: 'one_to_many',
            targetRowCount: 10, // 只生成 10 条
            slotSampling: [
              { slot: 'person1', slotLabel: '主叫', sampleCount: 100, distribution: 'random' }, // sampleCount 不影响池
              { slot: 'person2', slotLabel: '被叫', sampleCount: 100, distribution: 'random' },
            ],
          },
        ],
      }),
      datasets,
      masterRowsByDataset: {
        table_person: masterRows,
      },
      randomSeed: 42,
    });

    // 验证：生成了 10 条数据
    expect(result.sheets['通话表'].rows).toHaveLength(10);

    // 验证：只有 10 行，所以最多 10 个唯一值（random 从全部 200 条中独立抽取）
    const callerIds = new Set(result.sheets['通话表'].rows.map((r) => r.caller_person_id));
    expect(callerIds.size).toBeLessThanOrEqual(10);

    // 验证：使用的 ID 都在主表范围内
    for (const id of callerIds) {
      expect(masterRows.some((r) => r.values.person_id === id)).toBe(true);
    }
  });

  it('话单表双槽位场景：随机分布时主叫和被叫都从全部记录中有放回独立抽取', () => {
    // 测试意图：验证 random 模式下两个槽位各自从全部记录中独立有放回抽取
    const datasets = [createMasterDataset(), createDetailDataset()];

    // 主表：50 个人
    const masterRows = Array.from({ length: 50 }, (_, i) => ({
      rowId: `p${i + 1}`,
      values: {
        person_id: `p${i + 1}`,
        name: `用户${i + 1}`,
        mobile: `138${String(i).padStart(8, '0')}`,
      },
    }));

    const result = assembleWorkbookPreview({
      plan: createAssemblyPlan({
        sheetPlans: [
          {
            sheetName: '通话表',
            datasetId: 'table_call',
            expansionMode: 'one_to_many',
            targetRowCount: 50, // 生成 50 条话单
            slotSampling: [
              { slot: 'person1', slotLabel: '主叫', sampleCount: 10, distribution: 'random' }, // 有放回，从全部 50 人中取
              { slot: 'person2', slotLabel: '被叫', sampleCount: 20, distribution: 'random' }, // 有放回，从全部 50 人中取
            ],
          },
        ],
      }),
      datasets,
      masterRowsByDataset: {
        table_person: masterRows,
      },
      randomSeed: 42,
    });

    // 验证：生成了 50 条话单
    expect(result.sheets['通话表'].rows).toHaveLength(50);

    // 验证：主叫从全部 50 人中抽取（不受 sampleCount=10 限制）
    const callerIds = new Set(result.sheets['通话表'].rows.map((r) => r.caller_person_id));
    expect(callerIds.size).toBeGreaterThan(10);
    expect(callerIds.size).toBeLessThanOrEqual(50);

    // 验证：被叫也从全部 50 人中抽取（不受 sampleCount=20 限制）
    const calleeIds = new Set(result.sheets['通话表'].rows.map((r) => r.callee_person_id));
    expect(calleeIds.size).toBeGreaterThan(20);
    expect(calleeIds.size).toBeLessThanOrEqual(50);

    // 验证每一行的行内一致性
    for (const row of result.sheets['通话表'].rows) {
      // 主叫的姓名和手机必须匹配
      const callerMasterRow = masterRows.find((r) => r.values.person_id === row.caller_person_id);
      expect(callerMasterRow?.values.name).toBe(row.caller_name);
      expect(callerMasterRow?.values.mobile).toBe(row.caller_mobile);

      // 被叫的姓名和手机必须匹配
      const calleeMasterRow = masterRows.find((r) => r.values.person_id === row.callee_person_id);
      expect(calleeMasterRow?.values.name).toBe(row.callee_name);
      expect(calleeMasterRow?.values.mobile).toBe(row.callee_mobile);
    }
  });

  it('允许多个 sheet 的 sampleCount=1 槽位加入同一共享组，并锚定到同一条主记录', () => {
    const datasets = [
      createMasterDataset(),
      createDetailDataset(),
      createDetailDataset({
        id: 'table_trade',
        name: '交易表',
        references: [
          {
            masterTableId: 'table_person',
            masterTableName: '人员表',
            slots: [
              {
                slotKey: 'person1',
                slotLabel: '发起人',
                fieldMappings: [
                  { detailFieldId: 'buyer_person_id', detailFieldName: '发起人ID', masterFieldId: 'person_id', masterFieldName: '人员ID' },
                  { detailFieldId: 'buyer_name', detailFieldName: '发起人姓名', masterFieldId: 'name', masterFieldName: '姓名' },
                ],
              },
            ],
          },
        ],
      }),
    ];
    const plan = createAssemblyPlan({
      sheetPlans: [
        {
          sheetName: '人员表',
          datasetId: 'table_person',
          targetRowCount: 1,
          sampling: { sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
        },
        {
          sheetName: '通话表',
          datasetId: 'table_call',
          expansionMode: 'one_to_many',
          targetRowCount: 3,
          slotSampling: [
            { slot: 'person1', slotLabel: '主叫', sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
            { slot: 'person2', slotLabel: '被叫', sampleCount: 2, distribution: 'random' },
          ],
        },
        {
          sheetName: '交易表',
          datasetId: 'table_trade',
          expansionMode: 'one_to_many',
          targetRowCount: 2,
          slotSampling: [
            { slot: 'person1', slotLabel: '发起人', sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
          ],
        },
      ],
    });

    const result = assembleWorkbookPreview({
      plan,
      datasets,
      masterRowsByDataset: {
        table_person: [
          { rowId: 'p1', values: { person_id: 'p1', name: '张三', mobile: '13800000001' } },
          { rowId: 'p2', values: { person_id: 'p2', name: '李四', mobile: '13800000002' } },
        ],
      },
      randomSeed: 42,
    });

    const masterAnchorIds = new Set(result.sheets['人员表'].rows.map((row) => row.person_id));
    const callAnchorIds = new Set(result.sheets['通话表'].rows.map((row) => row.caller_person_id));
    const tradeAnchorIds = new Set(result.sheets['交易表'].rows.map((row) => row.buyer_person_id));

    expect(masterAnchorIds.size).toBe(1);
    expect(callAnchorIds.size).toBe(1);
    expect(tradeAnchorIds.size).toBe(1);
    expect([...masterAnchorIds][0]).toBe([...callAnchorIds][0]);
    expect([...callAnchorIds][0]).toBe([...tradeAnchorIds][0]);
  });

  it('主表默认取样=1，明细表双槽位（取样 1 比 10）时，取样=1 的槽位与主表锚定到同一条记录', () => {
    // 测试意图：验证当装配计划有一张主表和一个明细表时
    // 明细表有两个槽位：slot1 取样=1，slot2 取样=10
    // slot1 的取样=1 意味着从主表中只取 1 条数据，这条数据就是主表生成的那 1 条数据
    // slot2 的取样=10 意味着从主表中取 10 条数据作为映射池

    const datasets = [
      createMasterDataset(),
      createDetailDataset(),
    ];

    // 准备 20 条主表数据
    const masterRows = Array.from({ length: 20 }, (_, i) => ({
      rowId: `p${i + 1}`,
      values: {
        person_id: `p${i + 1}`,
        name: `用户${i + 1}`,
        mobile: `138${String(i).padStart(8, '0')}`,
      },
    }));

    const plan = createAssemblyPlan({
      sheetPlans: [
        {
          sheetName: '人员表',
          datasetId: 'table_person',
          targetRowCount: 1, // 主表生成 1 条数据
          sampling: { sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
        },
        {
          sheetName: '通话表',
          datasetId: 'table_call',
          expansionMode: 'one_to_many',
          targetRowCount: 50, // 生成 50 条话单
          slotSampling: [
            { slot: 'person1', slotLabel: '主叫', sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' }, // 取样=1，与主表共享
            { slot: 'person2', slotLabel: '被叫', sampleCount: 10, distribution: 'random' }, // 取样=10，从 10 条中取
          ],
        },
      ],
    });

    const result = assembleWorkbookPreview({
      plan,
      datasets,
      masterRowsByDataset: {
        table_person: masterRows,
      },
      randomSeed: 42,
    });

    // 验证：主表生成了 1 条数据
    expect(result.sheets['人员表'].rows).toHaveLength(1);
    const masterPersonId = result.sheets['人员表'].rows[0].person_id;

    // 验证：通话表生成了 50 条数据
    expect(result.sheets['通话表'].rows).toHaveLength(50);

    // 验证：slot1（主叫）取样=1，与主表共享同一条记录
    const callerIds = new Set(result.sheets['通话表'].rows.map((row) => row.caller_person_id));
    expect(callerIds.size).toBe(1); // 只有 1 个唯一值
    expect([...callerIds][0]).toBe(masterPersonId); // 与主表是同一个人

    // 验证每一行的主叫字段与主表数据一致
    const masterRow = masterRows.find((r) => r.values.person_id === masterPersonId);
    for (const row of result.sheets['通话表'].rows) {
      expect(row.caller_person_id).toBe(masterPersonId);
      expect(row.caller_name).toBe(masterRow?.values.name);
      expect(row.caller_mobile).toBe(masterRow?.values.mobile);
    }

    // 验证：slot2（被叫）random 模式忽略 sampleCount，从全部 20 条主记录中映射
    const calleeIds = new Set(result.sheets['通话表'].rows.map((row) => row.callee_person_id));
    expect(calleeIds.size).toBeGreaterThan(10);
    expect(calleeIds.size).toBeLessThanOrEqual(20);

    // 验证：被叫不一定与主表是同一个人，但都在主表数据范围内
    for (const calleeId of calleeIds) {
      expect(masterRows.some((r) => r.values.person_id === calleeId)).toBe(true);
    }
  });

  it('同源双槽位开启 excludeSelfAssociation 后不会生成自关联', () => {
    const datasets = [
      createMasterDataset(),
      createDetailDataset({
        references: [
          {
            masterTableId: 'table_person',
            masterTableName: '人员表',
            excludeSelfAssociation: true,
            slots: [
              {
                slotKey: 'person1',
                slotLabel: '主叫',
                fieldMappings: [{ detailFieldId: 'caller_person_id', detailFieldName: '主叫ID', masterFieldId: 'person_id', masterFieldName: '人员ID' }],
              },
              {
                slotKey: 'person2',
                slotLabel: '被叫',
                fieldMappings: [{ detailFieldId: 'callee_person_id', detailFieldName: '被叫ID', masterFieldId: 'person_id', masterFieldName: '人员ID' }],
              },
            ],
          },
        ],
      }),
    ];

    const result = assembleWorkbookPreview({
      plan: createAssemblyPlan({
        sheetPlans: [
          {
            sheetName: '通话表',
            datasetId: 'table_call',
            expansionMode: 'one_to_many',
            targetRowCount: 10,
            slotSampling: [
              { slot: 'person1', slotLabel: '主叫', sampleCount: 3, distribution: 'random' },
              { slot: 'person2', slotLabel: '被叫', sampleCount: 3, distribution: 'random' },
            ],
          },
        ],
      }),
      datasets,
      masterRowsByDataset: {
        table_person: [
          { rowId: 'p1', values: { person_id: 'p1' } },
          { rowId: 'p2', values: { person_id: 'p2' } },
          { rowId: 'p3', values: { person_id: 'p3' } },
        ],
      },
      randomSeed: 7,
    });

    for (const row of result.sheets['通话表'].rows) {
      expect(row.caller_person_id).not.toBe(row.callee_person_id);
    }
  });

  it('当排除自关联但没有可用候选时抛出业务错误', () => {
    const datasets = [
      createMasterDataset(),
      createDetailDataset({
        references: [
          {
            masterTableId: 'table_person',
            masterTableName: '人员表',
            excludeSelfAssociation: true,
            slots: [
              {
                slotKey: 'person1',
                slotLabel: '主叫',
                fieldMappings: [{ detailFieldId: 'caller_person_id', detailFieldName: '主叫ID', masterFieldId: 'person_id', masterFieldName: '人员ID' }],
              },
              {
                slotKey: 'person2',
                slotLabel: '被叫',
                fieldMappings: [{ detailFieldId: 'callee_person_id', detailFieldName: '被叫ID', masterFieldId: 'person_id', masterFieldName: '人员ID' }],
              },
            ],
          },
        ],
      }),
    ];

    expect(() =>
      assembleWorkbookPreview({
        plan: createAssemblyPlan(),
        datasets,
        masterRowsByDataset: {
          table_person: [{ rowId: 'only_one', values: { person_id: 'only_one' } }],
        },
        randomSeed: 1,
      }),
    ).toThrow(expect.objectContaining({ code: 'NO_VALID_ASSOCIATION_CANDIDATE' }));
  });
});

describe('generateAssemblyPreviewFile', () => {
  it('在本地 opener 不可用时仍返回预览文件路径', async () => {
    const writeTempFile = vi.fn().mockResolvedValue('/tmp/datagen-preview.xlsx');
    const openFile = vi.fn().mockRejectedValue(new Error('No application can open file'));

    const result = await generateAssemblyPreviewFile({
      workbook: { sheets: [] },
      writeTempFile,
      openFile,
    });

    expect(writeTempFile).toHaveBeenCalledTimes(1);
    expect(openFile).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      filePath: '/tmp/datagen-preview.xlsx',
      opened: false,
    });
  });

  it('预览文件使用临时写出参数而不是正式导出语义', async () => {
    const writeTempFile = vi.fn().mockResolvedValue('/tmp/datagen-preview.xlsx');
    const openFile = vi.fn().mockResolvedValue(undefined);

    await generateAssemblyPreviewFile({
      workbook: { sheets: [] },
      writeTempFile,
      openFile,
      exportDirectory: '/Users/demo/exports',
    });

    expect(writeTempFile).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        kind: 'preview',
      }),
    );
  });
});

const createMasterDataset = (overrides: Partial<AssemblyDataset> = {}): AssemblyDataset => ({
  id: 'table_person',
  name: '人员表',
  type: 'master',
  status: 'ready',
  ...overrides,
});

const createDetailDataset = (overrides: Partial<AssemblyDataset> = {}): AssemblyDataset => ({
  id: 'table_call',
  name: '通话表',
  type: 'detail',
  status: 'ready',
  references: overrides.references ?? createCallReferences(),
  ...overrides,
});

const createAssemblyPlan = (overrides: Partial<WorkbookAssemblyPlan> = {}): WorkbookAssemblyPlan => ({
  id: 'assembly_001',
  projectId: 'proj_001',
  name: '人员通话装配',
  sheetPlans: [
    {
      sheetName: '通话表',
      datasetId: 'table_call',
      expansionMode: 'one_to_many',
      targetRowCount: 3,
      sampling: { sampleCount: 3, distribution: 'random' },
      slotSampling: [
        { slot: 'person1', slotLabel: '主叫', sampleCount: 1, distribution: 'random', sharedGroup: 'person_anchor' },
        { slot: 'person2', slotLabel: '被叫', sampleCount: 3, distribution: 'random' },
      ],
    },
  ],
  ...overrides,
});

const createCallReferences = (): DetailTableReference[] => [
  {
    masterTableId: 'table_person',
    masterTableName: '人员表',
    excludeSelfAssociation: true,
    slots: [
      {
        slotKey: 'person1',
        slotLabel: '主叫',
        fieldMappings: [
          { detailFieldId: 'caller_person_id', detailFieldName: '主叫ID', masterFieldId: 'person_id', masterFieldName: '人员ID' },
          { detailFieldId: 'caller_name', detailFieldName: '主叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
          { detailFieldId: 'caller_mobile', detailFieldName: '主叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
        ],
      },
      {
        slotKey: 'person2',
        slotLabel: '被叫',
        fieldMappings: [
          { detailFieldId: 'callee_person_id', detailFieldName: '被叫ID', masterFieldId: 'person_id', masterFieldName: '人员ID' },
          { detailFieldId: 'callee_name', detailFieldName: '被叫姓名', masterFieldId: 'name', masterFieldName: '姓名' },
          { detailFieldId: 'callee_mobile', detailFieldName: '被叫号码', masterFieldId: 'mobile', masterFieldName: '手机号' },
        ],
      },
    ],
  },
];
