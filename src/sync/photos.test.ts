import { afterEach, describe, expect, it, vi } from 'vitest';

import { MAX_PHOTO_SIZE } from '../domain/photo';
import type { Replica } from '../domain/replica';
import { createMemoryPhotos } from '../storage/memoryPhotos';
import { openNodeDb } from '../storage/nodeDb';
import { openInventory } from '../storage/sqliteInventory';
import { CHUNK, createLink } from './link';
import { nodeCrypto, nodeTransport } from './node';
import type { ByteChannel, Transport } from './ports';
import { createSynchronizer } from './synchronizer';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((clean) => clean()));

async function openPhone(name: string) {
  const db = openNodeDb();
  cleanups.push(() => db.close());
  const photos = createMemoryPhotos();
  const clock = { now: 1_000 };
  let ids = 0;
  const inventory = await openInventory(db, { newId: () => `${name}${ids++}`, now: () => clock.now++, phoneId: name, photos, openLocalDb: async () => openNodeDb() });
  return { ...inventory, clock, files: photos.files };
}
type Phone = Awaited<ReturnType<typeof openPhone>>;

const image = (seed: number, size = 3 * CHUNK) => ({ bytes: nodeBytes(seed, size), width: 1200, height: 1600 });
const nodeBytes = (seed: number, size: number) => Uint8Array.from({ length: size }, (_, at) => (at * seed + (at >> 8)) % 256);
const frame = { left: 0.1, top: 0.2, right: 0.5, bottom: 0.4 };

async function addFurniture(phone: Phone, letter: string, seed?: number, size?: number): Promise<string> {
  const { id } = await phone.addFurniture({ letter, name: 'Étagère', zone: '', kind: 'shelves', slots: 6 });
  if (seed) await phone.setPhoto(id, image(seed, size));
  return id;
}
const photoOf = (phone: Phone, id: string) => phone.getSnapshot().furniture.find((one) => one.id === id)!.photo!;
const missing = async (...phones: Phone[]) => Promise.all(phones.map(async (phone) => (await phone.getMissingPhotos()).length));

/** `host` affiche le code, `guest` le scanne. */
async function synchronize(host: Replica, guest: Replica, transport: Transport = nodeTransport, join = async () => {}) {
  const membership = { getKey: () => null, join };
  const run = await createSynchronizer(host, nodeTransport, nodeCrypto, membership).show(() => {});
  cleanups.push(run.stop);
  return Promise.all([run.report, createSynchronizer(guest, transport, nodeCrypto, membership).scan(run.code).report]);
}

/** Coupe après `budget` octets, dans un sens ou dans l’autre. */
const cutAfter = (budget: number): Transport => ({
  ...nodeTransport,
  async connect(host, port) {
    const channel = await nodeTransport.connect(host, port);
    const spend = (count: number) => {
      budget -= count;
      if (budget >= 0) return;
      channel.close();
      throw new Error('coupé');
    };
    return {
      ...channel,
      async read() {
        const bytes = await channel.read();
        spend(bytes?.length ?? 0);
        return bytes;
      },
      async write(bytes) {
        spend(bytes.length);
        return channel.write(bytes);
      },
    };
  },
});

