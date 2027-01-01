import { failure } from './errors';

/** À augmenter dès qu’un appareil resté à l’ancienne version ne saurait plus lire les messages. */
export const PROTOCOL = 5;

/** AES-256. */
export const KEY_SIZE = 32;

export type Pairing = { host: string; port: number; key: Uint8Array };

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
export const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

/** Une clé en chiffres hexadécimaux, reçue de l’extérieur. */
export const isKey = (key: unknown): key is string => typeof key === 'string' && /^[0-9A-F]{64}$/.test(key);

/** Majuscules, chiffres, « : » et « . » seulement : le QR code en est plus petit, donc plus facile à scanner. */
export const toCode = ({ host, port, key }: Pairing) => ['GARAGEMAP', PROTOCOL, host, port, toHex(key)].join(':');

const isAddress = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split('.').every((part) => Number(part) <= 255);

export function readCode(code: string): Pairing {
  const [app, protocol, host = '', port = '', key = '', ...rest] = code.split(':');
  if (app === 'garagemap') throw failure('C’est l’étiquette d’une boîte. Scanne le code que l’autre appareil affiche dans « Synchro ».');
  if (app !== 'GARAGEMAP') throw failure('Ce QR code ne vient pas de Garage Map. Scanne celui que l’autre appareil affiche dans « Synchro ».');
  if (protocol !== String(PROTOCOL)) throw failure('Les deux appareils n’ont pas la même version de l’appli. Mets les deux à jour.');
  if (!isAddress(host) || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535 || !isKey(key) || rest.length) {
    throw failure('Ce QR code est illisible. Affiche-en un nouveau sur l’autre appareil.');
  }
  return { host, port: Number(port), key: fromHex(key) };
}
