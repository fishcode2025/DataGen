import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { Project } from '@/types/models';

import { openDatabase, runInTransaction } from './sqlite';

export interface CreateProjectInput {
  name: string;
  description?: string;
}

export interface ProjectService {
  listProjects: () => Project[];
  getProject: (projectId: string) => Project;
  createProject: (input: CreateProjectInput) => Project;
  updateProject: (projectId: string, input: CreateProjectInput) => Project;
  deleteProject: (projectId: string) => void;
  close: () => void;
}

export interface ProjectServiceOptions {
  dbPath: string;
  seedProjects?: readonly Project[];
}

const DEFAULT_PROJECTS: readonly Project[] = [
  {
    id: 'proj-001',
    name: '人员通话模拟',
    description: '模拟人员基础信息与通话记录的关联数据生成',
    createdAt: '2024-01-15T10:30:00.000Z',
    updatedAt: '2024-01-20T14:20:00.000Z',
    status: 'active',
  },
  {
    id: 'proj-002',
    name: '交易与风控样本',
    description: '交易流水与风控指标的模拟数据',
    createdAt: '2024-01-18T09:00:00.000Z',
    updatedAt: '2024-01-19T11:08:00.000Z',
    status: 'active',
  },
  {
    id: 'proj-003',
    name: '客服工单画像',
    description: '客服人员与工单处理的模拟数据',
    createdAt: '2024-01-10T16:45:00.000Z',
    updatedAt: '2024-01-12T20:31:00.000Z',
    status: 'active',
  },
];

export const getProjectDatabasePath = (userDataPath: string): string => {
  return path.join(userDataPath, 'data-gen.sqlite');
};

export const createProjectService = ({
  dbPath,
  seedProjects = DEFAULT_PROJECTS,
}: ProjectServiceOptions): ProjectService => {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = openDatabase(dbPath);
  let isClosed = false;

  database.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('active', 'archived')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  seedProjectsIfNeeded(database, seedProjects);

  const listProjectsStatement = database.prepare(`
    SELECT
      id,
      name,
      description,
      status,
      created_at,
      updated_at
    FROM projects
    ORDER BY updated_at DESC, created_at DESC, name ASC
  `);

  const insertProjectStatement = database.prepare(`
    INSERT INTO projects (id, name, description, status, created_at, updated_at)
    VALUES (@id, @name, @description, @status, @created_at, @updated_at)
  `);

  const getProjectStatement = database.prepare(`
    SELECT
      id,
      name,
      description,
      status,
      created_at,
      updated_at
    FROM projects
    WHERE id = ?
    LIMIT 1
  `);

  const deleteProjectStatement = database.prepare('DELETE FROM projects WHERE id = ?');

  const updateProjectStatement = database.prepare(`
    UPDATE projects
    SET name = @name,
        description = @description,
        updated_at = @updated_at
    WHERE id = @id
  `);

  return {
    listProjects: () => {
      const rows = listProjectsStatement.all() as unknown as ProjectRow[];
      return rows.map(mapProjectRow);
    },
    getProject: (projectId: string) => {
      const row = getProjectStatement.get(projectId) as ProjectRow | undefined;

      if (!row) {
        throw new Error('项目不存在。');
      }

      return mapProjectRow(row);
    },
    createProject: ({ name, description = '' }) => {
      const normalizedName = normalizeProjectName(name);
      const normalizedDescription = description.trim();
      const now = new Date().toISOString();

      const project: ProjectInsertRow = {
        id: `proj-${randomUUID()}`,
        name: normalizedName,
        description: normalizedDescription,
        status: 'active',
        created_at: now,
        updated_at: now,
      };
      const projectRecord: Record<string, SQLInputValue> = {
        id: project.id,
        name: project.name,
        description: project.description,
        status: project.status,
        created_at: project.created_at,
        updated_at: project.updated_at,
      };

      try {
        insertProjectStatement.run(projectRecord);
      } catch (error) {
        throw mapDatabaseError(error, normalizedName);
      }

      return mapProjectRow(project);
    },
    deleteProject: (projectId: string) => {
      const result = deleteProjectStatement.run(projectId);

      if (result.changes === 0) {
        throw new Error('项目不存在或已被删除。');
      }
    },
    updateProject: (projectId: string, { name, description = '' }) => {
      const normalizedName = normalizeProjectName(name);
      const normalizedDescription = description.trim();
      const now = new Date().toISOString();
      const projectRecord: Record<string, SQLInputValue> = {
        id: projectId,
        name: normalizedName,
        description: normalizedDescription,
        updated_at: now,
      };

      try {
        const result = updateProjectStatement.run(projectRecord);

        if (result.changes === 0) {
          throw new Error('项目不存在。');
        }
      } catch (error) {
        throw mapDatabaseError(error, normalizedName);
      }

      const row = getProjectStatement.get(projectId) as ProjectRow | undefined;
      if (!row) {
        throw new Error('项目不存在。');
      }
      return mapProjectRow(row);
    },
    close: () => {
      if (isClosed) {
        return;
      }

      database.close();
      isClosed = true;
    },
  };
};

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  status: Project['status'];
  created_at: string;
  updated_at: string;
}

interface ProjectInsertRow extends ProjectRow {}

const seedProjectsIfNeeded = (database: DatabaseSync, seedProjects: readonly Project[]) => {
  const countRow = database.prepare('SELECT COUNT(*) as count FROM projects').get() as { count: number };

  if (countRow.count > 0 || seedProjects.length === 0) {
    return;
  }

  const insertSeedStatement = database.prepare(`
    INSERT INTO projects (id, name, description, status, created_at, updated_at)
    VALUES (@id, @name, @description, @status, @created_at, @updated_at)
  `);

  runInTransaction(database, () => {
    for (const project of seedProjects) {
      const projectRecord: Record<string, SQLInputValue> = {
        id: project.id,
        name: normalizeProjectName(project.name),
        description: project.description.trim(),
        status: project.status,
        created_at: project.createdAt,
        updated_at: project.updatedAt,
      };

      insertSeedStatement.run(projectRecord);
    }
  });
};

const normalizeProjectName = (name: string): string => {
  const normalizedName = name.trim();

  if (!normalizedName) {
    throw new Error('项目名称不能为空。');
  }

  if (normalizedName.length > 100) {
    throw new Error('项目名称不能超过 100 个字符。');
  }

  return normalizedName;
};

const mapProjectRow = (row: ProjectRow): Project => {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

const mapDatabaseError = (error: unknown, projectName: string): Error => {
  if (error instanceof Error && error.message.includes('UNIQUE constraint failed: projects.name')) {
    return new Error(`项目名称“${projectName}”已存在。`);
  }

  return error instanceof Error ? error : new Error('项目保存失败。');
};