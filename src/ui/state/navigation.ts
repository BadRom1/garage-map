import { useNavigation, useRouter } from 'expo-router';
import { useMemo } from 'react';
import type { Box, Item, ShelfPlace, Snapshot } from '../../domain/types';
import { resolvePlace } from '../labels';
import { createGate } from './gate';
import { useInventory } from './InventoryProvider';

/**
 * Jeton de l'écran meuble au premier plan, s'il a été ouvert par une action annulable.
 * Annuler ne referme cet écran que si l'utilisateur y est encore.
 */
export const landing: { current: string | null } = { current: null };
let nextLanding = 1;

/** Le routeur ne change d'écran qu'un instant après l'appui : un second appui arriverait encore sur l'ancien. */
const NAVIGATION_MS = 400;
const isPressAccepted = createGate(NAVIGATION_MS);

/** À utiliser pour tout appui qui change d'écran. */
export function useGo() {
  const navigation = useNavigation();
  return useMemo(
    () => ({
      go: (navigate: () => void) => {
        if (isPressAccepted(navigation.isFocused())) navigate();
      },
      /** Après une écriture : l'utilisateur a pu quitter l'écran entre-temps. */
      isHere: () => navigation.isFocused(),
    }),
    [navigation],
  );
}

export const shelfHref = (place: ShelfPlace, itemId?: string, token?: string) => ({
  pathname: '/meuble/[id]' as const,
  params: { id: place.furnitureId, etagere: String(place.slot), ...(itemId && { objet: itemId }), ...(token && { jeton: token }) },
});

/** L’étagère de la boîte, avec la boîte et son contenu en vue. */
export const boxHref = ({ id, place }: Box) => {
  const { pathname, params } = shelfHref(place);
  return { pathname, params: { ...params, boite: id } };
};

export function useOpen() {
  const router = useRouter();
  const inventory = useInventory();
  const { go } = useGo();
  return useMemo(
    () => ({
      shelf: (place: ShelfPlace) => go(() => router.push(shelfHref(place))),
      item(snapshot: Snapshot, item: Item) {
        const spot = resolvePlace(snapshot, item.place);
        if (!spot) return;
        go(() => {
          void inventory.rememberItem(item.id);
          router.push(shelfHref(spot.shelf, item.id));
        });
      },
    }),
    [router, inventory, go],
  );
}

export function useLanding() {
  const router = useRouter();
  return () => {
    const token = String(nextLanding++);
    return {
      token,
      leave: () => {
        if (landing.current === token) router.back();
      },
    };
  };
}
