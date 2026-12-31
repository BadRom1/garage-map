import type { PhotoRef, VersionVector } from '../domain/replica';
import { fromHex, toHex } from './pairing';
import type { Sealer } from './ports';

export type Address = { host: string; port: number };
/** Où joindre un membre du groupe, l’empreinte de ce qu’il a, et le numéro de cette annonce, modulo 256. */
export type Announcement = Address & { state: number; count: number };

const CONTEXT = new TextEncoder().encode('garage-map:annonce');
/** Adresse (4), port (2), empreinte (3) et numéro (1) scellés : 38 octets, soit 61 chiffres en base 32. Un nom DNS-SD en permet 63, et ne distingue pas les majuscules. */
const HEX_LENGTH = 76;
const NAME = /^[0-9a-v]{61}$/i;

/**
 * Empreinte (FNV-1a) de l’inventaire et des images qui manquent. Deux appareils qui ont la même n’ont rien à se dire, même s’il leur manque une image.
 * Une confusion, une chance sur seize millions, ne ferait que retarder l’échange jusqu’à la modification suivante.
 */
export function toState(version: VersionVector, missing: readonly PhotoRef[]): number {
  const text = JSON.stringify([Object.entries(version).sort(), missing.map(({ id }) => id).sort()]);
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  return hash >>> 8;
}

/** L’annonce `count` est plus ancienne que `known`. */
export const isOlder = (count: number, known: number) => ((count - known) & 255) >= 128;

/**
 * Le nom annoncé est chiffré avec la clé du groupe. Sans elle, c’est du hasard : ni l’appareil ni le groupe ne se reconnaissent
 * d’une annonce à l’autre, car le même contenu ne donne jamais deux fois le même nom.
 */
export async function toName(sealer: Sealer, { host, port, state, count }: Announcement): Promise<string> {
  const plain = new Uint8Array(10);
  plain.set(host.split('.').map(Number));
  new DataView(plain.buffer).setUint16(4, port);
  new DataView(plain.buffer).setUint32(6, state * 256 + count);
  return BigInt(`0x${toHex(await sealer.seal(plain, CONTEXT))}`).toString(32).padStart(61, '0');
}

/** null si ce nom n’a pas été annoncé avec notre clé. */
export async function readName(sealer: Sealer, name: string): Promise<Announcement | null> {
  if (!NAME.test(name)) return null;
  try {
    const sealed = [...name].reduce((all, digit) => all * 32n + BigInt(parseInt(digit, 32)), 0n).toString(16).padStart(HEX_LENGTH, '0');
    const plain = Uint8Array.from(await sealer.open(fromHex(sealed), CONTEXT));
    const view = new DataView(plain.buffer);
    return { host: plain.subarray(0, 4).join('.'), port: view.getUint16(4), state: view.getUint32(6) >>> 8, count: view.getUint8(9) };
  } catch {
    return null;
  }
}
