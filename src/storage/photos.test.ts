/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_PHOTO_SIZE } from '../domain/photo';
import type { Furniture } from '../domain/types';
import { createMemoryPhotos } from './memoryPhotos';
import { openNodeDb } from './nodeDb';
import { fromBase64, toBase64 } from './photos';
import { openInventory } from './sqliteInventory';

const DAY = 24 * 3600 * 1000;
const image = (seed: number, size = 20_000) => ({ bytes: Uint8Array.from({ length: size }, (_, at) => (at * seed + (at >> 8)) % 256), width: 1200, height: 1600 });
const frame = { left: 0.1, top: 0.2, right: 0.5, bottom: 0.4 };

const opened = new Set<{ close(): void }>();
afterEach(() => {
  opened.forEach((db) => db.close());
  opened.clear();
});

async function openPhone(name = 'a', db = openNodeDb(), photos = createMemoryPhotos(), now = 1_000) {
  opened.add(db);
  let ids = 0;
  const clock = { now };
  const inventory = await openInventory(db, { newId: () => `${name}${ids++}`, now: () => clock.now, photos, openLocalDb: async () => openNodeDb() });
  const { files } = photos;
  return { ...inventory, db, photos, files, clock, furniture: (id: string) => inventory.getSnapshot().furniture.find((one) => one.id === id) as Furniture };
}
type Phone = Awaited<ReturnType<typeof openPhone>>;

let phone: Phone;
let id: string;
beforeEach(async () => {
  phone = await openPhone();
  ({ id } = await phone.addFurniture({ letter: 'A', name: 'Armoire', zone: '', kind: 'shelves', slots: 4 }));
});
const photoOf = (target = phone) => target.furniture(id).photo!;
const names = (target = phone) => [...target.files.keys()].sort();

describe('photo d’un meuble', () => {
  it('garde l’image et ses dimensions, et donne son adresse', async () => {
    await phone.setPhoto(id, image(3));
    expect(photoOf()).toEqual({ id: expect.stringMatching(/^[0-9a-f]{64}$/), size: 20_000, width: 1200, height: 1600, frames: {} });
    expect(phone.getPhotoUri(photoOf())).toBe(`memoire:${photoOf().id}.jpg`);
  });

  it('refuse une image au-dessus du plafond, sans rien garder', async () => {
    await expect(phone.setPhoto(id, image(3, MAX_PHOTO_SIZE + 1))).rejects.toMatchObject({ code: 'photo-invalid' });
    expect(phone.files.size).toBe(0);
    expect(photoOf()).toBeNull();
  });

  it('ajoute, remplace et supprime, avec annulation', async () => {
    const undoAdd = await phone.setPhoto(id, image(3));
    await undoAdd();
    expect(photoOf()).toBeNull();
    await phone.setPhoto(id, image(3));
    await phone.setFrames(id, photoOf(), { 1: frame });
    const first = photoOf();
    const undoReplace = await phone.setPhoto(id, image(5));
    expect(photoOf().frames).toEqual({});
    await undoReplace();
    expect(photoOf()).toEqual(first);
    const undoRemove = await phone.removePhoto(id);
    expect(photoOf()).toBeNull();
    await undoRemove();
    expect(photoOf()).toEqual(first);
    expect(phone.getPhotoUri(first)).not.toBeNull();
  });

  it('ne journalise qu’un champ par changement, et garde la photo quand le meuble change', async () => {
    await phone.setPhoto(id, image(3));
    const before = (await phone.getChangesSince({})).length;
    await phone.setFrames(id, photoOf(), { 1: frame, 2: frame });
    expect((await phone.getChangesSince({})).length).toBe(before + 1);
    await phone.updateFurniture(id, { letter: 'B', name: 'Armoire', zone: '', kind: 'shelves', slots: 1 });
    expect(photoOf().frames).toEqual({ 1: frame, 2: frame });
  });

  it('tracer sur une photo remplacée entre-temps la remet, avec ses cadres', async () => {
    await phone.setPhoto(id, image(3));
    const traced = photoOf();
    await phone.setPhoto(id, image(5));
    await phone.setFrames(id, traced, { 2: frame });
    expect(photoOf()).toEqual({ ...traced, frames: { 2: frame } });
  });

  it('laisse le meuble intact si l’image ne peut pas s’écrire', async () => {
    phone.photos.write = async () => Promise.reject(new Error('plein'));
    await expect(phone.setPhoto(id, image(3))).rejects.toThrow('plein');
    expect(photoOf()).toBeNull();
  });
});

