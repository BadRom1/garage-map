import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FurnitureInput, Inventory } from '../domain/inventory';
import type { Association, AssociationStore, ChangeLine, Replica } from '../domain/replica';
import { createMemoryPhotos } from '../storage/memoryPhotos';
import { openNodeDb } from '../storage/nodeDb';
import { openInventory } from '../storage/sqliteInventory';
import { readName, toName } from './announcement';
import { openAutoSync, RETRY_MS, SEARCH_MS, SETTLE_MS } from './autoSync';
import { nodeCrypto, nodeTransport } from './node';
import type { ByteChannel, Clock, Discovery, Transport } from './ports';
import { createSynchronizer } from './synchronizer';

const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).reverse().forEach((clean) => clean()));

function createClock(): Clock & { advance(ms: number): void; waits(): number[] } {
  let now = 1_000_000;
  const timers = new Map<object, { at: number; work: () => void }>();
  return {
    now: () => now,
    after(ms, work) {
      const id = {};
      timers.set(id, { at: now + ms, work });
      return () => void timers.delete(id);
    },
    waits: () => [...timers.values()].map(({ at }) => at - now),
    advance(ms) {
      now += ms;
      for (const [id, { at, work }] of [...timers]) if (at <= now && timers.delete(id)) work();
    },
  };
}

/** Le réseau local : ce qu’un téléphone annonce, les autres le voient un instant plus tard. */
function createWifi() {
  const names = new Map<string, number>();
  const browsers = new Set<Parameters<Discovery['browse']>[0]>();
  const watchers = new Set<() => void>();
  const later = (work: () => void) => void setTimeout(work, 1);
  const discovery: Discovery = {
    announce(name, port) {
      names.set(name, port);
      later(() => browsers.forEach((on) => names.has(name) && on.found(name)));
      return () => {
        names.delete(name);
        later(() => browsers.forEach((on) => on.lost(name)));
      };
    },
    browse(on) {
      browsers.add(on);
      later(() => browsers.has(on) && names.forEach((_, name) => on.found(name)));
      return () => void browsers.delete(on);
    },
    watchWifi(onChange) {
      watchers.add(onChange);
      return () => void watchers.delete(onChange);
    },
  };
  /** Le téléphone change de Wi-Fi ou d’adresse. */
  const change = () => [...watchers].forEach((onChange) => onChange());
  return { discovery, names, browsers, watchers, change };
}
type Wifi = ReturnType<typeof createWifi>;

type Options = { transport?: Transport; replica?: (phone: Inventory & Replica & AssociationStore) => Partial<Replica> };

async function openPhone(name: string, wifi: Wifi, { transport = nodeTransport, replica }: Options = {}) {
  const db = openNodeDb();
  let ids = 0;
  let now = 1_000;
  const inventory = await openInventory(db, { newId: () => `${name}${ids++}`, now: () => now++, phoneId: name, photos: createMemoryPhotos() });
  const clock = createClock();
  const connect = vi.fn(transport.connect);
  const listen = vi.fn(transport.listen);
  const ports = { transport: { connect, listen }, discovery: wifi.discovery, crypto: nodeCrypto, clock };
  const auto = await openAutoSync({ replica: { ...inventory, ...replica?.(inventory) }, ...ports });
  const qr = createSynchronizer(inventory, nodeTransport, nodeCrypto, auto.associate);
  cleanups.push(() => db.close(), () => auto.setActive(false));
  return { ...inventory, auto, qr, clock, connect, listen };
}
type Phone = Awaited<ReturnType<typeof openPhone>>;

