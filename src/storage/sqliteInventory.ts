import { InventoryError, type BackupStatus, type Created, type FurnitureInput, type Inventory, type Undo } from '../domain/inventory';
import { completeItem } from '../domain/item';
import { borrowerOf } from '../domain/loan';
import { cleanName, cleanNotes, cleanText } from '../domain/names';
import { mergeFrames, photoError, readPhoto } from '../domain/photo';
import { MAX_BOX_NUMBER } from '../domain/places';
import { stepPosition } from '../domain/project';
import type { ChangeLine, Group, GroupStore, Replica } from '../domain/replica';
import { checkEntity, checkRemovable, KINDS, type Entities, type EntityKind } from '../domain/rules';
import type { ItemKind, Place, ShelfPlace, Snapshot } from '../domain/types';
import { fromBackup, invalid, toBackup } from './backup';
import { clockMs, nextClock } from './clock';
import type { SqlDb } from './db';
import { addLines, checkLines, checkVersion, countLines, readChangesSince, readVersion } from './journal';
import { openLocalStore, type LocalStore } from './local';
import { rebuild, repair } from './merge';
import { migrate } from './migrations';
import { fromBase64, openPhotoStore, toBase64, type PhotoFiles } from './photos';
import { createQueue } from './queue';
import { MAPPINGS, type Row } from './rows';
import { complete, isSame, save, type NewLine } from './save';

export type InventoryDeps = {
  newId(): string;
  now(): number;
  /** Propre à cette installation sur ce téléphone ; null si elle est illisible. */
  phoneId?: string | null;
  photos: PhotoFiles;
  /** La base de ce qui ne quitte jamais cet appareil. */
  openLocalDb(): Promise<SqlDb>;
};

const NOT_FOUND: Record<EntityKind, string> = {
  furniture: 'Ce meuble n’existe plus.',
  box: 'Cette boîte n’existe plus.',
  item: 'Cet objet n’existe plus.',
  project: 'Ce projet n’existe plus.',
  step: 'Cette étape n’existe plus.',
  need: 'Ce besoin n’existe plus.',
};

const cleanFurniture = ({ letter, name, zone, kind, slots }: FurnitureInput): FurnitureInput => ({
  letter: letter.trim().toUpperCase(),
  name: cleanName(name),
  zone: cleanText(zone),
  kind,
  slots,
});

const shelfPlace = ({ furnitureId, slot }: ShelfPlace): ShelfPlace => ({ furnitureId, slot });
const cleanPlace = (place: Place): Place => ('boxId' in place ? { boxId: place.boxId } : shelfPlace(place));

function listOf<K extends EntityKind>(snapshot: Snapshot, kind: K): readonly Entities[K][] {
  const lists: { [P in EntityKind]: readonly Entities[P][] } = {
    furniture: snapshot.furniture,
    box: snapshot.boxes,
    item: snapshot.items,
    project: snapshot.projects,
    step: snapshot.steps,
    need: snapshot.needs,
  };
  return lists[kind];
}

async function load(db: SqlDb): Promise<Snapshot> {
  const living = async <K extends EntityKind>(kind: K): Promise<Entities[K][]> => {
    const rows = await db.all<Row>(`SELECT * FROM ${kind} WHERE deleted_at IS NULL ORDER BY ${MAPPINGS[kind].order}`);
    return rows.map(MAPPINGS[kind].fromRow);
  };
  const projects = await living('project');
  // Supprimer un projet ou une étape ne supprime que sa ligne : l’annuler, même après une fusion, remet tout son contenu.
  const projectIds = new Set(projects.map(({ id }) => id));
  const steps = (await living('step')).filter(({ projectId }) => projectIds.has(projectId));
  const stepIds = new Set(steps.map(({ id }) => id));
  return {
    furniture: await living('furniture'),
    boxes: await living('box'),
    items: await living('item'),
    projects,
    steps: steps.filter(({ parentId }) => parentId === null || stepIds.has(parentId)),
    needs: (await living('need')).filter(({ projectId }) => projectIds.has(projectId)),
  };
}

