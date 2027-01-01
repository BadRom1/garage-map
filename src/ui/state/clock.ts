import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const MINUTE_MS = 60_000;

export const clock = {
  /** À la minute : React veut la même valeur d’une lecture à l’autre. */
  now: () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS,
  /** Un écran resté ouvert depuis hier doit relire l’heure au retour dans l’appli. */
  subscribe(listener: () => void): () => void {
    const subscription = AppState.addEventListener('change', listener);
    return () => subscription.remove();
  },
};

/** L’heure pour l’affichage, relue à chaque rendu et au retour dans l’appli. */
export const useNow = (): number => useSyncExternalStore(clock.subscribe, clock.now);