const shelves = (letter: string): FurnitureInput => ({ letter, name: 'Étagère', zone: 'Mur du fond', kind: 'shelves', slots: 6 });
const PHOTO = { bytes: new Uint8Array(100_000).fill(7), width: 1200, height: 1600 };
const letters = (phone: Phone) => phone.getSnapshot().furniture.map(({ letter }) => letter).sort().join('');
const eventually = (check: () => void) => vi.waitFor(check, { timeout: 5_000, interval: 2 });
/** Laisse passer ce qui pourrait encore arriver. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

async function scanCode(host: Phone, guest: Phone) {
  const run = await host.qr.show(() => {});
  await Promise.all([run.report, guest.qr.scan(run.code).report]);
}
const synced = (...phones: Phone[]) => eventually(() => phones.forEach(({ auto }) => expect(auto.getStatus()).toMatchObject({ isBusy: false, problem: null })));

/** `a` a affiché le code, `b` l’a scanné ; les deux applis sont ouvertes et se sont déjà vues. */
async function pairPhones(options: { a?: Options; b?: Options } = {}) {
  const wifi = createWifi();
  const [a, b] = [await openPhone('a', wifi, options.a), await openPhone('b', wifi, options.b)];
  await scanCode(a, b);
  a.auto.setActive(true);
  b.auto.setActive(true);
  await eventually(() => expect(b.connect).toHaveBeenCalledTimes(1));
  await synced(a, b);
  await settle();
  return { a, b, wifi };
}

/** Un transport dont chaque canal sortant passe par `wrap`. */
const wrapped = (wrap: (channel: ByteChannel) => ByteChannel): Transport => ({ ...nodeTransport, connect: async (host, port) => wrap(await nodeTransport.connect(host, port)) });

describe('synchro automatique', () => {
  it('part dès que les deux applis sont ouvertes, dans n’importe quel ordre, avec une seule connexion', async () => {
    for (const first of ['a', 'b'] as const) {
      const wifi = createWifi();
      const phones = { a: await openPhone('a', wifi), b: await openPhone('b', wifi) };
      const { a, b } = phones;
      await scanCode(a, b);
      await a.addFurniture(shelves('A'));
      await b.addFurniture(shelves('B'));
      phones[first].auto.setActive(true);
      await settle();
      phones[first === 'a' ? 'b' : 'a'].auto.setActive(true);
      await eventually(() => expect([letters(a), letters(b)]).toEqual(['AB', 'AB']));
      await synced(a, b);
      await settle();
      expect(b.connect).toHaveBeenCalledTimes(1);
      expect(a.connect).not.toHaveBeenCalled();
      expect(b.listen).not.toHaveBeenCalled();
    }
  });

  it.each(['qui attend', 'qui se connecte'])('envoie peu après les modifications du téléphone %s, groupées, sans aller-retour inutile', async (which) => {
    const { a, b } = await pairPhones();
    const [from, to] = which === 'qui attend' ? [a, b] : [b, a];
    await from.addFurniture(shelves('A'));
    from.clock.advance(SETTLE_MS - 1);
    await from.addFurniture(shelves('B'));
    await settle();
    expect(letters(to)).toBe('');
    from.clock.advance(1);
    await eventually(() => expect(letters(to)).toBe('AB'));
    await synced(a, b);

    // La fusion a prévenu les abonnés de l’autre côté : elle ne relance rien.
    to.clock.advance(SETTLE_MS);
    from.clock.advance(SETTLE_MS);
    await settle();
    expect(b.connect).toHaveBeenCalledTimes(2);
  });

  it('deux déclenchements simultanés ne se croisent pas', async () => {
    const { a, b } = await pairPhones();
    await Promise.all([a.addFurniture(shelves('A')), b.addFurniture(shelves('B'))]);
    a.clock.advance(SETTLE_MS);
    b.clock.advance(SETTLE_MS);
    await eventually(() => expect([letters(a), letters(b)]).toEqual(['AB', 'AB']));
    await synced(a, b);
    a.auto.syncNow();
    b.auto.syncNow();
    await synced(a, b);
    await settle();
    expect(await a.getVersion()).toEqual(await b.getVersion());
    expect(a.connect).not.toHaveBeenCalled();
  });

  it.each(['a', 'b'])('transmet ce que %s saisit pendant l’échange', async (who) => {
    let isFirst = true;
    /** Une saisie juste après la dernière fusion : trop tard pour cet échange. */
    const replica: Options['replica'] = (phone) => ({
      merge: async (lines: readonly ChangeLine[]) => {
        await phone.merge(lines);
        if (lines.length && isFirst) {
          isFirst = false;
          await phone.addFurniture(shelves('C'));
        }
      },
    });
    const { a, b } = await pairPhones({ [who]: { replica } });
    const [from, to] = who === 'a' ? [b, a] : [a, b];
    await from.addFurniture(shelves('A'));
    from.clock.advance(SETTLE_MS);
    await eventually(() => expect(letters(to)).toBe('AC'));
    to.clock.advance(SETTLE_MS);
    await eventually(() => expect(letters(from)).toBe('AC'));
  });

  it('s’arrête complètement en arrière-plan, et reprend au retour', async () => {
    const { a, b, wifi } = await pairPhones();
    const { host, port } = await listening(a);
    a.auto.setActive(false);
    b.auto.setActive(false);
    expect([wifi.names.size, wifi.browsers.size, wifi.watchers.size]).toEqual([0, 0, 0]);
    await expect(nodeTransport.connect(host, port)).rejects.toThrow();
    await b.addFurniture(shelves('B'));
    expect([...a.clock.waits(), ...b.clock.waits()]).toEqual([]);

    a.auto.setActive(true);
    b.auto.setActive(true);
    await eventually(() => expect(letters(a)).toBe('B'));
  });

  it('attend sans insister quand l’autre disparaît, et repart quand il revient', async () => {
    const { a, b } = await pairPhones();
    a.auto.setActive(false);
    await settle();
    await b.addFurniture(shelves('B'));
    b.clock.advance(SETTLE_MS);
    await settle();
    expect(b.connect).toHaveBeenCalledTimes(1);
    expect(b.auto.getStatus().problem).toBeNull();
    a.auto.setActive(true);
    await eventually(() => expect(letters(a)).toBe('B'));
  });

  it('suit un changement d’adresse', async () => {
    const { a, b, wifi } = await pairPhones();
    const before = await listening(a);
    await a.addFurniture(shelves('A'));
    wifi.change();
    await eventually(() => expect(letters(b)).toBe('A'));
    expect((await listening(a)).port).not.toBe(before.port);
  });

  it('garde la date de la dernière synchro d’une ouverture à l’autre', async () => {
    const { a } = await pairPhones();
    expect((await a.getAssociation())!.syncedAt).toBe(a.auto.getStatus().syncedAt);
    expect(a.auto.getStatus().syncedAt).toBe(a.clock.now());
  });
});

