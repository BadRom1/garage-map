import { describe, expect, it } from 'vitest';

import { formatDimension, guess, isNear, normalize, parseText } from './parse';

describe('normalize', () => {
  it.each([
    ['Mèche Béton', 'meche beton'],
    ['3,5', '3.5'],
    ['12 × 160', '12 160'],
    ['12x60x3', '12 60 3'],
    ['Nœud', 'noeud'],
    ['carré ½', 'carre  1/2'],
  ])('%s → %s', (text, expected) => expect(normalize(text)).toBe(expected));
});

describe('parseText', () => {
  it('sépare nombres, fractions et mots', () => {
    expect(parseText('Douille de 12 mm, carré 1/2')).toEqual({
      numbers: [{ value: 12, unit: 'mm' }],
      fractions: ['1/2'],
      words: ['douille', 'carre'],
    });
  });
  it('lit un filetage', () => expect(parseText('m12').numbers).toEqual([{ value: 12, unit: 'M' }]));
  it('ne coupe pas un nombre collé à des lettres', () => expect(parseText('10,8v').numbers).toEqual([]));
  it('ne prend pas « 12 mèches » pour des mètres', () => {
    expect(parseText('12 mèches')).toEqual({ numbers: [{ value: 12, unit: null }], fractions: [], words: ['meches'] });
  });
});

describe('isNear', () => {
  it.each([['perseuse', 'perceuse'], ['foert', 'foret'], ['chevile', 'cheville'], ['douillle', 'douille']])('%s ≈ %s', (a, b) =>
    expect(isNear(a, b)).toBe(true));
  it('refuse deux fautes', () => expect(isNear('persuse', 'perceuze')).toBe(false));
});

describe('guess', () => {
  it.each([
    ['Mèche béton 12 × 160', 'Mèche', false, ['12 mm', '160 mm']],
    ['foret 6', 'Mèche', false, ['6 mm']],
    ['méche bois 8', 'Mèche', false, ['8 mm']],
    ['Boulon M12 × 80', 'Boulon', false, ['M12', '80 mm']],
    ['Rallonge de 12', 'Rallonge de cliquet', true, ['12 cm']],
    ['Tasseau 3 x 200 cm', 'Autre', false, ['3 cm', '200 cm']],
    ['Vis placo 3,5 × 35', 'Vis', false, ['3,5 mm', '35 mm']],
    ['Papier abrasif grain 120', 'Abrasif', false, []],
    ['Silicone 300 ml', 'Colle', false, []],
    ['Perceuse 10,8 V', 'Outil', true, []],
    ['Truc inconnu', 'Autre', false, []],
    ['', 'Autre', false, []],
  ])('%s', (name, label, isTool, dimensions) => {
    const result = guess(name);
    expect([result.categoryLabel, result.isTool, result.dimensions.map(formatDimension)]).toEqual([label, isTool, dimensions]);
  });
  it('garde les fractions', () => {
    expect(guess('Douille de 12, carré ½')).toMatchObject({ category: 'socket', fractions: ['1/2'], dimensions: [{ value: 12, unit: 'mm' }] });
  });
});
