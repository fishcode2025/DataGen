"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("desktopApi", {
  getAppInfo: () => Promise.resolve({
    platform: process.platform,
    versions: {
      electron: process.versions.electron || "unknown",
      node: process.versions.node || "unknown",
      chrome: process.versions.chrome || "unknown"
    }
  }),
  listProjects: () => electron.ipcRenderer.invoke("projects:list"),
  getProject: (projectId) => electron.ipcRenderer.invoke("projects:get", projectId),
  createProject: (input) => electron.ipcRenderer.invoke("projects:create", input),
  deleteProject: (projectId) => electron.ipcRenderer.invoke("projects:delete", projectId),
  updateProject: (projectId, input) => electron.ipcRenderer.invoke("projects:update", projectId, input),
  chooseExcelFile: () => electron.ipcRenderer.invoke("files:choose-excel"),
  chooseDirectory: (defaultPath) => electron.ipcRenderer.invoke("files:choose-directory", defaultPath),
  listExcelSources: (projectId) => electron.ipcRenderer.invoke("sources:list", projectId),
  getExcelSource: (projectId, sourceId) => electron.ipcRenderer.invoke("sources:get", projectId, sourceId),
  importExcelSource: (input) => electron.ipcRenderer.invoke("sources:import", input),
  deleteExcelSource: (projectId, sourceId) => electron.ipcRenderer.invoke("sources:delete", projectId, sourceId),
  listMasterTables: (projectId) => electron.ipcRenderer.invoke("masters:list", projectId),
  getMasterTable: (projectId, tableId) => electron.ipcRenderer.invoke("masters:get", projectId, tableId),
  createMasterTable: (input) => electron.ipcRenderer.invoke("masters:create", input),
  updateMasterTable: (input) => electron.ipcRenderer.invoke("masters:update", input),
  previewMasterTableRecord: (input) => electron.ipcRenderer.invoke("masters:preview-record", input),
  generateMasterTableData: (input) => electron.ipcRenderer.invoke("masters:generate-data", input),
  listMasterTableRecords: (projectId, tableId) => electron.ipcRenderer.invoke("masters:list-records", projectId, tableId),
  deleteMasterTable: (projectId, tableId) => electron.ipcRenderer.invoke("masters:delete", projectId, tableId),
  deriveMasterTable: (input) => electron.ipcRenderer.invoke("masters:derive", input),
  listDetailTables: (projectId) => electron.ipcRenderer.invoke("details:list", projectId),
  getDetailTable: (projectId, tableId) => electron.ipcRenderer.invoke("details:get", projectId, tableId),
  createDetailTable: (input) => electron.ipcRenderer.invoke("details:create", input),
  updateDetailTable: (input) => electron.ipcRenderer.invoke("details:update", input),
  deleteDetailTable: (projectId, tableId) => electron.ipcRenderer.invoke("details:delete", projectId, tableId),
  deriveDetailTable: (input) => electron.ipcRenderer.invoke("details:derive", input),
  listAssemblyPlans: (projectId) => electron.ipcRenderer.invoke("assembly-plans:list", projectId),
  getAssemblyPlan: (projectId, planId) => electron.ipcRenderer.invoke("assembly-plans:get", projectId, planId),
  createAssemblyPlan: (input) => electron.ipcRenderer.invoke("assembly-plans:create", input),
  updateAssemblyPlan: (input) => electron.ipcRenderer.invoke("assembly-plans:update", input),
  generateAssemblyPlanPreview: (input) => electron.ipcRenderer.invoke("assembly-plans:preview-file", input),
  exportAssemblyPlanFile: (input) => electron.ipcRenderer.invoke("assembly-plans:export-file", input),
  deleteAssemblyPlan: (projectId, planId) => electron.ipcRenderer.invoke("assembly-plans:delete", projectId, planId),
  getDashboardMetrics: () => electron.ipcRenderer.invoke("dashboard:get-metrics"),
  listRecentExportRecords: (limit) => electron.ipcRenderer.invoke("export-records:list-recent", limit),
  openPath: (targetPath) => electron.ipcRenderer.invoke("files:open-path", targetPath)
});
