import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';

import { createAssemblyPlanService } from './services/assemblyPlanService';
import { createAssemblyPreviewService } from './services/assemblyPreviewService';
import { createDashboardMetricsService } from './services/dashboardMetricsService';
import { createExcelSourceService } from './services/excelSourceService';
import { createExportRecordService } from './services/exportRecordService';
import { createProjectService, getProjectDatabasePath } from './services/projectService';
import { createTableDefinitionService } from './services/tableDefinitionService';

const isDev = !app.isPackaged;
const shouldQuitOnLastWindowClosed = isDev || process.platform !== 'darwin';
let projectService: ReturnType<typeof createProjectService> | null = null;
let excelSourceService: ReturnType<typeof createExcelSourceService> | null = null;
let tableDefinitionService: ReturnType<typeof createTableDefinitionService> | null = null;
let assemblyPlanService: ReturnType<typeof createAssemblyPlanService> | null = null;
let assemblyPreviewService: ReturnType<typeof createAssemblyPreviewService> | null = null;
let exportRecordService: ReturnType<typeof createExportRecordService> | null = null;
let dashboardMetricsService: ReturnType<typeof createDashboardMetricsService> | null = null;

const createWindow = () => {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const rendererUrl = process.env.ELECTRON_RENDERER_URL;

  if (isDev) {
    if (!rendererUrl) {
      throw new Error(
        'Missing ELECTRON_RENDERER_URL in development mode. Refusing to fall back to a stale dist build.',
      );
    }

    void mainWindow.loadURL(rendererUrl);
    return;
  }

  void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
};

