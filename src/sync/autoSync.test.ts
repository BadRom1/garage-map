import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FurnitureInput, Inventory } from '../domain/inventory';
import type { ChangeLine, GroupStore, Replica } from '../domain/replica';
import { createMemoryPhotos } from '../storage/memoryPhotos';
import { migrate } from '../storage/migrations';
import { openNodeDb } from '../storage/nodeDb';
import { openInventory } from '../storage/sqliteInventory';
import { readName, toName, toState } from './announcement';
import { openAutoSync, SEARCH_MS } from './autoSync';
import { createLink } from './link';
import { RELAY_MS, RETRY_MS, SETTLE_MS } from './mesh';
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

/** Le réseau local : ce qu’un appareil annonce, tous le voient un instant plus tard, lui compris, sauf ceux que `hide` sépare. */
function createWifi() {
  const names = new Map<string, string>();
  const browsers = new Map<Parameters<Discovery['browse']>[0], string>();
  const watchers = new Set<() => void>();
  const hidden = new Set<string>();
  let pending = 0;
  const later = (work: () => void) => {
    pending++;
    setTimeout(() => {
      pending--;
      work();
    }, 1);
  };
  const discoveryOf = (phone: string): Discovery => ({
    announce(name) {
      names.set(name, phone);
      later(() => browsers.forEach((who, on) => names.has(name) && !hidden.has(who + phone) && on.found(name)));
      return () => {
        names.delete(name);
        later(() => browsers.forEach((_, on) => on.lost(name)));
      };
    },
    browse(on) {
      browsers.set(on, phone);
      later(() => browsers.has(on) && names.forEach((from, name) => !hidden.has(phone + from) && on.found(name)));
      return () => void browsers.delete(on);
    },
    watchWifi(onChange) {
      watchers.add(onChange);
      return () => void watchers.delete(onChange);
    },
  });
  return {
    discoveryOf,
    names,
    browsers,
    watchers,
    isQuiet: () => !pending,
    /** Le téléphone change de Wi-Fi ou d’adresse. */
    change: () => [...watchers].forEach((onChange) => onChange()),
    hide: (a: string, b: string) => void hidden.add(a + b).add(b + a),
  };
}
type Wifi = ReturnType<typeof createWifi>;

/** Chaque appareil a son adresse, dans l’ordre des lettres : à deux, c’est toujours `b` qui se connecte à `a`. */
const hostOf = (name: string) => `10.0.0.${name.charCodeAt(0) - 96}`;
const lanOf = (name: string): Transport => ({
  listen: async () => ({ ...(await nodeTransport.listen()), host: hostOf(name) }),
  connect: (_, port) => nodeTransport.connect('127.0.0.1', port),
});

type Options = {
  transport?: (lan: Transport) => Partial<Transport>;
  discovery?: (discovery: Discovery) => Partial<Discovery>;
  replica?: (phone: Inventory & Replica & GroupStore) => Partial<Replica>;
  /** Ce qu’une version précédente a laissé dans la base. */
  stored?: string;
};

async function openPhone(name: string, wifi: Wifi, { transport, discovery, replica, stored }: Options = {}) {
  const db = openNodeDb();
  let ids = 0;
  let now = 1_000;
  await migrate(db);
  if (stored) await db.run(`INSERT INTO meta (key, value) VALUES ('association', ?)`, [stored]);
  const inventory = await openInventory(db, { newId: () => `${name}${ids++}`, now: () => now++, phoneId: name, photos: createMemoryPhotos(), openLocalDb: async () => openNodeDb() });
  const clock = createClock();
  const lan = lanOf(name);
  const connect = vi.fn(transport?.(lan).connect ?? lan.connect);
  const listen = vi.fn(transport?.(lan).listen ?? lan.listen);
  const seen = wifi.discoveryOf(name);
  const ports = { transport: { connect, listen }, discovery: { ...seen, ...discovery?.(seen) }, crypto: nodeCrypto, clock };
  const auto = await openAutoSync({ replica: { ...inventory, ...replica?.(inventory) }, ...ports });
  const qr = createSynchronizer(inventory, lan, nodeCrypto, auto.membership);
  cleanups.push(() => db.close(), () => auto.setActive(false));
  return { ...inventory, name, auto, qr, clock, connect, listen };
}
type Phone = Awaited<ReturnType<typeof openPhone>>;

