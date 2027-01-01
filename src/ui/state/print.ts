import { printAsync, type FilePrintOptions } from 'expo-print';
import type { Box } from '../../domain/types';
import { stickerSheets } from '../stickers';

/** Ouvre l’écran d’impression d’Android, qui sait aussi enregistrer en PDF. Android ne dit pas si l’impression a eu lieu. */
export async function printStickers(boxes: readonly Box[]): Promise<void> {
  // Sans `textZoom`, un texte agrandi dans les réglages du téléphone déborderait de l’étiquette. Le type de `printAsync` l’oublie, son code Android le lit.
  const options: FilePrintOptions = { html: stickerSheets(boxes), textZoom: 100 };
  await printAsync(options);
}
