import type { Box, Furniture, Item, Place, ShelfPlace, Snapshot } from './types';

/** Les codes d’étagère se lisent sur une ou deux positions : « B5 », « B12 ». */
export const MAX_SLOTS = 99;

const LETTERS = [...'ABCDEFGHIJKLNOPQRSTUVWXYZ'];

/** Une majuscule de A à Z, sauf M qui se confondrait avec un filetage. */
export const isValidLetter = (letter: string): boolean => LETTERS.includes(letter);

/** Première lettre libre, ou une chaîne vide si les 25 sont prises. */
export function nextLetter(snapshot: Snapshot): string {
  const taken = new Set(snapshot.furniture.map(({ letter }) => letter));
  return LETTERS.find((letter) => !taken.has(letter)) ?? '';
}

type Index = { furniture: Map<string, Furniture>; boxes: Map<string, Box> };
const indexes = new WeakMap<Snapshot, Index>();

function indexOf(snapshot: Snapshot): Index {
  let index = indexes.get(snapshot);
  if (!index) {
    index = {
      furniture: new Map(snapshot.furniture.map((furniture) => [furniture.id, furniture])),
      boxes: new Map(snapshot.boxes.map((box) => [box.id, box])),
    };
    indexes.set(snapshot, index);
  }
  return index;
}

export const findFurniture = (snapshot: Snapshot, id: string): Furniture | null => indexOf(snapshot).furniture.get(id) ?? null;
export const findBox = (snapshot: Snapshot, id: string): Box | null => indexOf(snapshot).boxes.get(id) ?? null;

export const isSamePlace = (a: Place, b: Place): boolean =>
  'boxId' in a ? 'boxId' in b && a.boxId === b.boxId : !('boxId' in b) && a.furnitureId === b.furnitureId && a.slot === b.slot;

export const shelfCode = (snapshot: Snapshot, place: ShelfPlace): string =>
  `${findFurniture(snapshot, place.furnitureId)?.letter ?? '?'}${place.slot}`;

/** La boîte qui contient l’objet, ou null s’il est posé sur l’étagère. */
export const boxOf = (snapshot: Snapshot, item: Item): Box | null =>
  'boxId' in item.place ? findBox(snapshot, item.place.boxId) : null;

/** L’étagère où se trouve l’objet, directement ou par sa boîte. */
export const shelfOf = (snapshot: Snapshot, item: Item): ShelfPlace | null =>
  'boxId' in item.place ? (findBox(snapshot, item.place.boxId)?.place ?? null) : item.place;

export function itemCode(snapshot: Snapshot, item: Item): string {
  const shelf = shelfOf(snapshot, item);
  return shelf ? shelfCode(snapshot, shelf) : '?';
}

export const shelfContents = (snapshot: Snapshot, place: ShelfPlace): { boxes: Box[]; loose: Item[] } => ({
  boxes: snapshot.boxes.filter((box) => isSamePlace(box.place, place)),
  loose: snapshot.items.filter((item) => isSamePlace(item.place, place)),
});

export const itemsInBox = (snapshot: Snapshot, boxId: string): Item[] =>
  snapshot.items.filter(({ place }) => 'boxId' in place && place.boxId === boxId);

export function shoppingList(snapshot: Snapshot): { out: Item[]; low: Item[] } {
  const consumables = snapshot.items.filter(({ isTool }) => !isTool);
  return {
    out: consumables.filter(({ stock }) => stock === 'out'),
    low: consumables.filter(({ stock }) => stock === 'low'),
  };
}
