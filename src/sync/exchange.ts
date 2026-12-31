import { InventoryError } from '../domain/inventory';
import type { ChangeLine, Replica, Side, VersionVector } from '../domain/replica';
import type { EntityKind } from '../domain/rules';
import type { SyncCounts, SyncReport } from '../domain/synchronizer';
import { failure } from './errors';
import { CUT, type Link } from './link';
import { exchangePhotos } from './exchangePhotos';
import { isKey, KEY_SIZE, PROTOCOL, toHex } from './pairing';
import type { SyncCrypto } from './ports';

type Hello = { protocol: number; nonce: number[]; version: VersionVector };
/** Les lignes que l’autre n’a pas, et ce que l’émetteur connaît. `done` : nos deux journaux sont identiques. `key` : la clé de l’association, avec `done`. */
type Turn = { version: VersionVector; lines: ChangeLine[]; done: boolean; key?: string };
type Abort = { abort: string };

const NONCE_SIZE = 16;
const HANDSHAKE_MS = 10_000;
/** L’autre téléphone fusionne avant de répondre : cela peut durer sur un gros inventaire. */
const TURN_MS = 60_000;
/** Deux suffisent, trois avec des réparations. Au-delà, quelque chose ne converge pas. */
const MAX_TURNS = 10;

/** `version` : ce que les deux téléphones connaissent à la fin. */
export type Outcome = { report: SyncReport; version: VersionVector };

type Options = {
  /** L’autre a prouvé qu’il a la clé et qu’il répond à cette connexion-ci, pas à une ancienne enregistrée. */
  onTrusted?: () => void;
  /** L’inventaire est identique des deux côtés, et l’association confirmée. Un échec après cela ne concerne que les photos. */
  onAgreed(outcome: Outcome): void;
  /**
   * Associe les deux téléphones à la fin de l’échange, avec une clé que `guest` tire au hasard.
   * `guest` l’enregistre avant de l’envoyer, `host` avant d’accuser réception : si l’accusé arrive, les deux l’ont ; sinon `guest` échoue.
   */
  associate?: (key: string) => Promise<void>;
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
async function exchangeInventory(link: Link, side: Side, replica: Replica, crypto: Pick<SyncCrypto, 'randomBytes'>, { onTrusted, associate }: Omit<Options, 'onAgreed'>): Promise<Outcome> {
  const received = createCounter();
  const sent = createCounter();
  const nonce = [...crypto.randomBytes(NONCE_SIZE)];

  const sendHello = async () => link.send({ protocol: PROTOCOL, nonce, version: await replica.getVersion() } satisfies Hello);

  // `host` ne dit rien avant d’avoir lu un premier message chiffré avec la clé.
  if (side === 'guest') await sendHello();
  const hello = (await link.receive(HANDSHAKE_MS)) as Hello;
  if (side === 'host') await sendHello();
  // Après avoir répondu : l’autre saura lui aussi pourquoi ça s’arrête.
  if (hello.protocol !== PROTOCOL) throw failure('Les deux téléphones n’ont pas la même version de l’appli. Mets les deux à jour.');
  link.bind(Uint8Array.from(side === 'host' ? [...nonce, ...hello.nonce] : [...hello.nonce, ...nonce]));
  let theirs = hello.version;

  /** Si c’est nous qui refusons, l’autre saura pourquoi au lieu de voir une coupure. */
  async function orAbort<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      const abort = error instanceof InventoryError ? error.message : 'Une erreur est survenue sur l’autre téléphone.';
      await link.send({ abort } satisfies Abort).catch(() => undefined);
      throw error;
    }
  }

  async function sendTurn(): Promise<boolean> {
    const lines = await orAbort(replica.getChangesSince(theirs));
    // Lu après les lignes : une saisie faite entre les deux donne un tour de plus, jamais une ligne oubliée.
    const version = await replica.getVersion();
    const done = isSame(version, theirs);
    let key: string | undefined;
    if (done && associate) {
      key = toHex(crypto.randomBytes(KEY_SIZE));
      await orAbort(associate(key));
    }
    await link.send({ version, lines, done, key } satisfies Turn);
    sent.add(lines);
    return done;
  }

  async function receiveTurn(timeoutMs = TURN_MS): Promise<boolean> {
    const message = (await link.receive(timeoutMs)) as Turn | Abort;
    onTrusted?.();
    if ('abort' in message) throw failure(message.abort);
    await orAbort(replica.merge(message.lines));
    received.add(message.lines);
    theirs = message.version;
    if (message.done && associate) await orAbort(isKey(message.key) ? associate(message.key) : Promise.reject(failure(CUT)));
    return message.done;
  }

  const outcome = (): Outcome => ({ report: { received: received.counts(), sent: sent.counts() }, version: theirs });

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    if (side === 'host') {
      if (await receiveTurn(turn ? TURN_MS : HANDSHAKE_MS)) {
        await link.send('ok');
        return outcome();
      }
      await sendTurn();
    } else {
      if (await sendTurn()) {
        // L’autre a tout : on lui laisse le temps de le lire. Un accusé perdu n’y change rien, sauf pour l’association.
        const answer = await link.receive(HANDSHAKE_MS).catch(() => null);
        if (associate && answer !== 'ok') throw failure('Les deux inventaires sont à jour, mais l’association n’est pas confirmée. Recommence avec un nouveau code.');
        return outcome();
      }
      await receiveTurn();
    }
  }
  throw failure('Les deux téléphones ne finissent pas de se mettre d’accord. Recommence la synchro.');
}

/** Finit quand tout est échangé, photos comprises. */
export async function exchange(link: Link, side: Side, replica: Replica, crypto: Pick<SyncCrypto, 'randomBytes'>, { onAgreed, ...options }: Options): Promise<void> {
  onAgreed(await exchangeInventory(link, side, replica, crypto, options));
  await exchangePhotos(link, side, replica);
}
