import { openDatabaseAsync } from 'expo-sqlite';

import type { SqlDb } from './db';
import { createQueue } from './queue';

export async function openExpoDb(name = 'garage-map.db'): Promise<SqlDb> {
  const db = await openDatabaseAsync(name);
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
