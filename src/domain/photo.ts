import { InventoryError } from './inventory';
import { MAX_SLOTS } from './places';
import type { Frame, Photo } from './types';

/** Plafond de chaque image, en octets : assez pour reconnaître un tiroir, léger à synchroniser. */
export const MAX_PHOTO_SIZE = 500 * 1024;

/** De l’essai le plus net au plus léger. `side` : le plus grand côté, en pixels. */
const ENCODINGS = [
  { side: 1600, quality: 0.8 },
  { side: 1600, quality: 0.6 },
  { side: 1280, quality: 0.6 },
  { side: 1024, quality: 0.5 },
  { side: 800, quality: 0.4 },
];

/** Une image déjà réduite et réencodée. */
export type NewImage = { bytes: Uint8Array; width: number; height: number };

export const photoError = (reason: string) => new InventoryError('photo-invalid', reason);

export async function shrink(encode: (encoding: { side: number; quality: number }) => Promise<NewImage>): Promise<NewImage> {
  for (const encoding of ENCODINGS) {
    const image = await encode(encoding);
    if (image.bytes.length <= MAX_PHOTO_SIZE) return image;
  }
  throw photoError('Cette photo reste trop lourde, même réduite. Essaies-en une autre.');
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;

function readFrame(value: unknown): Frame | null {
  if (!isRecord(value)) return null;
  const { left, top, right, bottom } = value as Frame;
  const isSpan = (start: number, end: number) => Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < end && end <= 1;
  return isSpan(left, right) && isSpan(top, bottom) ? { left, top, right, bottom } : null;
}

/** Seule façon d’accepter une photo venue d’ailleurs : l’ordre des champs est fixe, deux photos égales s’écrivent donc pareil. null si elle est incorrecte. */
export function readPhoto(value: unknown): Photo | null {
  if (!isRecord(value) || !isRecord(value.frames)) return null;
  const { id, size, width, height } = value as Photo;
  if (typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id) || !isCount(size, MAX_PHOTO_SIZE) || !isCount(width, 10_000) || !isCount(height, 10_000)) return null;
  const frames: Record<number, Frame> = {};
  for (const [slot, known] of Object.entries(value.frames)) {
    const frame = readFrame(known);
    if (!frame || String(Number(slot)) !== slot || !isCount(Number(slot), MAX_SLOTS)) return null;
    frames[Number(slot)] = frame;
  }
  return { id, size, width, height, frames };
}

export type FrameEdits = Readonly<Record<number, Frame | null>>;

/** null retire un cadre ; les étagères absentes de `edits` gardent le leur. */
export const mergeFrames = (frames: Photo['frames'], edits: FrameEdits): Photo['frames'] =>
  Object.fromEntries(Object.entries({ ...frames, ...edits }).filter((entry): entry is [string, Frame] => entry[1] !== null));

type Point = { x: number; y: number };
type Size = { width: number; height: number };

/** La plus grande taille qui tient dans `room` sans déformer. */
export function fitInside({ width, height }: Size, room: Size): Size {
  const scale = Math.min(room.width / width, room.height / height);
  return { width: width * scale, height: height * scale };
}

/** Un tiroir peut être plus fin que le doigt sur la photo : on accepte ce qui tombe à côté, en dp. */
const REACH = 24;

/** L’étagère touchée, ou null. `point` et `box`, la photo affichée, sont en dp. */
export function slotAt(frames: Photo['frames'], slots: number, { x, y }: Point, { width, height }: Size): number | null {
  const candidates = Object.entries(frames)
    .map(([slot, { left, top, right, bottom }]) => ({
      slot: Number(slot),
      distance: Math.hypot(Math.max(left * width - x, 0, x - right * width), Math.max(top * height - y, 0, y - bottom * height)),
      area: (right - left) * (bottom - top),
    }))
    .filter(({ slot, distance }) => slot <= slots && distance <= REACH)
    .sort((a, b) => a.distance - b.distance || a.area - b.area);
  return candidates[0]?.slot ?? null;
}

/** Un cadre en cours de tracé : `anchor` ne bouge pas, `corner` suit le doigt parti de `touch`. */
export type Grab = { anchor: Point; corner: Point; touch: Point };

/** Près d’un coin du cadre, on déplace ce coin ; ailleurs, on en commence un nouveau. */
export function grabFrame(frame: Frame | undefined, touch: Point, { width, height }: Size): Grab {
  if (frame) {
    const [xs, ys] = [[frame.left * width, frame.right * width], [frame.top * height, frame.bottom * height]];
    const nearest = (ends: number[], at: number) => (Math.abs(at - ends[0]) < Math.abs(at - ends[1]) ? 0 : 1);
    const [i, j] = [nearest(xs, touch.x), nearest(ys, touch.y)];
    const corner = { x: xs[i], y: ys[j] };
    if (Math.hypot(corner.x - touch.x, corner.y - touch.y) <= REACH) return { anchor: { x: xs[1 - i], y: ys[1 - j] }, corner, touch };
  }
  return { anchor: touch, corner: touch, touch };
}

/** Plus petit, c’est un appui qui a glissé. */
const MIN_SIDE = 8;

/** Le cadre tracé jusqu’à `point` ; null s’il est trop petit. */
export function dragFrame({ anchor, corner, touch }: Grab, point: Point, { width, height }: Size): Frame | null {
  const side = (from: number, to: number, length: number) => [from, to].map((at) => Math.min(length, Math.max(0, at))).sort((a, b) => a - b);
  const [left, right] = side(anchor.x, corner.x + point.x - touch.x, width);
  const [top, bottom] = side(anchor.y, corner.y + point.y - touch.y, height);
  if (right - left < MIN_SIDE || bottom - top < MIN_SIDE) return null;
  const ratio = (at: number, length: number) => Math.round((at / length) * 10_000) / 10_000;
  return { left: ratio(left, width), top: ratio(top, height), right: ratio(right, width), bottom: ratio(bottom, height) };
}