describe('photos', () => {
  it('passent dans les deux sens après l’inventaire, et seulement celles qui manquent', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const [fromA, fromB] = [await addFurniture(a, 'A', 3, MAX_PHOTO_SIZE), await addFurniture(b, 'B', 5, 1)];
    await a.setFrames(fromA, photoOf(a, fromA), { 1: frame });
    await synchronize(a, b);
    expect(await missing(a, b)).toEqual([0, 0]);
    expect(await b.readPhoto(photoOf(b, fromA))).toEqual(image(3, MAX_PHOTO_SIZE).bytes);
    expect(photoOf(b, fromA).frames).toEqual({ 1: frame });
    expect(a.getPhotoUri(photoOf(a, fromB))).not.toBeNull();

    // Changer un cadre ne renvoie pas l’image.
    await b.setFrames(fromA, photoOf(b, fromA), { 2: frame });
    const [readA, readB] = [vi.fn(a.readPhoto), vi.fn(b.readPhoto)];
    await synchronize({ ...a, readPhoto: readA }, { ...b, readPhoto: readB });
    expect(photoOf(a, fromA).frames).toEqual({ 1: frame, 2: frame });
    expect([readA, readB].map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
  });

  it('coupées n’importe où, l’inventaire et le groupe restent, et la synchro suivante reprend', async () => {
    let cuts = 0;
    for (const budget of [10_000, 20_000, CHUNK, 3 * CHUNK, 4 * CHUNK, 6 * CHUNK, 8 * CHUNK]) {
      const [a, b] = [await openPhone('a'), await openPhone('b')];
      const id = await addFurniture(a, 'A', 3);
      await addFurniture(b, 'B', 5);
      await addFurniture(a, 'C', 7);
      const join = vi.fn(async () => {});
      await synchronize(a, b, cutAfter(budget), join);
      expect(join).toHaveBeenCalledTimes(2);
      expect(await a.getVersion()).toEqual(await b.getVersion());
      const left = await missing(a, b);
      if (left[0] + left[1]) cuts++;

      const readPhoto = vi.fn(a.readPhoto);
      await synchronize({ ...a, readPhoto }, b);
      expect(await missing(a, b)).toEqual([0, 0]);
      expect(readPhoto).toHaveBeenCalledTimes(left[1]);
      expect(await b.readPhoto(photoOf(b, id))).toEqual(image(3).bytes);
    }
    expect(cuts).toBeGreaterThan(3);
  });

  it('une image altérée ou absente est passée, les autres arrivent, et elle est redemandée ensuite', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const bad = await addFurniture(a, 'A', 3);
    const gone = await addFurniture(a, 'B', 5);
    await addFurniture(a, 'C', 7);
    const ids = [photoOf(a, bad).id, photoOf(a, gone).id];
    const readPhoto: Replica['readPhoto'] = async (photo) => {
      const bytes = (await a.readPhoto(photo))!;
      return photo.id === ids[0] ? bytes.map((byte) => byte ^ 1) : photo.id === ids[1] ? null : bytes;
    };
    await synchronize({ ...a, readPhoto }, b);
    expect((await b.getMissingPhotos()).map(({ id }) => id).sort()).toEqual([...ids].sort());
    expect(b.files.size).toBe(1);
    await synchronize(a, b);
    expect(await missing(b)).toEqual([0]);
  });

  it('une image plus grosse qu’annoncé n’est pas lue jusqu’au bout', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await addFurniture(a, 'A', 3, 1_000);
    await synchronize({ ...a, readPhoto: async () => new Uint8Array(50 * CHUNK) }, b);
    expect(b.files.size).toBe(0);
    expect(b.getSnapshot().furniture).toHaveLength(1);
  });

  it('un disque plein n’annule pas l’inventaire', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await addFurniture(a, 'A', 3);
    await synchronize(a, { ...b, addPhoto: () => Promise.reject(new Error('plein')) });
    expect(b.getSnapshot().furniture).toHaveLength(1);
  });

  it('changée des deux côtés : la dernière gagne partout, avec ses cadres', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const id = await addFurniture(a, 'A', 3);
    await synchronize(a, b);
    b.clock.now = 5_000;
    await a.setPhoto(id, image(5));
    await a.setFrames(id, photoOf(a, id), { 1: frame });
    await b.setPhoto(id, image(7));
    await synchronize(a, b);
    expect(photoOf(a, id)).toEqual(photoOf(b, id));
    expect(photoOf(a, id).frames).toEqual({});
    expect(await a.readPhoto(photoOf(a, id))).toEqual(image(7).bytes);
    expect(await missing(a, b)).toEqual([0, 0]);
  });

  it('supprimée d’un côté : elle disparaît de l’autre, et personne ne la réclame', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const id = await addFurniture(a, 'A', 3);
    await synchronize(a, b);
    await b.removePhoto(id);
    await synchronize(a, b);
    expect(photoOf(a, id)).toBeNull();
    expect(await missing(a, b)).toEqual([0, 0]);
  });

  it('que ni l’un ni l’autre n’a : la synchro réussit, et un troisième appareil peut la donner plus tard', async () => {
    const [a, b, c] = [await openPhone('a'), await openPhone('b'), await openPhone('c')];
    await addFurniture(a, 'A', 3);
    await synchronize(a, c);
    const noImage: Partial<Replica> = { readPhoto: async () => null };
    await synchronize({ ...a, ...noImage }, b);
    const asked = vi.fn(async () => null);
    await synchronize({ ...b, readPhoto: asked }, { ...b, readPhoto: asked });
    expect(asked).toHaveBeenCalledTimes(2);
    expect(await missing(b)).toEqual([1]);
    await synchronize(c, b);
    expect(await missing(b)).toEqual([0]);
  });
});

it('un message vide passe, et la limite de taille est exacte', async () => {
  const frames: Uint8Array[] = [];
  const channel: ByteChannel = { read: async () => frames.shift() ?? null, write: async (bytes) => void frames.push(bytes), close: () => {} };
  const sealer = await nodeCrypto.importKey(nodeCrypto.randomBytes(32));
  const [host, guest] = [createLink(channel, sealer, 'host'), createLink(channel, sealer, 'guest')];
  await host.sendBytes(new Uint8Array(0));
  expect(await guest.receiveBytes(1_000, 0)).toHaveLength(0);
  await host.sendBytes(new Uint8Array(2 * CHUNK));
  expect(await guest.receiveBytes(1_000, 2 * CHUNK)).toHaveLength(2 * CHUNK);
  await host.sendBytes(new Uint8Array(11));
  await expect(guest.receiveBytes(1_000, 10)).rejects.toMatchObject({ code: 'sync-failed' });
});
