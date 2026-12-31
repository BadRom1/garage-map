import { describe, expect, it } from 'vitest';

import { cleanName } from './names';

describe('cleanName', () => {
  it.each([
    ['  clé de 12 ', 'Clé de 12'],
    ['écrou', 'Écrou'],
    ['deux\r\nlignes', 'Deux lignes'],
    ['a\u0000b', 'A b'],
    ['\u0000 vis\u0000', 'Vis'],
    ['\u0000', ''],
    [' \n\t', ''],
  ])('%j → %j', (name, expected) => {
    expect(cleanName(name)).toBe(expected);
    expect(cleanName(expected), 'deux fois de suite').toBe(expected);
  });
});
