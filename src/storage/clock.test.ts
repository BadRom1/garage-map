import { describe, expect, it } from 'vitest';

import { isClock, nextClock } from './clock';

describe('horloge', () => {
  it('reste triable comme du texte quand le compteur déborde', () => {
    const last = '000000000009000.999999';
    const next = nextClock(last, 10);
    expect(next).toBe('000000000009001.000000');
    expect(next > last).toBe(true);
  });

  it('reconnaît ses propres valeurs, et rien d’autre', () => {
    expect([nextClock(null, 0), nextClock(null, Date.now())].every(isClock)).toBe(true);
    expect(['', '5', '000000000009000', '000000000009000.0000000', '999999999999999.000000', 12, null].some(isClock)).toBe(false);
  });
});
