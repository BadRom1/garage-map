import { borrowerOf, outSince } from '../domain/loan';
import { boxOf, findBox, findDuplicates, findFurniture, shelfCode, shoppingList } from '../domain/places';
import type { NeedStatus } from '../domain/project';
import type { SyncCounts } from '../domain/synchronizer';
import type { Box, Furniture, Item, ItemKind, Place, ShelfPlace, Snapshot, Stock } from '../domain/types';

export const KINDS: readonly { value: ItemKind; label: string }[] = [
  { value: 'tool', label: 'Outil' },
  { value: 'supply', label: 'Fourniture' },
  { value: 'consumable', label: 'Consommable' },
];
export const kindLabel = (kind: ItemKind) => KINDS.find(({ value }) => value === kind)!.label;

export const STOCKS: readonly { value: Stock; label: string }[] = [
  { value: 'ok', label: 'Il y en a' },
  { value: 'low', label: 'Bientôt vide' },
  { value: 'out', label: 'À racheter' },
];

export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export function countsText({ furniture, box, item, project, step, need }: SyncCounts): string {
  const parts = [
    furniture && plural(furniture, 'meuble'),
    box && plural(box, 'boîte'),
    item && plural(item, 'objet'),
    project && plural(project, 'projet'),
    step && plural(step, 'étape'),
    need && plural(need, 'besoin'),
  ].filter(Boolean);
  const last = parts.pop();
  return parts.length ? `${parts.join(', ')} et ${last}` : last || 'rien';
}

/** Ce que les photos ajoutent au fichier de sauvegarde, où elles prennent un tiers de plus ; rien s’il n’y en a pas. */
export function photosText({ furniture }: Snapshot): string {
  const size = furniture.reduce((sum, { photo }) => sum + (photo?.size ?? 0), 0);
  return size ? ` Avec les photos, le fichier pèse environ ${Math.ceil((size * 4) / 3 / 1_000_000)} Mo.` : '';
}

type Duplicates = ReturnType<typeof findDuplicates>;

/** null s’il n’y en a pas. */
export function duplicatesText({ furniture, boxes }: Duplicates): string | null {
  const texts = [
    furniture.length > 0 && `Des meubles ont la même lettre : ${furniture.map(([{ letter }]) => letter).join(', ')}.`,
    boxes.length > 0 && `Des boîtes ont le même numéro : ${boxes.map(([{ number }]) => number).join(', ')}.`,
  ].filter(Boolean);
  return texts.join(' ') || null;
}

/** Les étiquettes en double maintenant, mais pas `before`. */
export function newDuplicates(before: Duplicates, now: Duplicates): Duplicates {
  const letters = new Set(before.furniture.map(([{ letter }]) => letter));
  const numbers = new Set(before.boxes.map(([{ number }]) => number));
  return { furniture: now.furniture.filter(([{ letter }]) => !letters.has(letter)), boxes: now.boxes.filter(([{ number }]) => !numbers.has(number)) };
}

const pad = (n: number) => String(n).padStart(2, '0');
const dayText = (date: Date) => `le ${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;

/** « aujourd’hui à 14:05 », ou « le 03/02/2026 à 14:05 ». */
export function dateText(ms: number, now: number): string {
  const date = new Date(ms);
  const day = date.toDateString() === new Date(now).toDateString() ? 'aujourd’hui' : dayText(date);
  return `${day} à ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** « Confirmée » : Android ne dit pas ce qu’un fichier partagé est devenu, et les versions d’avant ne retenaient rien. */
export const backupText = (savedAt: number | null, now: number) =>
  `Dernière sauvegarde confirmée sur cet appareil : ${savedAt === null ? 'jamais' : dateText(savedAt, now)}.`;

export const boxTitle = (box: Box) => `Boîte ${box.number} · ${box.name}`;
export const furnitureSubtitle = (f: Furniture) => `${f.name}, ${lowerFirst(f.zone)}`;
export const shelfPhrase = (f: Furniture, code: string) =>
  `${f.kind === 'drawers' ? 'Dans le tiroir' : 'Sur l’étagère'} ${code}`;
export const slotWord = (f: Pick<Furniture, 'kind'>, n: number) => plural(n, f.kind === 'drawers' ? 'tiroir' : 'étagère');

