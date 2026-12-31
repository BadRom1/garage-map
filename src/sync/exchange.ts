import { InventoryError } from '../domain/inventory';
import type { ChangeLine, Replica, Side, VersionVector } from '../domain/replica';
import type { EntityKind } from '../domain/rules';
import type { SyncCounts, SyncReport } from '../domain/synchronizer';
import { failure } from './errors';
import { exchangePhotos } from './exchangePhotos';
import { CUT, type Link } from './link';
import { agreeOnGroup, type Membership } from './membership';
import { PROTOCOL } from './pairing';
import type { SyncCrypto } from './ports';

/** `at` : l’adresse que l’émetteur annonce à son groupe, s’il en a une. */
type Hello = { protocol: number; nonce: number[]; version: VersionVector; at: string | null };
/** Les lignes que l’autre n’a pas, et ce que l’émetteur connaît. `done` : nos deux journaux sont identiques. */
type Turn = { version: VersionVector; lines: ChangeLine[]; done: boolean };
type Abort = { abort: string };

const NONCE_SIZE = 16;
const HANDSHAKE_MS = 10_000;
/** L’autre appareil fusionne avant de répondre : cela peut durer sur un gros inventaire. */
const TURN_MS = 60_000;
/** Deux suffisent, trois avec des réparations. Au-delà, quelque chose ne converge pas. */
const MAX_TURNS = 10;

/** `version` : ce que les deux appareils connaissent à la fin. */
export type Outcome = { report: SyncReport; version: VersionVector };

type Options = {
  /** Notre adresse, telle qu’annoncée au groupe. */
  at?: string | null;
  /** L’adresse que l’on a appelée. Tous les membres ont la même clé : sans cela, un inconnu pourrait nous relier à un autre, ou à nous-mêmes. */
  expected?: string;
  /** L’autre a prouvé qu’il a la clé et qu’il répond à cette connexion-ci, pas à une ancienne enregistrée. `at` : l’adresse qu’il annonce. */
  onTrusted?: (at: string | null) => void;
  /** L’inventaire est identique des deux côtés, et le groupe aussi. Un échec après cela ne concerne que les photos. */
  onAgreed(outcome: Outcome): void;
  /** Met les deux appareils dans le même groupe à la fin de l’échange. */
  membership?: Membership;
};

export const isSame = (a: VersionVector, b: VersionVector) => {
  const devices = Object.keys(a);
  return devices.length === Object.keys(b).length && devices.every((device) => a[device] === b[device]);
};

function createCounter() {
  const seen: Record<EntityKind, Set<string>> = { furniture: new Set(), box: new Set(), item: new Set() };
  return {
    add: (lines: readonly ChangeLine[]) => lines.forEach(({ entity, entityId }) => seen[entity].add(entityId)),
    counts: (): SyncCounts => ({ furniture: seen.furniture.size, box: seen.box.size, item: seen.item.size }),
  };
}

/**
 * Échange les lignes manquantes, chacun son tour, jusqu’à ce que les deux journaux soient identiques.
 * Un tour est fusionné en entier ou pas du tout : une coupure ne laisse rien à moitié fait.
 * Les images qui manquent viennent ensuite, quand l’inventaire dit lesquelles.
 */
async function exchangeInventory(link: Link, side: Side, replica: Replica, crypto: Pick<SyncCrypto, 'randomBytes'>, { at = null, expected, onTrusted, membership }: Omit<Options, 'onAgreed'>): Promise<Outcome> {
  const received = createCounter();
  const sent = createCounter();
  const nonce = [...crypto.randomBytes(NONCE_SIZE)];

  const sendHello = async () => link.send({ protocol: PROTOCOL, nonce, version: await replica.getVersion(), at } satisfies Hello);

  // `host` ne dit rien avant d’avoir lu un premier message chiffré avec la clé.
  if (side === 'guest') await sendHello();
  const hello = (await link.receive(HANDSHAKE_MS)) as Hello;
  if (side === 'host') await sendHello();
  // Après avoir répondu : l’autre saura lui aussi pourquoi ça s’arrête.
  if (hello.protocol !== PROTOCOL) throw failure('Un autre appareil n’a pas la même version de l’appli. Mets-les tous à jour.');
  if (expected && hello.at !== expected) throw failure(CUT);
  link.bind(Uint8Array.from(side === 'host' ? [...nonce, ...hello.nonce] : [...hello.nonce, ...nonce]));
  let theirs = hello.version;

  /** Si c’est nous qui refusons, l’autre saura pourquoi au lieu de voir une coupure. */
  async function orAbort<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      const abort = error instanceof InventoryError ? error.message : 'Une erreur est survenue sur l’autre appareil.';
      await link.send({ abort } satisfies Abort).catch(() => undefined);
      throw error;
    }
  }

  async function sendTurn(): Promise<boolean> {
    const lines = await orAbort(replica.getChangesSince(theirs));
    // Lu après les lignes : une saisie faite entre les deux donne un tour de plus, jamais une ligne oubliée.
    const version = await replica.getVersion();
    const done = isSame(version, theirs);
    await link.send({ version, lines, done } satisfies Turn);
    sent.add(lines);
    return done;
  }

  async function receiveTurn(timeoutMs = TURN_MS): Promise<boolean> {
    const message = (await link.receive(timeoutMs)) as Turn | Abort;
    onTrusted?.(hello.at);
    if ('abort' in message) throw failure(message.abort);
    await orAbort(replica.merge(message.lines));
    received.add(message.lines);
    theirs = message.version;
    return message.done;
  }

  const finish = async (): Promise<Outcome> => {
    const hasLeftGroup = !!membership && (await agreeOnGroup(link, side, membership, crypto));
    return { report: { received: received.counts(), sent: sent.counts(), hasLeftGroup }, version: theirs };
  };

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (side === 'host') {
      if (await receiveTurn(turn ? TURN_MS : HANDSHAKE_MS)) {
        await link.send('ok');
        return finish();
      }
      await sendTurn();
    } else {
      if (await sendTurn()) {
        // L’autre a tout : on lui laisse le temps de le lire. Un accusé perdu n’y change rien.
        await link.receive(HANDSHAKE_MS).catch(() => null);
        return finish();
      }
      await receiveTurn();
    }
  }
  throw failure('Les deux appareils ne finissent pas de se mettre d’accord. Recommence la synchro.');
}

/** Finit quand tout est échangé, photos comprises. */
export async function exchange(link: Link, side: Side, replica: Replica, crypto: Pick<SyncCrypto, 'randomBytes'>, { onAgreed, ...options }: Options): Promise<void> {
  onAgreed(await exchangeInventory(link, side, replica, crypto, options));
  await exchangePhotos(link, side, replica);
}
