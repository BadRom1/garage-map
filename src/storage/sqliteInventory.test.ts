import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GARAGE } from '../domain/fixtures';
import type { FurnitureInput, Inventory, InventoryErrorCode } from '../domain/inventory';
import { itemCode } from '../domain/places';
import type { SqlDb } from './db';
import { openNodeDb } from './nodeDb';
import { openInventory } from './sqliteInventory';

type ChangeRow = { clock: string; device_id: string; entity: string; entity_id: string; field: string; value: string };

let db: ReturnType<typeof openNodeDb>;
let inventory: Inventory;
let time: number;
let ids: number;
const deps = { newId: () => `id-${++ids}`, now: () => time };

const shelves = (letter: string, slots = 6): FurnitureInput => ({ letter, name: 'Étagère', zone: 'Mur du fond', kind: 'shelves', slots });
const journal = () => db.all<ChangeRow>('SELECT * FROM change ORDER BY clock, entity, entity_id, field');
const refuses = (promise: Promise<unknown>, code: InventoryErrorCode) =>
  expect(promise).rejects.toMatchObject({ name: 'InventoryError', code, message: expect.stringMatching(/\S/) });
const item = (id: string) => inventory.getSnapshot().items.find((candidate) => candidate.id === id);

beforeEach(async () => {
  time = 1_000;
  ids = 0;
  db = openNodeDb();
  inventory = await openInventory(db, deps);
});
afterEach(() => db.close());

/** Un meuble B, une boîte en B1, un objet dans la boîte et un objet en B5. */
async function fill() {
  const { id: furnitureId } = await inventory.addFurniture(shelves('B'));
  const { id: boxId } = await inventory.addBox('Chevilles', { furnitureId, slot: 1 });
  const { id: boxed } = await inventory.addItem('Cheville 8 × 40', false, { boxId });
  const { id: loose } = await inventory.addItem('Mèche béton 12 × 160', false, { furnitureId, slot: 5 });
  return { furnitureId, boxId, boxed, loose };
}

describe('ouverture', () => {
  it('retrouve tout après fermeture, avec le même appareil', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'garage-map-'));
    try {
      const path = join(folder, 'test.db');
      const first = openNodeDb(path);
      const before = await openInventory(first, deps);
      const { id: furnitureId } = await before.addFurniture(shelves('A'));
      const { id: boxId } = await before.addBox('Vis', { furnitureId, slot: 2 });
      await before.addItem('Douille de 12, carré 1/2', true, { boxId });
      const snapshot = before.getSnapshot();
      const device = await first.all('SELECT * FROM meta');
      first.close();

      const second = openNodeDb(path);
      const after = await openInventory(second, deps);
      expect(after.getSnapshot()).toEqual(snapshot);
      expect(snapshot.items).toHaveLength(1);
      expect(await second.all('SELECT * FROM meta')).toEqual(device);
      expect(await second.all('PRAGMA user_version')).toEqual([{ user_version: 1 }]);
      second.close();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it('refuse une base plus récente que l’appli', async () => {
    await db.exec('PRAGMA user_version = 99');
    await expect(openInventory(db, deps)).rejects.toThrow('plus récente');
  });
});