/** Pour un outil qui n’est pas à sa place : « Prêté à Camille depuis le 03/02/2026 ». */
export function outText(item: Pick<Item, 'isOut'>): string {
  const [borrower, since] = [borrowerOf(item), outSince(item)];
  if (since === null) return 'Sorti, date inconnue';
  return `${borrower ? `Prêté à ${borrower}` : 'Sorti'} depuis ${dayText(new Date(since))}`;
}

/** À envoyer telle quelle, par SMS par exemple ; vide s’il n’y a rien à racheter. Les dimensions sont dans les noms. */
export const shoppingText = ({ out, low, needs }: ReturnType<typeof shoppingList>): string =>
  [
    { title: 'À racheter', items: out.map(({ name }) => name) },
    { title: 'Bientôt vide', items: low.map(({ name }) => name) },
    { title: 'Pour tes projets', items: needs.map(({ name, quantity }) => (quantity ? `${name} (${quantity})` : name)) },
  ]
    .filter(({ items }) => items.length > 0)
    .map(({ title, items }) => [`${title} :`, ...items.map((name) => `- ${name}`)].join('\n'))
    .join('\n\n');

export const progressText = ({ done, total }: { done: number; total: number }) => (total ? `${plural(done, 'étape')} sur ${total}` : 'Aucune étape');

/** null si le projet n’a besoin de rien. */
export function readyText({ missing, needs, done }: { missing: number; needs: number; done: number }): string | null {
  if (missing) return `Il manque ${plural(missing, 'chose')}`;
  if (!needs) return null;
  return done ? 'Tout est là' : 'Tout est là, tu peux commencer';
}

const NEED_STATES = { missing: 'Pas dans le garage', toBuy: 'Dans ta liste de courses', here: 'Tu l’as' };

export function needText(snapshot: Snapshot, { need, item }: NeedStatus): string {
  const box = item && boxOf(snapshot, item);
  const state = !item ? NEED_STATES[need.state] : item.kind === 'tool' ? (item.isOut ? outText(item) : 'À sa place') : STOCKS.find(({ value }) => value === item.stock)!.label;
  return [need.quantity && `Il en faut ${need.quantity}`, box && `Boîte ${box.number}`, state].filter(Boolean).join(' · ');
}

/** Ce qui fait avancer un besoin qui manque, en un appui ; null s’il ne manque pas. */
export function needAction({ need, item, isMissing }: NeedStatus): { label: string; does: 'putBack' | 'buy' | 'bought' } | null {
  if (!isMissing) return null;
  if (item?.kind === 'tool') return { label: 'Rangé', does: 'putBack' };
  return (item ? item.stock === 'out' : need.state === 'toBuy') ? { label: 'Racheté', does: 'bought' } : { label: 'À racheter', does: 'buy' };
}

export function itemStatus(item: Item): string {
  const status = item.kind === 'tool' ? (item.isOut ? lowerFirst(outText(item)) : 'à sa place') : lowerFirst(STOCKS.find((s) => s.value === item.stock)!.label);
  return `${kindLabel(item.kind)}, ${status}`;
}

export type Spot = { furniture: Furniture; shelf: ShelfPlace; box: Box | null; code: string; where: string };

/** null si le meuble, l'étagère ou la boîte n'existe plus. */
export function resolvePlace(snapshot: Snapshot, place: Place): Spot | null {
  const box = 'boxId' in place ? findBox(snapshot, place.boxId) : null;
  const shelf = 'boxId' in place ? box?.place : place;
  const furniture = shelf && findFurniture(snapshot, shelf.furnitureId);
  if (!shelf || !furniture || shelf.slot < 1 || shelf.slot > furniture.slots) return null;
  const code = shelfCode(snapshot, shelf);
  return { furniture, shelf, box, code, where: box ? `${code}, boîte ${box.number}` : code };
}

export const slotNumbers = (f: Furniture) => Array.from({ length: f.slots }, (_, i) => i + 1);

export function byZone(furniture: readonly Furniture[]): { zone: string; furniture: Furniture[] }[] {
  const zones = new Map<string, Furniture[]>();
  for (const f of furniture) zones.set(f.zone, [...(zones.get(f.zone) ?? []), f]);
  return [...zones].map(([zone, list]) => ({ zone, furniture: list }));
}
