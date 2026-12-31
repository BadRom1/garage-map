import { fromHex, toHex } from './pairing';
import type { Sealer } from './ports';

export type Address = { host: string; port: number };

const CONTEXT = new TextEncoder().encode('garage-map:annonce');
/** Adresse (4) et port (2) scellés : 34 octets, soit 55 chiffres en base 32. Un nom DNS-SD en permet 63, et ne distingue pas les majuscules. */
const HEX_LENGTH = 68;
const NAME = /^[0-9a-v]{55}$/i;

/**
 * Le nom annoncé est l’adresse, chiffrée avec la clé de l’association. Sans elle, c’est du hasard : ni l’appareil ni l’association ne se reconnaissent
 * d’une annonce à l’autre, car le même contenu ne donne jamais deux fois le même nom.
 */
export async function toName(sealer: Sealer, { host, port }: Address): Promise<string> {
  const sealed = await sealer.seal(Uint8Array.of(...host.split('.').map(Number), port >> 8, port & 255), CONTEXT);
  return BigInt(`0x${toHex(sealed)}`).toString(32).padStart(55, '0');
}

/** null si ce nom n’a pas été annoncé avec notre clé. */
export async function readName(sealer: Sealer, name: string): Promise<Address | null> {
  if (!NAME.test(name)) return null;
  try {
    const sealed = [...name].reduce((all, digit) => all * 32n + BigInt(parseInt(digit, 32)), 0n).toString(16).padStart(HEX_LENGTH, '0');
    const [a, b, c, d, high, low] = await sealer.open(fromHex(sealed), CONTEXT);
    return { host: [a, b, c, d].join('.'), port: high * 256 + low };
  } catch {
    return null;
  }
}
