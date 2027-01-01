import { describe, expect, it, vi } from 'vitest';

import { dragFrame, fitInside, grabFrame, MAX_PHOTO_SIZE, mergeFrames, readPhoto, shrink, slotAt } from './photo';

const frame = { left: 0.1, top: 0.2, right: 0.5, bottom: 0.4 };
const photo = { id: 'ab'.repeat(32), size: 1000, width: 1200, height: 1600, frames: { 1: frame, 12: frame } };
/** La photo telle qu’affichée. */
const box = { width: 300, height: 400 };

describe('photo reçue ou lue dans un fichier', () => {
  it('garde une photo correcte, dans un ordre de champs fixe et sans rien de plus', () => {
    const { frames, ...rest } = photo;
    expect(JSON.stringify(readPhoto({ frames: { 12: { ...frame, x: 1 }, 1: frame }, ...rest, autre: 1 }))).toBe(JSON.stringify(photo));
    expect(readPhoto({ ...photo, frames: {} })).toEqual({ ...photo, frames: {} });
  });

  it.each([
    ['rien', null],
    ['une liste', []],
    ['une empreinte incorrecte', { ...photo, id: '../secret' }],
    ['trop lourde', { ...photo, size: MAX_PHOTO_SIZE + 1 }],
    ['vide', { ...photo, size: 0 }],
    ['sans largeur', { ...photo, width: 0 }],
    ['sans cadres', { ...photo, frames: undefined }],
    ['une étagère impossible', { ...photo, frames: { 41: frame } }],
    ['un numéro mal écrit', { ...photo, frames: { '01': frame } }],
    ['un cadre hors de la photo', { ...photo, frames: { 1: { ...frame, right: 1.1 } } }],
    ['un cadre à l’envers', { ...photo, frames: { 1: { ...frame, left: 0.5 } } }],
    ['un cadre incomplet', { ...photo, frames: { 1: { left: 0, top: 0, right: 1 } } }],
  ])('refuse %s', (_, value) => expect(readPhoto(value)).toBeNull());
});

describe('compression', () => {
  const image = (size: number) => ({ bytes: new Uint8Array(size), width: 1, height: 1 });

  it('s’arrête au premier essai assez léger, en réduisant à chaque fois', async () => {
    const encode = vi.fn(async ({ side }: { side: number }) => image(side > 1300 ? MAX_PHOTO_SIZE + 1 : MAX_PHOTO_SIZE));
    expect((await shrink(encode)).bytes).toHaveLength(MAX_PHOTO_SIZE);
    expect(encode.mock.calls.at(-1)![0].side).toBeLessThan(1300);
  });

  it('refuse une image qui reste trop lourde', async () => {
    await expect(shrink(async () => image(MAX_PHOTO_SIZE + 1))).rejects.toMatchObject({ code: 'photo-invalid' });
  });
});

describe('toucher une étagère', () => {
  const frames = { 1: { left: 0, top: 0, right: 1, bottom: 0.5 }, 2: { left: 0.4, top: 0.1, right: 0.6, bottom: 0.2 }, 3: { left: 0, top: 0.6, right: 1, bottom: 0.62 } };

  it('choisit le cadre touché, et le plus petit s’ils se recouvrent', () => {
    expect(slotAt(frames, 3, { x: 10, y: 10 }, box)).toBe(1);
    expect(slotAt(frames, 3, { x: 150, y: 60 }, box)).toBe(2);
  });
  it('accepte un doigt à côté d’un cadre très fin, pas loin de tout', () => {
    expect(slotAt(frames, 3, { x: 150, y: 260 }, box)).toBe(3);
    expect(slotAt(frames, 3, { x: 150, y: 350 }, box)).toBeNull();
  });
  it('ignore les cadres d’étagères qui n’existent plus', () => expect(slotAt(frames, 2, { x: 150, y: 245 }, box)).toBeNull());
});

describe('tracer un cadre', () => {
  it('va d’un coin à l’autre, dans n’importe quel sens, sans sortir de la photo', () => {
    const drawn = { left: 0.1, top: 0.25, right: 1, bottom: 1 };
    expect(dragFrame(grabFrame(undefined, { x: 30, y: 100 }, box), { x: 900, y: 900 }, box)).toEqual(drawn);
    expect(dragFrame(grabFrame(undefined, { x: 900, y: 900 }, box), { x: 30, y: 100 }, box)).toEqual(drawn);
  });
  it('un geste trop court ne donne pas de cadre', () => {
    expect(dragFrame(grabFrame(undefined, { x: 30, y: 100 }, box), { x: 32, y: 300 }, box)).toBeNull();
  });
  it('près d’un coin, déplace ce coin sans saut et garde l’opposé', () => {
    // Le coin bas droit est en (150, 160).
    const grabbed = grabFrame(frame, { x: 160, y: 150 }, box);
    expect(dragFrame(grabbed, { x: 160, y: 150 }, box)).toEqual(frame);
    expect(dragFrame(grabbed, { x: 190, y: 190 }, box)).toEqual({ ...frame, right: 0.6, bottom: 0.5 });
  });
  it('loin des coins, recommence', () => {
    expect(dragFrame(grabFrame(frame, { x: 90, y: 300 }, box), { x: 150, y: 400 }, box)).toEqual({ left: 0.3, top: 0.75, right: 0.5, bottom: 1 });
  });
});

it('ne change que les cadres touchés', () => {
  expect(mergeFrames({ 1: frame, 2: frame }, { 2: null, 3: frame })).toEqual({ 1: frame, 3: frame });
});

it('fait tenir la photo sans la déformer', () => {
  expect(fitInside({ width: 1200, height: 1600 }, { width: 300, height: 300 })).toEqual({ width: 225, height: 300 });
  expect(fitInside({ width: 1600, height: 1200 }, { width: 300, height: 300 })).toEqual({ width: 300, height: 225 });
});
