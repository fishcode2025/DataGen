import type {
  Project,
  ExcelSource,
  MasterTable,
  DetailTable,
  AssemblyPlan,
  ExportRecord,
} from '@/types/models';

// 示例项目
export const mockProjects: Project[] = [
  {
    id: 'proj-001',
    name: '人员通话模拟',
    description: '模拟人员基础信息与通话记录的关联数据生成',
    createdAt: '2024-01-15T10:30:00Z',
    updatedAt: '2024-01-20T14:20:00Z',
    status: 'active',
  },
  {
    id: 'proj-002',
    name: '交易与风控样本',
    description: '交易流水与风控指标的模拟数据',
    createdAt: '2024-01-18T09:00:00Z',
    updatedAt: '2024-01-19T11:08:00Z',
    status: 'active',
  },
  {
    id: 'proj-003',
    name: '客服工单画像',
    description: '客服人员与工单处理的模拟数据',
    createdAt: '2024-01-10T16:45:00Z',
    updatedAt: '2024-01-12T20:31:00Z',
    status: 'active',
  },
];

// 当前活跃项目
export const currentProject = mockProjects[0];

// Excel 来源档案
export const mockExcelSources: ExcelSource[] = [
  {
    id: 'src-001',
    projectId: 'proj-001',
    fileName: '人员通话模板.xlsx',
    filePath: '/Users/demo/Documents/人员通话模板.xlsx',
    fileSize: 24576,
    sheetCount: 2,
    sheets: [
      {
        id: 'sheet-001',
        name: '人员基础',
        rowCount: 150,
        columnCount: 8,
        headers: ['姓名', '手机号', '身份证号', '地址', '职业', '年龄', '性别', '注册时间'],
      },
      {
        id: 'sheet-002',
        name: '通话记录',
        rowCount: 500,
        columnCount: 6,
        headers: ['通话ID', '主叫号码', '被叫号码', '通话时长', '通话时间', '通话类型'],
      },
    ],
    summaryHash: 'a1b2c3d4e5f6',
    importedAt: '2024-01-15T10:35:00Z',
    status: 'active',
  },
  {
    id: 'src-002',
    projectId: 'proj-001',
    fileName: '交易数据模板.xlsx',
    filePath: '/Users/demo/Documents/交易数据模板.xlsx',
    fileSize: 18432,
    sheetCount: 1,
    sheets: [
      {
        id: 'sheet-003',
        name: '交易流水',
        rowCount: 200,
        columnCount: 7,
        headers: ['交易ID', '用户ID', '交易金额', '交易类型', '交易时间', '交易状态', '备注'],
      },
    ],
    summaryHash: 'b2c3d4e5f6g7',
    importedAt: '2024-01-16T11:20:00Z',
    status: 'active',
  },
];

// 主表定义
export const mockMasterTables: MasterTable[] = [
  {
    id: 'master-001',
    projectId: 'proj-001',
    sourceId: 'src-001',
    sourceSheetId: 'sheet-001',
    name: '人员主表',
    description: '从人员基础sheet派生的主表',
    status: 'ready',
    fields: [
      {
        id: 'field-001',
        name: '姓名',
        type: 'string',
        strategy: 'mock',
        strategyConfig: { provider: 'name' },
        nullable: false,
        unique: false,
        order: 1,
      },
      {
        id: 'field-002',
        name: '手机号',
        type: 'string',
        strategy: 'mock',
        strategyConfig: { provider: 'phone' },
        nullable: false,
        unique: true,
        order: 2,
      },
      {
        id: 'field-003',
        name: '身份证号',
        type: 'string',
        strategy: 'mock',
        strategyConfig: { provider: 'idCard' },
        nullable: false,
        unique: true,
        order: 3,
      },
      {
        id: 'field-004',
        name: '地址',
        type: 'string',
        strategy: 'mock',
        strategyConfig: { provider: 'address' },
        nullable: true,
        unique: false,
        order: 4,
      },
    ],
    keyConstraints: [
      { id: 'pk-001', type: 'primary', fields: ['field-002'] },
      { id: 'uq-001', type: 'unique', fields: ['field-003'] },
    ],
    recordCount: 100,
    lastGeneratedAt: '2024-01-18T16:30:00Z',
    createdAt: '2024-01-15T11:00:00Z',
    updatedAt: '2024-01-18T16:30:00Z',
  },
  {
    id: 'master-002',
    projectId: 'proj-001',
    name: '账户主表',
    description: '手工创建的账户信息主表',
    status: 'draft',
    fields: [
      {
        id: 'field-005',
        name: '账户ID',
        type: 'string',
        strategy: 'sequence',
        strategyConfig: { prefix: 'ACC', start: 10001 },
        nullable: false,
        unique: true,
        order: 1,
      },
      {
        id: 'field-006',
        name: '账户类型',
        type: 'string',
        strategy: 'random',
        strategyConfig: { values: ['储蓄', '信用卡', '理财'] },
        nullable: false,
        unique: false,
        order: 2,
      },
    ],
    keyConstraints: [{ id: 'pk-002', type: 'primary', fields: ['field-005'] }],
    recordCount: 0,
    createdAt: '2024-01-17T09:00:00Z',
    updatedAt: '2024-01-17T09:00:00Z',
  },
];