/** L’adresse que `phone` annonce. */
async function listening(phone: Phone) {
  const server = await phone.listen.mock.results.at(-1)!.value;
  return { host: server.host as string, port: server.port as number };
}

describe('association', () => {
  it('l’un oublie l’autre : plus rien ne passe, et celui qui reste le dit seulement si on le demande', async () => {
    for (const who of ['a', 'b'] as const) {
      const { a, b, wifi } = await pairPhones();
      const [gone, kept] = who === 'a' ? [a, b] : [b, a];
      await gone.auto.forget();
      await settle();
      expect(gone.auto.getStatus()).toEqual({ isPaired: false, syncedAt: null, isBusy: false, problem: null });
      expect(await gone.getAssociation()).toBeNull();
      expect([wifi.names.size, wifi.browsers.size]).toEqual(who === 'a' ? [0, 1] : [1, 0]);
      await kept.addFurniture(shelves('A'));
      kept.clock.advance(SETTLE_MS);
      await settle();
      expect(letters(gone)).toBe('');
      expect(kept.auto.getStatus()).toMatchObject({ isPaired: true, problem: null });

      kept.auto.syncNow();
      expect(kept.auto.getStatus().isBusy).toBe(true);
      kept.clock.advance(SEARCH_MS);
      expect(kept.auto.getStatus()).toMatchObject({ isBusy: false, problem: expect.stringContaining('introuvable') });

      // Un nouveau QR code répare, même en échangeant les rôles.
      await scanCode(b, a);
      expect(kept.auto.getStatus().problem).toBeNull();
      await gone.addFurniture(shelves('B'));
      gone.clock.advance(SETTLE_MS);
      await eventually(() => expect(letters(kept)).toBe('AB'));
    }
  });

  it('une autre clé : les deux s’ignorent, sans même se connecter', async () => {
    const { a, b, wifi } = await pairPhones();
    const [c, d] = [await openPhone('c', wifi), await openPhone('d', wifi)];
    await scanCode(c, d);
    await c.addFurniture(shelves('C'));
    d.auto.setActive(true);
    await settle();
    expect(d.connect).not.toHaveBeenCalled();
    c.auto.setActive(true);
    await eventually(() => expect(letters(d)).toBe('C'));
    expect(b.connect).toHaveBeenCalledTimes(1);
    expect(letters(a) + letters(b)).toBe('');

    // Associer d à a remplace ses deux anciennes associations : b et c ne trouvent plus personne.
    await scanCode(a, d);
    await a.addFurniture(shelves('A'));
    a.clock.advance(SETTLE_MS);
    await eventually(() => expect(letters(d)).toBe('AC'));
    expect(letters(b)).toBe('');
  });

  it('sans association, l’appli n’annonce et ne cherche rien', async () => {
    const wifi = createWifi();
    const a = await openPhone('a', wifi);
    a.auto.setActive(true);
    a.auto.syncNow();
    await settle();
    expect([wifi.names.size, wifi.browsers.size, wifi.watchers.size, a.listen.mock.calls.length]).toEqual([0, 0, 0, 0]);
  });
});