const writeMeta = (db: SqlDb, key: string, value: string) =>
  db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);

const deleteMeta = (db: SqlDb, key: string) => db.run('DELETE FROM meta WHERE key = ?', [key]);

/** Ce nom date du temps où l’on associait deux téléphones : une association déjà enregistrée est un groupe de deux. */
const GROUP = 'association';

/**
 * Une base copiée ou restaurée par Android change d’installation : elle prend un nouvel identifiant d’appareil.
 * Sinon deux téléphones écriraient sous le même, ou celui-ci reprendrait après des lignes qu’il a perdues, sans que la synchro les lui rende.
 * Elle quitte aussi son groupe et oublie ses sauvegardes : tout cela n’appartient qu’à l’installation d’origine.
 */
async function readDeviceId(db: SqlDb, local: LocalStore, { newId, phoneId }: InventoryDeps): Promise<string> {
  const rows = await db.all<{ key: string; value: string }>(`SELECT key, value FROM meta WHERE key IN ('device_id', 'phone_id')`);
  const known = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  const isCopy = !!phoneId && !!known.phone_id && known.phone_id !== phoneId;
  if (phoneId) await writeMeta(db, 'phone_id', phoneId);
  if (known.device_id && !isCopy) return known.device_id;
  if (isCopy) {
    // Normalement vide, puisque `local` n’est pas copié.
    await local.clear().catch(() => undefined);
    await db.run(`UPDATE meta SET value = '' WHERE key = ?`, [GROUP]);
  }
  const deviceId = newId();
  await writeMeta(db, 'device_id', deviceId);
  return deviceId;
}

/**
 * Jusqu’à la version 1.0.18, la clé était dans `meta`, donc dans ce qu’Android copie sur Internet.
 * Elle n’est effacée d’ici qu’une fois enregistrée dans `local`. L’entrée reste, vide, tant que le fichier et le journal WAL
 * peuvent encore contenir d’anciennes valeurs : si l’appli est tuée au milieu, l’ouverture suivante recommence.
 */
async function moveGroup(db: SqlDb, local: LocalStore): Promise<void> {
  const [row] = await db.all<{ value: string }>('SELECT value FROM meta WHERE key = ?', [GROUP]);
  if (!row) return;
  if (row.value && !(await local.get(GROUP))) await local.set(GROUP, row.value);
  await writeMeta(db, GROUP, '');
  // Réécrit toute la base, sans les pages libérées, puis vide le journal WAL.
  await db.exec('VACUUM');
  const [{ busy }] = await db.all<{ busy: number }>('PRAGMA wal_checkpoint(TRUNCATE)');
  if (!busy) await deleteMeta(db, GROUP);
}

const BACKUP = 'backup';
/** `lines` : la longueur du journal quand l’inventaire était celui d’un fichier. */
type SavedBackup = { savedAt: number | null; lines: number | null; snoozedAt: number | null };
const NO_BACKUP: SavedBackup = { savedAt: null, lines: null, snoozedAt: null };

/** Une fusion peut rétablir un meuble supprimé tant qu’un autre appareil n’a pas synchronisé : on garde sa photo aussi longtemps. */
const KEEP_MS = 90 * 24 * 3600 * 1000;

async function readUsefulPhotos(db: SqlDb, now: number): Promise<Set<string>> {
  const rows = await db.all<{ id: string }>(
    `SELECT json_extract(photo, '$.id') AS id FROM furniture WHERE photo IS NOT NULL AND (deleted_at IS NULL OR deleted_at > ?)`,
    [now - KEEP_MS],
  );
  return new Set(rows.map(({ id }) => id));
}

const LAST_BOX_NUMBER = 'last_box_number';

/** Boîtes supprimées, renumérotées ou reçues et sauvegardes importées comprises : un numéro déjà écrit sur une étiquette ne resert pas. */
async function readLastBoxNumber(db: SqlDb): Promise<number> {
  const [{ last }] = await db.all<{ last: number }>(
    `SELECT max(coalesce((SELECT max(CAST(value AS INTEGER)) FROM change WHERE entity = 'box' AND field = 'number'), 0), coalesce((SELECT CAST(value AS INTEGER) FROM meta WHERE key = '${LAST_BOX_NUMBER}'), 0)) AS last`,
  );
  return last;
}

