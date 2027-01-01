/**
 * Le QR code collé sur une boîte : `garagemap://boite/<identifiant>`. Rien d’autre, car numéro, nom et emplacement changent ; l’identifiant, jamais.
 * Des étiquettes imprimées durent des années : ce format doit se lire toujours. Un autre format prendrait un autre mot que « boite ».
 * En minuscules, car Android ne reconnaît pas le schéma autrement.
 */
const PREFIX = 'garagemap://boite/';

export type BoxCode = { type: 'box'; id: string } | { type: 'sync' } | /** De Garage Map, mais abîmé ou d’une version future. */ { type: 'unreadable' } | { type: 'other' };

/** Les identifiants sont des UUID, sauf dans un fichier de sauvegarde écrit autrement : d’où l’encodage. */
export const toBoxCode = (id: string) => PREFIX + encodeURIComponent(id);

export function readBoxCode(code: string): BoxCode {
  // Le code de synchro est en majuscules (`src/sync/pairing.ts`).
  if (code.startsWith('GARAGEMAP:')) return { type: 'sync' };
  if (!code.startsWith('garagemap:')) return { type: 'other' };
  const id = /^[^/?#]+$/.exec(code.slice(PREFIX.length))?.[0];
  if (!code.startsWith(PREFIX) || !id) return { type: 'unreadable' };
  try {
    return { type: 'box', id: decodeURIComponent(id) };
  } catch {
    return { type: 'unreadable' };
  }
}
