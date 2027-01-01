import type { SqlDb } from './db';

/**
 * Ce qui ne doit jamais quitter cet appareil. Une base à part, dans un dossier qu’Android ne copie pas (`plugins/withBackupRules.js`).
 * SQLite plutôt qu’un simple fichier : une écriture y est entière et sur le disque, même si le téléphone s’éteint.
 */
export type LocalStore = {
  get(key: string): Promise<string | null>;
  /** null : effacer. */
  set(key: string, value: string | null): Promise<void>;
  clear(): Promise<void>;
};

/** Si cette base ne s’ouvre pas, seuls les appels échouent : l’inventaire, lui, doit s’ouvrir. */
export function openLocalStore(open: () => Promise<SqlDb>): LocalStore {
  const opening = open().then(async (db) => {
    await db.exec('CREATE TABLE IF NOT EXISTS local (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
    return db;
  });
  opening.catch(() => undefined);
  return {
    async get(key) {
      const [row] = await (await opening).all<{ value: string }>('SELECT value FROM local WHERE key = ?', [key]);
      return row?.value ?? null;
    },
    async set(key, value) {
      const db = await opening;
      if (value === null) await db.run('DELETE FROM local WHERE key = ?', [key]);
      else await db.run('INSERT INTO local (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);
    },
    clear: async () => (await opening).run('DELETE FROM local'),
  };
}
