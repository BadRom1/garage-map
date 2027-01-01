import { cleanText } from './names';
import type { Item, Loan, Snapshot } from './types';

/** La plus grande date que JavaScript sache écrire. */
const MAX_DATE = 8.64e15;

/** null si ce n’est pas un prêt. Toujours les mêmes clés dans le même ordre : les valeurs se comparent comme du texte. */
export function readLoan(value: unknown): Loan | null {
  if (typeof value !== 'object' || value === null) return null;
  const { to, since } = value as Record<string, unknown>;
  if (typeof to !== 'string' || !Number.isInteger(since) || (since as number) < 0 || (since as number) > MAX_DATE) return null;
  return { to: cleanText(to), since: since as number };
}

type Whereabouts = Pick<Item, 'isOut'>;

/** null si la date n’est pas connue. */
export const outSince = ({ isOut }: Whereabouts): number | null => (typeof isOut === 'object' ? isOut.since : null);

/** Une chaîne vide si l’outil n’est prêté à personne. */
export const borrowerOf = ({ isOut }: Whereabouts): string => (typeof isOut === 'object' ? isOut.to : '');

/** Par ordre alphabétique. Un outil sorti peut être prêté ; un outil déjà prêté doit d’abord revenir. */
export const lendableTools = (snapshot: Snapshot): Item[] =>
  snapshot.items.filter((item) => item.kind === 'tool' && !borrowerOf(item)).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));

/** Du plus ancien au plus récent ; ceux dont la date n’est pas connue étaient sortis avant que l’appli la retienne. */
export const outTools = (snapshot: Snapshot): Item[] =>
  snapshot.items.filter(({ isOut }) => isOut).sort((a, b) => (outSince(a) ?? 0) - (outSince(b) ?? 0));
