import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FurnitureInput, Inventory, InventoryErrorCode } from '../domain/inventory';
import { InventoryError } from '../domain/inventory';
import { findBox, findDuplicates, findFurniture } from '../domain/places';
import type { GroupStore, ChangeLine, Replica } from '../domain/replica';
import type { Place, Snapshot } from '../domain/types';
import { createMemoryPhotos } from './memoryPhotos';
import { openNodeDb } from './nodeDb';
import { openInventory } from './sqliteInventory';

type Phone = Inventory & Replica & GroupStore & { name: string; clock: { now: number }; db: ReturnType<typeof openNodeDb>; localDb: ReturnType<typeof openNodeDb> };

const opened: Phone[] = [];
afterEach(() => opened.splice(0).forEach(({ db, localDb }) => [db, localDb].forEach((one) => one.close())));

async function openPhone(name: string, now = 1_000): Promise<Phone> {
  const db = openNodeDb();
  const localDb = openNodeDb();
  const clock = { now };
  let ids = 0;
  const inventory = await openInventory(db, { newId: () => `${name}${ids++}`, now: () => clock.now, photos: createMemoryPhotos(), openLocalDb: async () => localDb });
  const phone = { ...inventory, name, clock, db, localDb };
  opened.push(phone);
  return phone;
}

/** Donne à `to` ce qui lui manque ; renvoie le nombre de lignes. */
async function send(from: Phone, to: Phone): Promise<number> {
  const lines = await from.getChangesSince(await to.getVersion());
  await to.merge(lines);
  return lines.length;
}

/** Échanges dans les deux sens jusqu’à ce que plus rien ne circule ; renvoie le nombre de tours utiles. */
async function settle(...phones: Phone[]): Promise<number> {
  for (let round = 0; round < 10; round++) {
    let sent = 0;
    for (const from of phones) for (const to of phones) if (from !== to) sent += await send(from, to);
    if (!sent) return round;
  }
  throw new Error('Les téléphones ne se stabilisent pas.');
}

/** L’ordre d’affichage dépend de l’ordre d’arrivée : il peut différer. */
const byId = <T extends { id: string }>(entities: readonly T[]) => [...entities].sort((a, b) => (a.id < b.id ? -1 : 1));
const sorted = ({ furniture, boxes, items, projects, steps, needs }: Snapshot) => ({ furniture: byId(furniture), boxes: byId(boxes), items: byId(items), projects: byId(projects), steps: byId(steps), needs: byId(needs) });
const contents = (phone: Phone) => sorted(phone.getSnapshot());
const journal = (phone: Phone) => phone.getChangesSince({});
const item = (phone: Phone, id: string) => phone.getSnapshot().items.find((candidate) => candidate.id === id);
const shelves = (letter: string, slots = 6): FurnitureInput => ({ letter, name: 'Étagère', zone: 'Mur du fond', kind: 'shelves', slots });
const refuses = (promise: Promise<unknown>, code: InventoryErrorCode) => expect(promise).rejects.toMatchObject({ name: 'InventoryError', code });

/** Deux téléphones associés : un meuble A, une boîte vide en A1, un objet en A5. */
async function pair() {
  const [a, b] = [await openPhone('a'), await openPhone('b')];
  const { id: furnitureId } = await a.addFurniture(shelves('A'));
  const { id: boxId } = await a.addBox('Vis', { furnitureId, slot: 1 });
  const { id: itemId } = await a.addItem('Colle', 'consumable', { furnitureId, slot: 5 });
  await settle(a, b);
  return { a, b, furnitureId, boxId, itemId };
}

