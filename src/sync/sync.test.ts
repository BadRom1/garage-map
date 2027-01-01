import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FurnitureInput, Inventory } from '../domain/inventory';
import type { ChangeLine, Replica } from '../domain/replica';
import type { SyncReport } from '../domain/synchronizer';
import { createMemoryPhotos } from '../storage/memoryPhotos';
import { openNodeDb } from '../storage/nodeDb';
import { openInventory } from '../storage/sqliteInventory';
import { CHUNK, createLink } from './link';
import { nodeCrypto, nodeTransport } from './node';
import type { Membership } from './membership';
import { PROTOCOL, readCode, toCode } from './pairing';
import type { ByteChannel, Transport } from './ports';
import { createSynchronizer } from './synchronizer';

type Phone = Inventory & Replica;
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((clean) => clean()));

async function openPhone(name: string): Promise<Phone> {
  const db = openNodeDb();
  cleanups.push(() => db.close());
  let ids = 0;
  let now = 1_000;
  return openInventory(db, { newId: () => `${name}${ids++}`, now: () => now++, phoneId: name, photos: createMemoryPhotos(), openLocalDb: async () => openNodeDb() });
}

const shelves = (letter: string): FurnitureInput => ({ letter, name: 'Étagère', zone: 'Mur du fond', kind: 'shelves', slots: 6 });
const journal = (phone: Phone) => phone.getChangesSince({});
const byId = <T extends { id: string }>(entities: readonly T[]) => [...entities].sort((a, b) => (a.id < b.id ? -1 : 1));
const contents = (phone: Phone) => {
  const { furniture, boxes, items } = phone.getSnapshot();
  return { furniture: byId(furniture), boxes: byId(boxes), items: byId(items) };
};

async function expectSame(a: Phone, b: Phone) {
  expect(await a.getVersion()).toEqual(await b.getVersion());
  expect(await journal(a)).toEqual(await journal(b));
  expect(contents(a)).toEqual(contents(b));
}

/** Un appareil dans le groupe `key`, qui retient celui qu’il rejoint. */
function memberOf(key: string | null = null): Membership & { key: string | null } {
  const member = { key, getKey: () => member.key, join: async (next: string) => void (member.key = next) };
  return member;
}

async function show(replica: Replica, transport = nodeTransport, listenMs?: number, membership: Membership = memberOf()) {
  const onConnected = vi.fn();
  const run = await createSynchronizer(replica, transport, nodeCrypto, membership, listenMs).show(onConnected);
  cleanups.push(run.stop);
  return { ...run, onConnected };
}
const scan = (replica: Replica, code: string, transport = nodeTransport, membership: Membership = memberOf()) => createSynchronizer(replica, transport, nodeCrypto, membership).scan(code);

async function synchronize(host: Phone, guest: Phone): Promise<[SyncReport, SyncReport]> {
  const run = await show(host);
  return Promise.all([run.report, scan(guest, run.code).report]);
}

/** Un transport dont chaque canal sortant passe par `wrap`. */
const wrapped = (wrap: (channel: ByteChannel) => ByteChannel): Transport => ({ ...nodeTransport, connect: async (host, port) => wrap(await nodeTransport.connect(host, port)) });
const failed = { name: 'InventoryError', code: 'sync-failed' };

const none = { furniture: 0, box: 0, item: 0, project: 0, step: 0, need: 0 };

describe('code à scanner', () => {
  const pairing = { host: '192.168.1.20', port: 41234, key: nodeCrypto.randomBytes(32) };

  it('fait l’aller-retour, avec les seuls caractères du QR code compact', () => {
    const code = toCode(pairing);
    expect(readCode(code)).toEqual(pairing);
    expect(code).toMatch(/^[0-9A-Z.:]+$/);
  });

  it.each([
    ['un autre QR code', 'https://exemple.fr', 'ne vient pas de Garage Map'],
    ['l’étiquette d’une boîte', 'garagemap://boite/b-4', 'étiquette d’une boîte'],
    ['une autre version', toCode(pairing).replace(`:${PROTOCOL}:`, `:${PROTOCOL + 1}:`), 'même version'],
    ['une adresse impossible', toCode({ ...pairing, host: '192.168.1.999' }), 'illisible'],
    ['un nom de machine', toCode({ ...pairing, host: 'EXEMPLE.FR' }), 'illisible'],
    ['un port impossible', toCode({ ...pairing, port: 70_000 }), 'illisible'],
    ['une clé trop courte', toCode({ ...pairing, key: pairing.key.slice(1) }), 'illisible'],
  ])('refuse %s', async (_, code, message) => {
    await expect(scan(await openPhone('a'), code).report).rejects.toMatchObject({ ...failed, message: expect.stringContaining(message) });
  });
});

