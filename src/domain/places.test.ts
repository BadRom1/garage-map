import { describe, expect, it } from 'vitest';

import { GARAGE } from './fixtures';
import { boxOf, isValidLetter, itemCode, itemsInBox, nextLetter, shelfCode, shelfContents, shoppingList } from './places';

const item = (name: string) => GARAGE.items.find((candidate) => candidate.name === name)!;

describe('places', () => {
  it('code une étagère et un objet, même dans une boîte', () => {
    expect(shelfCode(GARAGE, { furnitureId: 'f-B', slot: 5 })).toBe('B5');
    expect(itemCode(GARAGE, item('Marteau'))).toBe('F4');
    expect(itemCode(GARAGE, item('Dominos'))).toBe('E2');
    expect(boxOf(GARAGE, item('Dominos'))?.number).toBe(7);
    expect(boxOf(GARAGE, item('Marteau'))).toBeNull();
  });

  it('sépare les boîtes et les objets posés', () => {
    const { boxes, loose } = shelfContents(GARAGE, { furnitureId: 'f-B', slot: 1 });
    expect([boxes.length, loose.length]).toEqual([1, 0]);
    expect(shelfContents(GARAGE, { furnitureId: 'f-B', slot: 5 }).loose).toHaveLength(3);
    expect(itemsInBox(GARAGE, 'b-4')).toHaveLength(3);
  });

  it('liste fournitures et consommables à racheter, jamais les outils', () => {
    const tool = { ...item('Marteau'), stock: 'out' as const };
    const { out, low } = shoppingList({ ...GARAGE, items: [...GARAGE.items, tool] });
    expect([out.length, low.length]).toEqual([3, 3]);
    expect(out.map(({ kind }) => kind)).toEqual(['consumable', 'supply', 'consumable']);
  });

  it('propose la première lettre libre en sautant M', () => {
    expect(nextLetter(GARAGE)).toBe('N');
    expect(nextLetter({ ...GARAGE, furniture: GARAGE.furniture.filter(({ letter }) => letter !== 'C') })).toBe('C');
    const all = [...'ABCDEFGHIJKLNOPQRSTUVWXYZ'].map((letter) => ({ ...GARAGE.furniture[0], letter }));
    expect(nextLetter({ ...GARAGE, furniture: all })).toBe('');
  });

  it('valide les lettres', () => {
    expect(['A', 'Z', 'M', 'a', 'AB', '', '1', 'É'].map(isValidLetter)).toEqual([true, true, false, false, false, false, false, false]);
  });
});
