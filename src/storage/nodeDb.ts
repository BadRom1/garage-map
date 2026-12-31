/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';

import type { SqlDb, SqlValue } from './db';
import { createQueue } from './queue';

/** Réservé aux tests : l’appli utilise `expoDb.ts`. */
export function openNodeDb(path = ':memory:'): SqlDb & { close(): void } {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const enqueue = createQueue();

  return {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params = []) => {
      db.prepare(sql).run(...params);
    },
    // node:sqlite renvoie des objets sans prototype ; expo-sqlite, des objets ordinaires.
    all: async <T>(sql: string, params: SqlValue[] = []) => db.prepare(sql).all(...params).map((row) => ({ ...row }) as T),
    transaction: (work) =>
      enqueue(async () => {
        db.exec('BEGIN');
        try {
          const result = await work();
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      }),
    close: () => db.close(),
  };
}
