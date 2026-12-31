import { describe, expect, it } from 'vitest';
import { countsText, duplicatesText } from './labels';

describe('bilan de la synchro', () => {
  it.each([
    [{ furniture: 0, box: 0, item: 0 }, 'rien'],
    [{ furniture: 1, box: 0, item: 0 }, '1 meuble'],
    [{ furniture: 0, box: 1, item: 12 }, '1 boîte et 12 objets'],
    [{ furniture: 2, box: 3, item: 1 }, '2 meubles, 3 boîtes et 1 objet'],
  ])('%o : %s', (counts, text) => expect(countsText(counts)).toBe(text));
});

describe('doublons', () => {
  const furniture = [{ letter: 'A' }, { letter: 'A' }] as never;
  const boxes = [{ number: 3 }, { number: 3 }] as never;
  it.each([
    [{ furniture: [], boxes: [] }, null],
    [{ furniture: [furniture], boxes: [] }, 'Des meubles ont la même lettre : A.'],
    [{ furniture: [], boxes: [boxes] }, 'Des boîtes ont le même numéro : 3.'],
    [{ furniture: [furniture], boxes: [boxes] }, 'Des meubles ont la même lettre : A. Des boîtes ont le même numéro : 3.'],
  ])('cas %#', (duplicates, text) => expect(duplicatesText(duplicates)).toBe(text));
});
