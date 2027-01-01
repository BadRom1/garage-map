import { describe, expect, it } from 'vitest';

import { GARAGE } from './fixtures';
import { borrowerOf, lendableTools, outTools, readLoan } from './loan';
import type { Item } from './types';

const [hammer, saw, drill, level] = ['Marteau', 'Scie sauteuse', 'Perceuse à percussion', 'Niveau de 60 cm'].map((name) => GARAGE.items.find((item) => item.name === name)!);

describe('prêts', () => {
  it('liste les outils sortis du plus ancien au plus récent, ceux sans date d’abord', () => {
    const items: Item[] = [
      { ...hammer, isOut: { to: 'Camille', since: 3_000 } },
      { ...saw, isOut: { to: '', since: 2_000 } },
      level,
      { ...drill, isOut: true },
    ];
    expect(outTools({ ...GARAGE, items }).map(({ name }) => name)).toEqual(['Perceuse à percussion', 'Scie sauteuse', 'Marteau']);
    expect(outTools(GARAGE)).toEqual([]);
  });

  it('propose de prêter les outils qui ne le sont pas déjà, par ordre alphabétique', () => {
    const items: Item[] = [
      { ...saw, isOut: { to: '', since: 2_000 } },
      { ...hammer, isOut: { to: 'Camille', since: 3_000 } },
      { ...drill, name: 'Établi pliant' },
      { ...level, name: 'étau 10' },
      { ...level, name: 'étau 9' },
      { ...drill, name: 'Vis', kind: 'supply' },
    ];
    expect(lendableTools({ ...GARAGE, items }).map(({ name }) => name)).toEqual(['Établi pliant', 'étau 9', 'étau 10', 'Scie sauteuse']);
  });

  it('donne l’emprunteur, ou rien', () => {
    expect([{ to: 'Camille', since: 1 }, { to: '', since: 1 }, true, false].map((isOut) => borrowerOf({ isOut }))).toEqual(['Camille', '', '', '']);
  });

  it('lit un prêt venu d’ailleurs sans le croire sur parole', () => {
    expect(readLoan({ since: 5, to: ' Camille\n', x: 1 })).toEqual({ to: 'Camille', since: 5 });
    for (const bad of [null, true, 'Camille', [], {}, { to: 'Camille' }, { since: 5 }, { to: 1, since: 5 }, { to: '', since: '5' }, { to: '', since: -1 }, { to: '', since: 1.5 }, { to: '', since: 9e15 }]) {
      expect(readLoan(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});
