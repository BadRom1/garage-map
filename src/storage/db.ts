export type SqlValue = string | number | null;

/** Le strict nécessaire de SQLite, pour tourner sur expo-sqlite et sur node:sqlite (tests). */
export interface SqlDb {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** Tout ou rien ; les appels concurrents passent l'un après l'autre. */
  transaction<T>(work: () => Promise<T>): Promise<T>;
}
