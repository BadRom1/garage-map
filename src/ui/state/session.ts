import type { Place } from '../../domain/types';
import { createStore } from './store';

type Session = {
  query: string;
  draft: string;
  /** null : on suit ce que l'appli a compris du nom. */
  draftIsTool: boolean | null;
  addPlace: Place | null;
  addedIds: readonly string[];
  recentIds: readonly string[];
};

const empty: Session = { query: '', draft: '', draftIsTool: null, addPlace: null, addedIds: [], recentIds: [] };

/** Oublié à la fermeture de l'appli. */
export const session = createStore<Session>(empty);

export const resetSession = () => session.set(empty);

export function rememberItem(id: string) {
  const { recentIds } = session.get();
  if (recentIds[0] !== id) session.set({ recentIds: [id, ...recentIds.filter((x) => x !== id)].slice(0, 5) });
}
