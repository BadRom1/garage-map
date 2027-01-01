import { describe, expect, it } from 'vitest';
import { GARAGE } from '../domain/fixtures';
import { shoppingList } from '../domain/places';
import { needStatus } from '../domain/project';
import type { Item, Need } from '../domain/types';
import { backupText, countsText, dateText, duplicatesText, itemStatus, needAction, needText, newDuplicates, outText, photosText, progressText, readyText, shoppingText } from './labels';

describe('bilan de la synchro', () => {
  const none = { furniture: 0, box: 0, item: 0, project: 0, step: 0, need: 0 };
  it.each([
    [{ ...none, furniture: 0, box: 0, item: 0 }, 'rien'],
    [{ ...none, furniture: 1, box: 0, item: 0 }, '1 meuble'],
    [{ ...none, furniture: 0, box: 1, item: 12 }, '1 boîte et 12 objets'],
    [{ ...none, furniture: 2, box: 3, item: 1 }, '2 meubles, 3 boîtes et 1 objet'],
    [{ ...none, project: 1, step: 4, need: 2 }, '1 projet, 4 étapes et 2 besoins'],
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
    expect(shoppingText({ out: [], low: low.slice(0, 1), needs: [] })).toBe('Bientôt vide :\n- Mèche béton 12 × 160');
    expect(shoppingText({ out: out.slice(0, 1), low: [], needs: [] })).toBe('À racheter :\n- Mèche métal 6');
    expect(shoppingText({ out: [], low: [], needs: [] })).toBe('');
    const needs = [{ name: 'Huile de lin', quantity: '1 L' }, { name: 'Équerre', quantity: '' }] as Need[];
    expect(shoppingText({ out: [], low: [], needs })).toBe('Pour tes projets :\n- Huile de lin (1 L)\n- Équerre');
  });
});

describe('projets', () => {
  const need = (patch: Partial<Need>): Need => ({ id: 'n', projectId: 'p', name: 'Huile', itemId: null, quantity: '', state: 'missing', ...patch });
  const about = (name: string, item: Partial<Item> = {}, patch: Partial<Need> = {}) => {
    const items = GARAGE.items.map((found) => (found.name === name ? { ...found, ...item } : found));
    const snapshot = { ...GARAGE, items };
    const status = needStatus(snapshot, need({ itemId: items.find((found) => found.name === name)?.id ?? null, ...patch }));
    return [needText(snapshot, status), needAction(status)?.label ?? null];
  };
  const since = new Date(2026, 11, 12).getTime();

  it.each([
    ['écrit à la main', about(''), ['Pas dans le garage', 'À racheter']],
    ['à acheter', about('', {}, { state: 'toBuy', quantity: '1 L' }), ['Il en faut 1 L · Dans ta liste de courses', 'Racheté']],
    ['acheté', about('', {}, { state: 'here' }), ['Tu l’as', null]],
    ['bientôt vide, dans une boîte', about('Cheville Molly 6 × 52', { stock: 'low' }), ['Boîte 4 · Bientôt vide', 'À racheter']],
    ['épuisé', about('Colle à bois', { stock: 'out' }), ['À racheter', 'Racheté']],
    ['en stock', about('Colle à bois', {}, { quantity: '6' }), ['Il en faut 6 · Il y en a', null]],
    ['prêté', about('Marteau', { isOut: { to: 'Paul', since } }), ['Prêté à Paul depuis le 12/12/2026', 'Rangé']],
    ['sorti', about('Marteau', { isOut: { to: '', since } }), ['Sorti depuis le 12/12/2026', null]],
    ['rangé', about('Marteau'), ['À sa place', null]],
  ])('%s', (_, found, expected) => expect(found).toEqual(expected));

  it('avancement et préparation', () => {
    expect([{ done: 0, total: 0 }, { done: 0, total: 3 }, { done: 1, total: 1 }, { done: 4, total: 7 }].map(progressText)).toEqual(['Aucune étape', '0 étape sur 3', '1 étape sur 1', '4 étapes sur 7']);
    expect(readyText({ missing: 0, needs: 0, done: 0 })).toBeNull();
    expect(readyText({ missing: 1, needs: 3, done: 0 })).toBe('Il manque 1 chose');
    expect(readyText({ missing: 3, needs: 3, done: 2 })).toBe('Il manque 3 choses');
    expect(readyText({ missing: 0, needs: 3, done: 0 })).toBe('Tout est là, tu peux commencer');
    expect(readyText({ missing: 0, needs: 3, done: 2 })).toBe('Tout est là');
  });
});