const MAX_BORROWERS = 5;

/** Dans le journal, car un outil rangé ne dit plus à qui il a été prêté. */
async function readBorrowers(db: SqlDb): Promise<string[]> {
  const rows = await db.all<{ name: string }>(
    `SELECT json_extract(value, '$.to') AS name FROM change WHERE entity = 'item' AND field = 'isOut' AND name <> ''
     GROUP BY name ORDER BY max(clock) DESC LIMIT ${MAX_BORROWERS}`,
  );
  return rows.map(({ name }) => name);
}

const RECENT = 'recent_items';
const MAX_RECENT = 5;

type Change<K extends EntityKind> = { save?: Entities[K]; remove?: string };

/** Une seule instance par base : l’inventaire en mémoire fait foi pour les vérifications. */
export async function openInventory(db: SqlDb, deps: InventoryDeps): Promise<Inventory & Replica & GroupStore> {
  await migrate(db);
  const local = openLocalStore(deps.openLocalDb);
  const deviceId = await db.transaction(() => readDeviceId(db, local, deps));
  // Un échec (disque plein) ne doit pas fermer l’inventaire : la clé est encore à l’un des deux endroits, et la prochaine ouverture recommence.
  await moveGroup(db, local).catch(() => undefined);

  // Seulement ici : une annulation peut remettre une photo remplacée, et aucune ne survit à la fermeture de l’appli.
  const photos = await openPhotoStore(deps.photos, await readUsefulPhotos(db, deps.now()));

  let snapshot = await load(db);
  let lineCount = await countLines(db);
  let backup: SavedBackup = { ...NO_BACKUP, ...JSON.parse((await local.get(BACKUP).catch(() => null)) ?? '{}') };
  let recentIds: readonly string[] = JSON.parse((await local.get(RECENT).catch(() => null)) ?? '[]');
  /** Le dernier fichier préparé, pas encore confirmé. */
  let exported: Pick<SavedBackup, 'savedAt' | 'lines'> | null = null;
  const readStatus = (): BackupStatus => ({ savedAt: backup.savedAt, hasChanged: lineCount !== backup.lines, snoozedAt: backup.snoozedAt });
  let backupStatus = readStatus();
  /** Augmente à chaque import : les annulations d’avant ne s’appliquent plus. */
  let generation = 0;
  const listeners = new Set<() => void>();
  const enqueue = createQueue();

  function publish(next: Snapshot): void {
    snapshot = next;
    backupStatus = readStatus();
    [...listeners].forEach((listener) => listener());
  }

  async function saveBackup(patch: Partial<SavedBackup>): Promise<void> {
    const next = { ...backup, ...patch };
    await local.set(BACKUP, JSON.stringify(next));
    backup = next;
    publish(snapshot);
  }

  /** Ajoute les lignes reçues, écrit, journalise et recharge dans une même transaction, puis prévient les abonnés si quelque chose a changé. */
  async function commit(write: (deletedAt: number) => Promise<NewLine[]>, received: readonly ChangeLine[] = []): Promise<void> {
    const next = await db.transaction(async () => {
      const added = await addLines(db, received);
      if (received.length && !added) return null;
      // Lue après l’ajout : notre horloge repart après la plus grande reçue.
      const [{ last }] = await db.all<{ last: string | null }>('SELECT max(clock) AS last FROM change');
      const clock = nextClock(last, deps.now());
      const lines = await write(clockMs(clock));
      if (!lines.length && !added) return null;
      await addLines(db, lines.map((line) => ({ ...line, clock, deviceId })));
      return load(db);
    });
    if (!next) return;
    lineCount = await countLines(db);
    publish(next);
  }

  function find<K extends EntityKind>(kind: K, id: string): Entities[K] {
    const found = listOf(snapshot, kind).find((entity) => entity.id === id);
    if (!found) throw new InventoryError('not-found', NOT_FOUND[kind]);
    return found;
  }

  async function apply<K extends EntityKind>(kind: K, change: Change<K>): Promise<void> {
    const saved = change.save && complete(kind, change.save);
    if (saved) checkEntity(snapshot, kind, saved);
    if (change.remove !== undefined) checkRemovable(snapshot, kind, change.remove);
    await commit((deletedAt) => save(db, kind, saved ? [saved] : [], change.remove === undefined ? [] : [change.remove], deletedAt));
  }

  /** `plan` est calculé au moment d’annuler : l’inventaire a pu changer depuis l’écriture. */
  function undoable<K extends EntityKind>(kind: K, plan: () => Change<K> | Promise<Change<K>>): Undo {
    const written = generation;
    let done = false;
    return () =>
      enqueue(async () => {
        if (done) return;
        try {
          if (written !== generation) throw new InventoryError('not-found', 'L’inventaire a été remplacé entre-temps.');
          await apply(kind, await plan());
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

  const update = <K extends EntityKind>(kind: K, id: string, patch: Partial<Entities[K]> | ((before: Entities[K]) => Partial<Entities[K]>)): Promise<Undo> =>
    enqueue(async () => {
      const before = find(kind, id);
      const after = complete(kind, { ...before, ...(typeof patch === 'function' ? patch(before) : patch) });
      await apply(kind, { save: after });
      // On ne remet que les champs touchés, pour garder ce qui a changé ailleurs depuis.
      const touched = (Object.keys(before) as (keyof Entities[K])[]).filter((key) => !isSame(before[key], after[key]));
      return undoable(kind, () => {
        const current = find(kind, id);
        // Une valeur changée depuis, ici ou sur un autre appareil, n’est plus la nôtre : on n’y touche pas.
        const ours = touched.filter((key) => isSame(current[key], after[key]));
        if (touched.length && !ours.length) throw new InventoryError('changed-since', 'Ça a été modifié entre-temps.');
        return { save: { ...current, ...Object.fromEntries(ours.map((key) => [key, before[key]])) } };
      });
    });

  const remove = <K extends EntityKind>(kind: K, id: string): Promise<Undo> =>
    enqueue(async () => {
      find(kind, id);
      await apply(kind, { remove: id });
      // Relu au moment d’annuler : une fusion a pu le modifier, ou l’avoir déjà rétabli.
      return undoable(kind, async () => {
        const [row] = await db.all<Row>(`SELECT * FROM ${kind} WHERE id = ?`, [id]);
        return { save: MAPPINGS[kind].fromRow(row) };
      });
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
        return create('furniture', { id: deps.newId(), ...cleanFurniture(input), position, photo: null });
      }),
    updateFurniture: (id, input) => update('furniture', id, (before) => cleanFurniture({ ...before, ...input })),
    removeFurniture: (id) => remove('furniture', id),

    async setPhoto(id, { bytes, width, height }) {
      const photo = readPhoto({ id: await deps.photos.digest(bytes), size: bytes.length, width, height, frames: {} });
      if (!photo) throw photoError('Cette photo est illisible ou trop lourde. Essaies-en une autre.');
      // L’image d’abord : au pire, elle reste sans meuble jusqu’à la prochaine ouverture.
      await enqueue(() => photos.add(photo, bytes));
      return update('furniture', id, { photo });
    },
    removePhoto: (id) => update('furniture', id, { photo: null }),
    setFrames: (id, traced, edits) =>
      update('furniture', id, ({ photo: current }) => {
        const base = current?.id === traced.id ? current : traced;
        const photo = readPhoto({ ...base, frames: mergeFrames(base.frames, edits) });
        if (!photo) throw photoError('Ces cadres sont incorrects. Recommence.');
        return { photo };
      }),
    getPhotoUri: (photo) => photos.uri(photo),

    addBox: (name, place) =>
      enqueue(async () => {
        const number = (await readLastBoxNumber(db)) + 1;
        const created = await create('box', { id: deps.newId(), number, name: cleanName(name), place: shelfPlace(place) });
        return { ...created, number };
      }),
    renameBox: async (id, name) => update('box', id, { name: cleanName(name) }),
    setBoxNumber: async (id, number) => {
      if (!Number.isInteger(number) || number < 1 || number > MAX_BOX_NUMBER) {
        throw new InventoryError('number-invalid', `Choisis un numéro entre 1 et ${MAX_BOX_NUMBER}.`);
      }
      return update('box', id, { number });
    },
    moveBox: async (id, place) => update('box', id, { place: shelfPlace(place) }),
    removeBox: (id) => remove('box', id),
    getRemovedBox: (id) =>
      enqueue(async () => {
        const [row] = await db.all<Row>('SELECT * FROM box WHERE id = ? AND deleted_at IS NOT NULL', [id]);
        return row ? MAPPINGS.box.fromRow(row) : null;
      }),

    addItem: (name, kind, place) =>
      enqueue(() => create('item', completeItem({ id: deps.newId(), name: cleanName(name), kind, stock: 'ok', isOut: false, place: cleanPlace(place) }))),
    renameItem: (id, name, kind?: ItemKind) => update('item', id, { name: cleanName(name), ...(kind && { kind }) }),
    setKind: (id, kind) => update('item', id, { kind }),
    setStock: (id, stock) => update('item', id, { stock }),
    setOut: async (id, isOut, to = '') => {
      const name = cleanName(to);
      return update('item', id, (before) => ({ isOut: isOut && (before.isOut && borrowerOf(before) === name ? before.isOut : { to: name, since: deps.now() }) }));
    },
    getBorrowers: () => enqueue(() => readBorrowers(db)),
    moveItem: async (id, place) => update('item', id, { place: cleanPlace(place) }),
    removeItem: (id) => remove('item', id),

    addProject: (name) => enqueue(() => create('project', { id: deps.newId(), name: cleanName(name), notes: '', doneAt: null })),
    updateProject: async (id, { name, notes }) =>
      update('project', id, { ...(name !== undefined && { name: cleanName(name) }), ...(notes !== undefined && { notes: cleanNotes(notes) }) }),
    setProjectDone: (id, isDone) => update('project', id, ({ doneAt }) => ({ doneAt: isDone ? (doneAt ?? deps.now()) : null })),
    removeProject: (id) => remove('project', id),

    addStep: (projectId, name, parentId = null) =>
      enqueue(() => {
        const position = Math.max(0, ...snapshot.steps.filter((step) => step.projectId === projectId).map((step) => step.position)) + 1;
        return create('step', { id: deps.newId(), projectId, parentId, name: cleanName(name), note: '', isDone: false, position });
      }),
    updateStep: async (id, { name, note }) =>
      update('step', id, { ...(name !== undefined && { name: cleanName(name) }), ...(note !== undefined && { note: cleanText(note) }) }),
    setStepDone: (id, isDone) => update('step', id, { isDone }),
    moveStep: (id, by) => update('step', id, ({ position }) => ({ position: stepPosition(snapshot, id, by) ?? position })),
    removeStep: (id) => remove('step', id),

    addNeed: (projectId, { name, itemId, quantity }) =>
      enqueue(() => create('need', { id: deps.newId(), projectId, name: cleanName(name), itemId, quantity: cleanText(quantity), state: 'missing' })),
    updateNeed: async (id, { name, itemId, quantity }) =>
      update('need', id, { ...(name !== undefined && { name: cleanName(name) }), ...(itemId !== undefined && { itemId }), ...(quantity !== undefined && { quantity: cleanText(quantity) }) }),
    setNeedState: (id, state) => update('need', id, { state }),
    removeNeed: (id) => remove('need', id),

    exportJson: () =>
      enqueue(async () => {
        const images: Record<string, string> = {};
        for (const { photo } of snapshot.furniture) {
          const bytes = photo && (await photos.read(photo));
          if (bytes) images[photo.id] = toBase64(bytes);
        }
        const now = deps.now();
        exported = { savedAt: now, lines: lineCount };
        return toBackup({ snapshot, lastBoxNumber: await readLastBoxNumber(db), images }, now);
      }),
    async importJson(json) {
      const { snapshot: imported, lastBoxNumber, images } = fromBackup(json);
      // Toutes vérifiées avant d’en écrire une seule.
      const received = imported.furniture.flatMap(({ photo }) => (photo && photo.id in images ? [{ photo, bytes: fromBase64(images[photo.id]) }] : []));
      for (const { photo, bytes } of received) {
        if (!bytes || !(await photos.matches(photo, bytes))) throw invalid('une photo est abîmée.');
      }
      await enqueue(async () => {
        for (const { photo, bytes } of received) await photos.add(photo, bytes!);
        await commit(async (deletedAt) => {
          const last = Math.max(lastBoxNumber, await readLastBoxNumber(db));
          await writeMeta(db, LAST_BOX_NUMBER, String(last));
          let lines: NewLine[] = [];
          for (const kind of KINDS) {
            const entities = listOf(imported, kind);
            const kept = new Set(entities.map(({ id }) => id));
            // Dans la base et non dans `snapshot`, qui cache le contenu des projets supprimés.
            const living = await db.all<{ id: string }>(`SELECT id FROM ${kind} WHERE deleted_at IS NULL`);
            const removed = living.map(({ id }) => id).filter((id) => !kept.has(id));
            lines = lines.concat(await save(db, kind, entities, removed, deletedAt));
          }
          return lines;
        });
        generation++;
        // Ce contenu est déjà dans un fichier. Mais il n’a pas été fait ici : la date ne change pas.
        await saveBackup({ lines: lineCount }).catch(() => undefined);
      });
    },
    getBackupStatus: () => backupStatus,
    confirmBackup: () =>
      enqueue(async () => {
        if (exported) await saveBackup(exported);
      }),
    snoozeBackup: () => enqueue(() => saveBackup({ snoozedAt: deps.now() })),

    getRecentIds: () => recentIds,
    async rememberItem(id) {
      if (recentIds[0] === id) return;
      const isHere = new Set(snapshot.items.map((item) => item.id));
      recentIds = [id, ...recentIds.filter((other) => other !== id && isHere.has(other))].slice(0, MAX_RECENT);
      publish(snapshot);
      await enqueue(() => local.set(RECENT, JSON.stringify(recentIds))).catch(() => undefined);
    },

    getGroup: () =>
      enqueue(async () => {
        const stored = await local.get(GROUP).catch(() => null);
        if (!stored) return null;
        const { key, syncedAt } = JSON.parse(stored) as Group;
        return { key, syncedAt };
      }),
    setGroup: (group) => enqueue(() => local.set(GROUP, group && JSON.stringify(group))),

    getVersion: () => enqueue(() => readVersion(db)),
    getChangesSince: (known) => enqueue(async () => readChangesSince(db, checkVersion(known))),
    merge: (lines) =>
      enqueue(async () => {
        const received = checkLines(lines);
        await commit(async () => [...(await rebuild(db, received)), ...(await repair(db))], received);
      }),

    getMissingPhotos: async () => {
      const missing = snapshot.furniture.flatMap(({ photo }) => (photo && !photos.uri(photo) ? [[photo.id, { id: photo.id, size: photo.size }] as const] : []));
      return [...new Map(missing).values()];
    },
    readPhoto: (photo) =>
      enqueue(async () => {
        const wasHere = !!photos.uri(photo);
        const bytes = await photos.read(photo);
        // Abîmée, elle manque de nouveau : la synchro doit le savoir.
        if (wasHere && !bytes) publish({ ...snapshot });
        return bytes;
      }),
    async addPhoto(photo, bytes) {
      if (!(await photos.matches(photo, bytes))) return false;
      await enqueue(() => photos.add(photo, bytes));
      // Le contenu n’a pas changé, mais les écrans peuvent maintenant montrer l’image.
      publish({ ...snapshot });
      return true;
    },
  };
}