describe('synchro sur un vrai réseau local', () => {
  it('échange dans les deux sens, compte, puis n’a plus rien à dire', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const { id: furnitureId } = await a.addFurniture(shelves('A'));
    await a.addBox('Vis', { furnitureId, slot: 1 });
    const { id: other } = await b.addFurniture(shelves('B'));
    await b.addItem('Colle', 'consumable', { furnitureId: other, slot: 2 });

    const [host, guest] = await synchronize(a, b);
    await expectSame(a, b);
    expect(host).toEqual({ sent: { ...none, furniture: 1, box: 1 }, received: { ...none, furniture: 1, item: 1 }, hasLeftGroup: false });
    expect(guest).toEqual({ sent: host.received, received: host.sent, hasLeftGroup: false });

    expect(await synchronize(b, a)).toEqual(Array(2).fill({ sent: none, received: none, hasLeftGroup: false }));
  });

  it('deux inventaires vides sont déjà d’accord', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await synchronize(a, b);
    await expectSame(a, b);
  });

  it.each(['qui affiche', 'qui scanne'])('les réparations du téléphone %s atteignent l’autre', async (which) => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const { id: furnitureId } = await a.addFurniture(shelves('A'));
    const { id: boxId } = await a.addBox('Vis', { furnitureId, slot: 1 });
    await synchronize(a, b);
    await a.removeBox(boxId);
    await b.addItem('Vis 4 × 40', 'supply', { boxId });
    await synchronize(...((which === 'qui affiche' ? [a, b] : [b, a]) as [Phone, Phone]));
    await expectSame(a, b);
    expect(a.getSnapshot().boxes).toHaveLength(1);
  });

  it('fusionne d’un seul tenant un gros inventaire, reçu en plusieurs trames', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const { id: furnitureId } = await a.addFurniture(shelves('A'));
    const backup = JSON.parse(await a.exportJson());
    backup.items = Array.from({ length: 3000 }, (_, i) => ({ id: `objet-${i}`, name: `Vis ${i}`, kind: 'supply', stock: 'ok', isOut: false, place: { furnitureId, slot: 1 } }));
    await a.importJson(JSON.stringify(backup));
    expect(JSON.stringify(await journal(a)).length).toBeGreaterThan(10 * CHUNK);
    const merge = vi.fn(b.merge);
    const run = await show(a);
    await Promise.all([run.report, scan({ ...b, merge }, run.code).report]);
    await expectSame(a, b);
    expect(merge.mock.calls.filter(([lines]) => lines.length)).toHaveLength(1);
  });

  it('transmet aussi ce qui est saisi pendant la synchro', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const { id: furnitureId } = await a.addFurniture(shelves('A'));
    let isFirst = true;
    const merge = async (lines: readonly ChangeLine[]) => {
      await b.merge(lines);
      if (isFirst) await b.addItem('Colle', 'consumable', { furnitureId, slot: 1 });
      isFirst = false;
    };
    const run = await show(a);
    await Promise.all([run.report, scan({ ...b, merge }, run.code).report]);
    await expectSame(a, b);
    expect(a.getSnapshot().items).toHaveLength(1);
  });

  it('abandonne si les deux téléphones ne convergent jamais', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    let clock = 0;
    const getVersion = async () => ({ x: `0${String(clock++).padStart(14, '0')}.000000` });
    const run = await show(a);
    const guest = scan({ ...b, getVersion }, run.code);
    await expect(guest.report).rejects.toMatchObject({ ...failed, message: expect.stringContaining('se mettre d’accord') });
    await expect(run.report).rejects.toMatchObject(failed);
  });
});

/** Laisse passer `budget` octets écrits, puis coupe. */
const cutAfter = (budget: number) => (channel: ByteChannel): ByteChannel => ({
  ...channel,
  async write(bytes) {
    budget -= bytes.length;
    if (budget >= 0) return channel.write(bytes);
    channel.close();
    throw new Error('coupé');
  },
});