describe('fusion', () => {
  it('associe deux téléphones qui ont déjà chacun un inventaire', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    for (const phone of [a, b]) {
      const { id: furnitureId } = await phone.addFurniture(shelves('A'));
      const { id: boxId } = await phone.addBox('Vis', { furnitureId, slot: 1 });
      await phone.addItem(`Vis 4 × 40 ${phone.name}`, 'supply', { boxId });
    }
    expect(await settle(a, b)).toBe(1);
    expect(contents(a)).toEqual(contents(b));
    const { furniture, boxes, items } = a.getSnapshot();
    expect([furniture.length, boxes.length, items.length]).toEqual([2, 2, 2]);
    expect(findDuplicates(b.getSnapshot())).toMatchObject({ furniture: [{ length: 2 }], boxes: [{ length: 2 }] });
    // Rien n’est réparé ni renuméroté.
    expect((await journal(a)).length).toBe(2 * (7 + 3 + 5));

    const twin = boxes[1];
    await a.setBoxNumber(twin.id, 9);
    await settle(a, b);
    expect(findDuplicates(b.getSnapshot()).boxes).toEqual([]);
    expect((await b.addBox('Neuve', twin.place)).number).toBe(10);
  });

  it('garde les deux changements faits sur des champs différents, et le dernier sur un même champ', async () => {
    const { a, b, itemId } = await pair();
    a.clock.now = 2_000;
    b.clock.now = 3_000;
    await a.renameItem(itemId, 'Colle à bois');
    await a.setStock(itemId, 'low');
    await b.setStock(itemId, 'out');
    await settle(a, b);
    for (const phone of [a, b]) expect(item(phone, itemId)).toMatchObject({ name: 'Colle à bois', stock: 'out' });
  });

  it('à horloge égale, tous les téléphones choisissent le même', async () => {
    const { a, b, itemId } = await pair();
    a.clock.now = b.clock.now = 2_000;
    await a.setStock(itemId, 'low');
    await b.setStock(itemId, 'out');
    await settle(a, b);
    for (const phone of [a, b]) expect(item(phone, itemId)?.stock).toBe('out');
  });

  it('donne le même résultat deux fois, dans le désordre et par lots', async () => {
    const { a, b, boxId, itemId, furnitureId } = await pair();
    b.clock.now = 2_000;
    await b.moveItem(itemId, { boxId });
    await b.setStock(itemId, 'low');
    await a.updateFurniture(furnitureId, shelves('B', 8));
    await settle(a, b);
    const lines = await journal(a);

    const whole = await openPhone('c');
    await whole.merge([...lines].reverse());
    const listener = vi.fn();
    whole.subscribe(listener);
    const before = whole.getSnapshot();
    await whole.merge(lines);
    await whole.merge([]);
    expect(whole.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();

    const parts = await openPhone('d');
    for (const clock of new Set(lines.map((line) => line.clock))) await parts.merge(lines.filter((line) => line.clock === clock));
    for (const phone of [whole, parts]) {
      expect(contents(phone)).toEqual(contents(a));
      expect(await phone.getVersion()).toEqual(await a.getVersion());
      expect(await journal(phone)).toHaveLength(lines.length);
    }
  });

  it('prévient une fois les abonnés, et passe dans la file des écritures', async () => {
    const { a, b, itemId } = await pair();
    await a.setStock(itemId, 'low');
    await a.renameItem(itemId, 'Colle à bois');
    const lines = await a.getChangesSince(await b.getVersion());
    const listener = vi.fn();
    b.subscribe(listener);
    await Promise.all([b.merge(lines), b.setStock(itemId, 'out'), b.merge(lines)]);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(item(b, itemId)).toMatchObject({ name: 'Colle à bois', stock: 'out' });
  });

  it('un téléphone réglé dans le futur gagne avant la synchro, plus après', async () => {
    const { a, b, itemId } = await pair();
    a.clock.now = 9_000_000_000_000;
    await a.setStock(itemId, 'low');
    b.clock.now = 5_000;
    await b.setStock(itemId, 'out');
    await settle(a, b);
    expect(item(b, itemId)?.stock).toBe('low');
    await b.setStock(itemId, 'ok');
    await settle(a, b);
    for (const phone of [a, b]) expect(item(phone, itemId)?.stock).toBe('ok');
  });

  it('associe 3000 objets rapidement', async () => {
    const { a, furnitureId } = await pair();
    const file = JSON.parse(await a.exportJson());
    const [first] = file.items;
    await a.importJson(JSON.stringify({ ...file, items: Array.from({ length: 3000 }, (_, i) => ({ ...first, id: `x${i}` })) }));
    const other = await openPhone('c');
    const start = performance.now();
    await send(a, other);
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(other.getSnapshot().items).toHaveLength(3000);
    expect(findFurniture(other.getSnapshot(), furnitureId)).not.toBeNull();
  });
});

