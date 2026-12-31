import { describe, expect, it } from 'vitest';

import { clearDraft, draftKind, editDraft, EMPTY_DRAFT, nextStep, restoreDraft } from './draft';

const place = { furnitureId: 'f-A', slot: 1 };

describe('type de l’ajout en cours', () => {
  it('suit le nom tant que rien n’est choisi à la main', () => {
    expect(draftKind(editDraft(EMPTY_DRAFT, 'vis'))).toBe('supply');
    expect(draftKind(editDraft(EMPTY_DRAFT, 'marteau'))).toBe('tool');
  });
  it('n’en présélectionne aucun si le nom n’est pas reconnu', () => expect(draftKind(editDraft(EMPTY_DRAFT, 'truc'))).toBeNull());
  it('garde le choix fait à la main pendant la saisie', () => {
    expect(draftKind(editDraft({ text: 'truc', kind: 'tool' }, 'truc à vis'))).toBe('tool');
  });
  it('oublie ce choix quand le nom est effacé', () => expect(editDraft({ text: 't', kind: 'tool' }, ' ')).toEqual({ text: ' ', kind: null }));
});

describe('nextStep', () => {
  it.each([
    ['rien à ranger', { text: '  ', kind: null }, place, 'nothing'],
    ['nom invisible', { text: '\u0000', kind: null }, place, 'nothing'],
    ['emplacement manquant', { text: 'truc', kind: null }, null, 'place'],
    ['type manquant', { text: 'truc', kind: null }, place, 'kind'],
    ['type choisi', { text: 'truc', kind: 'supply' as const }, place, 'save'],
    ['type reconnu', { text: 'vis', kind: null }, place, 'save'],
  ])('%s', (_, draft, at, expected) => expect(nextStep(draft, at)).toBe(expected));
});

describe('après l’ajout', () => {
  const added = { text: 'truc', kind: 'tool' as const };
  it('repart de zéro, choix du type compris', () => expect(clearDraft(added, added)).toEqual(EMPTY_DRAFT));
  it('garde ce qui a été tapé pendant l’écriture, sans le choix de l’objet précédent', () => {
    expect(clearDraft({ text: 'truc 2', kind: 'tool' }, added)).toEqual({ text: 'truc 2', kind: null });
  });
  it('annuler rend la saisie, sauf si une autre est commencée', () => {
    expect(restoreDraft(EMPTY_DRAFT, added)).toEqual(added);
    expect(restoreDraft({ text: 'vis', kind: null }, added)).toEqual({ text: 'vis', kind: null });
  });
});
