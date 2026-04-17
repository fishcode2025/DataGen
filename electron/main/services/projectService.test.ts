import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { Project } from '@/types/models';

import { createProjectService } from './projectService';

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('createProjectService', () => {
  it('会在首次初始化时写入默认项目并按更新时间倒序返回', async () => {
    const { service } = await createService();

    expect(service.listProjects().map((project) => project.name)).toEqual([
      '人员通话模拟',
      '交易与风控样本',
      '客服工单画像',
    ]);

    service.close();
  });

  it('支持创建项目并在重新打开数据库后仍能读取', async () => {
    const { dbPath, service } = await createService();

    const createdProject = service.createProject({
      name: '发票核验样本',
      description: '用于生成发票与报销关联测试数据',
    });

    expect(createdProject.name).toBe('发票核验样本');
    service.close();

    const reopenedService = createProjectService({ dbPath, seedProjects: [] });
    expect(reopenedService.listProjects().some((project) => project.id === createdProject.id)).toBe(true);
    expect(reopenedService.getProject(createdProject.id).name).toBe('发票核验样本');
    reopenedService.close();
  });

  it('支持按 id 获取单个项目', async () => {
    const { service } = await createService();
    const [project] = service.listProjects();

    expect(service.getProject(project.id)).toEqual(project);

    service.close();
  });

  it('在项目名称重复时会拒绝创建', async () => {
    const { service } = await createService();

    expect(() => service.createProject({ name: '人员通话模拟' })).toThrow('项目名称“人员通话模拟”已存在。');

    service.close();
  });

  it('支持删除项目', async () => {
    const { service } = await createService();
    const [projectToDelete] = service.listProjects();

    service.deleteProject(projectToDelete.id);

    expect(service.listProjects().some((project) => project.id === projectToDelete.id)).toBe(false);
    service.close();
  });
});

const createService = async (seedProjects?: readonly Project[]) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'data-gen-projects-'));
  tempDirectories.push(directory);

  const dbPath = path.join(directory, 'projects.sqlite');
  const service = createProjectService({ dbPath, seedProjects });
  return { dbPath, service };
};