interface AppInfo {
  name: string;
  shell: string;
  platform: string;
  versions: {
    electron: string;
    chrome: string;
    node: string;
  };
}

interface CreateProjectInput {
  name: string;
  description?: string;
}

interface ImportExcelSourceInput {
  projectId: string;
  filePath: string;
}

interface ImportExcelSourceResult {
  source: import('@/types/models').ExcelSource;
  isDuplicateSource: boolean;
}

interface CreateTableDefinitionInput {
  projectId: string;
  name: string;
  description?: string;
}

interface UpdateMasterTableInput {
  projectId: string;
  tableId: string;
  name: string;
  description?: string;
  status: import('@/types/models').MasterTable['status'];
  fields: import('@/types/models').MasterTable['fields'];
  keyConstraints: import('@/types/models').MasterTable['keyConstraints'];
}

interface PreviewMasterTableRecordInput {
  fields: import('@/types/models').MasterTable['fields'];
  keyConstraints?: import('@/types/models').MasterTable['keyConstraints'];
}

interface GenerateMasterTableDataInput {
  projectId: string;
  tableId: string;
  mode: 'replace' | 'append';
  count: number;
}

interface GenerateMasterTableDataResult {
  table: import('@/types/models').MasterTable;
  records: import('@/types/models').MasterTableRecord[];
}

interface UpdateDetailTableInput {
  projectId: string;
  tableId: string;
  name: string;
  description?: string;
  status: import('@/types/models').DetailTable['status'];
  fields: import('@/types/models').DetailTable['fields'];
  references: import('@/types/models').DetailTable['references'];
}

interface DeriveTableDefinitionInput {
  projectId: string;
  sourceId: string;
  sheetId: string;
}

interface DeriveMasterTableResult {
  table: import('@/types/models').MasterTable;
  isExisting: boolean;
}

interface DeriveDetailTableResult {
  table: import('@/types/models').DetailTable;
  isExisting: boolean;
}

interface CreateAssemblyPlanInput {
  projectId: string;
  name: string;
  description?: string;
  status?: import('@/types/models').AssemblyPlan['status'];
  sheets?: import('@/types/models').AssemblyPlan['sheets'];
  sharedGroups?: import('@/types/models').AssemblyPlan['sharedGroups'];
  lastPreviewAt?: string;
  lastExportAt?: string;
}

interface UpdateAssemblyPlanInput extends CreateAssemblyPlanInput {
  planId: string;
}

interface GenerateAssemblyPlanPreviewInput {
  projectId: string;
  planId: string;
}

interface GenerateAssemblyPlanPreviewResult {
  filePath: string;
  opened: boolean;
  sheetCount: number;
  recordCount: number;
}

interface GenerateAssemblyPlanExportInput {
  projectId: string;
  planId: string;
  exportDirectory: string;
  fileName: string;
}

interface GenerateAssemblyPlanExportResult {
  filePath: string;
  sheetCount: number;
  recordCount: number;
}

interface DashboardMetrics {
  totalProjects: number;
  totalSources: number;
  totalPlans: number;
  exportSuccessRate: number;
}

interface Window {
  desktopApi: {
    getAppInfo: () => Promise<AppInfo>;
    listProjects: () => Promise<import('@/types/models').Project[]>;
    getProject: (projectId: string) => Promise<import('@/types/models').Project>;
    createProject: (input: CreateProjectInput) => Promise<import('@/types/models').Project>;
    deleteProject: (projectId: string) => Promise<void>;
    updateProject: (projectId: string, input: CreateProjectInput) => Promise<import('@/types/models').Project>;
    chooseExcelFile: () => Promise<string | null>;
    chooseDirectory: (defaultPath?: string) => Promise<string | null>;
    listExcelSources: (projectId: string) => Promise<import('@/types/models').ExcelSource[]>;
    getExcelSource: (
      projectId: string,
      sourceId: string,
    ) => Promise<import('@/types/models').ExcelSource>;
    importExcelSource: (input: ImportExcelSourceInput) => Promise<ImportExcelSourceResult>;
    deleteExcelSource: (projectId: string, sourceId: string) => Promise<void>;
    listMasterTables: (projectId: string) => Promise<import('@/types/models').MasterTable[]>;
    getMasterTable: (projectId: string, tableId: string) => Promise<import('@/types/models').MasterTable>;
    createMasterTable: (input: CreateTableDefinitionInput) => Promise<import('@/types/models').MasterTable>;
    updateMasterTable: (input: UpdateMasterTableInput) => Promise<import('@/types/models').MasterTable>;
    previewMasterTableRecord: (input: PreviewMasterTableRecordInput) => Promise<import('@/types/models').MasterTableRecord>;
    generateMasterTableData: (input: GenerateMasterTableDataInput) => Promise<GenerateMasterTableDataResult>;
    listMasterTableRecords: (projectId: string, tableId: string) => Promise<import('@/types/models').MasterTableRecord[]>;
    deleteMasterTable: (projectId: string, tableId: string) => Promise<void>;
    deriveMasterTable: (input: DeriveTableDefinitionInput) => Promise<DeriveMasterTableResult>;
    listDetailTables: (projectId: string) => Promise<import('@/types/models').DetailTable[]>;
    getDetailTable: (projectId: string, tableId: string) => Promise<import('@/types/models').DetailTable>;
    createDetailTable: (input: CreateTableDefinitionInput) => Promise<import('@/types/models').DetailTable>;
    updateDetailTable: (input: UpdateDetailTableInput) => Promise<import('@/types/models').DetailTable>;
    deleteDetailTable: (projectId: string, tableId: string) => Promise<void>;
    deriveDetailTable: (input: DeriveTableDefinitionInput) => Promise<DeriveDetailTableResult>;
    listAssemblyPlans: (projectId: string) => Promise<import('@/types/models').AssemblyPlan[]>;
    getAssemblyPlan: (projectId: string, planId: string) => Promise<import('@/types/models').AssemblyPlan>;
    createAssemblyPlan: (input: CreateAssemblyPlanInput) => Promise<import('@/types/models').AssemblyPlan>;
    updateAssemblyPlan: (input: UpdateAssemblyPlanInput) => Promise<import('@/types/models').AssemblyPlan>;
    generateAssemblyPlanPreview: (input: GenerateAssemblyPlanPreviewInput) => Promise<GenerateAssemblyPlanPreviewResult>;
    exportAssemblyPlanFile: (input: GenerateAssemblyPlanExportInput) => Promise<GenerateAssemblyPlanExportResult>;
    deleteAssemblyPlan: (projectId: string, planId: string) => Promise<void>;
    getDashboardMetrics: () => Promise<DashboardMetrics>;
    listRecentExportRecords: (limit?: number) => Promise<import('@/types/models').ExportRecord[]>;
    openPath: (targetPath: string) => Promise<void>;
  };
}