describe('nettoyage', () => {
  const reopen = (days = 0) => openPhone('z', phone.db, phone.photos, phone.clock.now + days * DAY);

  it('supprime à l’ouverture ce qui ne sert plus, et rien pendant l’utilisation', async () => {
    await phone.setPhoto(id, image(3));
    await phone.setPhoto(id, image(5));
    phone.files.set('reste.jpg.tmp', new Uint8Array(1));
    expect(names()).toHaveLength(3);
    const after = await reopen();
    expect(names(after)).toEqual([`${photoOf().id}.jpg`]);
    expect(after.getPhotoUri(photoOf())).not.toBeNull();
  });

  it('garde 90 jours la photo d’un meuble supprimé : une synchro peut le rétablir', async () => {
    await phone.setPhoto(id, image(3));
    await phone.removeFurniture(id);
    await reopen(89);
    expect(names()).toHaveLength(1);
    await reopen(91);
    expect(names()).toHaveLength(0);
  });

  it('ouvre l’inventaire même si le dossier des images est illisible', async () => {
    await phone.setPhoto(id, image(3));
    phone.photos.list = () => Promise.reject(new Error('illisible'));
    const after = await reopen();
    expect(after.furniture(id).name).toBe('Armoire');
    expect(await after.getMissingPhotos()).toHaveLength(1);
  });
});

describe('images à échanger', () => {
  it('réclame une image absente, incomplète ou abîmée, et la reçoit une fois vérifiée', async () => {
    const { bytes } = image(3);
    await phone.setPhoto(id, image(3));
    const photo = photoOf();
    const ref = { id: photo.id, size: photo.size };
    expect(await phone.getMissingPhotos()).toEqual([]);
    expect(await phone.readPhoto(ref)).toEqual(bytes);

    const listener = vi.fn();
    phone.subscribe(listener);
    phone.files.set(`${photo.id}.jpg`, bytes.map(() => 0));
    expect(await phone.readPhoto(ref)).toBeNull();
    expect(await phone.readPhoto(ref)).toBeNull();
    // Une seule fois : c’est à la synchro de savoir qu’elle manque.
    expect(listener).toHaveBeenCalledOnce();
    listener.mockClear();
    expect(phone.getPhotoUri(photo)).toBeNull();
    expect(await phone.getMissingPhotos()).toEqual([ref]);

    const [version, before] = [await phone.getVersion(), phone.getSnapshot()];
    expect(await phone.addPhoto(ref, bytes.slice(1))).toBe(false);
    expect(await phone.addPhoto(ref, bytes.map(() => 0))).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    expect(await phone.addPhoto(ref, bytes)).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
    expect(phone.getSnapshot()).not.toBe(before);
    expect(await phone.getVersion()).toEqual(version);
    expect(phone.getPhotoUri(photo)).not.toBeNull();
  });
});

describe('fusion', () => {
  const send = async (from: Phone, to: Phone) => to.merge(await from.getChangesSince(await to.getVersion()));

  it('le dernier gagne en entier : jamais les cadres d’une photo sur une autre', async () => {
    const other = await openPhone('b');
    await phone.setPhoto(id, image(3));
    await send(phone, other);
    phone.clock.now = 2_000;
    other.clock.now = 3_000;
    await phone.setFrames(id, photoOf(), { 1: frame });
    await other.setPhoto(id, image(5));
    await send(phone, other);
    await send(other, phone);
    expect(photoOf()).toEqual(photoOf(other));
    expect(photoOf()).toMatchObject({ id: (await other.photos.digest(image(5).bytes)), frames: {} });
    expect(await phone.getMissingPhotos()).toHaveLength(1);
  });

  it('refuse une photo incorrecte sans rien changer', async () => {
    const [line] = await phone.getChangesSince({});
    const lines = [{ x: 1 }, { id: 'z', size: 1, width: 1, height: 1, frames: {} }].map((value) => ({ ...line, deviceId: 'b', field: 'photo', value: JSON.stringify(value) }));
    for (const bad of lines) await expect(phone.merge([bad])).rejects.toMatchObject({ code: 'sync-invalid' });
  });
});