const shelves = (letter: string): FurnitureInput => ({ letter, name: 'Étagère', zone: 'Mur du fond', kind: 'shelves', slots: 6 });
const PHOTO = { bytes: new Uint8Array(100_000).fill(7), width: 1200, height: 1600 };
const letters = (phone: Phone) => phone.getSnapshot().furniture.map(({ letter }) => letter).sort().join('');
const photos = (phone: Phone) => phone.getSnapshot().furniture.filter(({ photo }) => photo && phone.getPhotoUri(photo)).length;
const eventually = (check: () => void | Promise<void>) => vi.waitFor(check, { timeout: 5_000, interval: 2 });
const exchanges = (...phones: Phone[]) => phones.reduce((sum, { connect }) => sum + connect.mock.calls.length, 0);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Laisse passer ce qui pourrait encore arriver. */
const settle = () => pause(20);

async function scanCode(host: Phone, guest: Phone) {
  const run = await host.qr.show(() => {});
  return (await Promise.all([run.report, guest.qr.scan(run.code).report]))[1];
}
const synced = (...phones: Phone[]) => eventually(() => phones.forEach(({ auto }) => expect(auto.getStatus()).toMatchObject({ isBusy: false, problem: null })));

/** Fait passer le temps partout jusqu’à ce que plus personne n’ait rien à faire. Échoue si cela n’arrive jamais. */
async function calm(wifi: Wifi, ...phones: Phone[]) {
  const wait = async () => {
    for (let still = 0; still < 5; still++) {
      await pause(2);
      if (!wifi.isQuiet() || phones.some(({ auto }) => auto.getStatus().isBusy)) still = -1;
    }
  };
  for (let round = 0; round < 20; round++) {
    await wait();
    if (phones.every(({ clock }) => !clock.waits().length)) return;
    phones.forEach(({ clock }) => clock.advance(Math.max(SETTLE_MS, RELAY_MS)));
  }
  throw new Error('la synchro ne se calme pas');
}

/** `a` a affiché le code, `b` l’a scanné ; les deux applis sont ouvertes et se sont déjà vues. */
async function pairPhones(options: { a?: Options; b?: Options } = {}) {
  const { wifi, phones } = await openGroup('ab', options);
  return { a: phones[0], b: phones[1], wifi };
}

/** Un groupe dont tous les membres sont là, d’accord et calmes ; les compteurs repartent de zéro. */
async function openGroup(names: string, options: Record<string, Options | undefined> = {}, wifi = createWifi()) {
  const phones: Phone[] = [];
  for (const name of names) phones.push(await openPhone(name, wifi, options[name]));
  // Chacun est ajouté par le dernier arrivé, pas toujours par le même.
  for (let i = 1; i < phones.length; i++) await scanCode(phones[i - 1], phones[i]);
  phones.forEach(({ auto }) => auto.setActive(true));
  await calm(wifi, ...phones);
  phones.forEach(({ connect }) => connect.mockClear());
  return { wifi, phones };
}

/** Un transport dont chaque canal sortant passe par `wrap`. */
const wrapped = (wrap: (channel: ByteChannel) => ByteChannel) => (lan: Transport): Partial<Transport> => ({ connect: async (host, port) => wrap(await lan.connect(host, port)) });

async function expectSame(...phones: Phone[]) {
  const [first, ...others] = await Promise.all(phones.map((phone) => phone.getVersion()));
  others.forEach((version) => expect(version).toEqual(first));
  phones.forEach((phone) => expect(letters(phone)).toBe(letters(phones[0])));
}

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
      expect([a, b].map(({ connect }) => connect.mock.calls.length)).toEqual([0, 1]);
    }
  });

  it.each(['qui attend', 'qui se connecte'])('envoie peu après les modifications du téléphone %s, groupées, sans aller-retour inutile', async (which) => {
    const { a, b, wifi } = await pairPhones();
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
    await calm(wifi, a, b);
    expect(exchanges(a, b)).toBe(1);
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

  it('une nouvelle annoncée pendant un échange, trop tard pour lui, n’est pas oubliée', async () => {
    let gate = Promise.resolve();
    let release = () => {};
    const transport = wrapped((channel) => ({ ...channel, read: () => channel.read().then(async (bytes) => (await gate, bytes)) }));
    const replica: Options['replica'] = (phone) => ({
      async merge(lines) {
        await phone.merge(lines);
        // `b` ne lira la réponse de `a` que plus tard.
        if (lines.length) gate = new Promise((resolve) => (release = resolve));
      },
    });
    const { a, b, wifi } = await pairPhones({ a: { replica }, b: { transport } });
    await b.addFurniture(shelves('B'));
    b.clock.advance(SETTLE_MS);
    await eventually(() => expect(letters(a)).toBe('B'));
    await settle();
    await a.addFurniture(shelves('A'));
    a.clock.advance(SETTLE_MS);
    await settle();
    release();
    await calm(wifi, a, b);
    expect(letters(b)).toBe('AB');
  });

  it('s’arrête complètement en arrière-plan, et reprend au retour', async () => {
    const { a, b, wifi } = await pairPhones();
    const { port } = await listening(a);
    a.auto.setActive(false);
    b.auto.setActive(false);
    expect([wifi.names.size, wifi.browsers.size, wifi.watchers.size]).toEqual([0, 0, 0]);
    await expect(nodeTransport.connect('127.0.0.1', port)).rejects.toThrow();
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
    expect(b.connect).not.toHaveBeenCalled();
    expect(b.auto.getStatus()).toMatchObject({ isBusy: false, problem: null });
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
    expect((await a.getGroup())!.syncedAt).toBe(a.auto.getStatus().syncedAt);
    expect(a.auto.getStatus().syncedAt).toBe(a.clock.now());
  });
});

