import { usePathname } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { findDuplicates } from '../../domain/places';
import { duplicatesText, newDuplicates } from '../labels';
import { notify, toasts } from '../state/actions';
import { useAutoSync, useInventory, useSyncStatus } from '../state/InventoryProvider';
import { useStore } from '../state/store';

/** Synchronise tant que l’appli est au premier plan. Ne dit rien, sauf si des étiquettes en double viennent d’apparaître. */
export function AutoSyncHost() {
  const autoSync = useAutoSync();
  const inventory = useInventory();
  const { syncedAt } = useSyncStatus();
  const isOnSyncScreen = usePathname() === '/synchro';

  useEffect(() => {
    autoSync.setActive(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) => autoSync.setActive(state === 'active'));
    return () => {
      subscription.remove();
      autoSync.setActive(false);
    };
  }, [autoSync]);

  const known = useRef(findDuplicates(inventory.getSnapshot()));
  const [notice, setNotice] = useState<string | null>(null);
  const compare = useEffectEvent(() => {
    const now = findDuplicates(inventory.getSnapshot());
    const text = duplicatesText(newDuplicates(known.current, now));
    known.current = now;
    // Cet écran les montre déjà.
    if (text && !isOnSyncScreen) setNotice(`${text} Départage-les dans l’onglet Garage.`);
  });
  useEffect(() => compare(), [syncedAt]);

  // Un message affiché peut porter « Annuler » : il garde sa place jusqu’au bout.
  const isFree = useStore(toasts, (s) => s.current === null);
  useEffect(() => {
    if (!notice || !isFree) return;
    notify(notice);
    // La règle craint un rendu de plus : ce composant n’affiche rien, et le message ne doit partir qu’une fois.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNotice(null);
  }, [notice, isFree]);

  return null;
}
