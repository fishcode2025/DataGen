import { DatabaseSync } from 'node:sqlite';

export const openDatabase = (dbPath: string, pragmas: readonly string[] = []): DatabaseSync => {
  const database = new DatabaseSync(dbPath);

  for (const pragma of ['journal_mode = WAL', ...pragmas]) {
    database.exec(`PRAGMA ${pragma};`);
  }

  return database;
};

export const runInTransaction = <T>(database: DatabaseSync, operation: () => T): T => {
  database.exec('BEGIN IMMEDIATE');

  try {
    const result = operation();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      database.exec('ROLLBACK');
    } catch {
    }

    throw error;
  }
};
