import { isShoppingNeed } from './project';
import type { Box, Furniture, Item, Need, Place, ShelfPlace, Snapshot } from './types';

/** Un code d’étagère a un ou deux chiffres (« B5 », « B12 ») : ne pas dépasser 99. */
export const MAX_SLOTS = 40;

/** Le plus grand numéro de boîte qu’on peut choisir : une faute de frappe décalerait tous les suivants. */
export const MAX_BOX_NUMBER = 9999;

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

function sharing<T>(entities: readonly T[], label: (entity: T) => unknown): T[][] {
  const groups = new Map<unknown, T[]>();
  for (const entity of entities) groups.set(label(entity), [...(groups.get(label(entity)) ?? []), entity]);
  return [...groups.values()].filter((group) => group.length > 1);
}

/** Meubles de même lettre et boîtes de même numéro, créés chacun sur un téléphone. À départager par l’utilisateur : ils sont écrits sur des étiquettes. */
export const findDuplicates = (snapshot: Snapshot): { furniture: Furniture[][]; boxes: Box[][] } => ({
  furniture: sharing(snapshot.furniture, ({ letter }) => letter),
  boxes: sharing(snapshot.boxes, ({ number }) => number),
});

/** `needs` : ce qu’il faut acheter pour un projet et qui n’est pas dans l’inventaire. */
export function shoppingList(snapshot: Snapshot): { out: Item[]; low: Item[]; needs: Need[] } {
  const bought = snapshot.items.filter(({ kind }) => kind !== 'tool');
  return {
    out: bought.filter(({ stock }) => stock === 'out'),
    low: bought.filter(({ stock }) => stock === 'low'),
    needs: snapshot.needs.filter((need) => isShoppingNeed(snapshot, need)),
  };
}
