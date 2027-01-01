import type { Replica, VersionVector } from '../domain/replica';
import { isOlder, readName, toName, toState, type Address } from './announcement';
import { failure, stopped } from './errors';
import { exchange } from './exchange';
import { createLink } from './link';
import type { ByteChannel, Clock, Discovery, Sealer, SyncCrypto, Transport } from './ports';
import { serve, type Talk } from './serve';

/** Attente avant de réessayer avec un membre, de plus en plus longue. */
export const RETRY_MS = [5_000, 15_000, 60_000, 300_000];
/** Ce qui change dans ce délai part ensemble. */
export const SETTLE_MS = 4_000;
/** Une nouvelle qu’un autre membre a déjà : on lui laisse le temps de la donner lui-même à tous ceux qu’il voit. */
export const RELAY_MS = 5_000;

export type MeshDeps = {
  replica: Replica & { subscribe(listener: () => void): () => void };
  transport: Transport;
  discovery: Discovery;
  crypto: SyncCrypto;
  clock: Clock;
};

export type MeshEvents = {
  /** `isExchanging`, `getProblem` ou `isUnreachable` a pu changer. */
  onChange(): void;
  /** Un membre a le même inventaire que nous. Il peut rester des photos. */
  onAgreed(): void;
  /** Plus rien ne marche sans repartir de zéro. */
  onBroken(error: unknown): void;
};

/** Les échanges de cet appareil avec tous les membres présents. */
export type Mesh = {
  isExchanging(): boolean;
  /** Ce qui empêche un échange avec un membre présent. */
  getProblem(): string | null;
  /** Un membre s’annonce, mais ne répond pas. */
  isUnreachable(): boolean;
  stop(): void;
};

type Member = {
  /** Son adresse, comme texte. */
  key: string;
  /** null tant qu’il ne s’est pas annoncé. */
  address: Address | null;
  /** Ses annonces visibles ; aucune : il est absent. */
  names: Set<string>;
  /** Le numéro de la dernière : elles peuvent arriver dans le désordre, ou être répétées par un inconnu. */
  count: number | null;
  /** L’empreinte de ce qu’il a, d’après sa dernière annonce ou notre dernier échange ; null : on ne sait pas. */
  state: number | null;
  /** Le dernier échange avec lui, dans un sens ou dans l’autre. */
  talk: Talk | null;
  problem: string | null;
  isConnecting: boolean;
  /** Il faut le revoir dès que l’échange en cours finit. */
  isAgain: boolean;
  failures: number;
  cancelRetry: () => void;
};

const NO_DISCOVERY = 'Cet appareil n’arrive pas à chercher les autres sur le Wi-Fi. Éteins puis rallume le Wi-Fi.';

const toKey = ({ host, port }: Address) => `${host}:${port}`;

/**
 * Chacun annonce où le joindre et l’empreinte de ce qu’il a. Deux membres n’échangent que si leurs empreintes diffèrent,
 * et c’est toujours celui dont l’adresse est la plus grande, comme texte, qui se connecte : jamais deux connexions en croisé.
 * Un échange rend les empreintes égales, donc tout finit par se taire.
 * `own` : toutes les adresses que cet appareil a annoncées, pour ignorer les siennes.
 */
