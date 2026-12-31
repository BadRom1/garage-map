import type { Side } from '../domain/replica';
import { failure } from './errors';
import { toHex } from './pairing';
import type { ByteChannel, Sealer } from './ports';

export const CHUNK = 64 * 1024;
/** Le vecteur d’initialisation (12) et la signature (16) d’AES-GCM. */
const SEAL_SIZE = 28;
const HEADER = 4;
/** Des dizaines d’années de journal ; au-delà, l’appli manquerait de mémoire. */
const MAX_MESSAGE = 64 * 1024 * 1024;

export const CUT = 'La connexion avec l’autre téléphone s’est coupée. Rien n’est abîmé : recommence la synchro.';

export type Link = {
  send(message: unknown): Promise<void>;
  /** `timeoutMs` : attente maximale de chaque trame, pas du message entier. */
  receive(timeoutMs: number): Promise<unknown>;
  sendBytes(bytes: Uint8Array): Promise<void>;
  /** Au-delà de `maxSize` octets, échoue sans attendre la suite. */
  receiveBytes(timeoutMs: number, maxSize: number): Promise<Uint8Array>;
  /** Lie toutes les trames suivantes à cette connexion : celles d’une autre, même enregistrées avec la bonne clé, sont refusées. */
  bind(session: Uint8Array): void;
};

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return all;
}

/**
 * Messages chiffrés, en JSON ou en octets, sur un canal d’octets, coupés en trames : longueur (4 octets), puis « [1 si c’est la dernière] + morceau » scellé.
 * Le sens et le numéro de la trame sont authentifiés : rejouée, renvoyée à son émetteur ou déplacée, elle est refusée.
 */
export function createLink(channel: ByteChannel, sealer: Sealer, side: Side): Link {
  let session = '';
  let sent = 0;
  let received = 0;
  let buffer = new Uint8Array(0);

  const context = (from: Side, count: number) => new TextEncoder().encode(`garage-map:${from}:${count}:${session}`);

  /** Un canal qui ne répond plus est fermé : c’est ce qui libère la lecture ou l’écriture en cours. */
  async function within<T>(timeoutMs: number, work: Promise<T>): Promise<T> {
    let isLate = false;
    const timer = setTimeout(() => {
      isLate = true;
      channel.close();
    }, timeoutMs);
    try {
      return await work;
    } catch (error) {
      throw isLate ? failure('L’autre téléphone ne répond plus. Rapproche-les, puis recommence la synchro.') : error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function take(count: number): Promise<Uint8Array> {
    while (buffer.length < count) {
      const bytes = await channel.read().catch(() => null);
      if (!bytes) throw failure(CUT);
      buffer = concat([buffer, bytes]) as typeof buffer;
    }
    const taken = buffer.slice(0, count);
    buffer = buffer.slice(count);
    return taken;
  }

  async function readFrame(): Promise<Uint8Array> {
    const size = new DataView((await take(HEADER)).buffer).getUint32(0);
    // Vérifié avant de lire la suite : un inconnu ne peut pas nous faire garder plus d’une trame.
    if (size <= SEAL_SIZE || size > SEAL_SIZE + 1 + CHUNK) throw failure(CUT);
    const sealed = await take(size);
    const other = side === 'host' ? 'guest' : 'host';
    return sealer.open(sealed, context(other, received++)).catch(() => {
      throw failure('Les données reçues sont illisibles. Affiche un nouveau code, puis recommence.');
    });
  }

  const link: Link = {
    bind: (id) => {
      session = toHex(id);
    },
    send: (message) => link.sendBytes(new TextEncoder().encode(JSON.stringify(message))),
    receive: async (timeoutMs) => JSON.parse(new TextDecoder().decode(await link.receiveBytes(timeoutMs, MAX_MESSAGE))),
    async sendBytes(bytes) {
      // Même vide, un message prend une trame.
      for (let start = 0; start === 0 || start < bytes.length; start += CHUNK) {
        const isLast = start + CHUNK >= bytes.length;
        const sealed = await sealer.seal(concat([Uint8Array.of(isLast ? 1 : 0), bytes.subarray(start, start + CHUNK)]), context(side, sent++));
        const header = new Uint8Array(HEADER);
        new DataView(header.buffer).setUint32(0, sealed.length);
        await within(SEND_MS, channel.write(concat([header, sealed]))).catch((error: unknown) => {
          throw error instanceof Error && error.name === 'InventoryError' ? error : failure(CUT);
        });
      }
    },
    async receiveBytes(timeoutMs, maxSize) {
      const parts: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const plain = await within(timeoutMs, readFrame());
        size += plain.length - 1;
        if (size > maxSize) throw failure('L’autre téléphone envoie trop de données d’un coup.');
        parts.push(plain.subarray(1));
        if (plain[0] === 1) return concat(parts);
      }
    },
  };
  return link;
}

const SEND_MS = 30_000;