describe('réparations', () => {
  it('rétablit la boîte et son meuble, supprimés pendant qu’on y rangeait un objet', async () => {
    const { a, b, furnitureId, boxId, itemId } = await pair();
    await b.moveItem(itemId, { boxId });
    a.clock.now = 5_000;
    await a.removeBox(boxId);
    await a.removeItem(itemId);
    await a.removeFurniture(furnitureId);
    const { id: added } = await b.addItem('Vis 4 × 40', 'supply', { boxId });
    expect(await settle(a, b)).toBeLessThanOrEqual(2);
    for (const phone of [a, b]) {
      expect(findBox(phone.getSnapshot(), boxId)).not.toBeNull();
      expect(findFurniture(phone.getSnapshot(), furnitureId)).not.toBeNull();
      expect(phone.getSnapshot().items.map(({ id }) => id)).toEqual([added]);
    }
  });

  it('rend les étagères occupées, contenu d’une boîte rétablie compris', async () => {
    const { a, b, furnitureId, boxId, itemId } = await pair();
    await b.moveBox(boxId, { furnitureId, slot: 4 });
    await b.addItem('Vis 4 × 40', 'supply', { boxId });
    a.clock.now = 5_000;
    await a.removeBox(boxId);
    await a.removeItem(itemId);
    await a.updateFurniture(furnitureId, shelves('A', 2));
    await settle(a, b);
    for (const phone of [a, b]) expect(findFurniture(phone.getSnapshot(), furnitureId)?.slots).toBe(4);
  });

  it('deux téléphones qui réparent chacun de leur côté se mettent d’accord', async () => {
    const { a, b, furnitureId, itemId } = await pair();
    a.clock.now = 5_000;
    await a.updateFurniture(furnitureId, shelves('A', 5));
    await a.moveItem(itemId, { furnitureId, slot: 1 });
    await a.updateFurniture(furnitureId, shelves('A', 1));
    await b.addItem('Rabot', 'tool', { furnitureId, slot: 6 });
    const [fromA, fromB] = [await a.getChangesSince(await b.getVersion()), await b.getChangesSince(await a.getVersion())];
    await a.merge(fromB);
    await b.merge(fromA);
    expect(contents(a)).toEqual(contents(b));
    expect(await settle(a, b)).toBe(1);
    expect(contents(a)).toEqual(contents(b));
    expect(findFurniture(a.getSnapshot(), furnitureId)?.slots).toBe(6);
  });

  // Contre-exemple : sans ligne de correction, a repartirait de « ok » et b de « out ».
  it('un outil n’hérite pas en cachette du stock saisi sur l’autre téléphone', async () => {
    const { a, b, itemId } = await pair();
    await a.setKind(itemId, 'tool');
    await b.setStock(itemId, 'out');
    await send(b, a);
    expect(item(a, itemId)).toMatchObject({ kind: 'tool', stock: 'ok' });
    await a.setKind(itemId, 'consumable');
    await settle(a, b);
    for (const phone of [a, b]) expect(item(phone, itemId)).toMatchObject({ kind: 'consumable', stock: 'ok' });
  });

  // Limite connue : une réparation faite trop tôt reste, mais les téléphones restent d’accord et rien n’est perdu.
  it('des lots reçus avant ceux qui les précèdent peuvent rétablir une boîte de trop', async () => {
    const { a, b, furnitureId, boxId, itemId } = await pair();
    await a.moveItem(itemId, { boxId });
    await settle(a, b);
    const known = await b.getVersion();
    await a.moveItem(itemId, { furnitureId, slot: 1 });
    await a.removeBox(boxId);
    for (const line of (await a.getChangesSince(known)).reverse()) await b.merge([line]);
    expect(findBox(b.getSnapshot(), boxId)).not.toBeNull();
    await settle(a, b);
    expect(contents(a)).toEqual(contents(b));
    expect(item(a, itemId)?.place).toEqual({ furnitureId, slot: 1 });
  });
});