describe('groupe pendant l’échange', () => {
  const [ONE, TWO] = ['1A'.repeat(32), '2B'.repeat(32)];

  async function meet(hostKey: string | null, guestKey: string | null, wrap: (channel: ByteChannel) => ByteChannel = (channel) => channel) {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await a.addFurniture(shelves('A'));
    const [host, guest] = [memberOf(hostKey), memberOf(guestKey)];
    const run = await show(a, nodeTransport, undefined, host);
    const [result] = await Promise.allSettled([scan(b, run.code, wrapped(wrap), guest).report]);
    if (run.onConnected.mock.calls.length) await run.report.catch(() => undefined);
    run.stop();
    return { a, b, host, guest, result, code: run.code };
  }

  it('sans groupe, les deux en commencent un, dont la clé n’est jamais celle du QR code', async () => {
    const { host, guest, code } = await meet(null, null);
    expect(host.key).toMatch(/^[0-9A-F]{64}$/);
    expect(guest.key).toBe(host.key);
    expect(code).not.toContain(host.key);
  });

  it.each([
    ['celui qui affiche en a un : l’autre le rejoint', ONE, null, ONE, false],
    ['celui qui scanne en a un : l’autre le rejoint', null, ONE, ONE, false],
    ['les deux ont le même : rien ne change', ONE, ONE, ONE, false],
    ['chacun le sien : celui qui scanne quitte le sien et le sait', ONE, TWO, ONE, true],
  ])('%s', async (_, hostKey, guestKey, key, hasLeftGroup) => {
    const { host, guest, result } = await meet(hostKey, guestKey);
    expect([host.key, guest.key]).toEqual([key, key]);
    expect(result).toMatchObject({ status: 'fulfilled', value: { hasLeftGroup } });
  });

  it.each([
    ['sans groupe', null, null],
    ['celui qui affiche en a un', ONE, null],
    ['celui qui scanne en a un', null, ONE],
    ['chacun le sien', ONE, TWO],
  ])('coupée n’importe où (%s), aucun groupe n’est cassé, et un nouveau code répare', async (_, hostKey, guestKey) => {
    for (let cutAt = 0; ; cutAt += 60) {
      const { a, b, host, guest, result } = await meet(hostKey, guestKey, cutAfter(cutAt));
      if (result.status === 'fulfilled') {
        expect(guest.key).toBe(host.key);
        break;
      }
      // Celui qui a déjà un groupe le garde, ou a rejoint celui de l’autre.
      if (hostKey) expect(host.key).toBe(hostKey);
      if (guestKey) expect([guestKey, hostKey]).toContain(guest.key);
      // Celui qui affiche n’a jamais une clé que l’autre n’a pas.
      if (host.key !== hostKey) expect(guest.key).toBe(host.key);
      const run = await show(a, nodeTransport, undefined, host);
      await Promise.all([run.report, scan(b, run.code, nodeTransport, guest).report]);
      expect(guest.key).toBe(host.key);
      if (hostKey ?? guestKey) expect(host.key).toBe(hostKey ?? guestKey);
    }
  });

  it('un accusé perdu est un échec si l’autre n’avait pas la clé, même si l’inventaire est à jour', async () => {
    let writes = 0;
    const loseLast = (channel: ByteChannel): ByteChannel => ({
      ...channel,
      write: (bytes) => (writes++, channel.write(bytes)),
      read: () => (writes === 4 ? Promise.resolve(null) : channel.read()),
    });
    const { a, b, host, guest, result } = await meet(null, null, loseLast);
    expect(result).toMatchObject({ status: 'rejected', reason: { message: expect.stringContaining('confirmé') } });
    expect(guest.key).toBe(host.key);
    await expectSame(a, b);
    writes = 0;
    expect((await meet(ONE, null, loseLast)).result.status).toBe('fulfilled');
  });

  it.each(['qui affiche', 'qui scanne'])('échoue des deux côtés si celui %s ne peut pas l’enregistrer', async (which) => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const full: Membership = { getKey: () => null, join: () => Promise.reject(new Error('disque plein')) };
    const run = await show(a, nodeTransport, undefined, which === 'qui affiche' ? full : memberOf());
    const guest = scan(b, run.code, nodeTransport, which === 'qui scanne' ? full : memberOf());
    await expect(guest.report).rejects.toThrow();
    await expect(run.report).rejects.toThrow();
  });
});

