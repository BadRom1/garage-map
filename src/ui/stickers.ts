import { renderSVG } from 'uqr';
import { toBoxCode } from '../domain/boxCode';
import type { Box } from '../domain/types';

/** Deux colonnes de six. 188 × 252 mm : tient dans une feuille A4 avec 10 mm de marge, et aussi dans une feuille Letter. */
export const PER_SHEET = 12;

/**
 * Côté du QR code, marge blanche comprise. Avec un identifiant UUID et la correction Q, qui le laisse lisible si un quart est sale ou rayé, il compte 45 modules :
 * 0,75 mm chacun et 28 mm de motif, soit une lecture à bout de bras (une trentaine de centimètres, dix fois le motif), même si l’imprimante réduit un peu la page.
 */
export const QR_MM = 34;

export const sheetCount = (stickers: number) => Math.ceil(stickers / PER_SHEET);

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]);

const STYLE = `
@page { size: A4; margin: 10mm; }
* { box-sizing: border-box; margin: 0; }
body { color: #000; font-family: sans-serif; }
section { display: flex; flex-wrap: wrap; align-content: flex-start; width: 188mm; margin: 0 auto; }
section + section { break-before: page; }
article { display: flex; align-items: center; gap: 2mm; width: 94mm; height: 42mm; padding: 2mm; border: 0.2mm dashed #999; overflow: hidden; break-inside: avoid; }
svg { flex: none; width: ${QR_MM}mm; height: ${QR_MM}mm; }
div { flex: 1; min-width: 0; }
b { display: block; font-size: 18mm; line-height: 1; }
p { display: -webkit-box; overflow: hidden; font-size: 5mm; line-height: 1.15; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
`;

const sticker = ({ id, number, name }: Box) =>
  `<article>${renderSVG(toBoxCode(id), { ecc: 'Q', border: 4, pixelSize: 1 })}<div><b>${number}</b><p>${escapeHtml(name)}</p></div></article>`;

/** La page à imprimer, sans rien à charger ni script : les étiquettes dans l’ordre reçu, à découper sur les pointillés. */
export function stickerSheets(boxes: readonly Box[]): string {
  const sheets = Array.from({ length: sheetCount(boxes.length) }, (_, i) => boxes.slice(i * PER_SHEET, (i + 1) * PER_SHEET));
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Étiquettes</title><style>${STYLE}</style></head><body>${sheets
    .map((sheet) => `<section>${sheet.map(sticker).join('')}</section>`)
    .join('')}</body></html>`;
}
