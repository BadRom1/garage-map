import { describe, expect, it } from 'vitest';
import { redirectSystemPath } from '../app/+native-intent';
import { toCode } from '../sync/pairing';
import { readBoxCode, toBoxCode } from './boxCode';

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const LABEL = `garagemap://boite/${ID}`;

describe('code d’une étiquette', () => {
  // Des étiquettes sont déjà collées : ce texte ne doit jamais changer.
  it('est figé', () => {
    expect(toBoxCode(ID)).toBe(LABEL);
    expect(readBoxCode(LABEL)).toEqual({ type: 'box', id: ID });
  });

  it.each(['b-4', 'a/b?c#d', 'é %41'])('relit un identifiant venu d’un fichier : %s', (id) => expect(readBoxCode(toBoxCode(id))).toEqual({ type: 'box', id }));

  it('reconnaît un code de synchro', () =>
    expect(readBoxCode(toCode({ host: '192.168.1.20', port: 41234, key: new Uint8Array(32) }))).toEqual({ type: 'sync' }));

  it.each(['garagemap://boite/', `${LABEL}/autre`, `${LABEL}?x=1`, 'garagemap://boite/%', 'garagemap://etagere/12'])('ne lit pas à moitié : %s', (code) =>
    expect(readBoxCode(code)).toEqual({ type: 'unreadable' }));

  it.each(['', 'https://exemple.fr/garagemap://boite/1', '3270190207856', `boite/${ID}`])('ignore le reste : « %s »', (code) => expect(readBoxCode(code)).toEqual({ type: 'other' }));
});

describe('lien venu d’une autre appli', () => {
  it('ouvre une boîte', () => {
    expect(redirectSystemPath({ path: LABEL, initial: true })).toBe(LABEL);
    expect(redirectSystemPath({ path: LABEL, initial: false })).toBe(LABEL);
  });

  it.each(['garagemap:///', 'garagemap://synchro', 'garagemap://choisir?objet=i-1', '/reglages'])('n’ouvre rien d’autre : %s', (path) => {
    expect(redirectSystemPath({ path, initial: true })).toBe('/');
    expect(redirectSystemPath({ path, initial: false })).toBeNull();
  });
});
