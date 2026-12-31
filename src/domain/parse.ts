import { CATEGORIES, type Category } from './categories';
import type { Dimension, Unit } from './types';

export type Guess = { category: string; categoryLabel: string; isTool: boolean; dimensions: Dimension[]; fractions: string[] };

/** Nombre lu dans un texte ; `unit` vaut null quand rien n’est précisé. */
export type Quantity = { value: number; unit: Unit | null };
export type ParsedText = { numbers: Quantity[]; fractions: string[]; words: string[] };

const VULGAR_FRACTIONS: Record<string, string> = { '¼': ' 1/4', '½': ' 1/2', '¾': ' 3/4' };
const FRACTION = /(\d+(?:\.\d+)?)\s*\/\s*(\d+)/g;
const THREAD = /\bm(\d+(?:\.\d+)?)\b/g;
const NUMBER = /(\d+(?:\.\d+)?)\s*(mm|cm|m)?(?!\.?[a-z0-9])/g;
const STOP_WORDS = new Set(['a', 'de', 'du', 'des', 'le', 'la', 'les', 'en', 'et', 'pour', 'un', 'une', 'd', 'l']);

/** Grain d’abrasif, volume, poids, tension : des nombres qui ne sont pas des dimensions. */
const NOT_A_DIMENSION = /\bgrain\s*\d+|(?<![\w./])\d+(?:\.\d+)?\s*(?:ml|cl|l|kg|g|v|w|ah)\b/g;

/** Minuscules, sans accents, virgule décimale en point, « 12 × 160 » en « 12 160 ». */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[¼½¾]/g, (c) => VULGAR_FRACTIONS[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1 ');
}

export const tokenize = (text: string): string[] =>
  normalize(text).replace(FRACTION, ' ').split(/[^a-z0-9.]+/).filter(Boolean);

function parseNormalized(normalized: string): ParsedText {
  const numbers: Quantity[] = [];
  const fractions: string[] = [];
  const rest = normalized
    .replace(FRACTION, (_, top: string, bottom: string) => {
      fractions.push(`${top}/${bottom}`);
      return ' ';
    })
    .replace(THREAD, (_, value: string) => {
      numbers.push({ value: Number(value), unit: 'M' });
      return ' ';
    })
    .replace(NUMBER, (_, value: string, unit?: Unit) => {
      numbers.push({ value: Number(value), unit: unit ?? null });
      return ' ';
    });
  return { numbers, fractions, words: rest.split(/[^a-z0-9]+/).filter((word) => word && !STOP_WORDS.has(word)) };
}

export const parseText = (text: string): ParsedText => parseNormalized(normalize(text));

/** Vrai si les deux mots sont égaux à une faute de frappe près (ajout, oubli, remplacement ou inversion). */
export function isNear(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

/** Le nom de l’objet vient en premier : on suit l’ordre des mots saisis. */
function guessCategory(words: string[]): Category {
  for (const word of words) {
    const found = CATEGORIES.find((category) =>
      category.words.some((known) => known === word || (word.length > 3 && known.length > 3 && isNear(word, known))),
    );
    if (found) return found;
  }
  return CATEGORIES[CATEGORIES.length - 1];
}

/** Déduit catégorie, dimensions et fractions d’un nom saisi à la main. */
export function guess(name: string): Guess {
  const { numbers, fractions, words } = parseNormalized(normalize(name).replace(NOT_A_DIMENSION, ' '));
  const category = guessCategory(words);
  // « 12 x 160 mm » : l’unité écrite en dernier vaut pour les nombres qui n’en ont pas.
  const written = numbers.findLast(({ unit }) => unit !== null && unit !== 'M')?.unit;
  const unit = written ?? (category.key === 'extension' ? 'cm' : 'mm');
  return {
    category: category.key,
    categoryLabel: category.singular,
    isTool: category.isToolByDefault,
    dimensions: numbers.map((number) => ({ value: number.value, unit: number.unit ?? unit })),
    fractions,
  };
}

export const formatDimension = ({ value, unit }: Dimension): string => {
  const number = String(value).replace('.', ',');
  return unit === 'M' ? `M${number}` : `${number} ${unit}`;
};
