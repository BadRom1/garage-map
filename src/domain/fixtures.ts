import { completeItem } from './item';
import { guess } from './parse';
import type { Box, Furniture, Item, Place, ShelfPlace, Snapshot, Stock } from './types';

/** Le garage de la maquette, réservé aux tests. */
const FURNITURE: readonly (readonly [letter: string, name: string, zone: string, slots: number])[] = [
  ['A', 'Armoire métallique', 'Mur de gauche', 6],
  ['B', 'Étagère haute', 'Mur de gauche', 6],
  ['C', 'Étagère haute', 'Mur de gauche', 6],
  ['D', 'Étagère basse', 'Mur de gauche', 6],
  ['E', 'Bibliothèque', 'Mur du fond', 6],
  ['F', 'Établi', 'Mur du fond', 6],
  ['G', 'Bloc à tiroirs', 'Mur du fond', 7],
  ['H', 'Étagère murale', 'Mur du fond', 6],
  ['I', 'Étagère haute', 'Mur de droite', 6],
  ['J', 'Étagère haute', 'Mur de droite', 6],
  ['K', 'Armoire basse', 'Mur de droite', 6],
  ['L', 'Rack en bois', 'Mur de droite', 12],
];

const ITEMS: readonly (readonly [name: string, at: string | number, stock?: Stock])[] = [
  ['Clé plate de 12', 'G2'], ['Clé à pipe de 12', 'G2'], ['Clé plate de 10', 'G2'], ['Clé plate de 13', 'G2'],
  ['Douille de 12, carré 1/2', 'G3'], ['Douille de 17, carré 1/2', 'G3'],
  ['Rallonge de 12 cm', 'G3'], ['Rallonge de 25 cm', 'G3'],
  ['Mèche béton 12 × 160', 'B5', 'low'], ['Mèche bois 12', 'B5'], ['Mèche béton 8 × 160', 'B5'], ['Mèche métal 6', 'B4', 'out'],
  ['Cheville nylon 12 × 60', 4], ['Cheville nylon 8 × 40', 4, 'out'], ['Cheville Molly 6 × 52', 4],
  ['Boulon M12 × 80', 'B2'], ['Écrou M8', 'B2'],
  ['Vis à bois 4 × 40', 'B3', 'low'], ['Vis à bois 5 × 80', 'B3'], ['Vis placo 3,5 × 35', 'B3'],
  ['Colle à bois', 'A2'], ['Silicone sanitaire blanc', 'A2', 'out'], ['Colle époxy', 'A2'],
  ['Papier abrasif grain 120', 'A4', 'low'], ['Disque à tronçonner 125', 'A4'],
  ['Dominos', 7], ['Gaine ICTA de 20', 7],
  ['Perceuse à percussion', 'F1'], ['Visseuse', 'F1'], ['Scie sauteuse', 'F3'], ['Niveau de 60 cm', 'F4'], ['Marteau', 'F4'],
];

const shelf = (code: string): ShelfPlace => ({ furnitureId: `f-${code[0]}`, slot: Number(code.slice(1)) });

export function makeItem(id: string, name: string, place: Place, stock: Stock = 'ok'): Item {
  return completeItem({ id, name, kind: guess(name).kind ?? 'consumable', stock, isOut: false, place });
}

const furniture: Furniture[] = FURNITURE.map(([letter, name, zone, slots], index) => ({
  id: `f-${letter}`, letter, name, zone, slots, kind: letter === 'G' ? 'drawers' : 'shelves', position: index + 1, photo: null,
}));

const boxes: Box[] = [
  { id: 'b-4', number: 4, name: 'Chevilles', place: shelf('B1') },
  { id: 'b-7', number: 7, name: 'Petit électrique', place: shelf('E2') },
];

export const GARAGE: Snapshot = {
  furniture,
  boxes,
  items: ITEMS.map(([name, at, stock], index) =>
    makeItem(`i-${index + 1}`, name, typeof at === 'number' ? { boxId: `b-${at}` } : shelf(at), stock),
  ),
  projects: [],
  steps: [],
  needs: [],
};
