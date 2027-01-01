import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { FurnitureInput } from '../domain/inventory';
import type { SqlDb } from './db';
import { createMemoryPhotos } from './memoryPhotos';
import { migrate } from './migrations';
import { openNodeDb } from './nodeDb';
import { openInventory } from './sqliteInventory';

const KEY = 'AB'.repeat(32);
const OLD_KEY = 'CD'.repeat(32);
const shelves = (letter: string): FurnitureInput => ({ letter, name: 'Étagère', zone: 'Mur du fond', kind: 'shelves', slots: 6 });

let folder: string;
let open: ReturnType<typeof openNodeDb>[];
let time: number;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'garage-map-'));
  open = [];
  time = 1_000;
});
afterEach(() => {
  close();
  rmSync(folder, { recursive: true });
});

const close = () => open.splice(0).forEach((db) => db.close());
const openFile = (name: string) => {
  const db = openNodeDb(join(folder, name));
  open.push(db);
  return db;
};
type Wrap = (db: SqlDb) => SqlDb;
const same: Wrap = (db) => db;
const start = (phoneId: string | null = 'téléphone', wrap = same) => {
  let ids = 0;
  return openInventory(wrap(openFile('garage.db')), {
    newId: () => `${phoneId}-${time}-${ids++}`,
    now: () => time,
    phoneId,
    photos: createMemoryPhotos(),
    openLocalDb: async () => wrap(openFile('local.db')),
  });
};
/** Ce qu’Android copie : la base et son journal WAL, tels qu’ils sont sur le disque. */
const copied = () =>
  readdirSync(folder)
    .filter((name) => name.startsWith('garage.db'))
    .map((name) => readFileSync(join(folder, name), 'latin1'))
    .join('');

/** La base de la version 1.0.18, où la clé a déjà changé et où beaucoup de lignes ont été réécrites. */
async function openOldPhone() {
  const db = openFile('garage.db');
  await migrate(db);
  const write = (key: string, value: string) => db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [key, value]);
  await write('device_id', 'a');
  await write('phone_id', 'téléphone');
  for (let n = 0; n < 200; n++) await write(`bourrage${n}`, 'x'.repeat(100));
  for (const key of [OLD_KEY, KEY]) for (let syncedAt = 1; syncedAt < 1e7; syncedAt *= 10) await write('association', JSON.stringify({ key, side: 'host', syncedAt }));
  await db.run(`DELETE FROM meta WHERE key LIKE 'bourrage%'`);
  // Android tue l’appli sans fermer la base : la clé est encore dans le journal WAL, que la fermeture viderait.
  const files = ['garage.db', 'garage.db-wal'].map((name) => [join(folder, name), readFileSync(join(folder, name))] as const);
  close();
  files.forEach(([path, bytes]) => writeFileSync(path, bytes));
  expect(files[1][1].toString('latin1')).toContain(KEY);
  expect(copied()).toContain(OLD_KEY);
}