describe('sauvegarde', () => {
  it('rend les photos et leurs cadres sur un téléphone vide', async () => {
    await phone.setPhoto(id, image(3));
    await phone.setFrames(id, photoOf(), { 1: frame });
    const other = await openPhone('b');
    await other.importJson(await phone.exportJson());
    expect(photoOf(other)).toEqual(photoOf());
    expect(await other.readPhoto(photoOf())).toEqual(image(3).bytes);
  });

  it('tolère une image que ce téléphone n’avait pas', async () => {
    await phone.setPhoto(id, image(3));
    phone.files.clear();
    const other = await openPhone('b');
    await other.importJson(await phone.exportJson());
    expect(await other.getMissingPhotos()).toHaveLength(1);
  });

  it('refuse un fichier dont une photo est abîmée, sans rien changer', async () => {
    await phone.setPhoto(id, image(3));
    const saved = JSON.parse(await phone.exportJson());
    const photoId = photoOf().id;
    const other = await openPhone('b');
    await other.addFurniture({ letter: 'Z', name: 'Avant', zone: '', kind: 'shelves', slots: 1 });
    const before = other.getSnapshot();
    const [furniture] = saved.furniture;
    const broken = [
      { ...saved, images: { [photoId]: toBase64(image(5).bytes) } },
      { ...saved, images: { [photoId]: '%%%' } },
      { ...saved, images: { [photoId]: 3 } },
      { ...saved, images: undefined },
      { ...saved, furniture: [{ ...furniture, photo: { ...furniture.photo, size: 1 } }] },
      { ...saved, furniture: [{ ...furniture, photo: { ...furniture.photo, frames: { 1: 'x' } } }] },
    ];
    for (const content of broken) await expect(other.importJson(JSON.stringify(content))).rejects.toMatchObject({ code: 'backup-invalid' });
    expect(other.getSnapshot()).toBe(before);
    expect(other.files.size).toBe(0);
  });

  it('écrit et relit le base64 à l’octet près', () => {
    const { bytes } = image(7, 100_001);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
});

describe('base créée avant les photos', () => {
  it('s’ouvre, garde tout, accepte une photo et fusionne', async () => {
    const db = openNodeDb();
    await db.exec(readFileSync(join(import.meta.dirname, 'fixtures/v1.sql'), 'utf8'));
    const tables = () => Promise.all(['change', 'box', 'meta', 'item', 'furniture'].map((table) => db.all<Record<string, unknown>>(`SELECT * FROM ${table}`)));
    const before = await tables();
    expect(before.map(({ length }) => length)).toEqual([41, 1, 2, 3, 3]);

    const old = await openPhone('a', db, createMemoryPhotos(), 1_800_000_000_000);
    const after = await tables();
    expect(after.slice(0, 3)).toEqual(before.slice(0, 3));
    expect(after[3]).toEqual(before[3].map((row) => ({ ...row, loan: null })));
    expect(after[4]).toEqual(before[4].map((row) => ({ ...row, photo: null })));
    expect(old.getSnapshot().furniture.map(({ letter, slots, photo }) => [letter, slots, photo])).toEqual([['A', 4, null], ['D', 8, null]]);

    // Le journal d’avant ne parle pas de photo : l’autre téléphone doit quand même tout relire, sans rien corriger.
    const other = await openPhone('b');
    await send(old, other);
    expect(other.getSnapshot()).toEqual(old.getSnapshot());
    expect(await other.getChangesSince(await old.getVersion())).toEqual([]);

    await old.setPhoto('ancien-2', image(3));
    await send(old, other);
    expect(other.furniture('ancien-2').photo).toEqual(old.furniture('ancien-2').photo);
  });
  const send = async (from: Phone, to: Phone) => to.merge(await from.getChangesSince(await to.getVersion()));
});
