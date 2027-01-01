import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { toBoxCode } from '../domain/boxCode';
import type { Box } from '../domain/types';
import { PER_SHEET, QR_MM, sheetCount, stickerSheets } from './stickers';

const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const box = (number: number, name = 'Chevilles'): Box => ({ id: `${ID}-${number}`.slice(-36), number, name, place: { furnitureId: 'f', slot: 1 } });
const boxes = (count: number) => Array.from({ length: count }, (_, i) => box(i + 1));
const count = (html: string, text: string) => html.split(text).length - 1;

describe('planche d’étiquettes', () => {
  it.each([
    [1, 1],
    [PER_SHEET, 1],
    [PER_SHEET + 1, 2],
    [PER_SHEET * 3, 3],
  ])('%i étiquettes : %i feuille(s)', (stickers, sheets) => {
    const html = stickerSheets(boxes(stickers));
    expect(sheetCount(stickers)).toBe(sheets);
    expect(count(html, '<section>')).toBe(sheets);
    expect(count(html, '<article>')).toBe(stickers);
    expect(count(html, '<svg ')).toBe(stickers);
  });

  it('échappe les noms', () => {
    const html = stickerSheets([box(1, '<img src=x onerror="a()"> & \'vis\'')]);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;vis&#39;');
  });

  // Le QR code compte 4 modules blancs de chaque côté.
  it('un module du QR code fait au moins 0,7 mm', () => {
    const { size } = encode(toBoxCode(ID), { ecc: 'Q', border: 4 });
    expect(QR_MM / size).toBeGreaterThan(0.7);
  });
});
