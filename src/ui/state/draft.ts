import { cleanName } from '../../domain/names';
import { guess } from '../../domain/parse';
import type { ItemKind, Place } from '../../domain/types';

/** `kind` : le type choisi à la main ; null tant qu’on suit ce que l’appli a compris du nom. */
export type Draft = { text: string; kind: ItemKind | null };

export const EMPTY_DRAFT: Draft = { text: '', kind: null };

/** null : le nom ne dit rien, à l’utilisateur de choisir. */
export const draftKind = ({ text, kind }: Draft): ItemKind | null => kind ?? guess(text).kind;

/** Un nom effacé annonce un autre objet : le choix fait pour le précédent ne vaut plus. */
export const editDraft = ({ kind }: Draft, text: string): Draft => ({ text, kind: cleanName(text) ? kind : null });

/** Ce qui manque pour ranger l’objet, dans l’ordre où on le demande. */
export function nextStep(draft: Draft, place: Place | null): 'nothing' | 'place' | 'kind' | 'save' {
  if (!cleanName(draft.text)) return 'nothing';
  if (!place) return 'place';
  return draftKind(draft) ? 'save' : 'kind';
}

export const clearDraft = (now: Draft, added: Draft): Draft => (now.text === added.text ? EMPTY_DRAFT : { text: now.text, kind: null });

export const restoreDraft = (now: Draft, added: Draft): Draft => (cleanName(now.text) ? now : added);