describe('écritures et annulations', () => {
  it('annule chaque écriture', async () => {
    const { furnitureId, boxId, boxed, loose } = await fill();
    const { id: emptyFurniture } = await inventory.addFurniture(shelves('C'));
    const { id: emptyBox } = await inventory.addBox('Vide', { furnitureId, slot: 2 });
    const writes: Record<string, () => Promise<() => Promise<void>>> = {
      addFurniture: async () => (await inventory.addFurniture(shelves('D'))).undo,
      updateFurniture: () => inventory.updateFurniture(furnitureId, { ...shelves('E', 5), name: 'Établi', zone: 'Mur' }),
      removeFurniture: () => inventory.removeFurniture(emptyFurniture),
      addBox: async () => (await inventory.addBox('Colles', { furnitureId, slot: 3 })).undo,
      renameBox: () => inventory.renameBox(boxId, 'Vis'),
      moveBox: () => inventory.moveBox(boxId, { furnitureId, slot: 6 }),
      removeBox: () => inventory.removeBox(emptyBox),
      addItem: async () => (await inventory.addItem('Marteau', true, { boxId })).undo,
      renameItem: () => inventory.renameItem(loose, 'Vis 4 × 40'),
      setStock: () => inventory.setStock(loose, 'out'),
      setOut: () => inventory.setOut(loose, true),
      moveItem: () => inventory.moveItem(loose, { boxId }),
      removeItem: () => inventory.removeItem(boxed),
    };
    for (const [name, write] of Object.entries(writes)) {
      const before = inventory.getSnapshot();
      const undo = await write();
      expect(inventory.getSnapshot(), name).not.toEqual(before);
      const lines = (await journal()).length;
      await undo();
      expect(inventory.getSnapshot(), name).toEqual(before);
      expect((await journal()).length, name).toBeGreaterThan(lines);
      const restored = inventory.getSnapshot();
      await undo();
      expect(inventory.getSnapshot(), `${name}, deuxième appui`).toBe(restored);
    }
  });

  it('déduit catégorie, dimensions et fractions du nom, et met une majuscule', async () => {
    const { furnitureId, loose } = await fill();
    const { id } = await inventory.addItem('  douille de 12, carré 1/2 ', false, { furnitureId, slot: 1 });
    expect(item(id)).toEqual({
      id, name: 'Douille de 12, carré 1/2', category: 'socket', dimensions: [{ value: 12, unit: 'mm' }], fractions: ['1/2'],
      isTool: false, stock: 'ok', isOut: false, place: { furnitureId, slot: 1 },
    });
    await inventory.renameItem(loose, 'écrou M8');
    expect(item(loose)).toMatchObject({ name: 'Écrou M8', category: 'bolt', dimensions: [{ value: 8, unit: 'M' }], isTool: false });
  });

  it('déplace la boîte avec son contenu', async () => {
    const { furnitureId, boxId, boxed } = await fill();
    await inventory.moveBox(boxId, { furnitureId, slot: 6 });
    expect(itemCode(inventory.getSnapshot(), item(boxed)!)).toBe('B6');
  });

  it('ne redonne jamais un numéro de boîte', async () => {
    const { furnitureId } = await fill();
    const second = await inventory.addBox('Deux', { furnitureId, slot: 1 });
    expect(second.number).toBe(2);
    await inventory.removeBox(second.id);
    expect((await inventory.addBox('Trois', { furnitureId, slot: 1 })).number).toBe(3);
  });

  it('annuler ne remet que les champs touchés', async () => {
    const { loose } = await fill();
    const undo = await inventory.setStock(loose, 'out');
    await inventory.renameItem(loose, 'Mèche bois 10');
    await undo();
    expect(item(loose)).toMatchObject({ stock: 'ok', name: 'Mèche bois 10' });
  });
});

describe('annulations devenues impossibles', () => {
  it('étagère supprimée', async () => {
    const { furnitureId, loose } = await fill();
    const undo = await inventory.moveItem(loose, { furnitureId, slot: 1 });
    await inventory.updateFurniture(furnitureId, shelves('B', 4));
    const before = inventory.getSnapshot();
    await refuses(undo(), 'slot-invalid');
    expect(inventory.getSnapshot()).toBe(before);
    await inventory.updateFurniture(furnitureId, shelves('B', 6));
    await undo();
    expect(item(loose)?.place).toEqual({ furnitureId, slot: 5 });
  });

  it('lettre reprise', async () => {
    const { id } = await inventory.addFurniture(shelves('A'));
    const undo = await inventory.removeFurniture(id);
    await inventory.addFurniture(shelves('A'));
    await refuses(undo(), 'letter-taken');
  });

  it('boîte disparue, meuble rempli, objet supprimé', async () => {
    const { furnitureId, boxId, boxed, loose } = await fill();
    const undoRemove = await inventory.removeItem(boxed);
    await inventory.removeBox(boxId);
    await refuses(undoRemove(), 'not-found');

    const added = await inventory.addFurniture(shelves('C'));
    const undoStock = await inventory.setStock(loose, 'low');
    await inventory.moveItem(loose, { furnitureId: added.id, slot: 1 });
    await refuses(added.undo(), 'not-empty');
    await inventory.removeItem(loose);
    await refuses(undoStock(), 'not-found');
    expect(inventory.getSnapshot().furniture.map(({ id }) => id)).toEqual([furnitureId, added.id]);
  });

  it('inventaire remplacé par un import', async () => {
    const { loose } = await fill();
    const undo = await inventory.removeItem(loose);
    await inventory.importJson(await inventory.exportJson());
    await refuses(undo(), 'not-found');
  });
});