describe('clé du groupe', () => {
  it('quitte la base d’une version précédente, sans laisser de trace sur le disque', async () => {
    await openOldPhone();
    const inventory = await start();
    expect(await inventory.getGroup()).toEqual({ key: KEY, syncedAt: 1e6 });
    // Avant la fermeture, qui vide elle aussi le journal WAL.
    expect(copied()).not.toContain(KEY);
    expect(copied()).not.toContain(OLD_KEY);
    expect(await open[0].all(`SELECT * FROM meta WHERE key = 'association'`)).toEqual([]);
    await inventory.setGroup({ key: OLD_KEY, syncedAt: 5 });
    close();
    expect(await (await start()).getGroup()).toEqual({ key: OLD_KEY, syncedAt: 5 });
    expect(copied()).not.toContain(OLD_KEY);
  });

  it('n’est jamais perdue si l’appli est tuée au milieu, et finit toujours par quitter la base', async () => {
    let steps = 1;
    for (let killedAt = 0; killedAt < steps; killedAt++) {
      readdirSync(folder).forEach((name) => rmSync(join(folder, name)));
      await openOldPhone();
      let calls = 0;
      const step = <T>(work: () => Promise<T>): Promise<T> => (calls++ < killedAt ? work() : Promise.reject(new Error('tuée')));
      const fragile: Wrap = (db) => ({
        exec: (sql) => step(() => db.exec(sql)),
        run: (sql, params) => step(() => db.run(sql, params)),
        all: (sql, params) => step(() => db.all(sql, params)),
        transaction: (work) => db.transaction(work),
      });
      await start('téléphone', fragile).catch(() => undefined);
      steps = Math.max(steps, calls + 1);
      close();
      expect(await (await start()).getGroup(), `arrêt ${killedAt}`).toEqual({ key: KEY, syncedAt: 1e6 });
      expect(copied(), `arrêt ${killedAt}`).not.toContain(KEY);
      close();
    }
    expect(steps).toBeGreaterThan(10);
    // Une ouverture sur le disque par arrêt possible : plusieurs secondes sur une machine lente.
  }, 30_000);

  it('est oubliée, et effacée, si la base d’une version précédente vient d’un autre téléphone', async () => {
    await openOldPhone();
    const inventory = await start('autre téléphone');
    expect(await inventory.getGroup()).toBeNull();
    expect(copied()).not.toContain(KEY);
  });

  it('un stockage local en panne n’empêche pas d’ouvrir l’inventaire, et la clé attend dans la base', async () => {
    await openOldPhone();
    const deps = { newId: () => 'id', now: () => time, phoneId: 'téléphone', photos: createMemoryPhotos() };
    const inventory = await openInventory(openFile('garage.db'), { ...deps, openLocalDb: () => Promise.reject(new Error('illisible')) });
    expect(await inventory.getGroup()).toBeNull();
    await inventory.addFurniture(shelves('A'));
    await expect(inventory.setGroup({ key: OLD_KEY, syncedAt: 1 })).rejects.toThrow('illisible');
    close();
    expect(await (await start()).getGroup()).toEqual({ key: KEY, syncedAt: 1e6 });
  });
});

describe('date de la dernière sauvegarde', () => {
  const never = { savedAt: null, hasChanged: true, snoozedAt: null };

  it('est celle du fichier, une fois confirmé, et survit à la fermeture', async () => {
    let inventory = await start();
    await inventory.addFurniture(shelves('A'));
    expect(inventory.getBackupStatus()).toEqual(never);
    time = 2_000;
    await inventory.exportJson();
    time = 3_000;
    expect(inventory.getBackupStatus()).toEqual(never);
    await inventory.confirmBackup();
    const saved = { savedAt: 2_000, hasChanged: false, snoozedAt: null };
    expect(inventory.getBackupStatus()).toEqual(saved);
    close();
    inventory = await start();
    expect(inventory.getBackupStatus()).toEqual(saved);
    await inventory.addFurniture(shelves('B'));
    expect(inventory.getBackupStatus()).toEqual({ ...saved, hasChanged: true });
    close();
    expect((await start()).getBackupStatus()).toEqual({ ...saved, hasChanged: true });
  });

  it('un changement arrivé entre le fichier et la confirmation n’est pas dans la sauvegarde', async () => {
    const inventory = await start();
    await inventory.exportJson();
    await inventory.addFurniture(shelves('A'));
    await inventory.confirmBackup();
    expect(inventory.getBackupStatus()).toMatchObject({ savedAt: 1_000, hasChanged: true });
  });

  it('prévient les abonnés, et garde le même objet tant que rien ne change', async () => {
    const inventory = await start();
    let calls = 0;
    inventory.subscribe(() => calls++);
    expect(inventory.getBackupStatus()).toBe(inventory.getBackupStatus());
    time = 5_000;
    await inventory.snoozeBackup();
    expect(calls).toBe(1);
    expect(inventory.getBackupStatus()).toEqual({ ...never, snoozedAt: 5_000 });
  });

  it('une restauration n’est pas une sauvegarde faite ici, mais son contenu est déjà dans un fichier', async () => {
    const inventory = await start();
    await inventory.addFurniture(shelves('A'));
    const json = await inventory.exportJson();
    await inventory.addFurniture(shelves('B'));
    await inventory.importJson(json);
    expect(inventory.getBackupStatus()).toEqual({ ...never, hasChanged: false });
    await inventory.addFurniture(shelves('C'));
    expect(inventory.getBackupStatus()).toEqual(never);
  });

  it('n’est ni dans le journal, ni dans la sauvegarde, ni dans la base qu’Android copie', async () => {
    const inventory = await start();
    time = 1_234_567_890_123;
    await inventory.exportJson();
    await inventory.confirmBackup();
    time = 1;
    await inventory.addFurniture(shelves('A'));
    expect(await inventory.exportJson()).not.toContain('1234567890123');
    expect(JSON.stringify(await inventory.getChangesSince({}))).not.toContain('1234567890123');
    expect(copied()).not.toContain('1234567890123');
  });

  it('est oubliée par une base copiée, avec ou sans ses données locales', async () => {
    const inventory = await start();
    await inventory.exportJson();
    await inventory.confirmBackup();
    close();
    expect((await start('autre téléphone')).getBackupStatus()).toEqual(never);
  });
});

