import { expect, it } from 'vitest';

import { toastSide } from './toastSide';

it('passe en haut dès que le bas porte le clavier ou un bouton collé', () => {
  expect(toastSide('/racheter', false)).toBe('bottom');
  expect(toastSide('/meuble/abc', false)).toBe('bottom');
  expect(toastSide('/meuble/abc', true)).toBe('top');
  for (const path of ['/ajouter', '/ajouter-ici', '/meuble/formulaire', '/meuble/tracer', '/projet/formulaire', '/projet/etape', '/projet/besoin']) expect(toastSide(path, false), path).toBe('top');
});