describe('annulations après une fusion', () => {
  it('ne reprend pas une valeur changée par l’autre téléphone', async () => {
    const { a, b, itemId } = await pair();
    const undo = await a.renameItem(itemId, 'Colle à bois', 'tool');
    b.clock.now = 5_000;
    await b.renameItem(itemId, 'Colle époxy');
    await send(b, a);
    await undo();
    expect(item(a, itemId)).toMatchObject({ name: 'Colle époxy', kind: 'consumable' });

    const undoStock = await a.setStock(itemId, 'low');
    await settle(a, b);
    await b.setStock(itemId, 'out');
    await send(b, a);
    await refuses(undoStock(), 'changed-since');
    expect(item(a, itemId)?.stock).toBe('out');
  });

  it('annuler une suppression garde ce que l’autre téléphone a changé', async () => {
    const { a, b, boxId, itemId } = await pair();
    const [undoItem, undoBox] = [await a.removeItem(itemId), await a.removeBox(boxId)];
    await b.renameItem(itemId, 'Colle époxy');
    await b.renameBox(boxId, 'Vis à bois');
    await b.addItem('Vis 4 × 40', 'supply', { boxId });
    await send(b, a);
    expect(findBox(a.getSnapshot(), boxId)?.name).toBe('Vis à bois');
    await undoBox();
    await undoItem();
    expect(findBox(a.getSnapshot(), boxId)?.name).toBe('Vis à bois');
    expect(item(a, itemId)?.name).toBe('Colle époxy');
  });

  it('refuse si l’autre téléphone a rempli ou supprimé', async () => {
    const { a, b, furnitureId, itemId } = await pair();
    const box = await a.addBox('Neuve', { furnitureId, slot: 2 });
    const undoStock = await a.setStock(itemId, 'low');
    await settle(a, b);
    await b.moveItem(itemId, { boxId: box.id });
    await settle(a, b);
    await refuses(box.undo(), 'not-empty');
    await b.removeItem(itemId);
    await settle(a, b);
    await refuses(undoStock(), 'not-found');
  });
});

describe('formulaire de meuble ouvert pendant une fusion', () => {
  it('n’enregistre que les champs modifiés ici', async () => {
    const { a, b, furnitureId } = await pair();
    b.clock.now = 2_000;
    await b.updateFurniture(furnitureId, { name: 'Établi', slots: 9 });
    await settle(a, b);
    a.clock.now = 3_000;
    const undo = await a.updateFurniture(furnitureId, { zone: ' Mur de gauche ' });
    await settle(a, b);
    for (const phone of [a, b]) expect(findFurniture(phone.getSnapshot(), furnitureId)).toMatchObject({ letter: 'A', name: 'Établi', slots: 9, zone: 'Mur de gauche' });
    await undo();
    expect(findFurniture(a.getSnapshot(), furnitureId)).toMatchObject({ name: 'Établi', zone: 'Mur du fond' });
  });
});