describe('refus', () => {
  it('ne change rien, ni les données ni le journal', async () => {
    const { furnitureId, boxId, loose } = await fill();
    const { id: other } = await inventory.addFurniture(shelves('C'));
    const before = inventory.getSnapshot();
    const lines = await journal();
    const listener = vi.fn();
    inventory.subscribe(listener);

    await refuses(inventory.addFurniture(shelves('b')), 'letter-taken');
    await refuses(inventory.addFurniture(shelves('M')), 'letter-invalid');
    await refuses(inventory.addFurniture(shelves('')), 'letter-invalid');
    await refuses(inventory.addFurniture(shelves('D', 0)), 'slot-invalid');
    await refuses(inventory.addFurniture(shelves('D', 100)), 'slot-invalid');
    await refuses(inventory.addFurniture(shelves('D', 2.5)), 'slot-invalid');
    await refuses(inventory.addFurniture({ ...shelves('D'), name: ' ' }), 'name-empty');
    await refuses(inventory.updateFurniture(other, shelves('B')), 'letter-taken');
    await refuses(inventory.updateFurniture(furnitureId, shelves('B', 4)), 'not-empty');
    await refuses(inventory.updateFurniture('?', shelves('D')), 'not-found');
    await refuses(inventory.removeFurniture(furnitureId), 'not-empty');
    await refuses(inventory.removeFurniture('?'), 'not-found');

    await refuses(inventory.addBox(' ', { furnitureId, slot: 1 }), 'name-empty');
    await refuses(inventory.addBox('Vis', { furnitureId, slot: 7 }), 'slot-invalid');
    await refuses(inventory.addBox('Vis', { furnitureId: '?', slot: 1 }), 'not-found');
    await refuses(inventory.renameBox(boxId, ''), 'name-empty');
    await refuses(inventory.moveBox(boxId, { furnitureId, slot: 0 }), 'slot-invalid');
    await refuses(inventory.removeBox(boxId), 'not-empty');
    await refuses(inventory.removeBox('?'), 'not-found');

    await refuses(inventory.addItem('', false, { boxId }), 'name-empty');
    await refuses(inventory.addItem('Vis', false, { boxId: '?' }), 'not-found');
    await refuses(inventory.renameItem(loose, '  '), 'name-empty');
    await refuses(inventory.moveItem(loose, { furnitureId, slot: 7 }), 'slot-invalid');
    await refuses(inventory.setStock('?', 'low'), 'not-found');
    await refuses(inventory.setOut('?', true), 'not-found');
    await refuses(inventory.removeItem('?'), 'not-found');

    expect(inventory.getSnapshot()).toBe(before);
    expect(await journal()).toEqual(lines);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('abonnement', () => {
  it('garde la même référence tant que rien ne change', async () => {
    const { loose } = await fill();
    const listener = vi.fn();
    const unsubscribe = inventory.subscribe(listener);
    const before = inventory.getSnapshot();
    await inventory.setStock(loose, 'ok');
    expect(inventory.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();

    await inventory.setStock(loose, 'low');
    expect(inventory.getSnapshot()).not.toBe(before);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    await inventory.setStock(loose, 'ok');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('journal', () => {
  it('écrit une ligne par champ modifié, avec l’appareil', async () => {
    const { furnitureId, boxId, loose } = await fill();
    const start = (await journal()).length;
    time = 5_000;
    await inventory.moveItem(loose, { boxId });
    await inventory.removeItem(loose);
    const [{ value: device }] = await db.all<{ value: string }>(`SELECT value FROM meta WHERE key = 'device_id'`);
    const common = { device_id: device, entity: 'item', entity_id: loose };
    expect((await journal()).slice(start)).toEqual([
      { ...common, clock: '000000000005000.000000', field: 'place', value: JSON.stringify({ boxId }) },
      { ...common, clock: '000000000005000.000001', field: 'deletedAt', value: '5000' },
    ]);
    expect(furnitureId).not.toBe(boxId);
  });

  it('avance même si l’heure du téléphone recule, y compris après réouverture', async () => {
    time = 9_000;
    const { loose } = await fill();
    time = 10;
    await inventory.setStock(loose, 'low');
    const reopened = await openInventory(db, deps);
    await reopened.setStock(loose, 'out');
    const stocks = (await journal()).filter(({ field }) => field === 'stock').map(({ value }) => value);
    expect(stocks.slice(-2)).toEqual(['"low"', '"out"']);
    const clocks = new Set((await journal()).map(({ clock }) => clock));
    expect(clocks.size).toBe(6);
    expect([...clocks].every((clock) => clock.startsWith('000000000009000.'))).toBe(true);
  });

  it('annule l’écriture si le journal échoue', async () => {
    let broken = false;
    const fragile: SqlDb = {
      ...db,
      run: (sql, params) => (broken && sql.includes('INTO change') ? Promise.reject(new Error('disque plein')) : db.run(sql, params)),
    };
    const other = await openInventory(fragile, deps);
    const { id } = await other.addFurniture(shelves('A'));
    const before = other.getSnapshot();
    broken = true;
    await expect(other.updateFurniture(id, shelves('B'))).rejects.toThrow('disque plein');
    expect(other.getSnapshot()).toBe(before);
    expect(await db.all('SELECT letter FROM furniture')).toEqual([{ letter: 'A' }]);
    broken = false;
    await other.updateFurniture(id, shelves('B'));
    expect(other.getSnapshot().furniture[0].letter).toBe('B');
  });
});

describe('écritures concurrentes', () => {
  it('passent l’une après l’autre', async () => {
    const { furnitureId } = await fill();
    const boxes = await Promise.all(Array.from({ length: 20 }, (_, i) => inventory.addBox(`Lot ${i}`, { furnitureId, slot: 1 })));
    expect(boxes.map(({ number }) => number)).toEqual(Array.from({ length: 20 }, (_, i) => i + 2));

    const results = await Promise.allSettled([inventory.addFurniture(shelves('Z')), inventory.addFurniture(shelves('Z'))]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect(inventory.getSnapshot().boxes).toHaveLength(21);
  });
});

describe('sauvegarde', () => {
  const backup = (changes: object = {}) => JSON.stringify({ app: 'garage-map', version: 1, ...GARAGE, ...changes });

  it('fait l’aller-retour vers un autre téléphone', async () => {
    await fill();
    const other = openNodeDb();
    const target = await openInventory(other, deps);
    await target.addFurniture(shelves('Q'));
    await target.importJson(await inventory.exportJson());
    expect(target.getSnapshot()).toEqual(inventory.getSnapshot());
    other.close();
  });

  it('revient à une sauvegarde, objets supprimés et lettres échangées compris', async () => {
    const { furnitureId, boxed, loose } = await fill();
    const { id: other } = await inventory.addFurniture(shelves('C'));
    const saved = inventory.getSnapshot();
    const json = await inventory.exportJson();
    await inventory.updateFurniture(other, shelves('D'));
    await inventory.updateFurniture(furnitureId, shelves('C'));
    await inventory.updateFurniture(other, shelves('B'));
    await inventory.removeItem(boxed);
    await inventory.setStock(loose, 'out');
    await inventory.addItem('Marteau', true, { furnitureId, slot: 1 });
    const start = (await journal()).length;
    await inventory.importJson(json);
    expect(inventory.getSnapshot()).toEqual(saved);
    const fields = (await journal()).slice(start).map(({ entity, field }) => `${entity}.${field}`);
    expect(fields.sort()).toEqual(['furniture.letter', 'furniture.letter', 'item.deletedAt', 'item.deletedAt', 'item.stock']);
  });

  it('importe le garage de la maquette', async () => {
    await inventory.importJson(backup());
    expect(inventory.getSnapshot()).toEqual(GARAGE);
    expect((await inventory.addBox('Suivante', { furnitureId: 'f-A', slot: 1 })).number).toBe(8);
  });

  const [furniture] = GARAGE.furniture;
  const [box] = GARAGE.boxes;
  const [first] = GARAGE.items;
  it.each([
    ['pas du JSON', '{'],
    ['null', 'null'],
    ['autre appli', backup({ app: 'autre' })],
    ['version future', backup({ version: 2 })],
    ['liste absente', backup({ items: undefined })],
    ['lettre interdite', backup({ furniture: [...GARAGE.furniture, { ...furniture, id: 'x', letter: 'M' }] })],
    ['lettre en double', backup({ furniture: [...GARAGE.furniture, { ...furniture, id: 'x' }] })],
    ['identifiant en double', backup({ items: [...GARAGE.items, first] })],
    ['numéro de boîte en double', backup({ boxes: [...GARAGE.boxes, { ...box, id: 'x' }] })],
    ['meuble inconnu', backup({ boxes: [...GARAGE.boxes, { ...box, id: 'x', number: 9, place: { furnitureId: '?', slot: 1 } }] })],
    ['boîte inconnue', backup({ items: [{ ...first, place: { boxId: '?' } }] })],
    ['étagère inexistante', backup({ items: [{ ...first, place: { furnitureId: 'f-A', slot: 7 } }] })],
    ['deux emplacements', backup({ items: [{ ...first, place: { boxId: 'b-4', furnitureId: 'f-A', slot: 1 } }] })],
    ['catégorie inconnue', backup({ items: [{ ...first, category: 'x' }] })],
    ['dimension incorrecte', backup({ items: [{ ...first, dimensions: [{ value: '12', unit: 'mm' }] }] })],
    ['nom vide', backup({ items: [{ ...first, name: ' ' }] })],
    ['stock inconnu', backup({ items: [{ ...first, stock: 'x' }] })],
  ])('refuse sans effet : %s', async (_, json) => {
    await fill();
    const before = inventory.getSnapshot();
    const lines = await journal();
    await refuses(inventory.importJson(json), 'backup-invalid');
    expect(inventory.getSnapshot()).toBe(before);
    expect(await journal()).toEqual(lines);
  });

  it('importe 3000 objets', async () => {
    const items = Array.from({ length: 3000 }, (_, i) => ({ ...first, id: `x${i}` }));
    await inventory.importJson(backup({ items }));
    expect(inventory.getSnapshot().items).toHaveLength(3000);
  });
});
