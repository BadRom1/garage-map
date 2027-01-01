/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type { ChangeLine } from '../domain/replica';
import { createMemoryPhotos } from './memoryPhotos';
import { openNodeDb } from './nodeDb';
import { openInventory } from './sqliteInventory';

const opened = new Set<{ close(): void }>();
afterEach(() => {
  opened.forEach((db) => db.close());
  opened.clear();
});

async function openPhone(name: string, db = openNodeDb()) {
  const localDb = openNodeDb();
  opened.add(db).add(localDb);
  let ids = 0;
  const clock = { now: 1_000 };
  const inventory = await openInventory(db, { newId: () => `${name}${ids++}`, now: () => clock.now, photos: createMemoryPhotos(), openLocalDb: async () => localDb });
  return { ...inventory, db, clock, isOut: (id: string) => inventory.getSnapshot().items.find((item) => item.id === id)?.isOut };
}
type Phone = Awaited<ReturnType<typeof openPhone>>;

const send = async (from: Phone, to: Phone) => to.merge(await from.getChangesSince(await to.getVersion()));
async function settle(a: Phone, b: Phone) {
  for (let round = 0; round < 3; round++) {
    await send(a, b);
    await send(b, a);
  }
  expect(await a.getVersion()).toEqual(await b.getVersion());
}

async function openWithTool(name = 'a') {
  const phone = await openPhone(name);
  const { id: furnitureId } = await phone.addFurniture({ letter: 'A', name: 'Armoire', zone: '', kind: 'shelves', slots: 4 });
  const { id } = await phone.addItem('Perceuse', 'tool', { furnitureId, slot: 1 });
  return { phone, id, furnitureId };
}

describe('prêter et rendre', () => {
  it('retient à qui et depuis quand, et « à sa place » efface tout', async () => {
    const { phone, id } = await openWithTool();
    phone.clock.now = 2_000;
    await phone.setOut(id, true, ' camille ');
    expect(phone.isOut(id)).toEqual({ to: 'Camille', since: 2_000 });
    await phone.setOut(id, false);
    expect(phone.isOut(id)).toBe(false);
    phone.clock.now = 3_000;
    await phone.setOut(id, true);
    expect(phone.isOut(id)).toEqual({ to: '', since: 3_000 });
  });

  it('garde la date si rien ne change, et la renouvelle avec l’emprunteur', async () => {
    const { phone, id } = await openWithTool();
    await phone.setOut(id, true, 'Camille');
    phone.clock.now = 5_000;
    await phone.setOut(id, true, 'Camille');
    expect(phone.isOut(id)).toEqual({ to: 'Camille', since: 1_000 });
    await phone.setOut(id, true, 'Dominique');
    expect(phone.isOut(id)).toEqual({ to: 'Dominique', since: 5_000 });
    phone.clock.now = 6_000;
    await phone.setOut(id, true);
    expect(phone.isOut(id)).toEqual({ to: '', since: 6_000 });
  });

  it('annuler rend le nom et la date d’avant, ensemble', async () => {
    const { phone, id } = await openWithTool();
    await phone.setOut(id, true, 'Camille');
    phone.clock.now = 5_000;
    const undoLoan = await phone.setOut(id, true, 'Dominique');
    await undoLoan();
    const undoReturn = await phone.setOut(id, false);
    await undoReturn();
    const undoKind = await phone.setKind(id, 'supply');
    expect(phone.isOut(id)).toBe(false);
    await undoKind();
    expect(phone.isOut(id)).toEqual({ to: 'Camille', since: 1_000 });
  });

  it('tient en une ligne de journal, et se retrouve à la réouverture', async () => {
    const { phone, id } = await openWithTool();
    const before = await phone.getVersion();
    await phone.setOut(id, true, 'Camille');
    expect(await phone.getChangesSince(before)).toMatchObject([{ field: 'isOut', value: '{"to":"Camille","since":1000}' }]);
    expect((await openPhone('b', phone.db)).getSnapshot()).toEqual(phone.getSnapshot());
  });

  it('ne concerne que les outils', async () => {
    const { phone, furnitureId } = await openWithTool();
    const { id } = await phone.addItem('Colle', 'consumable', { furnitureId, slot: 1 });
    await phone.setOut(id, true, 'Camille');
    expect(phone.isOut(id)).toBe(false);
  });

  it('propose les noms déjà utilisés, le dernier d’abord, même une fois l’outil rangé', async () => {
    const { phone, id } = await openWithTool();
    expect(await phone.getBorrowers()).toEqual([]);
    for (const to of ['Camille', 'Dominique', '', 'Camille', 'Alix']) await phone.setOut(id, true, to);
    await phone.setOut(id, false);
    expect(await phone.getBorrowers()).toEqual(['Alix', 'Camille', 'Dominique']);
    for (const to of ['n1', 'n2', 'n3', 'n4']) await phone.setOut(id, true, to);
    expect(await phone.getBorrowers()).toEqual(['N4', 'N3', 'N2', 'N1', 'Alix']);
  });
});