// 明细表定义
export const mockDetailTables: DetailTable[] = [
  {
    id: 'detail-001',
    projectId: 'proj-001',
    sourceId: 'src-001',
    sourceSheetId: 'sheet-002',
    name: '通话明细表',
    description: '从通话记录sheet派生的明细表',
    status: 'ready',
    fields: [
      {
        id: 'field-007',
        name: '通话ID',
        type: 'string',
        strategy: 'sequence',
        strategyConfig: { prefix: 'CALL', start: 1 },
        nullable: false,
        unique: true,
        order: 1,
      },
      {
        id: 'field-008',
        name: '通话时长',
        type: 'number',
        strategy: 'random',
        strategyConfig: { min: 10, max: 3600 },
        nullable: false,
        unique: false,
        order: 2,
      },
      {
        id: 'field-009',
        name: '通话类型',
        type: 'string',
        strategy: 'random',
        strategyConfig: { values: ['本地', '长途', '漫游'] },
        nullable: false,
        unique: false,
        order: 3,
      },
    ],
    references: [
      {
        masterTableId: 'master-001',
        masterTableName: '人员主表',
        excludeSelfAssociation: true,
        slots: [
          {
            slotKey: 'person1',
            slotLabel: '主叫',
            fieldMappings: [
              { detailFieldId: 'field-010', detailFieldName: '主叫号码', masterFieldId: 'field-002', masterFieldName: '手机号' },
            ],
          },
          {
            slotKey: 'person2',
            slotLabel: '被叫',
            fieldMappings: [
              { detailFieldId: 'field-011', detailFieldName: '被叫号码', masterFieldId: 'field-002', masterFieldName: '手机号' },
            ],
          },
        ],
      },
    ],
    createdAt: '2024-01-15T14:00:00Z',
    updatedAt: '2024-01-19T10:30:00Z',
  },
  {
    id: 'detail-002',
    projectId: 'proj-001',
    name: '交易明细表',
    description: '手工创建的交易明细表',
    status: 'draft',
    fields: [
      {
        id: 'field-012',
        name: '交易ID',
        type: 'string',
        strategy: 'sequence',
        strategyConfig: { prefix: 'TRX', start: 100001 },
        nullable: false,
        unique: true,
        order: 1,
      },
      {
        id: 'field-013',
        name: '交易金额',
        type: 'number',
        strategy: 'random',
        strategyConfig: { min: 1, max: 100000, decimals: 2 },
        nullable: false,
        unique: false,
        order: 2,
      },
    ],
    references: [
      {
        masterTableId: 'master-002',
        masterTableName: '账户主表',
        slots: [
          {
            slotKey: 'account',
            slotLabel: '账户',
            fieldMappings: [
              { detailFieldId: 'field-014', detailFieldName: '账户ID', masterFieldId: 'field-005', masterFieldName: '账户ID' },
            ],
          },
        ],
      },
    ],
    createdAt: '2024-01-17T14:30:00Z',
    updatedAt: '2024-01-17T14:30:00Z',
  },
];

