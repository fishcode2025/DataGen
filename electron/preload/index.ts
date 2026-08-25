import { contextBridge, ipcRenderer } from 'electron';

import type { AssemblyPlan, DetailTable, ExcelSource, ExportRecord, MasterTable, MasterTableRecord, Project } from '@/types/models';

// App info type
interface AppInfo {
  platform: string;
  versions: {
    electron: string;
    node: string;
    chrome: string;
  };
}

interface DashboardMetrics {
  totalProjects: number;
  totalSources: number;
  totalPlans: number;
  exportSuccessRate: number;
}

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('desktopApi', {
  getAppInfo: (): Promise<{
    platform: string;
    versions: {
      electron: string;
      node: string;
      chrome: string;
    };
  }> =>
    Promise.resolve({
      platform: process.platform,
      versions: {
        electron: process.versions.electron || 'unknown',
        node: process.versions.node || 'unknown',
        chrome: process.versions.chrome || 'unknown',
      },
    }),
  listProjects: (): Promise<Project[]> => ipcRenderer.invoke('projects:list'),
  getProject: (projectId: string): Promise<Project> => ipcRenderer.invoke('projects:get', projectId),
  createProject: (input: { name: string; description?: string }): Promise<Project> => ipcRenderer.invoke('projects:create', input),
  deleteProject: (projectId: string): Promise<void> => ipcRenderer.invoke('projects:delete', projectId),
  updateProject: (projectId: string, input: { name: string; description?: string }): Promise<Project> =>
    ipcRenderer.invoke('projects:update', projectId, input),
  chooseExcelFile: (): Promise<string | null> => ipcRenderer.invoke('files:choose-excel'),
  chooseDirectory: (defaultPath?: string): Promise<string | null> => ipcRenderer.invoke('files:choose-directory', defaultPath),
  listExcelSources: (projectId: string): Promise<ExcelSource[]> => ipcRenderer.invoke('sources:list', projectId),
  getExcelSource: (projectId: string, sourceId: string): Promise<ExcelSource> =>
    ipcRenderer.invoke('sources:get', projectId, sourceId),
  importExcelSource: (input: { projectId: string; filePath: string }): Promise<{
    source: ExcelSource;
    isDuplicateSource: boolean;
  }> => ipcRenderer.invoke('sources:import', input),
  deleteExcelSource: (projectId: string, sourceId: string): Promise<void> =>
    ipcRenderer.invoke('sources:delete', projectId, sourceId),
  listMasterTables: (projectId: string): Promise<MasterTable[]> => ipcRenderer.invoke('masters:list', projectId),
  getMasterTable: (projectId: string, tableId: string): Promise<MasterTable> =>
    ipcRenderer.invoke('masters:get', projectId, tableId),
  createMasterTable: (input: { projectId: string; name: string; description?: string }): Promise<MasterTable> =>
    ipcRenderer.invoke('masters:create', input),
  updateMasterTable: (input: {
    projectId: string;
    tableId: string;
    name: string;
    description?: string;
    status: MasterTable['status'];
    fields: MasterTable['fields'];
    keyConstraints: MasterTable['keyConstraints'];
  }): Promise<MasterTable> => ipcRenderer.invoke('masters:update', input),
  previewMasterTableRecord: (input: {
    fields: MasterTable['fields'];
    keyConstraints?: MasterTable['keyConstraints'];
  }): Promise<MasterTableRecord> => ipcRenderer.invoke('masters:preview-record', input),
  generateMasterTableData: (input: {
    projectId: string;
    tableId: string;
    mode: 'replace' | 'append';
    count: number;
  }): Promise<{ table: MasterTable; records: MasterTableRecord[] }> => ipcRenderer.invoke('masters:generate-data', input),
  listMasterTableRecords: (projectId: string, tableId: string): Promise<MasterTableRecord[]> =>
    ipcRenderer.invoke('masters:list-records', projectId, tableId),
  deleteMasterTable: (projectId: string, tableId: string): Promise<void> =>
    ipcRenderer.invoke('masters:delete', projectId, tableId),
  deriveMasterTable: (input: { projectId: string; sourceId: string; sheetId: string }): Promise<{
    table: MasterTable;
    isExisting: boolean;
  }> => ipcRenderer.invoke('masters:derive', input),
  listDetailTables: (projectId: string): Promise<DetailTable[]> => ipcRenderer.invoke('details:list', projectId),
  getDetailTable: (projectId: string, tableId: string): Promise<DetailTable> =>
    ipcRenderer.invoke('details:get', projectId, tableId),
  createDetailTable: (input: { projectId: string; name: string; description?: string }): Promise<DetailTable> =>
    ipcRenderer.invoke('details:create', input),
  updateDetailTable: (input: {
    projectId: string;
    tableId: string;
    name: string;
    description?: string;
    status: DetailTable['status'];
    fields: DetailTable['fields'];
    references: DetailTable['references'];
  }): Promise<DetailTable> => ipcRenderer.invoke('details:update', input),
  deleteDetailTable: (projectId: string, tableId: string): Promise<void> =>
    ipcRenderer.invoke('details:delete', projectId, tableId),
  deriveDetailTable: (input: { projectId: string; sourceId: string; sheetId: string }): Promise<{
    table: DetailTable;
    isExisting: boolean;
  }> => ipcRenderer.invoke('details:derive', input),
  listAssemblyPlans: (projectId: string): Promise<AssemblyPlan[]> => ipcRenderer.invoke('assembly-plans:list', projectId),
  getAssemblyPlan: (projectId: string, planId: string): Promise<AssemblyPlan> =>
    ipcRenderer.invoke('assembly-plans:get', projectId, planId),
  createAssemblyPlan: (input: {
    projectId: string;
    name: string;
    description?: string;
    status?: AssemblyPlan['status'];
    sheets?: AssemblyPlan['sheets'];
    sharedGroups?: AssemblyPlan['sharedGroups'];
    lastPreviewAt?: string;
    lastExportAt?: string;
  }): Promise<AssemblyPlan> => ipcRenderer.invoke('assembly-plans:create', input),
  updateAssemblyPlan: (input: {
    projectId: string;
    planId: string;
    name: string;
    description?: string;
    status?: AssemblyPlan['status'];
    sheets?: AssemblyPlan['sheets'];
    sharedGroups?: AssemblyPlan['sharedGroups'];
    lastPreviewAt?: string;
    lastExportAt?: string;
  }): Promise<AssemblyPlan> => ipcRenderer.invoke('assembly-plans:update', input),
  generateAssemblyPlanPreview: (input: {
    projectId: string;
    planId: string;
  }): Promise<{
    filePath: string;
    opened: boolean;
    sheetCount: number;
    recordCount: number;
  }> => ipcRenderer.invoke('assembly-plans:preview-file', input),
  exportAssemblyPlanFile: (input: {
    projectId: string;
    planId: string;
    exportDirectory: string;
    fileName: string;
  }): Promise<{
    filePath: string;
    sheetCount: number;
    recordCount: number;
  }> => ipcRenderer.invoke('assembly-plans:export-file', input),
  deleteAssemblyPlan: (projectId: string, planId: string): Promise<void> =>
    ipcRenderer.invoke('assembly-plans:delete', projectId, planId),
  getDashboardMetrics: (): Promise<{
    totalProjects: number;
    totalSources: number;
    totalPlans: number;
    exportSuccessRate: number;
  }> => ipcRenderer.invoke('dashboard:get-metrics'),
  listRecentExportRecords: (limit?: number): Promise<ExportRecord[]> =>
    ipcRenderer.invoke('export-records:list-recent', limit),
  openPath: (targetPath: string): Promise<void> => ipcRenderer.invoke('files:open-path', targetPath),
});
