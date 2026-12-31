import { InventoryError, type Created, type FurnitureInput, type Inventory, type Undo } from '../domain/inventory';
import { completeItem } from '../domain/item';
import { checkEntity, checkRemovable, type Entities, type EntityKind } from '../domain/rules';
import type { ItemKind, Place, ShelfPlace, Snapshot } from '../domain/types';
import { fromBackup, toBackup } from './backup';
import { clockMs, nextClock } from './clock';
import type { SqlDb } from './db';
import { migrate } from './migrations';
import { createQueue } from './queue';
import { MAPPINGS, type Row } from './rows';

export type InventoryDeps = { newId(): string; now(): number };

const NOT_FOUND: Record<EntityKind, string> = {
  furniture: 'Ce meuble n’existe plus.',
  box: 'Cette boîte n’existe plus.',
  item: 'Cet objet n’existe plus.',
};

/** « clé de 12 » devient « Clé de 12 ». */
function cleanName(name: string): string {
  const trimmed = name.trim();
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

const cleanFurniture = ({ letter, name, zone, kind, slots }: FurnitureInput): FurnitureInput => ({
  letter: letter.trim().toUpperCase(),
  name: cleanName(name),
  zone: zone.trim(),
  kind,
  slots,
});

const shelfPlace = ({ furnitureId, slot }: ShelfPlace): ShelfPlace => ({ furnitureId, slot });
const cleanPlace = (place: Place): Place => ('boxId' in place ? { boxId: place.boxId } : shelfPlace(place));

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function listOf<K extends EntityKind>(snapshot: Snapshot, kind: K): readonly Entities[K][] {
  const lists: { [P in EntityKind]: readonly Entities[P][] } = {
    furniture: snapshot.furniture,
    box: snapshot.boxes,
    item: snapshot.items,
  };
  return lists[kind];
}

async function load(db: SqlDb): Promise<Snapshot> {
  const living = async <K extends EntityKind>(kind: K): Promise<Entities[K][]> => {
    const rows = await db.all<Row>(`SELECT * FROM ${kind} WHERE deleted_at IS NULL ORDER BY ${MAPPINGS[kind].order}`);
    return rows.map(MAPPINGS[kind].fromRow);
  };
  return { furniture: await living('furniture'), boxes: await living('box'), items: await living('item') };
}

type JournalLine = { entity: EntityKind; id: string; field: string; value: string };

/**
 * Enregistre des entités et en supprime d’autres, en ne journalisant que les champs qui changent.
 * Les listes passent en JSON : une seule requête, quel que soit leur nombre.
 */
async function save<K extends EntityKind>(
  db: SqlDb,
  kind: K,
  entities: readonly Entities[K][],
  removedIds: readonly string[],
  deletedAt: number,
): Promise<JournalLine[]> {
  const { columns, fields, toRow, fromRow } = MAPPINGS[kind];
  const ids = JSON.stringify([...entities.map(({ id }) => id), ...removedIds]);
  const rows = await db.all<Row>(`SELECT * FROM ${kind} WHERE id IN (SELECT value FROM json_each(?))`, [ids]);
  const stored = new Map(rows.map((row) => [row.id, row]));

  const lines: JournalLine[] = [];
  const changed: Row[] = [];
  const record = (id: string, field: string, value: unknown) => lines.push({ entity: kind, id, field, value: JSON.stringify(value) });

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

  if (changed.length) {
    const all = [...columns, 'deleted_at'];
    await db.run(
      `INSERT INTO ${kind} (${all.join(', ')})
       SELECT ${all.map((column) => `json_extract(value, '$.${column}')`).join(', ')} FROM json_each(?) WHERE true
       ON CONFLICT (id) DO UPDATE SET ${all.map((column) => `${column} = excluded.${column}`).join(', ')}`,
      [JSON.stringify(changed)],
    );
  }
  return lines;
}

async function readDeviceId(db: SqlDb, newId: () => string): Promise<string> {
  await db.run(`INSERT INTO meta (key, value) VALUES ('device_id', ?) ON CONFLICT (key) DO NOTHING`, [newId()]);
  const [{ value }] = await db.all<{ value: string }>(`SELECT value FROM meta WHERE key = 'device_id'`);
  return value;
}

const LAST_BOX_NUMBER = 'last_box_number';

/** Boîtes supprimées et sauvegardes importées comprises : un numéro déjà écrit sur une étiquette ne resert pas. */
async function readLastBoxNumber(db: SqlDb): Promise<number> {
  const [{ last }] = await db.all<{ last: number }>(
    `SELECT max(coalesce((SELECT max(number) FROM box), 0), coalesce((SELECT CAST(value AS INTEGER) FROM meta WHERE key = '${LAST_BOX_NUMBER}'), 0)) AS last`,
  );
  return last;
}

type Change<K extends EntityKind> = { save?: Entities[K]; remove?: string };

/** Une seule instance par base : l’inventaire en mémoire fait foi pour les vérifications. */
export async function openInventory(db: SqlDb, deps: InventoryDeps): Promise<Inventory> {
  await migrate(db);
  const deviceId = await db.transaction(() => readDeviceId(db, deps.newId));

  let snapshot = await load(db);
  /** Augmente à chaque import : les annulations d’avant ne s’appliquent plus. */
  let generation = 0;
  const listeners = new Set<() => void>();
  const enqueue = createQueue();

  /** Écrit, journalise et recharge dans une même transaction, puis prévient les abonnés si quelque chose a changé. */
  async function commit(write: (deletedAt: number) => Promise<JournalLine[]>): Promise<void> {
    const next = await db.transaction(async () => {
      const [{ last }] = await db.all<{ last: string | null }>('SELECT max(clock) AS last FROM change');
      const clock = nextClock(last, deps.now());
      const lines = await write(clockMs(clock));
      if (!lines.length) return null;
      await db.run(
        `INSERT INTO change (clock, device_id, entity, entity_id, field, value)
         SELECT ?, ?, json_extract(value, '$.entity'), json_extract(value, '$.id'), json_extract(value, '$.field'), json_extract(value, '$.value')
         FROM json_each(?)`,
        [clock, deviceId, JSON.stringify(lines)],
      );
      return load(db);
    });
    if (!next) return;
    snapshot = next;
    [...listeners].forEach((listener) => listener());
  }

  function find<K extends EntityKind>(kind: K, id: string): Entities[K] {
    const found = listOf(snapshot, kind).find((entity) => entity.id === id);
    if (!found) throw new InventoryError('not-found', NOT_FOUND[kind]);
    return found;
  }

  const complete = <K extends EntityKind>(kind: K, entity: Entities[K]): Entities[K] =>
    kind === 'item' ? (completeItem(entity as Entities['item']) as Entities[K]) : entity;

  async function apply<K extends EntityKind>(kind: K, change: Change<K>): Promise<void> {
    const saved = change.save && complete(kind, change.save);
    if (saved) checkEntity(snapshot, kind, saved);
    if (change.remove !== undefined) checkRemovable(snapshot, kind, change.remove);
    await commit((deletedAt) => save(db, kind, saved ? [saved] : [], change.remove === undefined ? [] : [change.remove], deletedAt));
  }

  /** `plan` est calculé au moment d’annuler : l’inventaire a pu changer depuis l’écriture. */
  function undoable<K extends EntityKind>(kind: K, plan: () => Change<K>): Undo {
    const written = generation;
    let done = false;
    return () =>
      enqueue(async () => {
        if (done) return;
        try {
          if (written !== generation) throw new InventoryError('not-found', 'L’inventaire a été remplacé entre-temps.');
          await apply(kind, plan());
          done = true;
        } catch (error) {
          throw error instanceof InventoryError ? new InventoryError(error.code, `Annulation impossible. ${error.message}`) : error;
        }
      });
  }

  async function create<K extends EntityKind>(kind: K, entity: Entities[K]): Promise<Created> {
    await apply(kind, { save: entity });
    return { id: entity.id, undo: undoable(kind, () => ({ remove: find(kind, entity.id).id })) };
  }

  const update = <K extends EntityKind>(kind: K, id: string, patch: Partial<Entities[K]>): Promise<Undo> =>
    enqueue(async () => {
      const before = find(kind, id);
      const after = complete(kind, { ...before, ...patch });
      await apply(kind, { save: after });
      // On ne remet que les champs touchés, pour garder ce qui a changé ailleurs depuis.
      const previous = Object.fromEntries(Object.entries(before).filter(([key, value]) => !isSame(value, after[key as keyof Entities[K]])));
      return undoable(kind, () => ({ save: { ...find(kind, id), ...previous } }));
    });

  const remove = (kind: EntityKind, id: string): Promise<Undo> =>
    enqueue(async () => {
      const before = find(kind, id);
      await apply(kind, { remove: id });
      return undoable(kind, () => ({ save: before }));
    });

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    addFurniture: (input) =>
      enqueue(() => {
        const position = Math.max(0, ...snapshot.furniture.map((furniture) => furniture.position)) + 1;
        return create('furniture', { id: deps.newId(), ...cleanFurniture(input), position });
      }),
    updateFurniture: async (id, input) => update('furniture', id, cleanFurniture(input)),
    removeFurniture: (id) => remove('furniture', id),

    addBox: (name, place) =>
      enqueue(async () => {
        const number = (await readLastBoxNumber(db)) + 1;
        const created = await create('box', { id: deps.newId(), number, name: cleanName(name), place: shelfPlace(place) });
        return { ...created, number };
      }),
    renameBox: async (id, name) => update('box', id, { name: cleanName(name) }),
    moveBox: async (id, place) => update('box', id, { place: shelfPlace(place) }),
    removeBox: (id) => remove('box', id),

    addItem: (name, kind, place) =>
      enqueue(() => create('item', completeItem({ id: deps.newId(), name: cleanName(name), kind, stock: 'ok', isOut: false, place: cleanPlace(place) }))),
    renameItem: (id, name, kind?: ItemKind) => update('item', id, { name: cleanName(name), ...(kind && { kind }) }),
    setKind: (id, kind) => update('item', id, { kind }),
    setStock: (id, stock) => update('item', id, { stock }),
    setOut: (id, isOut) => update('item', id, { isOut }),
    moveItem: async (id, place) => update('item', id, { place: cleanPlace(place) }),
    removeItem: (id) => remove('item', id),

    exportJson: () => enqueue(async () => toBackup({ snapshot, lastBoxNumber: await readLastBoxNumber(db) }, deps.now())),
    async importJson(json) {
      const { snapshot: imported, lastBoxNumber } = fromBackup(json);
      await enqueue(async () => {
        await commit(async (deletedAt) => {
          const last = Math.max(lastBoxNumber, await readLastBoxNumber(db));
          await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [LAST_BOX_NUMBER, String(last)]);
          let lines: JournalLine[] = [];
          for (const kind of ['furniture', 'box', 'item'] as const) {
            const entities = listOf(imported, kind);
            const kept = new Set(entities.map(({ id }) => id));
            const removed = listOf(snapshot, kind).filter(({ id }) => !kept.has(id));
            lines = lines.concat(await save(db, kind, entities, removed.map(({ id }) => id), deletedAt));
          }
          return lines;
        });
        generation++;
      });
    },
  };
}
