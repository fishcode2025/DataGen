import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';

import { createExcelSourceService } from './excelSourceService';
import { createProjectService } from './projectService';

const tempDirectories: string[] = [];
const cleanupCallbacks: Array<() => void> = [];

afterEach(async () => {
  while (cleanupCallbacks.length > 0) {
    cleanupCallbacks.pop()?.();
  }

  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('createExcelSourceService', () => {
  it('可以按项目列出已导入的 Excel 来源', async () => {
    const { sourceService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '人员基础',
        rows: [
          ['姓名', '手机号'],
          ['张三', '13800000001'],
        ],
      },
    ]);

    await sourceService.importSource({ projectId: 'proj-001', filePath });

    const sources = sourceService.listSources('proj-001');

    expect(sources).toHaveLength(1);
    expect(sources[0]).toEqual(
      expect.objectContaining({
        projectId: 'proj-001',
        fileName: 'fixture.xlsx',
        sheetCount: 1,
        status: 'active',
      }),
    );
    expect(sources[0].sheets[0]).toEqual(
      expect.objectContaining({
        name: '人员基础',
        headers: ['姓名', '手机号'],
      }),
    );
  });

  it('可以查询单个 Excel 来源详情', async () => {
    const { sourceService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '交易流水',
        rows: [
          ['订单号', '金额'],
          ['A001', 100],
        ],
      },
    ]);

    const imported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const source = sourceService.getSource('proj-001', imported.source.id);

    expect(source.id).toBe(imported.source.id);
    expect(source.summaryHash).toBe(imported.source.summaryHash);
    expect(source.sheets[0].tableDefinitionId).toBeTruthy();
  });

  it('会在同一项目内识别重复来源并返回已有档案', async () => {
    const { sourceService } = await createServices();
    const firstFilePath = await createWorkbook([
      {
        name: 'Sheet-A',
        rows: [
          ['姓名', '手机号'],
          ['张三', '13800000001'],
        ],
      },
      {
        name: 'Sheet-B',
        rows: [
          ['订单号', '金额'],
          ['A001', 100],
        ],
      },
    ]);
    const secondFilePath = await createWorkbook([
      {
        name: '订单',
        rows: [
          ['订单号', '金额'],
          ['B001', 500],
        ],
      },
      {
        name: '人员',
        rows: [
          ['姓名', '手机号'],
          ['李四', '13800000002'],
        ],
      },
    ]);

    const firstImported = await sourceService.importSource({ projectId: 'proj-001', filePath: firstFilePath });
    const duplicatedImported = await sourceService.importSource({
      projectId: 'proj-001',
      filePath: secondFilePath,
    });

    expect(duplicatedImported.isDuplicateSource).toBe(true);
    expect(duplicatedImported.source.id).toBe(firstImported.source.id);
    expect(sourceService.listSources('proj-001')).toHaveLength(1);
  });

  it('只在项目内做来源去重，不会跨项目复用档案', async () => {
    const { projectService, sourceService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '联系人',
        rows: [
          ['姓名', '手机号'],
          ['张三', '13800000001'],
        ],
      },
    ]);

    projectService.createProject({ name: '跨项目测试', description: '' });
    const targetProjectId = projectService.listProjects().find((project) => project.name === '跨项目测试')?.id;

    expect(targetProjectId).toBeTruthy();

    const firstImported = await sourceService.importSource({ projectId: 'proj-001', filePath });
    const secondImported = await sourceService.importSource({
      projectId: targetProjectId as string,
      filePath,
    });

    expect(firstImported.isDuplicateSource).toBe(false);
    expect(secondImported.isDuplicateSource).toBe(false);
    expect(secondImported.source.id).not.toBe(firstImported.source.id);
  });

  it('在关闭并重新打开服务后仍可读取已导入的 Excel 来源', async () => {
    const { dbPath, projectService, sourceService } = await createServices();
    const filePath = await createWorkbook([
      {
        name: '回归校验',
        rows: [
          ['编号', '名称'],
          ['A001', '样本一'],
        ],
      },
    ]);

    const imported = await sourceService.importSource({ projectId: 'proj-001', filePath });

    sourceService.close();
    projectService.close();

    const reopenedProjectService = createProjectService({ dbPath, seedProjects: [] });
    const reopenedSourceService = createExcelSourceService({ dbPath });
    cleanupCallbacks.push(() => reopenedSourceService.close());
    cleanupCallbacks.push(() => reopenedProjectService.close());

    const reopenedSource = reopenedSourceService.getSource('proj-001', imported.source.id);

    expect(reopenedProjectService.getProject('proj-001').name).toBe('人员通话模拟');
    expect(reopenedSource.id).toBe(imported.source.id);
    expect(reopenedSource.sheets[0].headers).toEqual(['编号', '名称']);
  });
});

const createServices = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-'));
  tempDirectories.push(directory);

  const dbPath = path.join(directory, 'data-gen.sqlite');
  const projectService = createProjectService({ dbPath });
  const sourceService = createExcelSourceService({ dbPath });
  cleanupCallbacks.push(() => sourceService.close());
  cleanupCallbacks.push(() => projectService.close());

  return {
    dbPath,
    projectService,
    sourceService,
  };
};

const createWorkbook = async (
  sheets: Array<{
    name: string;
    rows: Array<Array<string | number>>;
  }>,
): Promise<string> => {
  const workbook = new ExcelJS.Workbook();

  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);

    for (const row of sheet.rows) {
      worksheet.addRow(row);
    }
  }

  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-fixture-'));
  tempDirectories.push(directory);

  const filePath = path.join(directory, 'fixture.xlsx');
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};