export async function openMesh(sealer: Sealer, own: Set<string>, { replica, transport, discovery, crypto, clock }: MeshDeps, on: MeshEvents): Promise<Mesh> {
  // Sans adresse sur le Wi-Fi, un appareil ne peut pas s’annoncer, mais il trouve les autres s’il partage sa connexion : il se connecte alors à tous.
  const server = await transport.listen().catch(() => null);
  const self = server && toKey(server);
  if (self) own.add(self);

  const members = new Map<string, Member>();
  /** Toutes les annonces de nos membres vues jusqu’ici ; null le temps de les déchiffrer. */
  const names = new Map<string, Member | null>();
  const channels = new Set<ByteChannel>();
  const talks = new Set<Talk>();
  let isStopped = false;
  let announced: number | null = null;
  let count = 0;
  let withdraw = () => {};
  let cancelSettle: (() => void) | null = null;
  let cancelRelay = () => {};

  const readState = async () => toState(await replica.getVersion(), await replica.getMissingPhotos());
  const onChange = () => {
    if (!isStopped) on.onChange();
  };
  const onBroken = (error: unknown) => {
    if (!isStopped) on.onBroken(error);
  };

  function getMember(key: string): Member {
    const known = members.get(key);
    if (known) return known;
    const member: Member = { key, address: null, names: new Set(), count: null, state: null, talk: null, problem: null, isConnecting: false, isAgain: false, failures: 0, cancelRetry: () => {} };
    members.set(key, member);
    return member;
  }

  function begin(member: Member): Talk {
    let agreed: VersionVector = {};
    // S’il s’annonce pendant l’échange, c’est peut-être du nouveau : on le reverra, même pour rien.
    member.state = null;
    const end = (problem: string | null) => {
      talks.delete(talk);
      // Sinon, un autre échange avec lui a remplacé celui-ci.
      if (member.talk === talk) member.problem = problem;
      onChange();
    };
    const talk: Talk = {
      onAgreed({ version }) {
        if (isStopped) return;
        agreed = version;
        on.onAgreed();
      },
      async onDone() {
        const state = toState(agreed, await replica.getMissingPhotos());
        // S’il lui manque encore une image, il l’annoncera.
        member.state ??= state;
        member.failures = 0;
        end(null);
      },
      onFailed: (error) => end(error instanceof Error ? error.message : String(error)),
    };
    member.talk = talk;
    talks.add(talk);
    onChange();
    return talk;
  }

  async function connect(member: Member, { host, port }: Address): Promise<void> {
    const channel = await transport.connect(host, port);
    channels.add(channel);
    let talk: Talk | null = null;
    try {
      if (isStopped) throw stopped();
      talk = begin(member);
      await exchange(createLink(channel, sealer, 'guest'), 'guest', replica, crypto, { at: self, expected: member.key, onAgreed: talk.onAgreed });
      await talk.onDone();
    } catch (error) {
      talk?.onFailed(error);
      throw error;
    } finally {
      channels.delete(channel);
      channel.close();
    }
  }

  /** Échange avec ce membre s’il est là, s’il n’a pas la même chose que nous, et si c’est à nous de nous connecter. */
  async function meet(member: Member): Promise<void> {
    member.isAgain = true;
    if (member.isConnecting) return;
    member.isConnecting = true;
    while (member.isAgain && !isStopped) {
      member.isAgain = false;
      member.cancelRetry();
      try {
        if (!member.address || !member.names.size) continue;
        const state = await readState();
        if (isStopped) break;
        if (member.state === state) {
          member.problem = null;
          member.failures = 0;
          on.onAgreed();
        } else if (!self || self > member.key) await connect(member, member.address);
      } catch {
        if (isStopped) break;
        member.cancelRetry = clock.after(RETRY_MS[Math.min(member.failures++, RETRY_MS.length - 1)], () => void meet(member));
        onChange();
      }
    }
    member.isConnecting = false;
  }
  const meetAll = () => members.forEach((member) => void meet(member));

  /** Annonce ce que nous avons, si cela a changé, et le donne à ceux qui ne l’ont pas. */
  async function share(): Promise<void> {
    const state = await readState();
    if (isStopped || state === announced) return;
    announced = state;
    if (server) {
      const name = await toName(sealer, { host: server.host, port: server.port, state, count: count++ & 255 });
      if (isStopped || state !== announced) return;
      withdraw();
      withdraw = discovery.announce(name, server.port, () => onBroken(failure(NO_DISCOVERY)));
    }
    cancelRelay();
    const isKnown = [...members.values()].some((member) => member.state === state);
    if (isKnown) cancelRelay = clock.after(RELAY_MS, meetAll);
    else meetAll();
  }

  // Une saisie, une fusion ou une image reçue : l’empreinte dit ensuite s’il y a vraiment du nouveau.
  const unsubscribe = replica.subscribe(() => {
    cancelSettle ??= clock.after(SETTLE_MS, () => {
      cancelSettle = null;
      share().catch(onBroken);
    });
  });

  async function onFound(name: string): Promise<void> {
    let member = names.get(name);
    // Android répète une annonce vue sur plusieurs réseaux.
    if (member === null || member?.names.has(name)) return;
    if (!member) {
      names.set(name, null);
      const announcement = await readName(sealer, name);
      // Entre-temps, l’annonce a pu être retirée.
      if (isStopped || names.get(name) !== null) return;
      const key = announcement && toKey(announcement);
      if (!key || own.has(key)) return void names.delete(name);
      member = getMember(key);
      names.set(name, member);
      member.address = announcement;
      if (member.count === null || !isOlder(announcement.count, member.count)) {
        member.count = announcement.count;
        member.state = announcement.state;
        member.failures = 0;
      }
    }
    member.names.add(name);
    void meet(member);
    onChange();
  }

  const serving =
    server &&
    serve(server, sealer, replica, crypto, {
      at: self!,
      onTrusted: (peer) => begin(getMember(peer)),
      onBroken,
    });
  let stopBrowsing = () => {};
  const mesh: Mesh = {
    isExchanging: () => talks.size > 0,
    getProblem: () => [...members.values()].find(({ names, problem }) => names.size && problem)?.problem ?? null,
    isUnreachable: () => [...members.values()].some(({ names, failures }) => names.size && failures),
    stop() {
      isStopped = true;
      unsubscribe();
      cancelSettle?.();
      cancelRelay();
      members.forEach(({ cancelRetry }) => cancelRetry());
      withdraw();
      stopBrowsing();
      serving?.stop();
      channels.forEach((channel) => channel.close());
    },
  };
  try {
    share().catch(onBroken);
    stopBrowsing = discovery.browse({
      found: (name) => void onFound(name),
      lost(name) {
        const member = names.get(name);
        if (member) {
          member.names.delete(name);
          onChange();
        } else names.delete(name);
      },
      failed: () => onBroken(failure(NO_DISCOVERY)),
    });
  } catch (error) {
    mesh.stop();
    throw error;
  }
  return mesh;
}
