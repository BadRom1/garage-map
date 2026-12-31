import { expect, it } from 'vitest';

import { createGate } from './gate';

it('ne laisse passer qu’un appui à la fois', () => {
  let now = 1_000;
  const gate = createGate(400, () => now);
  expect(gate(true)).toBe(true);
  now += 399;
  expect(gate(true)).toBe(false);
  now += 1;
  expect(gate(true)).toBe(true);
});

it('refuse un appui sur un écran déjà quitté, sans bloquer le suivant', () => {
  const gate = createGate(400, () => 5_000);
  expect(gate(false)).toBe(false);
  expect(gate(true)).toBe(true);
});