// 装配计划
export const mockAssemblyPlans: AssemblyPlan[] = [
  {
    id: 'plan-001',
    projectId: 'proj-001',
    name: '人员-通话-交易装配',
    description: '将人员主表、通话明细、交易明细组合成多sheet输出',
    status: 'ready',
    sheets: [
      {
        id: 'ps-001',
        tableId: 'master-001',
        tableName: '人员主表',
        tableType: 'master',
        sheetName: '人员信息',
        order: 1,
        expandMode: 'flat',
        generationCount: 1,
      },
      {
        id: 'ps-002',
        tableId: 'detail-001',
        tableName: '通话明细表',
        tableType: 'detail',
        sheetName: '通话记录',
        order: 2,
        expandMode: 'nested',
        generationCount: 20,
        slotSampling: [
          { slot: 'slot1', slotLabel: '主叫', sampleCount: 20, distribution: 'random' },
          { slot: 'slot2', slotLabel: '被叫', sampleCount: 20, distribution: 'random' },
        ],
      },
      {
        id: 'ps-003',
        tableId: 'detail-002',
        tableName: '交易明细表',
        tableType: 'detail',
        sheetName: '交易流水',
        order: 3,
        expandMode: 'flat',
        generationCount: 15,
        slotSampling: [
          { slot: 'slot1', slotLabel: '发起人', sampleCount: 15, distribution: 'uniform' },
        ],
      },
    ],
    sharedGroups: [
      { id: 'sg-001', name: 'person_anchor', description: '人员锚定组', sheetIds: ['ps-001', 'ps-002'] },
    ],
    lastPreviewAt: '2024-01-20T10:00:00Z',
    lastExportAt: '2024-01-20T14:20:00Z',
    createdAt: '2024-01-16T09:00:00Z',
    updatedAt: '2024-01-20T14:20:00Z',
  },
  {
    id: 'plan-002',
    projectId: 'proj-001',
    name: '人员-短信装配',
    description: '简化版人员与短信关联输出',
    status: 'draft',
    sheets: [
      {
        id: 'ps-004',
        tableId: 'master-001',
        tableName: '人员主表',
        tableType: 'master',
        sheetName: '人员基础',
        order: 1,
        expandMode: 'flat',
        generationCount: 1,
      },
    ],
    sharedGroups: [{ id: 'sg-002', name: 'sms_anchor', description: '短信锚定组', sheetIds: ['ps-004'] }],
    createdAt: '2024-01-18T11:00:00Z',
    updatedAt: '2024-01-18T11:00:00Z',
  },
];

// 导出记录
export const mockExportRecords: ExportRecord[] = [
  {
    id: 'exp-001',
    planId: 'plan-001',
    planName: '人员-通话-交易装配',
    projectId: 'proj-001',
    fileName: '人员通话交易数据_20240120.xlsx',
    filePath: '/Users/demo/Exports/人员通话交易数据_20240120.xlsx',
    fileSize: 45678,
    recordCount: 1500,
    exportedAt: '2024-01-20T14:20:00Z',
    status: 'success',
  },
  {
    id: 'exp-002',
    planId: 'plan-001',
    planName: '人员-通话-交易装配',
    projectId: 'proj-001',
    fileName: '人员通话交易数据_20240119.xlsx',
    filePath: '/Users/demo/Exports/人员通话交易数据_20240119.xlsx',
    fileSize: 42300,
    recordCount: 1400,
    exportedAt: '2024-01-19T16:30:00Z',
    status: 'success',
  },
];

// 统计指标
export const mockMetrics = {
  totalProjects: 12,
  activeProjects: 4,
  totalSources: 38,
  totalMasterTables: 24,
  totalDetailTables: 31,
  totalPlans: 9,
  totalExports: 156,
  exportSuccessRate: 96,
};
