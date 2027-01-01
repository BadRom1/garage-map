import { useEffect } from 'react';
import { run } from '../state/actions';
import { useInventory } from '../state/InventoryProvider';
import { PHOTO_KEY, recoverPhoto } from '../state/photo';

/** Rend la photo en cours si Android a fermé l’appli pendant la prise de vue. */
export function PhotoRecovery() {
  const inventory = useInventory();
  useEffect(() => void run(PHOTO_KEY, () => recoverPhoto(inventory)), [inventory]);
  return null;
}