/** L’adresse que `phone` annonce. */
async function listening(phone: Phone) {
  const server = await phone.listen.mock.results.at(-1)!.value;
  return { host: server.host as string, port: server.port as number };
}

describe('groupe', () => {
  it('l’un le quitte : plus rien ne passe, et celui qui reste ne le dit que si on le demande', async () => {
    for (const who of ['a', 'b'] as const) {
      const { a, b, wifi } = await pairPhones();
      const [gone, kept] = who === 'a' ? [a, b] : [b, a];
      await gone.auto.leave();
      await settle();
      expect(gone.auto.getStatus()).toEqual({ hasGroup: false, syncedAt: null, isBusy: false, problem: null });
      expect(await gone.getGroup()).toBeNull();
      expect([wifi.names.size, wifi.browsers.size]).toEqual([1, 1]);
      await kept.addFurniture(shelves('A'));
      kept.clock.advance(SETTLE_MS);
      await settle();
      expect(letters(gone)).toBe('');
      expect(kept.auto.getStatus()).toMatchObject({ hasGroup: true, problem: null });

      kept.auto.syncNow();
      expect(kept.auto.getStatus().isBusy).toBe(true);
      kept.clock.advance(SEARCH_MS);
      expect(kept.auto.getStatus()).toMatchObject({ isBusy: false, problem: expect.stringContaining('Aucun autre appareil') });

      // Un nouveau QR code répare, quel que soit celui qui l’affiche.
      const { key } = (await kept.getGroup())!;
      await scanCode(b, a);
      expect((await gone.getGroup())!.key).toBe(key);
      await gone.addFurniture(shelves('B'));
      await calm(wifi, a, b);
      expect(letters(kept)).toBe('AB');
      expect(kept.auto.getStatus().problem).toBeNull();
    }
  });

  it('deux groupes sur le même Wi-Fi s’ignorent, sans même se connecter', async () => {
    const { a, b, wifi } = await pairPhones();
    const [c, d] = (await openGroup('cd', {}, wifi)).phones;
    await c.addFurniture(shelves('C'));
    await calm(wifi, a, b, c, d);
    expect(letters(d)).toBe('C');
    expect(exchanges(a, b)).toBe(0);
    expect(letters(a) + letters(b)).toBe('');

    // `d` scanne le code de `a` : il quitte `c`, et apporte ce qu’il a.
    expect(await scanCode(a, d)).toMatchObject({ hasLeftGroup: true });
    await c.addFurniture(shelves('D'));
    await calm(wifi, a, b, c, d);
    expect([a, b, c, d].map(letters)).toEqual(['C', 'C', 'CD', 'C']);
  });

  it('se rejoint en scannant n’importe quel membre, et tous l’apprennent', async () => {
    const { wifi, phones } = await openGroup('abc');
    const d = await openPhone('d', wifi);
    await d.addFurniture(shelves('D'));
    d.auto.setActive(true);
    await scanCode(phones[1], d);
    await calm(wifi, ...phones, d);
    expect(phones.map(letters)).toEqual(['D', 'D', 'D']);
    await phones[2].addFurniture(shelves('C'));
    await calm(wifi, ...phones, d);
    expect(letters(d)).toBe('CD');
  });

  it('changer la clé exclut ceux qui n’ont pas scanné, qui continuent entre eux', async () => {
    const { wifi, phones } = await openGroup('abcd');
    const [a, b, c, d] = phones;
    const { syncedAt } = a.auto.getStatus();
    await a.auto.changeKey();
    expect(a.auto.getStatus()).toEqual({ hasGroup: true, syncedAt, isBusy: false, problem: null });
    expect(await scanCode(a, b)).toMatchObject({ hasLeftGroup: true });
    await a.addFurniture(shelves('A'));
    await d.addFurniture(shelves('D'));
    await calm(wifi, ...phones);
    expect(phones.map(letters)).toEqual(['A', 'A', 'D', 'D']);

    // `c` scanne à son tour, chez `b` ; `d`, l’exclu, ne reçoit plus rien.
    await scanCode(b, c);
    await a.addFurniture(shelves('B'));
    await calm(wifi, ...phones);
    expect(phones.map(letters)).toEqual(['ABD', 'ABD', 'ABD', 'D']);
  });

  it('garde l’ancien groupe si le nouveau ne peut pas être enregistré', async () => {
    const wifi = createWifi();
    const phone = await openPhone('a', wifi);
    const group = { key: 'AB'.repeat(32), syncedAt: 5 };
    await phone.setGroup(group);
    const setGroup = () => Promise.reject(new Error('disque plein'));
    const auto = await openAutoSync({ replica: { ...phone, setGroup }, transport: lanOf('a'), discovery: wifi.discoveryOf('a'), crypto: nodeCrypto, clock: phone.clock });
    await expect(auto.changeKey()).rejects.toThrow('disque plein');
    expect(auto.membership.getKey()).toBe(group.key);
  });

  it('sans groupe, l’appli n’annonce et ne cherche rien', async () => {
    const wifi = createWifi();
    const a = await openPhone('a', wifi);
    a.auto.setActive(true);
    a.auto.syncNow();
    await settle();
    expect([wifi.names.size, wifi.browsers.size, wifi.watchers.size, a.listen.mock.calls.length]).toEqual([0, 0, 0, 0]);
  });

  it('une association à deux de la version précédente devient un groupe, sans nouveau QR code', async () => {
    const wifi = createWifi();
    const stored = (side: string) => JSON.stringify({ key: 'AB'.repeat(32), side, syncedAt: 5 });
    const [a, b] = [await openPhone('a', wifi, { stored: stored('guest') }), await openPhone('b', wifi, { stored: stored('host') })];
    expect(a.auto.getStatus()).toEqual({ hasGroup: true, syncedAt: 5, isBusy: false, problem: null });
    await a.addFurniture(shelves('A'));
    a.auto.setActive(true);
    b.auto.setActive(true);
    await calm(wifi, a, b);
    expect(letters(b)).toBe('A');
    expect(await a.getGroup()).toEqual({ key: 'AB'.repeat(32), syncedAt: a.auto.getStatus().syncedAt });
    expect(a.auto.getStatus().syncedAt).toBeGreaterThan(5);

    const c = await openPhone('c', wifi);
    c.auto.setActive(true);
    await scanCode(b, c);
    expect(await c.getGroup()).toMatchObject({ key: 'AB'.repeat(32) });
  });
});

