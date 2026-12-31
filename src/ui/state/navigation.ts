import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import type { Item, ShelfPlace, Snapshot } from '../../domain/types';
import { resolvePlace } from '../labels';
import { rememberItem } from './session';

/**
 * Jeton de l'écran meuble au premier plan, s'il a été ouvert par une action annulable.
 * Annuler ne referme cet écran que si l'utilisateur y est encore.
 */
export const landing: { current: string | null } = { current: null };
let nextLanding = 1;

export function useOpen() {
  const router = useRouter();
  return useMemo(() => {
    const shelf = (place: ShelfPlace, itemId?: string, token?: string) =>
      router.push({
        pathname: '/meuble/[id]',
        params: { id: place.furnitureId, etagere: String(place.slot), ...(itemId && { objet: itemId }), ...(token && { jeton: token }) },
      });
    return {
      shelf,
      item(snapshot: Snapshot, item: Item) {
        const spot = resolvePlace(snapshot, item.place);
        if (!spot) return;
        rememberItem(item.id);
        shelf(spot.shelf, item.id);
      },
      newLanding() {
        const token = String(nextLanding++);
        return {
          token,
          leave: () => {
            if (landing.current === token) router.back();
          },
        };
      },
    };
  }, [router]);
}