describe('pannes', () => {
  it('une coupure n’abîme rien, et les essais s’espacent jusqu’à réussir', async () => {
    let isCut = false;
    const transport = wrapped((channel) => ({
      ...channel,
      async write(bytes) {
        if (!isCut) return channel.write(bytes);
        channel.close();
        throw new Error('coupé');
      },
    }));
    const { a, b } = await pairPhones({ b: { transport } });
    isCut = true;
    await b.addFurniture(shelves('B'));
    b.clock.advance(SETTLE_MS);
    for (const wait of [...RETRY_MS, RETRY_MS.at(-1)!]) {
      await eventually(() => expect(b.clock.waits()).toEqual([wait]));
      expect(b.auto.getStatus()).toMatchObject({ isBusy: false, problem: expect.stringMatching(/\S/) });
      b.clock.advance(wait);
    }
    await eventually(() => expect(b.clock.waits()).toHaveLength(1));
    isCut = false;
    b.clock.advance(RETRY_MS.at(-1)!);
    await eventually(() => expect(letters(a)).toBe('B'));
    await synced(a, b);
    expect(b.clock.waits()).toEqual([]);
  });

  it('des photos coupées ne changent rien à l’inventaire, et les essais s’espacent jusqu’à les recevoir', async () => {
    let isCut = true;
    const { a, b } = await pairPhones({ b: { replica: (phone) => ({ addPhoto: async (photo, bytes) => (isCut ? Promise.reject(new Error('coupé')) : phone.addPhoto(photo, bytes)) }) } });
    const { id } = await a.addFurniture(shelves('A'));
    await a.setPhoto(id, PHOTO);
    a.clock.advance(SETTLE_MS);
    for (const wait of RETRY_MS) {
      await eventually(() => expect(b.clock.waits()).toContain(wait));
      expect(letters(b)).toBe('A');
      expect(b.auto.getStatus()).toMatchObject({ isBusy: false, problem: expect.stringContaining('photo'), syncedAt: b.clock.now() });
      b.clock.advance(wait);
    }
    await eventually(() => expect(b.clock.waits()).toContain(RETRY_MS.at(-1)));
    isCut = false;
    b.clock.advance(RETRY_MS.at(-1)!);
    await synced(a, b);
    await eventually(async () => expect(b.getSnapshot().furniture.map(({ photo }) => b.getPhotoUri(photo!))).toEqual([expect.any(String)]));
    await settle();
    expect(b.clock.waits().filter((wait) => wait !== SETTLE_MS)).toEqual([]);
  });

  it('une photo que personne n’a ne relance rien, et se redemande au prochain échange', async () => {
    let hasPhoto = false;
    const { a, b } = await pairPhones({ a: { replica: (phone) => ({ readPhoto: async (photo) => (hasPhoto ? phone.readPhoto(photo) : null) }) } });
    const { id } = await a.addFurniture(shelves('A'));
    await a.setPhoto(id, PHOTO);
    a.clock.advance(SETTLE_MS);
    await eventually(() => expect(letters(b)).toBe('A'));
    await synced(a, b);
    a.clock.advance(SETTLE_MS);
    b.clock.advance(SETTLE_MS);
    await settle();
    expect(b.connect).toHaveBeenCalledTimes(2);
    expect([...a.clock.waits(), ...b.clock.waits()]).toEqual([]);
    expect(await b.getMissingPhotos()).toHaveLength(1);
    hasPhoto = true;
    b.auto.syncNow();
    await eventually(async () => expect(b.getSnapshot().furniture.map(({ photo }) => b.getPhotoUri(photo!))).toEqual([expect.any(String)]));
  });

  it('sans Wi-Fi, attend son retour', async () => {
    let hasWifi = false;
    const listen: Transport['listen'] = () => (hasWifi ? nodeTransport.listen() : Promise.reject(new Error('sans Wi-Fi')));
    const wifi = createWifi();
    const [a, b] = [await openPhone('a', wifi, { transport: { ...nodeTransport, listen } }), await openPhone('b', wifi)];
    await scanCode(a, b);
    await a.addFurniture(shelves('A'));
    a.auto.setActive(true);
    b.auto.setActive(true);
    await eventually(() => expect(a.auto.getStatus().problem).toContain('Wi-Fi'));
    hasWifi = true;
    wifi.change();
    await eventually(() => expect(letters(b)).toBe('A'));
    await synced(a, b);
  });

  it('une recherche ou une annonce refusée par Android est retentée', async () => {
    const wifi = createWifi();
    const refuse = vi.fn();
    const announce: Discovery['announce'] = (name, port, onFailed) => {
      if (refuse.mock.calls.length) return wifi.discovery.announce(name, port, onFailed);
      refuse();
      setTimeout(onFailed, 1);
      return () => {};
    };
    const browse = vi.fn(wifi.discovery.browse).mockImplementationOnce(() => {
      throw new Error('trop de recherches');
    });
    const [a, b] = [await openPhone('a', { ...wifi, discovery: { ...wifi.discovery, announce } }), await openPhone('b', { ...wifi, discovery: { ...wifi.discovery, browse } })];
    await scanCode(a, b);
    await a.addFurniture(shelves('A'));
    for (const phone of [a, b]) {
      phone.auto.setActive(true);
      await eventually(() => expect(phone.clock.waits()).toEqual([RETRY_MS[0]]));
      expect(phone.auto.getStatus().problem).not.toBeNull();
    }
    for (const phone of [a, b]) phone.clock.advance(RETRY_MS[0]);
    await eventually(() => expect(letters(b)).toBe('A'));
  });

  it('arrêtée en plein échange, ne laisse ni connexion ni message', async () => {
    const replica: Options['replica'] = () => ({ merge: () => new Promise<void>(() => {}) });
    const wifi = createWifi();
    const [a, b] = [await openPhone('a', wifi, { replica }), await openPhone('b', wifi)];
    await scanCode(a, b);
    await b.addFurniture(shelves('B'));
    a.auto.setActive(true);
    b.auto.setActive(true);
    await eventually(() => expect(a.auto.getStatus().isBusy).toBe(true));
    a.auto.setActive(false);
    expect(a.auto.getStatus()).toMatchObject({ isBusy: false, problem: null });
    await eventually(() => expect(b.auto.getStatus()).toMatchObject({ isBusy: false, problem: expect.stringContaining('coupée') }));
  });

  it('dit que l’autre téléphone a une autre version de l’appli', async () => {
    const wifi = createWifi();
    const [a, b] = [await openPhone('a', wifi), await openPhone('b', wifi)];
    await scanCode(a, b);
    // Une vieille version, vue depuis `b` : elle répond avec un autre numéro.
    const { key } = (await a.getAssociation())!;
    const sealer = await nodeCrypto.importKey(Uint8Array.from(Buffer.from(key, 'hex')));
    const server = await nodeTransport.listen();
    cleanups.push(() => server.close());
    const { createLink } = await import('./link');
    void server.accept().then(async (next) => {
      const link = createLink(next!.channel, sealer, 'host');
      await link.receive(1_000);
      await link.send({ protocol: 1, nonce: [], version: {} });
    });
    wifi.discovery.announce(await toName(sealer, server), server.port, () => {});
    b.auto.setActive(true);
    await eventually(() => expect(b.auto.getStatus().problem).toContain('même version'));
  });
});

