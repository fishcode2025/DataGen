// 项目类型定义
export interface Project {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  status: 'active' | 'archived';
}

// Excel 来源档案
export interface ExcelSource {
  id: string;
  projectId: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  sheetCount: number;
  sheets: ExcelSheet[];
  summaryHash: string;
  importedAt: string;
  status: 'active' | 'deprecated';
}

export interface ExcelSheet {
  id: string;
  name: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
  tableDefinitionId?: string;
  isDuplicateTableDefinition?: boolean;
}

// 主表定义
export interface MasterTable {
  id: string;
  projectId: string;
  sourceId?: string;
  sourceSheetId?: string;
  sourceSheetDefinitionId?: string;
  name: string;
  description: string;
  status: 'draft' | 'ready';
  fields: FieldRule[];
  keyConstraints: KeyConstraint[];
  recordCount: number;
  lastGeneratedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// 明细表定义
export interface DetailTable {
  id: string;
  projectId: string;
  sourceId?: string;
  sourceSheetId?: string;
  sourceSheetDefinitionId?: string;
  name: string;
  description: string;
  status: 'draft' | 'ready';
  fields: FieldRule[];
  references: DetailTableReference[];
  createdAt: string;
  updatedAt: string;
}

// 明细表对来源主表的引用配置
export interface DetailTableReference {
  masterTableId: string;
  masterTableName: string;
  excludeSelfAssociation?: boolean;
  slots: ReferenceSlot[];
}

// 槽位是一组必须来自同一条主记录的字段绑定
export interface ReferenceSlot {
  slotKey: string;
  slotLabel: string;
  fieldMappings: ReferenceFieldMapping[];
}

export interface ReferenceFieldMapping {
  detailFieldId: string;
  detailFieldName: string;
  masterFieldId: string;
  masterFieldName: string;
}

// 运行时会把持久化配置编译成扁平 RelationBinding，供生成引擎逐槽执行
export interface RelationBinding {
  id: string;
  detailTableId: string;
  masterTableId: string;
  masterTableName: string;
  slotKey: string;
  slotLabel: string;
  selectionMode: 'single';
  excludeSelfAssociation: boolean;
  fieldMappings: ReferenceFieldMapping[];
}

// 字段规则
export interface FieldRule {
  id: string;
  name: string;
  type: 'string' | 'number' | 'boolean';
  strategy:
    | 'name'
    | 'faker'
    | 'random_int'
    | 'random_decimal'
    | 'enum_pick'
    | 'date_range'
    | 'sequence'
    | 'reference'
    | 'mock'
    | 'random'
    | 'expression'
    | 'chinese_seq_text'
    | 'boolean'
    | 'fixed_digit';
  strategyConfig: Record<string, unknown>;
  nullable: boolean;
  unique: boolean;
  order: number;
}

export interface MasterTableRecord {
  rowId: string;
  rowNumber: number;
  values: Record<string, unknown>;
}

// 键约束
export interface KeyConstraint {
  id: string;
  type: 'primary' | 'unique' | 'index';
  fields: string[];
}

// 装配计划
export interface AssemblyPlan {
  id: string;
  projectId: string;
  name: string;
  description: string;
  status: 'draft' | 'ready';
  sheets: PlanSheet[];
  sharedGroups: SharedGroup[];
  lastPreviewAt?: string;
  lastExportAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlanSheet {
  id: string;
  tableId: string;
  tableName: string;
  tableType: 'master' | 'detail';
  sheetName: string;
  order: number;
  expandMode: 'flat' | 'nested' | 'grouped';
  /** 生成数量：最终生成多少条明细数据（全局配置） */
  generationCount: number;
  /** 槽位取样配置：每个槽位独立的取样参数（仅明细表需要） */
  slotSampling?: SlotSamplingConfig[];
}

export interface SlotSamplingConfig {
  /** 槽位标识，对应明细表引用配置中的 slotKey */
  slot: string;
  /** 槽位标签，用于 UI 展示（如"主叫"、"被叫"） */
  slotLabel: string;
  /** 槽位取样数量：从主表中取几条数据作为该槽位的映射范围 */
  sampleCount: number;
  /** 取样分布方式：如何从主表中抽取样本 */
  distribution: 'uniform' | 'normal' | 'random';
  /** 共享组名称：只有 sampleCount=1 时才能配置，用于跨 sheet 锚定同一条主记录 */
  sharedGroup?: string;
}

export interface SharedGroup {
  id: string;
  name: string;
  description: string;
  sheetIds: string[];
}

// 导出记录
export interface ExportRecord {
  id: string;
  planId: string;
  planName: string;
  projectId: string;
  fileName: string;
  filePath: string;
  fileSize: number;
  recordCount: number;
  exportedAt: string;
  status: 'success' | 'failed';
}