describe('pannes', () => {
  it('coupée n’importe où, chaque fusion est complète ou absente, et recommencer suffit', async () => {
    for (const budget of [0, 100, 300, 600, 1_000, 2_000, 4_000]) {
      const [a, b] = [await openPhone('a'), await openPhone('b')];
      const { id: furnitureId } = await a.addFurniture(shelves('A'));
      await a.addItem('Colle', 'consumable', { furnitureId, slot: 1 });
      const { id: other } = await b.addFurniture(shelves('B'));
      for (let i = 0; i < 5; i++) await b.addItem(`Vis ${i}`, 'supply', { furnitureId: other, slot: 1 });
      const [sentByA, sentByB] = [await journal(a), await journal(b)];

      const run = await show(a);
      const guest = scan(b, run.code, wrapped(cutAfter(budget)));
      const [result] = await Promise.allSettled([guest.report]);
      if (result.status === 'rejected') expect(result.reason).toMatchObject(failed);
      if (run.onConnected.mock.calls.length) await run.report.catch(() => undefined);
      run.stop();

      expect([sentByA.length, sentByA.length + sentByB.length]).toContain((await journal(a)).length);
      expect([sentByB.length, sentByA.length + sentByB.length]).toContain((await journal(b)).length);
      await synchronize(a, b);
      await expectSame(a, b);
    }
  });

  it('dit à l’autre pourquoi les données sont refusées, et n’enregistre rien', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await b.addFurniture(shelves('B'));
    const getChangesSince = async (known: Record<string, string>) => (await b.getChangesSince(known)).map((line) => ({ ...line, field: 'inconnu' }));
    const run = await show(a);
    const guest = scan({ ...b, getChangesSince }, run.code);
    const reason = { message: expect.stringContaining('version différente') };
    await expect(guest.report).rejects.toMatchObject(reason);
    await expect(run.report).rejects.toMatchObject(reason);
    expect(await journal(a)).toEqual([]);
  });

  it('un téléphone muet ne fait pas attendre pour toujours', async () => {
    const closed = vi.fn();
    let release!: (value: null) => void;
    const mute: ByteChannel = { read: () => new Promise((resolve) => (release = resolve)), write: async () => {}, close: () => (closed(), release(null)) };
    const link = createLink(mute, await nodeCrypto.importKey(nodeCrypto.randomBytes(32)), 'guest');
    await expect(link.receive(20)).rejects.toMatchObject({ message: expect.stringContaining('ne répond plus') });
    expect(closed).toHaveBeenCalled();
  });
});

describe('fin de l’écoute', () => {
  const refusesConnections = (code: string) => {
    const { host, port } = readCode(code);
    return expect(nodeTransport.connect(host, port)).rejects.toThrow();
  };

  it('après une synchro réussie', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    const run = await show(a);
    await Promise.all([run.report, scan(b, run.code).report]);
    expect(run.onConnected).toHaveBeenCalledOnce();
    await refusesConnections(run.code);
  });

  it('quand l’écran est quitté', async () => {
    const run = await show(await openPhone('a'));
    run.stop();
    await expect(run.report).rejects.toMatchObject(failed);
    await refusesConnections(run.code);
  });

  it('au bout du délai', async () => {
    const run = await show(await openPhone('a'), nodeTransport, 20);
    await expect(run.report).rejects.toMatchObject({ message: expect.stringContaining('plus valable') });
    await refusesConnections(run.code);
  });

  it('arrêter en plein échange coupe les deux côtés', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await a.addFurniture(shelves('A'));
    const run = await show(a);
    const merge = () => new Promise<void>(() => {});
    const guest = scan({ ...b, merge }, run.code);
    await vi.waitFor(() => expect(run.onConnected).toHaveBeenCalled());
    guest.stop();
    await expect(run.report).rejects.toMatchObject(failed);
  });
});