describe('prêts faits en parallèle', () => {
  async function pair() {
    const { phone: a, id } = await openWithTool();
    const b = await openPhone('b');
    await settle(a, b);
    return { a, b, id };
  }

  it('deux prêts du même outil : le dernier gagne en entier, nom et date', async () => {
    const { a, b, id } = await pair();
    a.clock.now = 2_000;
    b.clock.now = 3_000;
    await a.setOut(id, true, 'Camille');
    await b.setOut(id, true, 'Dominique');
    await settle(a, b);
    for (const phone of [a, b]) expect(phone.isOut(id)).toEqual({ to: 'Dominique', since: 3_000 });
  });

  it('rangé d’un côté, prêté de l’autre : jamais les deux', async () => {
    for (const [returnedAt, expected] of [[4_000, false], [2_000, { to: 'Camille', since: 3_000 }]] as const) {
      const { a, b, id } = await pair();
      await a.setOut(id, true, 'Alix');
      await settle(a, b);
      a.clock.now = returnedAt;
      b.clock.now = 3_000;
      await a.setOut(id, false);
      await b.setOut(id, true, 'Camille');
      await settle(a, b);
      for (const phone of [a, b]) expect(phone.isOut(id)).toEqual(expected);
    }
  });

  it('devenu une fourniture d’un côté, prêté de l’autre : plus de prêt caché', async () => {
    const { a, b, id } = await pair();
    await a.setKind(id, 'supply');
    await b.setOut(id, true, 'Camille');
    await settle(a, b);
    await a.setKind(id, 'tool');
    await settle(a, b);
    for (const phone of [a, b]) expect(phone.isOut(id)).toBe(false);
  });

  it('refuse un prêt mal formé sans rien changer', async () => {
    const { a, id } = await pair();
    const before = a.getSnapshot();
    const line: ChangeLine = { clock: '000000000009000.000000', deviceId: 'z', entity: 'item', entityId: id, field: 'isOut', value: '' };
    for (const value of ['null', '1', '"Camille"', '{"to":"Camille"}', '{"since":1,"to":"Camille"}', '{"to":" Camille","since":1}', '{"to":"","since":1,"x":1}']) {
      await expect(a.merge([{ ...line, value }]), value).rejects.toMatchObject({ code: 'sync-invalid' });
    }
    expect(a.getSnapshot()).toBe(before);
  });
});

