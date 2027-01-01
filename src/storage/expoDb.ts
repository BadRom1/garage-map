import { Directory, Paths } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';

import type { SqlDb } from './db';
import { createQueue } from './queue';

/** Hors du dossier `SQLite`, le seul dont Android copie les bases (`plugins/withBackupRules.js`). */
export const openExpoLocalDb = () => openExpoDb('local.db', new Directory(Paths.document, 'local').uri);

export async function openExpoDb(name = 'garage-map.db', directory?: string): Promise<SqlDb> {
  const db = await openDatabaseAsync(name, undefined, directory);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  // withTransactionAsync n’est pas exclusif : sans file d’attente, deux BEGIN pourraient se croiser.
  const enqueue = createQueue();

  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      await db.runAsync(sql, params);
    },
    all: <T>(sql: string, params: (string | number | null)[] = []) => db.getAllAsync<T>(sql, params),
    transaction: <T>(work: () => Promise<T>) =>
      enqueue(async () => {
        let result!: T;
        await db.withTransactionAsync(async () => {
          result = await work();
        });
        return result;
      }),
  };
}