describe('lignes reçues invalides', () => {
  const good: ChangeLine = { clock: '000000000009000.000000', deviceId: 'z', entity: 'item', entityId: 'a3', field: 'stock', value: '"low"' };
  it.each<[string, unknown]>([
    ['pas une liste', {}],
    ['ligne vide', [good, null]],
    ['horloge mal formée', [{ ...good, clock: '9000.0' }]],
    ['horloge absurde', [{ ...good, clock: '999999999999999.000000' }]],
    ['appareil absent', [{ ...good, deviceId: '' }]],
    ['entité inconnue', [{ ...good, entity: 'constructor' }]],
    ['champ inconnu', [{ ...good, field: 'constructor' }]],
    ['champ calculé', [{ ...good, field: 'category', value: '"x"' }]],
    ['pas du JSON', [good, { ...good, field: 'kind', value: 'tool' }]],
    ['valeur déjà décodée', [{ ...good, field: 'isOut', value: true }]],
    ['stock inconnu', [{ ...good, value: '"x"' }]],
    ['nom vide', [{ ...good, field: 'name', value: '""' }]],
    ['nom non nettoyé', [{ ...good, field: 'name', value: '"a\\nb"' }]],
    ['deux emplacements', [{ ...good, field: 'place', value: '{"boxId":"a2","furnitureId":"a1","slot":1}' }]],
    ['étagère impossible', [{ ...good, field: 'place', value: '{"furnitureId":"a1","slot":41}' }]],
    ['lettre interdite', [{ ...good, entity: 'furniture', entityId: 'a1', field: 'letter', value: '"M"' }]],
    ['nombre écrit autrement', [{ ...good, entity: 'box', entityId: 'a2', field: 'number', value: '1e1' }]],
    ['objet incomplet', [good, { ...good, entityId: 'inconnu' }]],
    ['boîte inconnue', [good, { ...good, field: 'place', value: '{"boxId":"?"}' }]],
    ['meuble inconnu', [good, { ...good, field: 'place', value: '{"furnitureId":"?","slot":1}' }]],
    ['deux valeurs pour une même écriture', [good, { ...good, value: '"out"' }]],
  ])('refuse tout le lot : %s', async (_, lines) => {
    const { a } = await pair();
    const [before, lineCount] = [a.getSnapshot(), (await journal(a)).length];
    const listener = vi.fn();
    a.subscribe(listener);
    await refuses(a.merge(lines as ChangeLine[]), 'sync-invalid');
    expect(a.getSnapshot()).toBe(before);
    expect(await journal(a)).toHaveLength(lineCount);
    expect(listener).not.toHaveBeenCalled();
    await a.merge([good]);
    expect(item(a, 'a3')?.stock).toBe('low');
  });

  it('refuse un vecteur mal formé', async () => {
    const { a } = await pair();
    await refuses(a.getChangesSince({ b: '9' }), 'sync-invalid');
    await refuses(a.getChangesSince(null as never), 'sync-invalid');
  });
});

describe('groupe', () => {
  const group = { key: 'AB'.repeat(32), syncedAt: 1_000 };
  const reopen = (phone: Phone, phoneId: string | null) => openInventory(phone.db, { newId: () => `neuf-${phoneId}`, now: () => 5_000, phoneId, photos: createMemoryPhotos(), openLocalDb: async () => phone.localDb });

  it('se retrouve à la réouverture, se remplace et se quitte', async () => {
    const a = await openPhone('a');
    const first = await reopen(a, 'téléphone 1');
    expect(await first.getGroup()).toBeNull();
    await first.setGroup(group);
    const second = await reopen(a, 'téléphone 1');
    expect(await second.getGroup()).toEqual(group);
    await second.setGroup({ ...group, syncedAt: 2_000 });
    expect(await second.getGroup()).toEqual({ ...group, syncedAt: 2_000 });
    await second.setGroup(null);
    expect(await second.getGroup()).toBeNull();
  });

  it('ne suit pas une base copiée ou restaurée', async () => {
    const a = await openPhone('a');
    await (await reopen(a, 'téléphone 1')).setGroup(group);
    expect(await (await reopen(a, 'téléphone 2')).getGroup()).toBeNull();
    expect(await (await reopen(a, 'téléphone 1')).getGroup()).toBeNull();
  });

  it('reste hors du journal et de la sauvegarde, et survit à un import', async () => {
    const a = await openPhone('a');
    await a.addFurniture(shelves('A'));
    await a.setGroup(group);
    const backup = await a.exportJson();
    expect(backup).not.toContain(group.key);
    expect(JSON.stringify(await journal(a))).not.toContain(group.key);
    await a.importJson(backup);
    expect(await a.getGroup()).toEqual(group);
  });
});