describe('base de la version 1.0.18', () => {
  const openOld = async () => {
    const db = openNodeDb();
    await db.exec(readFileSync(join(import.meta.dirname, 'fixtures/v1.0.18.sql'), 'utf8'));
    return db;
  };
  const DRILL = 'ancien-4';
  const SOCKET = 'ancien-5';

  it('s’ouvre sans rien changer : un outil déjà sorti le reste, sans date', async () => {
    const db = await openOld();
    const tables = () => Promise.all(['change', 'box', 'furniture', 'meta', 'item'].map((table) => db.all<Record<string, unknown>>(`SELECT * FROM ${table}`)));
    const before = await tables();
    const phone = await openPhone('a', db);
    const after = await tables();
    expect(after.slice(0, 4)).toEqual(before.slice(0, 4));
    expect(after[4]).toEqual(before[4].map((row) => ({ ...row, loan: null })));
    expect(phone.getSnapshot().items.map(({ name, isOut }) => [name, isOut])).toEqual([['Perceuse', true], ['Douille de 12, carré 1/2', false], ['Colle à bois', false]]);

    // « Sorti » une seconde fois n’invente pas de date.
    await phone.setOut(DRILL, true);
    expect(phone.isOut(DRILL)).toBe(true);
  });

  it('se synchronise, prête, range et annule', async () => {
    const old = await openPhone('a', await openOld());
    const other = await openPhone('b');
    await settle(old, other);
    expect(other.getSnapshot()).toEqual(old.getSnapshot());
    // Rien n’a été corrigé ni réécrit.
    expect(Object.keys(await other.getVersion())).toEqual(['ancien-1']);

    other.clock.now = 1_800_000_000_000;
    const undo = await other.setOut(DRILL, true, 'Camille');
    await other.setOut(SOCKET, true, 'Alix');
    await settle(old, other);
    expect(old.isOut(DRILL)).toEqual({ to: 'Camille', since: 1_800_000_000_000 });
    await undo();
    await other.setOut(SOCKET, false);
    await settle(old, other);
    expect([old.isOut(DRILL), old.isOut(SOCKET)]).toEqual([true, false]);
  });

  it('les lignes d’un appareil mis à jour plus tard ne se mélangent pas à un prêt', async () => {
    const [a, late] = [await openPhone('a', await openOld()), await openPhone('b')];
    a.clock.now = 1_800_000_000_000;
    await a.setOut(DRILL, true, 'Camille');
    // Rangé après, par la version d’avant : elle écrivait seulement vrai ou faux.
    const returned: ChangeLine = { clock: '001800000001000.000000', deviceId: 'vieux', entity: 'item', entityId: DRILL, field: 'isOut', value: 'false' };
    await a.merge([returned]);
    expect(a.isOut(DRILL)).toBe(false);
    await a.merge([{ ...returned, clock: '001800000002000.000000', value: 'true' }]);
    await settle(a, late);
    for (const phone of [a, late]) expect(phone.isOut(DRILL)).toBe(true);
  });
});

describe('sauvegarde', () => {
  it('rend les prêts sur un autre téléphone', async () => {
    const { phone, id } = await openWithTool();
    await phone.setOut(id, true, 'Camille');
    const other = await openPhone('b');
    await other.importJson(await phone.exportJson());
    expect(other.getSnapshot()).toEqual(phone.getSnapshot());
  });

  it('lit les versions 1 et 2, où un outil est seulement sorti ou non', async () => {
    const { phone, id } = await openWithTool();
    const { images, ...file } = JSON.parse(await phone.exportJson());
    for (const old of [{ ...file, version: 1 }, { ...file, images, version: 2 }]) {
      for (const isOut of [true, false]) {
        await phone.setOut(id, true, 'Camille');
        await phone.importJson(JSON.stringify({ ...old, items: [{ ...file.items[0], isOut }] }));
        expect(phone.isOut(id)).toBe(isOut);
      }
    }
  });

  it('refuse un prêt incorrect, sans rien changer', async () => {
    const { phone, id } = await openWithTool();
    await phone.setOut(id, true, 'Camille');
    const file = JSON.parse(await phone.exportJson());
    const before = phone.getSnapshot();
    for (const isOut of [undefined, null, 1, { to: 'Alix' }, { since: 1 }]) {
      await expect(phone.importJson(JSON.stringify({ ...file, items: [{ ...file.items[0], isOut }] }))).rejects.toMatchObject({ code: 'backup-invalid' });
    }
    expect(phone.getSnapshot()).toBe(before);
  });

  // Les versions d’avant refusent ainsi le fichier en demandant une mise à jour, au lieu de parler d’un champ incorrect.
  it('porte un nouveau numéro de version', async () => {
    const { phone } = await openWithTool();
    expect(JSON.parse(await phone.exportJson()).version).toBe(3);
  });
});