describe('inconnus sur le même Wi-Fi', () => {
  it('sans la clé, rien n’est dit, rien n’est gardé, et le vrai téléphone passe', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await a.addFurniture(shelves('A'));
    const run = await show(a);
    const { host, port } = readCode(run.code);

    const silent = await Promise.all(Array.from({ length: 40 }, () => nodeTransport.connect(host, port)));
    const huge = await nodeTransport.connect(host, port);
    await huge.write(Uint8Array.of(0x7f, 0xff, 0xff, 0xff));
    expect(await huge.read()).toBeNull();
    const wrongKey = scan(await openPhone('c'), toCode({ host, port, key: nodeCrypto.randomBytes(32) }));
    await expect(wrongKey.report).rejects.toMatchObject(failed);
    expect(run.onConnected).not.toHaveBeenCalled();

    await Promise.all([run.report, scan(b, run.code).report]);
    await expectSame(a, b);
    silent.forEach((channel) => channel.close());
  });

  it('une synchro enregistrée puis rejouée est refusée dès que l’échange commence', async () => {
    const [a, b] = [await openPhone('a'), await openPhone('b')];
    await b.addFurniture(shelves('B'));
    const recorded: Uint8Array[] = [];
    // Enregistre tout ce que `b` envoie, mais coupe avant que `a` ne lui fasse confiance.
    const record = (channel: ByteChannel): ByteChannel => ({
      ...channel,
      async write(bytes) {
        recorded.push(bytes);
        if (recorded.length === 1) return channel.write(bytes);
        channel.close();
      },
    });
    const run = await show(a);
    await expect(scan(b, run.code, wrapped(record)).report).rejects.toMatchObject(failed);
    expect(recorded.length).toBe(2);

    const { host, port } = readCode(run.code);
    const replay = await nodeTransport.connect(host, port);
    for (const bytes of recorded) await replay.write(bytes);
    while (await replay.read());
    expect(run.onConnected).not.toHaveBeenCalled();
    expect(await journal(a)).toEqual([]);
    await Promise.all([run.report, scan(b, run.code).report]);
    await expectSame(a, b);
  });
});

describe('trames', () => {
  /** Deux bouts reliés en mémoire ; `frames` : ce que l’invité a écrit, à livrer à la main. */
  async function setup() {
    const sealer = await nodeCrypto.importKey(nodeCrypto.randomBytes(32));
    const frames: Uint8Array[] = [];
    const toChannel = (inbox: Uint8Array[]): ByteChannel => ({ read: async () => inbox.shift() ?? null, write: async (bytes) => void frames.push(bytes), close: () => {} });
    const guest = createLink(toChannel([]), sealer, 'guest');
    await guest.send('un');
    await guest.send('deux');
    return { frames, deliver: (side: 'host' | 'guest', inbox: Uint8Array[]) => createLink(toChannel(inbox), sealer, side) };
  }
  const unreadable = { message: expect.stringContaining('illisibles') };

  it('arrivent dans l’ordre, même coupées n’importe où ou collées', async () => {
    const { frames, deliver } = await setup();
    const bytes = frames.flatMap((frame) => [...frame]);
    const link = deliver('host', bytes.map((byte) => Uint8Array.of(byte)));
    expect([await link.receive(100), await link.receive(100)]).toEqual(['un', 'deux']);
    const glued = deliver('host', [Uint8Array.from(bytes)]);
    expect([await glued.receive(100), await glued.receive(100)]).toEqual(['un', 'deux']);
  });

  it('sont refusées si elles sont rejouées, déplacées, renvoyées à leur émetteur ou modifiées', async () => {
    const { frames, deliver } = await setup();
    const replayed = deliver('host', [frames[0], frames[0]]);
    await replayed.receive(100);
    await expect(replayed.receive(100)).rejects.toMatchObject(unreadable);
    await expect(deliver('host', [frames[1]]).receive(100)).rejects.toMatchObject(unreadable);
    await expect(deliver('guest', [frames[0]]).receive(100)).rejects.toMatchObject(unreadable);
    const changed = frames[0].slice();
    changed[changed.length - 1] ^= 1;
    await expect(deliver('host', [changed]).receive(100)).rejects.toMatchObject(unreadable);
  });

  it('sont refusées si elles viennent d’une autre connexion', async () => {
    const { frames, deliver } = await setup();
    const link = deliver('host', [frames[0]]);
    link.bind(Uint8Array.of(1));
    await expect(link.receive(100)).rejects.toMatchObject(unreadable);
  });

  it('n’attendent pas une trame plus longue que permis', async () => {
    const { deliver } = await setup();
    const header = new Uint8Array(4);
    new DataView(header.buffer).setUint32(0, CHUNK + 30);
    const inbox = [header, new Uint8Array(10)];
    await expect(deliver('host', inbox).receive(100)).rejects.toMatchObject(failed);
    expect(inbox).toHaveLength(1);
  });
});
