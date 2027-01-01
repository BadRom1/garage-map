import type { ChangeLine } from '../domain/replica';
import { KINDS, type Entities, type EntityKind } from '../domain/rules';
import type { SqlDb } from './db';
import { syncError } from './journal';
import { MAPPINGS, type Row } from './rows';
import { complete, isSame, save, upsert, type NewLine } from './save';

type Winner = { entity: EntityKind; entity_id: string; field: string; value: string };

/** Pour chaque champ, la ligne au plus grand (clock, device_id) : l’horloge est à largeur fixe, les deux se comparent bout à bout. */
const readWinners = (db: SqlDb, lines: readonly ChangeLine[]): Promise<Winner[]> =>
  db.all<Winner>(
    `SELECT entity, entity_id, field, value, max(clock || device_id) FROM change
     WHERE (entity, entity_id) IN (SELECT json_extract(value, '$.entity'), json_extract(value, '$.entityId') FROM json_each(?))
     GROUP BY entity, entity_id, field`,
    [JSON.stringify(lines.map(({ entity, entityId }) => ({ entity, entityId })))],
  );

async function checkKnown(db: SqlDb, kind: EntityKind, ids: readonly unknown[]): Promise<void> {
  const unknown = await db.all(`SELECT 1 FROM json_each(?) WHERE value IS NOT NULL AND value NOT IN (SELECT id FROM ${kind}) LIMIT 1`, [JSON.stringify(ids)]);
  if (unknown.length) throw syncError('il manque une partie des données.');
}

/**
 * Recalcule depuis le journal les entités touchées par ces lignes.
 * Ce que `complete` corrige (un outil devenu « à racheter » ailleurs) est journalisé : le contenu des tables reste celui du journal.
 */
export async function rebuild(db: SqlDb, lines: readonly ChangeLine[]): Promise<NewLine[]> {
  const winners = await readWinners(db, lines);
  const corrections: NewLine[] = [];
  for (const kind of KINDS) {
    const { fields, defaults, toRow } = MAPPINGS[kind] as (typeof MAPPINGS)['item'];
    const entities = new Map<string, Record<string, unknown>>();
    for (const { entity, entity_id: id, field, value } of winners) {
      if (entity !== kind) continue;
      const known = entities.get(id) ?? { id, ...defaults };
      known[field] = JSON.parse(value);
      entities.set(id, known);
    }
    const rows: Row[] = [];
    for (const [entityId, { deletedAt = null, ...values }] of entities) {
      if (fields.some((field) => !(field in values))) throw syncError('il manque une partie des données.');
      const won = values as Entities['item'];
      const entity = complete(kind, won as Entities[typeof kind]) as Entities['item'];
      for (const field of fields) {
        if (!isSame(entity[field], won[field])) corrections.push({ entity: kind, entityId, field, value: JSON.stringify(entity[field]) });
      }
      rows.push({ ...toRow(entity), deleted_at: deletedAt as number | null });
    }
    if (kind === 'step' || kind === 'need') await checkKnown(db, 'project', rows.map((row) => row.project_id));
    if (kind === 'box' || kind === 'item') await checkKnown(db, 'furniture', rows.map((row) => row.furniture_id));
    if (kind === 'item') await checkKnown(db, 'box', rows.map((row) => row.box_id));
    await upsert(db, kind, rows);
  }
  return corrections;
}

/**
 * Rétablit les boîtes et meubles supprimés d’un côté et occupés de l’autre, et les étagères occupées qui ont été retirées.
 * Ne fait que rétablir et agrandir : deux téléphones qui réparent chacun de leur côté ne peuvent pas se contredire sans fin.
 */
export async function repair(db: SqlDb): Promise<NewLine[]> {
  const boxes = await db.all<Row>('SELECT * FROM box WHERE deleted_at IS NOT NULL AND id IN (SELECT box_id FROM item WHERE deleted_at IS NULL)');
  const lines = await save(db, 'box', boxes.map(MAPPINGS.box.fromRow), [], 0);
  // Après les boîtes : une boîte rétablie occupe à nouveau son étagère.
  const furniture = await db.all<Row & { used: number }>(
    `SELECT furniture.*, max(place.slot) AS used FROM furniture
     JOIN (SELECT furniture_id, slot FROM box WHERE deleted_at IS NULL
           UNION ALL SELECT furniture_id, slot FROM item WHERE deleted_at IS NULL) AS place ON place.furniture_id = furniture.id
     GROUP BY furniture.id HAVING furniture.deleted_at IS NOT NULL OR used > slots`,
  );
  const repaired = furniture.map((row) => ({ ...MAPPINGS.furniture.fromRow(row), slots: Math.max(row.slots as number, row.used) }));
  return [...lines, ...(await save(db, 'furniture', repaired, [], 0))];
}
