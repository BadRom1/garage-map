import { describe, expect, it } from 'vitest';
import { GARAGE } from '../domain/fixtures';
import { shoppingList } from '../domain/places';
import { backupText, countsText, dateText, duplicatesText, itemStatus, newDuplicates, outText, photosText, shoppingText } from './labels';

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

  it('ne signale que ceux qui viennent d’apparaître', () => {
    const both = { furniture: [furniture], boxes: [boxes] };
    expect(newDuplicates({ furniture: [furniture], boxes: [] }, both)).toEqual({ furniture: [], boxes: [boxes] });
    expect(newDuplicates(both, both)).toEqual({ furniture: [], boxes: [] });
  });
});

it('annonce le poids des photos dans la sauvegarde', () => {
  expect(photosText(GARAGE)).toBe('');
  const photo = { id: '', size: 400_000, width: 1, height: 1, frames: {} };
  expect(photosText({ ...GARAGE, furniture: GARAGE.furniture.map((one) => ({ ...one, photo })) })).toContain('environ 7 Mo');
});

it('date de la dernière synchro', () => {
  const at = new Date(2026, 1, 3, 9, 5).getTime();
  expect(dateText(at, new Date(2026, 1, 3, 23, 59).getTime())).toBe('aujourd’hui à 09:05');
  expect(dateText(at, new Date(2026, 1, 4, 0, 1).getTime())).toBe('le 03/02/2026 à 09:05');
});

it('date de la dernière sauvegarde', () => {
  const at = new Date(2026, 1, 3, 9, 5).getTime();
  expect(backupText(null, at)).toBe('Dernière sauvegarde confirmée sur cet appareil : jamais.');
  expect(backupText(at, at)).toBe('Dernière sauvegarde confirmée sur cet appareil : aujourd’hui à 09:05.');
});

describe('outil sorti ou prêté', () => {
  const hammer = GARAGE.items.find(({ name }) => name === 'Marteau')!;
  const since = new Date(2026, 1, 3, 9, 5).getTime();
  it.each([
    [{ to: 'Camille', since }, 'Prêté à Camille depuis le 03/02/2026'],
    [{ to: '', since }, 'Sorti depuis le 03/02/2026'],
    [true, 'Sorti, date inconnue'],
  ] as const)('%o : %s', (isOut, text) => {
    expect(outText({ isOut })).toBe(text);
    expect(itemStatus({ ...hammer, isOut })).toBe(`Outil, ${text.charAt(0).toLowerCase()}${text.slice(1)}`);
  });

  it('à sa place', () => expect(itemStatus(hammer)).toBe('Outil, à sa place'));
});

describe('liste à racheter, à partager', () => {
  it('donne les épuisés, puis les bientôt vides', () =>
    expect(shoppingText(shoppingList(GARAGE))).toBe(
      [
        'À racheter :',
        '- Mèche métal 6',
        '- Cheville nylon 8 × 40',
        '- Silicone sanitaire blanc',
        '',
        'Bientôt vide :',
        '- Mèche béton 12 × 160',
        '- Vis à bois 4 × 40',
        '- Papier abrasif grain 120',
      ].join('\n'),
    ));

  it('ne nomme que les parties qui servent, et rien si tout y est', () => {
    const { out, low } = shoppingList(GARAGE);
    expect(shoppingText({ out: [], low: low.slice(0, 1) })).toBe('Bientôt vide :\n- Mèche béton 12 × 160');
    expect(shoppingText({ out: out.slice(0, 1), low: [] })).toBe('À racheter :\n- Mèche métal 6');
    expect(shoppingText({ out: [], low: [] })).toBe('');
  });
});
