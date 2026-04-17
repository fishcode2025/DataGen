import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { DatabaseSync } from 'node:sqlite';

import { openDatabase } from './sqlite';

export interface DashboardMetrics {
  totalProjects: number;
  totalSources: number;
  totalPlans: number;
  exportSuccessRate: number;
}

export interface DashboardMetricsService {
  getMetrics: () => DashboardMetrics;
  close: () => void;
}

export interface DashboardMetricsServiceOptions {
  dbPath: string;
}

export const createDashboardMetricsService = ({
  dbPath,
}: DashboardMetricsServiceOptions): DashboardMetricsService => {
  mkdirSync(path.dirname(dbPath), { recursive: true });

  const database = openDatabase(dbPath);
  let isClosed = false;

  const getProjectCountStatement = database.prepare(`
    SELECT COUNT(*) as count FROM projects
  `);

  const getSourceCountStatement = database.prepare(`
    SELECT COUNT(*) as count FROM excel_sources
  `);

  const getPlanCountStatement = database.prepare(`
    SELECT COUNT(*) as count FROM assembly_plans
  `);

  const getExportStatsStatement = database.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success_count
    FROM export_records
  `);

  return {
    getMetrics: () => {
      const projectRow = getProjectCountStatement.get() as { count: number };
      const sourceRow = getSourceCountStatement.get() as { count: number };
      const planRow = getPlanCountStatement.get() as { count: number };
      const exportRow = getExportStatsStatement.get() as { total: number; success_count: number };

      const totalExports = exportRow.total;
      const successfulExports = exportRow.success_count;
      const exportSuccessRate = totalExports > 0
        ? Math.round((successfulExports / totalExports) * 100)
        : 0;

      return {
        totalProjects: projectRow.count,
        totalSources: sourceRow.count,
        totalPlans: planRow.count,
        exportSuccessRate,
      };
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
