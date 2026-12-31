import type { Box, Furniture, Item, Place, ShelfPlace, Snapshot, Stock } from '../domain/types';
import { shelfCode } from '../domain/places';

export const STOCKS: readonly { value: Stock; label: string }[] = [
  { value: 'ok', label: 'Il y en a' },
  { value: 'low', label: 'Bientôt vide' },
  { value: 'out', label: 'À racheter' },
];

export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export const boxTitle = (box: Box) => `Boîte ${box.number} · ${box.name}`;
export const furnitureSubtitle = (f: Furniture) => `${f.name}, ${lowerFirst(f.zone)}`;
export const shelfPhrase = (f: Furniture, code: string) =>
  `${f.kind === 'drawers' ? 'Dans le tiroir' : 'Sur l’étagère'} ${code}`;
export const slotWord = (f: Pick<Furniture, 'kind'>, n: number) => plural(n, f.kind === 'drawers' ? 'tiroir' : 'étagère');

export function itemStatus(item: Item): string {
  if (item.isTool) return item.isOut ? 'Sorti du rangement' : 'Outil, à sa place';
  return STOCKS.find((s) => s.value === item.stock)!.label;
}

export type Spot = { furniture: Furniture; shelf: ShelfPlace; box: Box | null; code: string; where: string };

/** null si le meuble, l'étagère ou la boîte n'existe plus. */
export function resolvePlace(snapshot: Snapshot, place: Place): Spot | null {
  const box = 'boxId' in place ? (snapshot.boxes.find((b) => b.id === place.boxId) ?? null) : null;
  const shelf = 'boxId' in place ? box?.place : place;
  const furniture = shelf && snapshot.furniture.find((f) => f.id === shelf.furnitureId);
  if (!shelf || !furniture || shelf.slot < 1 || shelf.slot > furniture.slots) return null;
  const code = shelfCode(snapshot, shelf);
  return { furniture, shelf, box, code, where: box ? `${code}, boîte ${box.number}` : code };
}

export const sameShelf = (a: ShelfPlace, b: ShelfPlace) => a.furnitureId === b.furnitureId && a.slot === b.slot;
export const slotNumbers = (f: Furniture) => Array.from({ length: f.slots }, (_, i) => i + 1);

export function byZone(furniture: readonly Furniture[]): { zone: string; furniture: Furniture[] }[] {
  const zones = new Map<string, Furniture[]>();
  for (const f of furniture) zones.set(f.zone, [...(zones.get(f.zone) ?? []), f]);
  return [...zones].map(([zone, list]) => ({ zone, furniture: list }));
}
