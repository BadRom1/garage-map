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

describe('zéros, fractions et tailles doubles', () => {
  it('un 0 n’est jamais une dimension', () => {
    for (const name of ['Tournevis PH0', 'Laine d’acier 000', 'Cale 0 mm', 'Truc 0,0', 'Vis M0', 'Câble 1/0', 'Truc 0/2']) {
      expect(guess(name).dimensions.every(({ value }) => value > 0), name).toBe(true);
      expect(guess(name).fractions, name).toEqual([]);
    }
    expect(guess('Câble 1/0').dimensions).toEqual([{ value: 1, unit: 'mm' }]);
    expect(guess('Joint 0,5').dimensions).toEqual([{ value: 0.5, unit: 'mm' }]);
  });
  it('un nombre trop grand pour être lu n’est pas une dimension', () => {
    expect(guess(`Truc ${'9'.repeat(400)}`).dimensions).toEqual([]);
  });
  it.each(['1/2', '3/4', '3/8', '5/16', '7/32', '63/64'])('%s est une fraction', (text) => {
    expect(parseText(text)).toEqual({ numbers: [], fractions: [text], words: [] });
  });
  it.each([
    ['12/13', [12, 13]],
    ['10/11', [10, 11]],
    ['13 / 12', [13, 12]],
    ['17/16', [17, 16]],
    ['3/10', [3, 10]],
    ['5,5/7', [5.5, 7]],
    ['3,5/8', [3.5, 8]],
  ])('%s est une taille double', (text, values) => {
    expect(parseText(text)).toEqual({ numbers: values.map((value) => ({ value, unit: null })), fractions: [], words: [] });
  });
  it('« 12/24 V » reste une tension', () => expect(guess('Chargeur 12/24 V').dimensions).toEqual([]));
});

describe('guess', () => {
  it.each([
    ['Mèche béton 12 × 160', 'Mèche', 'consumable', ['12 mm', '160 mm']],
    ['foret 6', 'Mèche', 'consumable', ['6 mm']],
    ['méche bois 8', 'Mèche', 'consumable', ['8 mm']],
    ['Boulon M12 × 80', 'Boulon', 'supply', ['M12', '80 mm']],
    ['Clé plate 12/13', 'Clé', 'tool', ['12 mm', '13 mm']],
    ['Rallonge de 12', 'Rallonge de cliquet', 'tool', ['12 cm']],
    ['Tasseau 3 x 200 cm', 'Autre', null, ['3 cm', '200 cm']],
    ['Vis placo 3,5 × 35', 'Vis', 'supply', ['3,5 mm', '35 mm']],
    ['Papier abrasif grain 120', 'Abrasif', 'consumable', []],
    ['Silicone 300 ml', 'Colle', 'consumable', []],
    ['Perceuse 10,8 V', 'Outil', 'tool', []],
    ['Truc inconnu', 'Autre', null, []],
    ['', 'Autre', null, []],
  ])('%s', (name, label, kind, dimensions) => {
    const result = guess(name);
    expect([result.categoryLabel, result.kind, result.dimensions.map(formatDimension)]).toEqual([label, kind, dimensions]);
  });
  it('garde les fractions', () => {
    expect(guess('Douille de 12, carré ½')).toMatchObject({ category: 'socket', fractions: ['1/2'], dimensions: [{ value: 12, unit: 'mm' }] });
  });
});

describe('type proposé', () => {
  const noAccents = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const plural = (text: string) => text.replace(/\S+/, (word) => (/[sx]$/.test(word) ? word : word + (/eau$/.test(word) ? 'x' : 's')));
  const cases: Record<string, string[]> = {
    tool: [
      'Tournevis PH0', 'Pince coupante', 'Tenaille', 'Marteau', 'Maillet', 'Massette', 'Scie à métaux', 'Clé à molette', 'Clé à pipe de 12', 'Douille de 13',
      'Ponceuse', 'Cutter', 'Meuleuse 125', 'Rabot', 'Lime', 'Serre-joint', 'Serre joint', 'Agrafeuse', 'Perceuse', 'Visseuse', 'Défonceuse', 'Niveau', 'Mètre',
      'Ciseau à bois', 'Burin', 'Truelle', 'Spatule', 'Étau', 'Multimètre', 'Décapeur thermique', 'Riveteuse', 'Pistolet à silicone', 'Pinceau', 'Fer à souder',
      'Pied à coulisse', 'Coupe-boulon', 'Coupe-tube', 'Compresseur', 'Escabeau',
    ],
    supply: ['Vis à bois 4 × 40', 'Cheville 8', 'Boulon M8', 'Écrou M8', 'Rondelle', 'Câble 2,5', 'Gaine ICTA', 'Domino', 'Raccord laiton', 'Charnière', 'Clou', 'Équerre', 'Coude PVC', 'Joint torique', 'Vis pour serre-joint', 'Fil de terre'],
    consumable: ['Colle à bois', 'Mastic', 'Silicone', 'Papier abrasif', 'Disque à tronçonner', 'Mèche', 'Foret', 'Lame de scie', 'Lame de cutter', 'Peinture blanche', 'Lubrifiant', 'Graisse', 'Huile', 'Dégrippant', 'Laine d’acier 000'],
  };
  for (const [kind, names] of Object.entries(cases)) {
    it(`${kind} : singulier, pluriel, sans accents, minuscules`, () => {
      for (const name of names) {
        for (const form of [name, plural(name), noAccents(name), noAccents(plural(name)).toLowerCase()]) expect([form, guess(form).kind]).toEqual([form, kind]);
      }
    });
  }
  it.each(['Verre', 'Tuile', 'Truc'])('« %s » n’est pas deviné', (name) => expect(guess(name).kind).toBeNull());
});