describe('objets consultés récemment', () => {
  async function startWithItems(names: string[]) {
    const inventory = await start();
    const { id: furnitureId } = await inventory.addFurniture(shelves('A'));
    const ids: string[] = [];
    for (const name of names) ids.push((await inventory.addItem(name, 'tool', { furnitureId, slot: 1 })).id);
    return { inventory, ids };
  }

  it('le dernier vient en premier, sans doublon, cinq au plus, et ils survivent à la fermeture', async () => {
    const { inventory, ids } = await startWithItems(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(inventory.getRecentIds()).toEqual([]);
    for (const id of [...ids, ids[3]]) await inventory.rememberItem(id);
    const expected = [ids[3], ids[5], ids[4], ids[2], ids[1]];
    expect(inventory.getRecentIds()).toEqual(expected);
    close();
    expect((await start()).getRecentIds()).toEqual(expected);
  });

  it('restent sur cet appareil : rien dans la base copiée, ni dans l’état de la sauvegarde', async () => {
    const { inventory, ids } = await startWithItems(['a']);
    await inventory.exportJson();
    await inventory.confirmBackup();
    await inventory.rememberItem(ids[0]);
    expect(inventory.getBackupStatus().hasChanged).toBe(false);
    expect(await open[0].all(`SELECT * FROM meta WHERE key LIKE '%recent%'`)).toEqual([]);
  });

  it('un objet supprimé laisse sa place au suivant', async () => {
    const { inventory, ids } = await startWithItems(['a', 'b', 'c', 'd', 'e', 'f']);
    for (const id of ids.slice(0, 5)) await inventory.rememberItem(id);
    await inventory.removeItem(ids[4]);
    await inventory.rememberItem(ids[5]);
    expect(inventory.getRecentIds()).toEqual([ids[5], ids[3], ids[2], ids[1], ids[0]]);
  });

  it('préviennent les abonnés une seule fois, et gardent la même liste tant que rien ne change', async () => {
    const { inventory, ids } = await startWithItems(['a']);
    let calls = 0;
    inventory.subscribe(() => calls++);
    await inventory.rememberItem(ids[0]);
    const recents = inventory.getRecentIds();
    await inventory.rememberItem(ids[0]);
    expect(calls).toBe(1);
    expect(inventory.getRecentIds()).toBe(recents);
  });

  it('un stockage local en panne ne les empêche pas de servir jusqu’à la fermeture', async () => {
    const inventory = await openInventory(openFile('garage.db'), {
      newId: () => 'id',
      now: () => time,
      phoneId: null,
      photos: createMemoryPhotos(),
      openLocalDb: () => Promise.reject(new Error('illisible')),
    });
    const { id: furnitureId } = await inventory.addFurniture(shelves('A'));
    const { id } = await inventory.addItem('a', 'tool', { furnitureId, slot: 1 });
    await inventory.rememberItem(id);
    expect(inventory.getRecentIds()).toEqual([id]);
  });
});
