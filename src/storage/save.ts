import { completeItem } from '../domain/item';
import type { ChangeLine } from '../domain/replica';
import type { Entities, EntityKind } from '../domain/rules';
import type { SqlDb } from './db';
import { MAPPINGS, type Row } from './rows';

/** Du contenant au contenu : l’ordre des clés étrangères. */
export const KINDS = ['furniture', 'box', 'item'] as const satisfies readonly EntityKind[];

/** Une ligne à journaliser ; `commit` lui donne son horloge et son appareil. */
export type NewLine = Omit<ChangeLine, 'clock' | 'deviceId'>;

export const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const complete = <K extends EntityKind>(kind: K, entity: Entities[K]): Entities[K] =>
  kind === 'item' ? (completeItem(entity as Entities['item']) as Entities[K]) : entity;

export async function upsert(db: SqlDb, kind: EntityKind, rows: readonly Row[]): Promise<void> {
  if (!rows.length) return;
  const all = [...MAPPINGS[kind].columns, 'deleted_at'];
  await db.run(
    `INSERT INTO ${kind} (${all.join(', ')})
     SELECT ${all.map((column) => `json_extract(value, '$.${column}')`).join(', ')} FROM json_each(?) WHERE true
     ON CONFLICT (id) DO UPDATE SET ${all.map((column) => `${column} = excluded.${column}`).join(', ')}`,
    [JSON.stringify(rows)],
  );
}

/**
 * Enregistre des entités et en supprime d’autres, en ne journalisant que les champs qui changent.
 * Les listes passent en JSON : une seule requête, quel que soit leur nombre.
 */
export async function save<K extends EntityKind>(
  db: SqlDb,
  kind: K,
  entities: readonly Entities[K][],
  removedIds: readonly string[],
  deletedAt: number,
): Promise<NewLine[]> {
  const { fields, toRow, fromRow } = MAPPINGS[kind];
  const ids = JSON.stringify([...entities.map(({ id }) => id), ...removedIds]);
  const rows = await db.all<Row>(`SELECT * FROM ${kind} WHERE id IN (SELECT value FROM json_each(?))`, [ids]);
  const stored = new Map(rows.map((row) => [row.id, row]));

  const lines: NewLine[] = [];
  const changed: Row[] = [];
  const record = (entityId: string, field: string, value: unknown) => lines.push({ entity: kind, entityId, field, value: JSON.stringify(value) });

  for (const entity of entities) {
    const row = stored.get(entity.id);
    const before = row && fromRow(row);
    const count = lines.length;
    for (const field of fields) {
      if (!before || !isSame(before[field], entity[field])) record(entity.id, field, entity[field]);
    }
    if (row && row.deleted_at !== null) record(entity.id, 'deletedAt', null);
    if (lines.length > count) changed.push({ ...toRow(entity), deleted_at: null });
  }
  for (const id of removedIds) {
    const row = stored.get(id);
    if (!row || row.deleted_at !== null) continue;
    record(id, 'deletedAt', deletedAt);
    changed.push({ ...row, deleted_at: deletedAt });
  }

  await upsert(db, kind, changed);
  return lines;
}