describe('base copiée sur un autre téléphone', () => {
  const reopen = (phone: Phone, phoneId: string | null) => openInventory(phone.db, { newId: () => `neuf-${phoneId}`, now: () => 5_000, phoneId, photos: createMemoryPhotos(), openLocalDb: async () => phone.localDb });
  const devices = async (replica: Replica) => Object.keys(await replica.getVersion());

  it('prend un nouvel identifiant d’appareil, et garde le journal', async () => {
    const a = await openPhone('a');
    await reopen(a, 'téléphone 1');
    const { id } = await a.addFurniture(shelves('A'));
    const before = await journal(a);
    const known = await devices(a);

    const same = await reopen(a, 'téléphone 1');
    await same.updateFurniture(id, { name: 'Armoire' });
    expect(await devices(same)).toEqual(known);

    const copy = await reopen(a, 'téléphone 2');
    expect(copy.getSnapshot()).toEqual(same.getSnapshot());
    expect(await copy.getChangesSince({})).toEqual(expect.arrayContaining(before));
    await copy.updateFurniture(id, { name: 'Établi' });
    expect(await devices(copy)).toEqual([...known, 'neuf-téléphone 2'].sort());

    // Le changement n’a lieu qu’une fois.
    const again = await reopen(a, 'téléphone 2');
    await again.updateFurniture(id, { name: 'Bureau' });
    expect(await devices(again)).toHaveLength(2);
  });

  it('une base revenue en arrière récupère ses propres changements oubliés', async () => {
    const { a, b, itemId } = await pair();
    await reopen(a, 'installation 1');
    await a.db.exec('CREATE TABLE copie AS SELECT * FROM change; CREATE TABLE objets AS SELECT * FROM item');
    await a.setStock(itemId, 'out');
    await settle(a, b);
    // Désinstallée puis réinstallée : Android remet la copie d’avant ce changement.
    await a.db.exec('DELETE FROM change; INSERT INTO change SELECT * FROM copie; DELETE FROM item; INSERT INTO item SELECT * FROM objets');
    const restored = { ...a, ...(await reopen(a, 'installation 2')) };
    await restored.renameItem(itemId, 'Colle à bois');
    await settle(restored, b);
    for (const phone of [restored, b]) expect(item(phone, itemId)).toMatchObject({ name: 'Colle à bois', stock: 'out' });
  });

  it('sans identifiant de téléphone lisible, rien ne change', async () => {
    const a = await openPhone('a');
    await a.addFurniture(shelves('A'));
    await reopen(a, 'téléphone 1');
    const unknown = await reopen(a, null);
    await unknown.addFurniture(shelves('B'));
    expect(await devices(unknown)).toHaveLength(1);
  });
});

describe('import d’une sauvegarde', () => {
  it('revient en arrière aussi sur l’autre téléphone, sauf ce que le premier ne connaissait pas', async () => {
    const { a, b, furnitureId, itemId } = await pair();
    const json = await a.exportJson();
    const { id: known } = await b.addItem('Rabot', 'tool', { furnitureId, slot: 1 });
    await b.setStock(itemId, 'out');
    await settle(a, b);
    const { id: unknown } = await b.addItem('Scie', 'tool', { furnitureId, slot: 2 });
    await a.importJson(json);
    await settle(a, b);
    for (const phone of [a, b]) {
      expect(item(phone, itemId)?.stock).toBe('ok');
      expect(item(phone, known)).toBeUndefined();
      expect(item(phone, unknown)?.name).toBe('Scie');
    }
  });
});