describe('inconnus sur le même Wi-Fi', () => {
  const sealer = () => nodeCrypto.importKey(nodeCrypto.randomBytes(32));

  it('un nom annoncé ne se répète jamais, et seul l’autre téléphone le comprend', async () => {
    const mine = await sealer();
    const address = { host: '192.168.1.20', port: 41_234 };
    const [one, two] = [await toName(mine, address), await toName(mine, address)];
    expect(one).not.toBe(two);
    expect(one.length).toBeLessThanOrEqual(63);
    expect(await readName(mine, one)).toEqual(address);
    expect(await readName(mine, one.toUpperCase())).toEqual(address);
    expect(await readName(await sealer(), one)).toBeNull();
    for (const name of ['', 'Imprimante', 'v'.repeat(55), `${one} (2)`, one.slice(1)]) expect(await readName(mine, name)).toBeNull();
  });

  it('ni les fausses annonces, ni les anciennes répétées, ni les connexions muettes n’empêchent la synchro', async () => {
    const { a, b, wifi } = await pairPhones();
    const [old] = wifi.names.keys();
    const { host, port } = await listening(a);
    const silent = await Promise.all(Array.from({ length: 40 }, () => nodeTransport.connect(host, port)));
    cleanups.push(() => silent.forEach((channel) => channel.close()));
    await a.addFurniture(shelves('A'));
    // `a` change d’adresse ; son ancienne annonce est répétée après la nouvelle, avec du bruit.
    a.auto.setActive(false);
    b.auto.setActive(false);
    a.auto.setActive(true);
    await eventually(() => expect(wifi.names.size).toBe(1));
    wifi.names.set(old, 1);
    wifi.names.set(await toName(await sealer(), { host, port }), 2);
    wifi.names.set('Imprimante', 3);
    b.auto.setActive(true);
    await eventually(() => expect(letters(b)).toBe('A'));
    await synced(b);
  });

  it('une connexion morte ne bloque pas le retour de l’autre téléphone', async () => {
    let isFrozen = false;
    const transport = wrapped((channel) => (isFrozen ? { ...channel, read: () => new Promise(() => {}), close: () => {} } : channel));
    const { a, b } = await pairPhones({ b: { transport } });
    isFrozen = true;
    await b.addFurniture(shelves('B'));
    b.clock.advance(SETTLE_MS);
    await eventually(() => expect(b.connect).toHaveBeenCalledTimes(2));
    // `b` perd le réseau sans prévenir, puis revient.
    b.auto.setActive(false);
    isFrozen = false;
    b.auto.setActive(true);
    await eventually(() => expect(letters(a)).toBe('B'));
    await synced(a, b);
  });
});

it('relit l’association au démarrage', async () => {
  const association: Association = { key: 'AB'.repeat(32), side: 'guest', syncedAt: 5 };
  const wifi = createWifi();
  const phone = await openPhone('a', wifi);
  await phone.setAssociation(association);
  const auto = await openAutoSync({ replica: phone, transport: nodeTransport, discovery: wifi.discovery, crypto: nodeCrypto, clock: phone.clock });
  expect(auto.getStatus()).toEqual({ isPaired: true, syncedAt: 5, isBusy: false, problem: null });
});