app.whenReady().then(() => {
  const dbPath = getProjectDatabasePath(app.getPath('userData'));

  projectService = createProjectService({
    dbPath,
  });
  excelSourceService = createExcelSourceService({ dbPath });
  tableDefinitionService = createTableDefinitionService({ dbPath });
  assemblyPlanService = createAssemblyPlanService({ dbPath });
  assemblyPreviewService = createAssemblyPreviewService({
    assemblyPlanService,
    tableDefinitionService,
    openFile: async (filePath: string) => {
      const errorMessage = await shell.openPath(filePath);
      if (errorMessage) {
        throw new Error(errorMessage);
      }
    },
    tempDirectory: app.getPath('temp'),
    previewExportDirectory: path.join(app.getAppPath(), 'Preview_Exports'),
  });
  exportRecordService = createExportRecordService({ dbPath });
  dashboardMetricsService = createDashboardMetricsService({ dbPath });

  ipcMain.handle('projects:list', () => {
    return projectService?.listProjects() ?? [];
  });

  ipcMain.handle('projects:get', (_event, projectId: string) => {
    if (!projectService) {
      throw new Error('项目服务尚未初始化。');
    }

    return projectService.getProject(projectId);
  });

  ipcMain.handle('projects:create', (_event, input: { name: string; description?: string }) => {
    if (!projectService) {
      throw new Error('项目服务尚未初始化。');
    }

    return projectService.createProject(input);
  });

  ipcMain.handle('projects:delete', (_event, projectId: string) => {
    if (!projectService) {
      throw new Error('项目服务尚未初始化。');
    }

    projectService.deleteProject(projectId);
  });

  ipcMain.handle('projects:update', (_event, projectId: string, input: { name: string; description?: string }) => {
    if (!projectService) {
      throw new Error('项目服务尚未初始化。');
    }

    return projectService.updateProject(projectId, input);
  });

  ipcMain.handle('sources:list', (_event, projectId: string) => {
    if (!excelSourceService) {
      throw new Error('Excel 来源服务尚未初始化。');
    }

    return excelSourceService.listSources(projectId);
  });

  ipcMain.handle('sources:get', (_event, projectId: string, sourceId: string) => {
    if (!excelSourceService) {
      throw new Error('Excel 来源服务尚未初始化。');
    }

    return excelSourceService.getSource(projectId, sourceId);
  });

  ipcMain.handle('sources:import', async (_event, input: { projectId: string; filePath: string }) => {
    if (!excelSourceService) {
      throw new Error('Excel 来源服务尚未初始化。');
    }

    return excelSourceService.importSource(input);
  });

  ipcMain.handle('sources:delete', (_event, projectId: string, sourceId: string) => {
    if (!excelSourceService) {
      throw new Error('Excel 来源服务尚未初始化。');
    }

    excelSourceService.deleteSource(projectId, sourceId);
  });

  ipcMain.handle('masters:list', (_event, projectId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.listMasterTables(projectId);
  });

  ipcMain.handle('masters:get', (_event, projectId: string, tableId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.getMasterTable(projectId, tableId);
  });

  ipcMain.handle('masters:create', (_event, input: { projectId: string; name: string; description?: string }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.createMasterTable(input);
  });

  ipcMain.handle('masters:update', (_event, input: {
    projectId: string;
    tableId: string;
    name: string;
    description?: string;
    status: 'draft' | 'ready';
    fields: unknown[];
    keyConstraints: unknown[];
  }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.updateMasterTable(input as never);
  });

  ipcMain.handle('masters:preview-record', (_event, input: {
    fields: unknown[];
    keyConstraints?: unknown[];
  }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.previewMasterTableRecord(input as never);
  });

  ipcMain.handle('masters:generate-data', (_event, input: {
    projectId: string;
    tableId: string;
    mode: 'replace' | 'append';
    count: number;
  }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.generateMasterTableData(input);
  });

  ipcMain.handle('masters:list-records', (_event, projectId: string, tableId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.listMasterTableRecords(projectId, tableId);
  });

  ipcMain.handle('masters:delete', (_event, projectId: string, tableId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.deleteMasterTable(projectId, tableId);
  });

  ipcMain.handle('masters:derive', (_event, input: { projectId: string; sourceId: string; sheetId: string }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.deriveMasterTable(input);
  });

  ipcMain.handle('details:list', (_event, projectId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.listDetailTables(projectId);
  });

  ipcMain.handle('details:get', (_event, projectId: string, tableId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.getDetailTable(projectId, tableId);
  });

  ipcMain.handle('details:create', (_event, input: { projectId: string; name: string; description?: string }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.createDetailTable(input);
  });

  ipcMain.handle('details:update', (_event, input: {
    projectId: string;
    tableId: string;
    name: string;
    description?: string;
    status: 'draft' | 'ready';
    fields: unknown[];
    references: unknown[];
  }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.updateDetailTable(input as never);
  });

  ipcMain.handle('details:delete', (_event, projectId: string, tableId: string) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.deleteDetailTable(projectId, tableId);
  });

  ipcMain.handle('details:derive', (_event, input: { projectId: string; sourceId: string; sheetId: string }) => {
    if (!tableDefinitionService) {
      throw new Error('表定义服务尚未初始化。');
    }

    return tableDefinitionService.deriveDetailTable(input);
  });

  ipcMain.handle('assembly-plans:list', (_event, projectId: string) => {
    if (!assemblyPlanService) {
      throw new Error('装配计划服务尚未初始化。');
    }

    return assemblyPlanService.listAssemblyPlans(projectId);
  });

  ipcMain.handle('assembly-plans:get', (_event, projectId: string, planId: string) => {
    if (!assemblyPlanService) {
      throw new Error('装配计划服务尚未初始化。');
    }

    return assemblyPlanService.getAssemblyPlan(projectId, planId);
  });

  ipcMain.handle('assembly-plans:create', (_event, input: {
    projectId: string;
    name: string;
    description?: string;
    status?: 'draft' | 'ready';
    sheets?: unknown[];
    sharedGroups?: unknown[];
    lastPreviewAt?: string;
    lastExportAt?: string;
  }) => {
    if (!assemblyPlanService) {
      throw new Error('装配计划服务尚未初始化。');
    }

    return assemblyPlanService.createAssemblyPlan(input as never);
  });

  ipcMain.handle('assembly-plans:update', (_event, input: {
    projectId: string;
    planId: string;
    name: string;
    description?: string;
    status?: 'draft' | 'ready';
    sheets?: unknown[];
    sharedGroups?: unknown[];
    lastPreviewAt?: string;
    lastExportAt?: string;
  }) => {
    if (!assemblyPlanService) {
      throw new Error('装配计划服务尚未初始化。');
    }

    return assemblyPlanService.updateAssemblyPlan(input as never);
  });

  ipcMain.handle('assembly-plans:delete', (_event, projectId: string, planId: string) => {
    if (!assemblyPlanService) {
      throw new Error('装配计划服务尚未初始化。');
    }

    assemblyPlanService.deleteAssemblyPlan(projectId, planId);
  });

  ipcMain.handle('assembly-plans:preview-file', async (_event, input: {
    projectId: string;
    planId: string;
  }) => {
    if (!assemblyPreviewService) {
      throw new Error('装配计划预览服务尚未初始化。');
    }

    return assemblyPreviewService.generatePreview(input);
  });

  ipcMain.handle('assembly-plans:export-file', async (_event, input: {
    projectId: string;
    planId: string;
    exportDirectory: string;
    fileName: string;
  }) => {
    if (!assemblyPreviewService) {
      throw new Error('装配计划导出服务尚未初始化。');
    }

    const result = await assemblyPreviewService.exportFile(input);

    // Persist export record
    if (result && exportRecordService) {
      const plan = assemblyPlanService?.getAssemblyPlan(input.projectId, input.planId);
      exportRecordService.createRecord({
        planId: input.planId,
        planName: plan?.name ?? input.planId,
        projectId: input.projectId,
        fileName: input.fileName,
        filePath: result.filePath,
        fileSize: 0, // fileSize not available in export result
        recordCount: result.recordCount,
        status: 'success',
      });
    }

    return result;
  });

  ipcMain.handle('dashboard:get-metrics', () => {
    if (!dashboardMetricsService) {
      throw new Error('仪表盘指标服务尚未初始化。');
    }

    return dashboardMetricsService.getMetrics();
  });

  ipcMain.handle('export-records:list-recent', (_event, limit?: number) => {
    if (!exportRecordService) {
      throw new Error('导出记录服务尚未初始化。');
    }

    return exportRecordService.listRecentRecords(limit ?? 10);
  });

  ipcMain.handle('files:open-path', async (_event, targetPath: string) => {
    const errorMessage = await shell.openPath(targetPath);
    if (errorMessage) {
      throw new Error(errorMessage);
    }
  });

  ipcMain.handle('files:choose-directory', async (_event, defaultPath?: string) => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      defaultPath,
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0];
  });

  ipcMain.handle('files:choose-excel', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        {
          name: 'Excel 文件',
          extensions: ['xlsx'],
        },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0];
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (shouldQuitOnLastWindowClosed) {
    app.quit();
  }
});

app.on('before-quit', () => {
  assemblyPreviewService = null;
  assemblyPlanService?.close();
  assemblyPlanService = null;
  tableDefinitionService?.close();
  tableDefinitionService = null;
  excelSourceService?.close();
  excelSourceService = null;
  projectService?.close();
  projectService = null;
  exportRecordService?.close();
  exportRecordService = null;
  dashboardMetricsService?.close();
  dashboardMetricsService = null;
});
