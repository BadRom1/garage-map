import type { Place } from '../../domain/types';
import { EMPTY_DRAFT, type Draft } from './draft';
import { createStore } from './store';

type Session = {
  query: string;
  draft: Draft;
  addPlace: Place | null;
  addedIds: readonly string[];
};

const empty: Session = { query: '', draft: EMPTY_DRAFT, addPlace: null, addedIds: [] };

/** Oublié à la fermeture de l'appli. */
export const session = createStore<Session>(empty);

export const resetSession = () => session.set(empty);
