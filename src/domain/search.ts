import { categoryOf } from './categories';
import { borrowerOf } from './loan';
import { formatDimension, isNear, parseText, tokenize, type ParsedText, type Quantity } from './parse';
import { boxOf, isSamePlace, itemCode, itemsInBox, shelfCode, shelfContents, shelfOf } from './places';
import type { Box, Dimension, Furniture, Item, ItemKind, ShelfPlace, Snapshot } from './types';

export { formatDimension, guess, type Guess } from './parse';

export type ItemHit = { type: 'item'; item: Item; code: string; box: Box | null };
export type BoxHit = { type: 'box'; box: Box; code: string; itemCount: number };
export type ShelfHit = { type: 'shelf'; furniture: Furniture; place: ShelfPlace; code: string };
export type SearchHit = ItemHit | BoxHit | ShelfHit;
export type SearchGroup = { title: string; hits: SearchHit[] };
export type SearchResult = { groups: SearchGroup[]; itemCount: number; boxCount: number };

/** Un mot saisi vaut aussi ces mots-là, sans ramener toute la catégorie. */
const SYNONYMS = Object.entries({
  meche: ['foret'],
  foret: ['meche'],
  visserie: ['vis'],
  mastic: ['silicone'],
  poncage: ['abrasif'],
  electrique: ['electricite'],
  wago: ['domino'],
});

/** Ces mots désignent un type d’objet, quel que soit le nom des objets. */
const KIND_WORDS = new Map<string, ItemKind>([
  ['outil', 'tool'],
  ['outils', 'tool'],
  ['fourniture', 'supply'],
  ['fournitures', 'supply'],
  ['consommable', 'consumable'],
  ['consommables', 'consumable'],
]);

const MILLIMETERS = { mm: 1, cm: 10, m: 1000 };

function isSameSize(dimension: Dimension, wanted: Quantity): boolean {
  if (wanted.unit === null) return dimension.value === wanted.value;
  if (wanted.unit === 'M' || dimension.unit === 'M') return dimension.unit === wanted.unit && dimension.value === wanted.value;
  return Math.abs(dimension.value * MILLIMETERS[dimension.unit] - wanted.value * MILLIMETERS[wanted.unit]) < 0.001;
}

function hasWord(word: string, tokens: string[]): boolean {
  if (tokens.some((token) => token.startsWith(word) || (word.length > 3 && isNear(word, token)))) return true;
  return SYNONYMS.some(
    ([key, synonyms]) =>
      ((word.length > 2 && key.startsWith(word)) || (word.length > 3 && isNear(word, key))) &&
      synonyms.some((synonym) => tokens.includes(synonym) || tokens.includes(`${synonym}s`)),
  );
}

// Les objets sont recréés après chaque écriture : on retient l’analyse par texte, pas par objet.
const MAX_CACHED_TOKENS = 20_000;
const tokenCache = new Map<string, string[]>();

function tokensOf(item: Item): string[] {
  const text = `${item.name} ${categoryOf(item.category).singular}`;
  let tokens = tokenCache.get(text);
  if (!tokens) {
    if (tokenCache.size >= MAX_CACHED_TOKENS) tokenCache.clear();
    tokens = tokenize(text);
    tokenCache.set(text, tokens);
  }
  return tokens;
}

function matchesItem(item: Item, query: ParsedText): boolean {
  if (!query.fractions.every((fraction) => item.fractions.includes(fraction))) return false;
  const tokens = tokensOf(item);
  return (
    query.numbers.every(
      (number) =>
        item.dimensions.some((dimension) => isSameSize(dimension, number)) ||
        (number.unit === null && tokens.includes(String(number.value))),
    ) && query.words.every((word) => {
      const kind = KIND_WORDS.get(word);
      return kind ? item.kind === kind || hasWord(word, tokenize(item.name)) : hasWord(word, tokens);
    })
  );
}

