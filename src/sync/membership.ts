import type { Side } from '../domain/replica';
import { failure } from './errors';
import { CUT, type Link } from './link';
import { isKey, KEY_SIZE, toHex } from './pairing';
import type { SyncCrypto } from './ports';

/** Le groupe de cet appareil. */
export type Membership = {
  getKey(): string | null;
  /** Enregistre la clé avant de répondre. Sans effet sur le groupe si c’est déjà la nôtre. */
  join(key: string): Promise<void>;
};

const ANSWER_MS = 10_000;

/**
 * À la fin de l’échange par QR code, met les deux appareils dans le même groupe : celui de `host`, à défaut celui de `guest`, à défaut un nouveau.
 * Un appareil n’abandonne son groupe qu’après avoir enregistré l’autre clé, et `host` n’abandonne jamais le sien :
 * une coupure laisse chacun dans un groupe entier, et un nouveau code finit le travail.
 * Renvoie vrai si cet appareil a quitté un groupe.
 */
export async function agreeOnGroup(link: Link, side: Side, { getKey, join }: Membership, crypto: Pick<SyncCrypto, 'randomBytes'>): Promise<boolean> {
  const mine = getKey();
  const receiveKey = async (): Promise<string | null> => {
    const { key } = (await link.receive(ANSWER_MS)) as { key: unknown };
    if (key !== null && !isKey(key)) throw failure(CUT);
    return key;
  };

  if (side === 'host') {
    await link.send({ key: mine });
    const key = await receiveKey();
    if (!key) throw failure(CUT);
    await join(key);
    await link.send('ok');
    return false;
  }
  const theirs = await receiveKey();
  const key = theirs ?? mine ?? toHex(crypto.randomBytes(KEY_SIZE));
  await join(key);
  await link.send({ key });
  // Si la clé vient de lui, il l’a déjà. Sinon, seul son accusé dit qu’il l’a enregistrée.
  const answer = await link.receive(ANSWER_MS).catch(() => null);
  if (!theirs && answer !== 'ok') throw failure('Les deux inventaires sont à jour, mais l’autre appareil n’a pas confirmé qu’il est dans le groupe. Recommence avec un nouveau code.');
  return mine !== null && mine !== key;
}
