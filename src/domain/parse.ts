import { CATEGORIES, type Category } from './categories';
import type { Dimension, ItemKind, Unit } from './types';

/** `kind` vaut null quand le nom ne dit pas de quel type d’objet il s’agit. */
export type Guess = { category: string; categoryLabel: string; kind: ItemKind | null; dimensions: Dimension[]; fractions: string[] };

/** Nombre lu dans un texte ; `unit` vaut null quand rien n’est précisé. */
export type Quantity = { value: number; unit: Unit | null };
export type ParsedText = { numbers: Quantity[]; fractions: string[]; words: string[] };

const VULGAR_FRACTIONS: Record<string, string> = { '¼': ' 1/4', '½': ' 1/2', '¾': ' 3/4' };
const SLASHED = /(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g;
const DENOMINATORS = [2, 4, 8, 16, 32, 64];
const THREAD = /\bm(\d+(?:\.\d+)?)\b/g;
const NUMBER = /(\d+(?:\.\d+)?)\s*(mm|cm|m)?(?!\.?[a-z0-9])/g;
const STOP_WORDS = new Set(['a', 'de', 'du', 'des', 'le', 'la', 'les', 'en', 'et', 'pour', 'un', 'une', 'd', 'l']);

/** Grain d’abrasif, volume, poids, tension : des nombres qui ne sont pas des dimensions. */
const NOT_A_DIMENSION = /\bgrain\s*\d+|(?<![\w./])\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)*\s*(?:ml|cl|l|kg|g|v|w|ah)\b/g;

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

/** Sort les fractions de pouce (« 1/2 », « 3/8 ») ; « 12/13 » reste dans le texte, ce sont deux dimensions. */
function takeFractions(normalized: string): { rest: string; fractions: string[] } {
  const fractions: string[] = [];
  const rest = normalized.replace(SLASHED, (text, top: string, bottom: string) => {
    const [a, b] = [Number(top), Number(bottom)];
    if (!Number.isInteger(a) || a === 0 || a >= b || !DENOMINATORS.includes(b)) return text;
    fractions.push(`${a}/${b}`);
    return ' ';
  });
  return { rest, fractions };
}

export const tokenize = (text: string): string[] =>
  takeFractions(normalize(text)).rest.split(/[^a-z0-9.]+/).filter(Boolean);

/** « PH0 » ou « 000 » désignent un modèle, pas une taille : ils restent des mots. */
const isSize = (value: number) => value > 0 && Number.isFinite(value);

function parseNumbers(text: string): Omit<ParsedText, 'fractions'> {
  const numbers: Quantity[] = [];
  const rest = text
    .replace(THREAD, (match, value: string) => {
      if (!isSize(Number(value))) return match;
      numbers.push({ value: Number(value), unit: 'M' });
      return ' ';
    })
    .replace(NUMBER, (match, value: string, unit?: Unit) => {
      if (!isSize(Number(value))) return match;
      numbers.push({ value: Number(value), unit: unit ?? null });
      return ' ';
    });
  return { numbers, words: rest.split(/[^a-z0-9]+/).filter((word) => word && !STOP_WORDS.has(word)) };
}

export function parseText(text: string): ParsedText {
  const { rest, fractions } = takeFractions(normalize(text));
  return { ...parseNumbers(rest), fractions };
}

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

/** Noms en plusieurs mots dont le premier, seul, ne dit rien ou trompe ; remplacés par un mot connu. */
const COMPOUNDS: readonly [RegExp, string][] = [
  [/\b(?:serres?[\s-]*joints?|coupes?[\s-]*(?:boulon|tube|carreau|verre)[sx]?|pieds?\s+a\s+coulisse|fers?\s+a\s+souder)\b/g, ' outil '],
  [/\b(?:laines?|pailles?)\s+d\W?acier\b/g, ' abrasif '],
];

const isWord = (word: string, known: string) => word === known || word.replace(/[sx]$/, '') === known;
/** Les fautes de frappe touchent rarement la première lettre : « verre » n’est pas « serre ». */
const isTypo = (word: string, known: string) => word.length > 4 && known.length > 4 && word[0] === known[0] && isNear(word, known);

/** Le nom de l’objet vient en premier : on suit l’ordre des mots saisis. */
function guessCategory(words: string[]): Category {
  for (const word of words) {
    const found = [isWord, isTypo].map((matches) => CATEGORIES.find((category) => category.words.some((known) => matches(word, known)))).find(Boolean);
    if (found) return found;
  }
  return CATEGORIES[CATEGORIES.length - 1];
}

/** Déduit catégorie, dimensions et fractions d’un nom saisi à la main. */
export function guess(name: string): Guess {
  const { rest, fractions } = takeFractions(normalize(name));
  const text = COMPOUNDS.reduce((now, [compound, word]) => now.replace(compound, word), rest.replace(NOT_A_DIMENSION, ' '));
  const { numbers, words } = parseNumbers(text);
  const category = guessCategory(words);
  // « 12 x 160 mm » : l’unité écrite en dernier vaut pour les nombres qui n’en ont pas.
  const written = numbers.findLast(({ unit }) => unit !== null && unit !== 'M')?.unit;
  const unit = written ?? (category.key === 'extension' ? 'cm' : 'mm');
  return {
    category: category.key,
    categoryLabel: category.singular,
    kind: category.kind,
    dimensions: numbers.map((number) => ({ value: number.value, unit: number.unit ?? unit })),
    fractions,
  };
}

export const formatDimension = ({ value, unit }: Dimension): string => {
  const number = String(value).replace('.', ',');
  return unit === 'M' ? `M${number}` : `${number} ${unit}`;
};
