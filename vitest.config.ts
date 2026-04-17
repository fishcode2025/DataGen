import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['electron/**/*.test.ts'],
    exclude: [
      'electron/main/services/projectService.test.ts',
      'electron/main/services/tableDefinitionService.test.ts',
      'electron/main/services/excelSourceService.test.ts',
      'electron/main/services/assemblyPlanService.test.ts',
    ],
  },
});