describe('à plusieurs', () => {
  it.each([3, 5])('%i appareils : une modification atteint chacun une fois, puis tout se tait', async (count) => {
    const { wifi, phones } = await openGroup('abcde'.slice(0, count));
    for (const phone of phones) {
      phones.forEach(({ connect }) => connect.mockClear());
      await phone.addFurniture(shelves('ABCDE'[phones.indexOf(phone)]));
      await calm(wifi, ...phones);
      await expectSame(...phones);
      expect(exchanges(...phones)).toBe(count - 1);
    }
  });

  it.each([3, 5])('%i appareils : tous modifient en même temps, avec des fusions lentes, sans blocage ni tempête', async (count) => {
    const slow: Options['replica'] = (phone) => ({ merge: async (lines) => (await pause(5), phone.merge(lines)) });
    const names = 'abcde'.slice(0, count);
    const { wifi, phones } = await openGroup(names, Object.fromEntries([...names].map((name) => [name, { replica: slow }])));
    await Promise.all(phones.map((phone, i) => phone.addFurniture(shelves('ABCDE'[i]))));
    await calm(wifi, ...phones);
    await expectSame(...phones);
    expect(letters(phones[0])).toBe('ABCDE'.slice(0, count));
    // Deux par paire, trois au pire : `calm` a vérifié qu’il ne reste rien à faire.
    expect(exchanges(...phones)).toBeLessThanOrEqual((3 * count * (count - 1)) / 2);
  });

  it('déjà d’accord, ils se voient sans rien échanger, et la date avance', async () => {
    const { wifi, phones } = await openGroup('abcde');
    phones.forEach(({ auto }) => auto.setActive(false));
    phones.forEach(({ clock }) => clock.advance(60_000));
    phones.forEach(({ auto }) => auto.setActive(true));
    await calm(wifi, ...phones);
    expect(exchanges(...phones)).toBe(0);
    phones.forEach(({ auto, clock }) => expect(auto.getStatus().syncedAt).toBe(clock.now()));
  });

  it('ceux qui ne se voient pas reçoivent par relais, photos comprises', async () => {
    const wifi = createWifi();
    // En chaîne : chacun ne voit que ses voisins.
    for (const [one, other] of ['ac', 'ad', 'ae', 'bd', 'be', 'ce']) wifi.hide(one, other);
    const { phones } = await openGroup('abcde', {}, wifi);
    for (const from of [phones[0], phones[4], phones[2]]) {
      phones.forEach(({ connect }) => connect.mockClear());
      const { id } = await from.addFurniture(shelves(from.name.toUpperCase()));
      await from.setPhoto(id, { ...PHOTO, bytes: PHOTO.bytes.map(() => from.name.charCodeAt(0)) });
      await calm(wifi, ...phones);
      await expectSame(...phones);
      expect(exchanges(...phones)).toBe(4);
    }
    expect(phones.map(photos)).toEqual([3, 3, 3, 3, 3]);
  });

  it('une image reçue seule est transmise à ceux à qui elle manque', async () => {
    let isMissing = true;
    // `a` ne trouve pas son image : tout le monde a l’inventaire, personne d’autre n’a la photo.
    const { wifi, phones } = await openGroup('abc', { a: { replica: (phone) => ({ readPhoto: async (photo) => (isMissing ? null : phone.readPhoto(photo)) }) } });
    const [a, b, c] = phones;
    const { id } = await a.addFurniture(shelves('A'));
    await a.setPhoto(id, PHOTO);
    await calm(wifi, ...phones);
    expect(phones.map(photos)).toEqual([1, 0, 0]);
    a.auto.setActive(false);
    // `b` la reçoit autrement, ici par QR code.
    isMissing = false;
    c.auto.setActive(false);
    await scanCode(a, b);
    c.auto.setActive(true);
    await calm(wifi, b, c);
    expect(phones.map(photos)).toEqual([1, 1, 1]);
  });

  it('un absent rattrape auprès de n’importe quel membre', async () => {
    const { wifi, phones } = await openGroup('abc');
    const [a, b, c] = phones;
    for (const [late, author, other] of [[c, a, b], [a, b, c], [b, c, a]]) {
      late.auto.setActive(false);
      const { id } = await author.addFurniture(shelves(author.name.toUpperCase()));
      await author.setPhoto(id, PHOTO);
      await calm(wifi, author, other);
      author.auto.setActive(false);
      late.auto.setActive(true);
      await calm(wifi, late, other);
      expect(letters(late)).toBe(letters(author));
      expect(photos(late)).toBe(photos(author));
      author.auto.setActive(true);
      await calm(wifi, ...phones);
    }
  });

  it('un membre qui ne répond pas ne retarde pas les autres, et ses essais s’espacent à part', async () => {
    const dead = 9;
    const connect = (lan: Transport): Partial<Transport> => ({ connect: (host, port) => (port === dead ? pause(20).then(() => Promise.reject(new Error('muet'))) : lan.connect(host, port)) });
    const { wifi, phones } = await openGroup('abc', { c: { transport: connect } });
    const [a, , c] = phones;
    const sealer = await nodeCrypto.importKey(Uint8Array.from(Buffer.from((await a.getGroup())!.key, 'hex')));
    const withdraw = wifi.discoveryOf('x').announce(await toName(sealer, { host: '10.0.0.0', port: dead, state: 1, count: 0 }), dead, () => {});
    const tries = () => c.connect.mock.calls.filter(([, port]) => port === dead).length;
    for (const [i, wait] of RETRY_MS.entries()) {
      await eventually(() => expect(c.clock.waits()).toContain(wait));
      expect(tries()).toBe(i + 1);
      // Absent n’est pas en panne : rien à l’écran.
      expect(c.auto.getStatus()).toMatchObject({ isBusy: false, problem: null });
      c.clock.advance(wait);
    }
    await a.addFurniture(shelves('A'));
    a.clock.advance(SETTLE_MS);
    await eventually(() => expect(phones.map(letters)).toEqual(['A', 'A', 'A']));

    // On le dit seulement si on le demande et que personne d’autre n’est là.
    phones.slice(0, 2).forEach(({ auto }) => auto.setActive(false));
    await settle();
    c.auto.syncNow();
    await eventually(() => expect(c.clock.waits()).toContain(RETRY_MS[0]));
    c.clock.advance(SEARCH_MS);
    expect(c.auto.getStatus().problem).toContain('ne répond pas');
    withdraw();
  });

  it('la panne d’un membre s’affiche tant qu’il est là, pas après', async () => {
    const { wifi, phones } = await openGroup('abc', { b: { replica: () => ({ merge: () => Promise.reject(new Error('disque plein')) }) } });
    const [a, b, c] = phones;
    await a.addFurniture(shelves('A'));
    a.clock.advance(SETTLE_MS);
    await eventually(() => expect(letters(c)).toBe('A'));
    await eventually(() => expect(b.auto.getStatus().problem).toContain('disque plein'));
    await eventually(() => expect(a.auto.getStatus().problem).not.toBeNull());
    b.auto.setActive(false);
    await calm(wifi, a, c);
    expect([a, c].map(({ auto }) => auto.getStatus().problem)).toEqual([null, null]);
  });

  it('un appareil sans adresse sur le Wi-Fi, qui partage sa connexion, trouve les autres et se synchronise dans les deux sens', async () => {
    for (const alone of ['a', 'c']) {
      const { wifi, phones } = await openGroup('abc', { [alone]: { transport: () => ({ listen: () => Promise.reject(new Error('sans Wi-Fi')) }) } });
      const from = phones.find(({ name }) => name === alone)!;
      expect(from.auto.getStatus().problem).toBeNull();
      await from.addFurniture(shelves('A'));
      await calm(wifi, ...phones);
      await phones[1].addFurniture(shelves('B'));
      await calm(wifi, ...phones);
      expect(phones.map(letters)).toEqual(['AB', 'AB', 'AB']);
    }
  });

  it('se remet de conflits à réparer partout à la fois', async () => {
    const { wifi, phones } = await openGroup('abcde');
    const [a, b, c, d, e] = phones;
    const { id: furnitureId } = await a.addFurniture(shelves('A'));
    const { id: boxId } = await a.addBox('Vis', { furnitureId, slot: 5 });
    await calm(wifi, ...phones);
    phones.forEach(({ auto }) => auto.setActive(false));
    await a.removeBox(boxId);
    await b.addItem('Vis 4 × 40', 'supply', { boxId });
    await c.updateFurniture(furnitureId, { ...shelves('A'), slots: 5 });
    await d.moveBox(boxId, { furnitureId, slot: 6 });
    await e.addItem('Colle', 'consumable', { furnitureId, slot: 6 });
    phones.forEach(({ connect, auto }) => (connect.mockClear(), auto.setActive(true)));
    await calm(wifi, ...phones);
    await expectSame(...phones);
    phones.forEach((phone) => {
      expect(phone.getSnapshot().boxes).toHaveLength(1);
      expect(phone.getSnapshot().items).toHaveLength(2);
    });
    expect(exchanges(...phones)).toBeLessThanOrEqual(30);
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
    await eventually(() => expect(b.clock.waits()).toContain(RETRY_MS[0]));
    // La fusion est à annoncer : c’est aussi l’occasion d’un deuxième essai.
    b.clock.advance(SETTLE_MS);
    for (const wait of RETRY_MS.slice(1)) {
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
    const { a, b, wifi } = await pairPhones({ a: { replica: (phone) => ({ readPhoto: async (photo) => (hasPhoto ? phone.readPhoto(photo) : null) }) } });
    const { id } = await a.addFurniture(shelves('A'));
    await a.setPhoto(id, PHOTO);
    await calm(wifi, a, b);
    expect(letters(b)).toBe('A');
    expect(b.connect).toHaveBeenCalledTimes(1);
    expect(await b.getMissingPhotos()).toHaveLength(1);
    hasPhoto = true;
    b.auto.syncNow();
    await eventually(async () => expect(b.getSnapshot().furniture.map(({ photo }) => b.getPhotoUri(photo!))).toEqual([expect.any(String)]));
  });

  it('sans Wi-Fi, attend son retour', async () => {
    let hasWifi = false;
    const wifi = createWifi();
    const transport = (lan: Transport): Partial<Transport> => ({ listen: () => (hasWifi ? lan.listen() : Promise.reject(new Error('sans Wi-Fi'))) });
    const [a, b] = [await openPhone('a', wifi, { transport }), await openPhone('b', wifi, { transport })];
    await scanCode(a, b);
    await a.addFurniture(shelves('A'));
    a.auto.setActive(true);
    b.auto.setActive(true);
    await settle();
    expect(letters(b)).toBe('');
    expect(a.auto.getStatus().problem).toBeNull();
    hasWifi = true;
    wifi.change();
    await eventually(() => expect(letters(b)).toBe('A'));
    await synced(a, b);
  });

  it('une recherche ou une annonce refusée par Android est retentée', async () => {
    const wifi = createWifi();
    const refuse = vi.fn();
    const announce = (seen: Discovery): Partial<Discovery> => ({
      announce(name, port, onFailed) {
        if (refuse.mock.calls.length) return seen.announce(name, port, onFailed);
        refuse();
        setTimeout(onFailed, 1);
        return () => {};
      },
    });
    const browse = (seen: Discovery): Partial<Discovery> => ({
      browse: vi.fn(seen.browse).mockImplementationOnce(() => {
        throw new Error('trop de recherches');
      }),
    });
    const [a, b] = [await openPhone('a', wifi, { discovery: announce }), await openPhone('b', wifi, { discovery: browse })];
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
    await synced(b);
  });

  it('dit qu’un autre appareil a une autre version de l’appli', async () => {
    const wifi = createWifi();
    const [a, b] = [await openPhone('a', wifi), await openPhone('b', wifi)];
    await scanCode(a, b);
    // Une vieille version, vue depuis `b` : elle répond avec un autre numéro.
    const { key } = (await a.getGroup())!;
    const sealer = await nodeCrypto.importKey(Uint8Array.from(Buffer.from(key, 'hex')));
    const server = await lanOf('a').listen();
    cleanups.push(() => server.close());
    void server.accept().then(async (next) => {
      const link = createLink(next!.channel, sealer, 'host');
      await link.receive(1_000);
      await link.send({ protocol: 1, nonce: [], version: {} });
    });
    wifi.discoveryOf('a').announce(await toName(sealer, { ...server, state: 1, count: 0 }), server.port, () => {});
    b.auto.setActive(true);
    await eventually(() => expect(b.auto.getStatus().problem).toContain('même version'));
  });
});

describe('inconnus sur le même Wi-Fi', () => {
  const sealer = () => nodeCrypto.importKey(nodeCrypto.randomBytes(32));

  it('un nom annoncé ne se répète jamais, et seul le groupe le comprend', async () => {
    const mine = await sealer();
    const address = { host: '192.168.1.20', port: 41_234, state: 0xfedcba, count: 255 };
    const [one, two] = [await toName(mine, address), await toName(mine, address)];
    expect(one).not.toBe(two);
    expect(one.length).toBeLessThanOrEqual(63);
    expect(await readName(mine, one)).toEqual(address);
    expect(await readName(mine, one.toUpperCase())).toEqual(address);
    expect(await readName(await sealer(), one)).toBeNull();
    for (const name of ['', 'Imprimante', 'v'.repeat(61), `${one} (2)`, one.slice(1)]) expect(await readName(mine, name)).toBeNull();
  });

  it('ni les fausses annonces, ni les anciennes répétées, ni les connexions muettes n’empêchent la synchro', async () => {
    const { a, b, wifi } = await pairPhones();
    const [old] = wifi.names.keys();
    const { host, port } = await listening(a);
    const silent = await Promise.all(Array.from({ length: 40 }, () => nodeTransport.connect('127.0.0.1', port)));
    cleanups.push(() => silent.forEach((channel) => channel.close()));
    await a.addFurniture(shelves('A'));
    // `a` change d’adresse ; son ancienne annonce est répétée après la nouvelle, avec du bruit.
    a.auto.setActive(false);
    b.auto.setActive(false);
    a.auto.setActive(true);
    await eventually(() => expect(wifi.names.size).toBe(1));
    wifi.names.set(old, 'x');
    wifi.names.set(await toName(await sealer(), { host, port, state: 1, count: 0 }), 'x');
    wifi.names.set('Imprimante', 'x');
    b.auto.setActive(true);
    await eventually(() => expect(letters(b)).toBe('A'));
    await synced(b);
  });

  it('une ancienne annonce, vue après la nouvelle, ne la cache pas', async () => {
    const { a, b, wifi } = await pairPhones();
    b.auto.setActive(false);
    await a.addFurniture(shelves('A'));
    await calm(wifi, a);
    const sealer = await nodeCrypto.importKey(Uint8Array.from(Buffer.from((await a.getGroup())!.key, 'hex')));
    const [name] = wifi.names.keys();
    const now = (await readName(sealer, name))!;
    // `b` y lit que `a` n’a rien de plus que lui.
    wifi.names.set(await toName(sealer, { ...now, state: toState(await b.getVersion(), []), count: (now.count - 1) & 255 }), 'a');
    b.auto.setActive(true);
    await calm(wifi, a, b);
    expect(letters(b)).toBe('A');
  });

  it('une connexion morte ne bloque pas le retour de l’autre téléphone', async () => {
    let isFrozen = false;
    const transport = wrapped((channel) => (isFrozen ? { ...channel, read: () => new Promise(() => {}), close: () => {} } : channel));
    const { a, b } = await pairPhones({ b: { transport } });
    isFrozen = true;
    await b.addFurniture(shelves('B'));
    b.clock.advance(SETTLE_MS);
    await eventually(() => expect(b.connect).toHaveBeenCalledTimes(1));
    // `b` perd le réseau sans prévenir, puis revient.
    b.auto.setActive(false);
    isFrozen = false;
    b.auto.setActive(true);
    await eventually(() => expect(letters(a)).toBe('B'));
    await synced(a, b);
  });
});

describe('inconnu qui détourne les connexions entre membres, sans avoir la clé', () => {
  /** `c` appelle `a`, mais l’inconnu relie la connexion ailleurs, sans rien changer à ce qui passe. */
  async function divert(to: string) {
    let target: Phone | null = null;
    const wifi = createWifi();
    wifi.hide('b', 'c');
    const transport = (lan: Transport): Partial<Transport> => ({ connect: async (host, port) => lan.connect(host, target && host === hostOf('a') ? (await listening(target)).port : port) });
    const { phones } = await openGroup('abc', { c: { transport } }, wifi);
    target = phones.find(({ name }) => name === to)!;
    const c = phones[2];
    await c.addFurniture(shelves('C'));
    c.clock.advance(SETTLE_MS);
    await eventually(() => expect(c.clock.waits()).toContain(RETRY_MS[0]));
    return phones;
  }

  it.each(['b', 'c'])('vers %s : refusé avant tout échange', async (to) => {
    const phones = await divert(to);
    expect(phones.map(letters)).toEqual(['', '', 'C']);
    // `c` ne croit pas s’être synchronisé, même avec lui-même.
    expect(phones[2].auto.getStatus().syncedAt).toBeLessThan(phones[2].clock.now());
  });

  it('un début d’échange enregistré puis rejoué à un autre membre n’obtient ni confiance ni changement', async () => {
    const recorded: Uint8Array[] = [];
    const transport = wrapped((channel) => ({ ...channel, write: (bytes) => (recorded.push(bytes), channel.write(bytes)) }));
    const { wifi, phones } = await openGroup('abc', { c: { transport } });
    const [a, b, c] = phones;
    recorded.length = 0;
    b.auto.setActive(false);
    await c.addFurniture(shelves('C'));
    await calm(wifi, a, c);
    expect(letters(a)).toBe('C');
    expect(recorded.length).toBeGreaterThan(1);

    a.auto.setActive(false);
    c.auto.setActive(false);
    b.auto.setActive(true);
    await calm(wifi, b);
    const onStatus = vi.fn();
    b.auto.subscribe(onStatus);
    const replay = await nodeTransport.connect('127.0.0.1', (await listening(b)).port);
    for (const bytes of recorded) await replay.write(bytes).catch(() => undefined);
    while (await replay.read().catch(() => null));
    expect(onStatus).not.toHaveBeenCalled();
    expect(letters(b)).toBe('');
  });
});

it('l’empreinte ne dépend que du contenu, pas de l’ordre', () => {
  const [one, two] = [{ id: 'x', size: 1 }, { id: 'y', size: 2 }];
  const state = toState({ a: '1', b: '2' }, [one, two]);
  expect(toState({ b: '2', a: '1' }, [two, one])).toBe(state);
  for (const other of [toState({ a: '1', b: '3' }, [one, two]), toState({ a: '1' }, [one, two]), toState({ a: '1', b: '2' }, [one]), toState({ a: '1', b: '2' }, [])]) expect(other).not.toBe(state);
});
