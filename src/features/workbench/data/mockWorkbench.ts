export const metrics = [
  {
    label: '项目总数',
    value: '12',
    caption: '最近 7 天有 4 个项目仍在活跃编辑',
  },
  {
    label: '来源档案',
    value: '38',
    caption: '结构摘要已录入，可继续做复用提示',
  },
  {
    label: '装配计划',
    value: '9',
    caption: '当前先做预览与导出的统一执行流',
  },
  {
    label: '导出成功率',
    value: '96%',
    caption: '预留给后续后台任务与执行历史统计',
  },
];

export const projects = [
  {
    name: '人员通话模拟',
    owner: 'Data Lab',
    status: '进行中',
    updatedAt: '今天 14:20',
    sheets: 3,
  },
  {
    name: '交易与风控样本',
    owner: 'Ops Team',
    status: '待配置',
    updatedAt: '今天 11:08',
    sheets: 5,
  },
  {
    name: '客服工单画像',
    owner: 'Insight',
    status: '已导出',
    updatedAt: '昨天 20:31',
    sheets: 4,
  },
];

export const timeline = [
  '导入 Excel 后先登记来源档案，再决定是否派生主表与明细表。',
  '主表结果默认入库，明细表结果默认只做预览与导出。',
  '装配计划负责多 sheet 展开与共享槽位，不回写领域配置。',
];

export const planRows = [
  {
    key: 'assembly-001',
    plan: '人员-通话-交易装配',
    relationMode: '1对N',
    sheets: '3 个 sheet',
    sharedGroup: 'person_anchor',
    result: '最近预览成功',
  },
  {
    key: 'assembly-002',
    plan: '人员-短信装配',
    relationMode: 'N对N',
    sheets: '2 个 sheet',
    sharedGroup: 'sms_anchor',
    result: '等待配置槽位',
  },
];
