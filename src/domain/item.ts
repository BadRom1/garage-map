import { guess } from './parse';
import type { Item } from './types';

/** Ce qui se saisit et se synchronise ; le reste d’un `Item` découle du nom. */
export type ItemFacts = Omit<Item, 'category' | 'dimensions' | 'fractions'>;

/** Seule façon de fabriquer un objet : un outil n’a pas de stock, et seul un outil peut être sorti. */
export function completeItem({ id, name, kind, stock, isOut, place }: ItemFacts): Item {
  const { category, dimensions, fractions } = guess(name);
  const isTool = kind === 'tool';
  return { id, name, category, dimensions, fractions, kind, stock: isTool ? 'ok' : stock, isOut: isTool && isOut, place };
}