describe('répliques, opérations au hasard', () => {
  /** Suite pseudo-aléatoire fixe : un échec se reproduit. */
  function randomness(seed: number) {
    let state = seed;
    const next = (n: number) => (state = (state * 48_271) % 2_147_483_647) % n;
    return { next, pick: <T>(values: readonly T[]): T => values[next(values.length)] };
  }

  /** Le résultat attendu, calculé sans SQL : la dernière ligne de chaque champ. */
  function lastValues(lines: readonly ChangeLine[]) {
    const last = new Map<string, ChangeLine>();
    for (const line of lines) {
      const key = `${line.entity}/${line.entityId}/${line.field}`;
      const known = last.get(key);
      if (!known || line.clock > known.clock || (line.clock === known.clock && line.deviceId > known.deviceId)) last.set(key, line);
    }
    return (entity: string, id: string, field: string): unknown => JSON.parse(last.get(`${entity}/${id}/${field}`)?.value ?? 'null');
  }

  const seen = { repaired: 0, duplicates: 0, refused: 0, undone: 0, imported: 0 };

  async function play(count: number, seed: number) {
    const { next, pick } = randomness(seed);
    // Des heures décalées, parfois de très loin.
    const phones = await Promise.all(Array.from({ length: count }, (_, i) => openPhone('abc'[i], 1_000 + next(4) * (i === 1 ? 1_000_000 : 20))));
    const undos = new Map(phones.map((phone) => [phone, [] as (() => Promise<void>)[]]));
    const backups: string[] = [];

    async function act(phone: Phone): Promise<unknown> {
      const { furniture, boxes, items, projects, steps, needs } = phone.getSnapshot();
      const keep = async (write: Promise<(() => Promise<void>) | { undo(): Promise<void> }>) => {
        const done = await write;
        undos.get(phone)!.push(typeof done === 'function' ? done : done.undo);
      };
      const addFurniture = () => keep(phone.addFurniture(shelves(pick([...'ABCDEF']), 1 + next(6))));
      if (!furniture.length) return addFurniture();
      const shelf = () => {
        const { id, slots } = pick(furniture);
        return { furnitureId: id, slot: 1 + next(slots) };
      };
      const place = (): Place => (boxes.length && next(2) ? { boxId: pick(boxes).id } : shelf());
      const actions: (() => Promise<unknown> | undefined)[] = [
        addFurniture,
        () => keep(phone.addBox('Boîte', shelf())),
        ...Array.from({ length: 3 }, () => () => keep(phone.addItem(pick(['Vis 4 × 40', 'Marteau', 'Colle']), pick(['tool', 'supply', 'consumable']), place()))),
        // Réduit ou agrandit, et change parfois de lettre.
        ...Array.from({ length: 3 }, () => () => {
          const { id, letter } = pick(furniture);
          return keep(phone.updateFurniture(id, shelves(next(3) ? letter : pick([...'ABCDEF']), 1 + next(6))));
        }),
        ...Array.from({ length: 2 }, () => () => keep(phone.removeFurniture(pick(furniture).id))),
        () => keep(phone.removeFurniture(pick(furniture).id)),
        async () => backups.push(await phone.exportJson()),
        async () => {
          if (!backups.length || next(3)) return;
          await phone.importJson(pick(backups));
          seen.imported++;
        },
        async () => {
          const undo = undos.get(phone)!.pop();
          if (!undo) return;
          await undo();
          seen.undone++;
        },
      ];
      if (boxes.length) {
        const { id } = pick(boxes);
        actions.push(
          () => keep(phone.renameBox(id, pick(['Vis', 'Clous']))),
          () => keep(phone.moveBox(id, shelf())),
          () => keep(phone.setBoxNumber(id, 1 + next(8))),
          () => keep(phone.removeBox(id)),
          () => keep(phone.removeBox(id)),
        );
      }
      if (items.length) {
        const { id } = pick(items);
        actions.push(
          () => keep(phone.renameItem(id, pick(['Vis 5 × 80', 'Scie', 'Mastic']))),
          () => keep(phone.setKind(id, pick(['tool', 'supply', 'consumable']))),
          () => keep(phone.setStock(id, pick(['ok', 'low', 'out']))),
          () => keep(phone.setOut(id, next(2) === 1)),
          () => keep(phone.setOut(id, true, pick(['Camille', 'Alix']))),
          () => keep(phone.moveItem(id, place())),
          () => keep(phone.moveItem(id, place())),
          () => keep(phone.removeItem(id)),
          () => keep(phone.removeItem(id)),
        );
      }
      actions.push(() => keep(phone.addProject('Étagère')));
      if (projects.length) {
        const { id } = pick(projects);
        const parents = steps.filter((other) => other.projectId === id && other.parentId === null);
        actions.push(
          () => keep(phone.updateProject(id, { notes: pick(['', 'deux\nlignes']) })),
          () => keep(phone.setProjectDone(id, next(2) === 1)),
          () => keep(phone.removeProject(id)),
          () => keep(phone.addStep(id, 'Couper')),
          () => keep(phone.addStep(id, 'Tracer', parents.length ? pick(parents).id : null)),
          () => keep(phone.addNeed(id, { name: 'Vis', itemId: items.length ? pick(items).id : null, quantity: '6' })),
        );
      }
      if (steps.length) {
        const { id } = pick(steps);
        actions.push(
          () => keep(phone.setStepDone(id, next(2) === 1)),
          () => keep(phone.moveStep(id, next(2) ? 1 : -1)),
          () => keep(phone.removeStep(id)),
        );
      }
      if (needs.length) actions.push(() => keep(phone.setNeedState(pick(needs).id, pick(['missing', 'toBuy', 'here']))));
      return pick(actions)();
    }

    for (let step = 0; step < 60; step++) {
      const phone = pick(phones);
      phone.clock.now += next(30);
      try {
        await act(phone);
      } catch (error) {
        if (!(error instanceof InventoryError)) throw error;
        seen.refused++;
      }
      // Une synchro partielle : un seul sens, entre deux téléphones pris au hasard.
      if (!next(12)) await send(phone, pick(phones.filter((other) => other !== phone)));
    }

    const lines = (await Promise.all(phones.map(journal))).flat();
    const expected = lastValues(lines);
    const living = [...new Set(lines.filter(({ entity }) => entity === 'item').map(({ entityId }) => entityId))].filter((id) => expected('item', id, 'deletedAt') === null);

    const rounds = await settle(...phones);
    expect(rounds).toBeLessThanOrEqual(3);

    const final = contents(phones[0]);
    const history = await journal(phones[0]);
    for (const phone of phones) {
      expect(contents(phone)).toEqual(final);
      expect(await phone.getVersion()).toEqual(await phones[0].getVersion());
      expect(await journal(phone)).toHaveLength(history.length);
    }

    // Aucun objet perdu, et chacun là où on l’a rangé en dernier.
    expect(final.items.map(({ id }) => id).sort()).toEqual(living.sort());
    for (const { id, name, kind, place } of final.items) {
      expect({ name, kind, place }).toEqual({ name: expected('item', id, 'name'), kind: expected('item', id, 'kind'), place: expected('item', id, 'place') });
    }
    // Aucun emplacement inexistant.
    for (const { place } of [...final.boxes, ...final.items]) {
      if ('boxId' in place) expect(findBox(final, place.boxId)).not.toBeNull();
      else expect(findFurniture(final, place.furnitureId)?.slots ?? 0).toBeGreaterThanOrEqual(place.slot);
    }
    // Les tables disent la même chose que le journal, entités supprimées comprises.
    const now = lastValues(history);
    for (const { id, is_out, loan, stock, deleted_at } of await phones[0].db.all<Record<string, unknown>>('SELECT * FROM item')) {
      const fields = ['isOut', 'stock', 'deletedAt'].map((field) => now('item', id as string, field));
      expect([loan === null ? is_out === 1 : JSON.parse(loan as string), stock, deleted_at]).toEqual(fields);
    }

    if (history.length > new Set(lines.map((line) => JSON.stringify(line))).size) seen.repaired++;
    const { furniture, boxes } = findDuplicates(final);
    if (furniture.length || boxes.length) seen.duplicates++;
    phones.forEach(({ db }) => db.close());
    opened.length = 0;
  }

  it.each([2, 3])('%i téléphones finissent identiques, sans rien perdre', async (count) => {
    for (let seed = 1; seed <= 40; seed++) {
      await play(count, seed * 7_919).catch((error: Error) => {
        error.message = `graine ${seed} : ${error.message}`;
        throw error;
      });
    }
  });

  it('les tirages couvrent bien les cas difficiles', () => {
    for (const [name, times] of Object.entries(seen)) expect(times, name).toBeGreaterThan(5);
  });
});