/** Un nom de personne ne contient pas de dimension : « 12 » ne cherche que des objets. */
function matchesBorrower(item: Item, { numbers, fractions, words }: ParsedText): boolean {
  const borrower = borrowerOf(item);
  if (!borrower || numbers.length || fractions.length) return false;
  const tokens = tokenize(borrower);
  return words.every((word) => hasWord(word, tokens));
}

function matchesBox(box: Box, query: ParsedText): boolean {
  const own = parseText(box.name);
  const tokens = tokenize(`boite ${box.name}`);
  return (
    query.numbers.every(
      ({ value, unit }) =>
        (unit === null && value === box.number) ||
        own.numbers.some((number) => number.value === value && (!unit || !number.unit || unit === number.unit)),
    ) &&
    query.fractions.every((fraction) => own.fractions.includes(fraction)) &&
    query.words.every((word) => hasWord(word, tokens))
  );
}

/** Seuls les meubles existants ont un code : « M12 » reste un filetage. Deux meubles peuvent porter la même lettre après une fusion. */
function findShelves(snapshot: Snapshot, query: string): ShelfHit[] {
  const match = /^([A-Z])(\d{1,2})$/.exec(query.trim().toUpperCase());
  if (!match) return [];
  const slot = Number(match[2]);
  return snapshot.furniture
    .filter(({ letter, slots }) => letter === match[1] && slot >= 1 && slot <= slots)
    .map((furniture) => {
      const place = { furnitureId: furniture.id, slot };
      return { type: 'shelf', furniture, place, code: shelfCode(snapshot, place) };
    });
}

export function search(snapshot: Snapshot, query: string): SearchResult {
  const toItemHit = (item: Item): ItemHit => ({ type: 'item', item, code: itemCode(snapshot, item), box: boxOf(snapshot, item) });
  const toBoxHit = (box: Box): BoxHit => ({
    type: 'box',
    box,
    code: shelfCode(snapshot, box.place),
    itemCount: itemsInBox(snapshot, box.id).length,
  });

  const shelves = findShelves(snapshot, query);
  if (shelves.length) {
    const items = snapshot.items.filter((item) => {
      const place = shelfOf(snapshot, item);
      return place !== null && shelves.some((shelf) => isSamePlace(place, shelf.place));
    });
    const boxes = shelves.flatMap(({ place }) => shelfContents(snapshot, place).boxes);
    const groups: SearchGroup[] = [{ title: `Emplacement ${shelves[0].code}`, hits: shelves }];
    if (items.length) groups.push({ title: 'Rangé ici', hits: items.map(toItemHit) });
    if (boxes.length) groups.push({ title: 'Boîtes', hits: boxes.map(toBoxHit) });
    return { groups, itemCount: items.length, boxCount: boxes.length };
  }

  const parsed = parseText(query);
  if (!parsed.numbers.length && !parsed.fractions.length && !parsed.words.length) return { groups: [], itemCount: 0, boxCount: 0 };

  const items = snapshot.items.filter((item) => matchesItem(item, parsed));
  const byTitle = new Map<string, SearchHit[]>();
  for (const item of items) {
    const [first] = parsed.numbers;
    const dimension = first && item.dimensions.find((candidate) => isSameSize(candidate, first));
    const title = categoryOf(item.category).plural + (dimension ? `, ${formatDimension(dimension)}` : '');
    const hits = byTitle.get(title);
    if (hits) hits.push(toItemHit(item));
    else byTitle.set(title, [toItemHit(item)]);
  }
  const groups: SearchGroup[] = [...byTitle].map(([title, hits]) => ({ title, hits }));

  const boxes = snapshot.boxes.filter((box) => matchesBox(box, parsed));
  if (boxes.length) groups.push({ title: 'Boîtes', hits: boxes.map(toBoxHit) });
  // En dernier, pour ne rien changer au reste des résultats.
  const found = new Set(items);
  const lent = snapshot.items.filter((item) => !found.has(item) && matchesBorrower(item, parsed));
  if (lent.length) groups.push({ title: 'Prêtés', hits: lent.map(toItemHit) });
  return { groups, itemCount: items.length + lent.length, boxCount: boxes.length };
}
