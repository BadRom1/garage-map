import type { BackupStatus } from './inventory';
import type { Snapshot } from './types';

const DAY_MS = 24 * 3600 * 1000;
const OLD_MS = 30 * DAY_MS;
const SNOOZE_MS = 7 * DAY_MS;
/** En dessous, un inventaire jamais sauvegardé se ressaisit vite. */
const WORTH_SAVING = 10;

/** Faut-il rappeler de sauvegarder l’inventaire dans un fichier ? */
export function needsBackup({ furniture, boxes, items }: Snapshot, { savedAt, hasChanged, snoozedAt }: BackupStatus, now: number): boolean {
  // Une date loin dans le futur vient d’un téléphone mal réglé : elle ne fait pas taire le rappel.
  const isWithin = (at: number | null, ms: number) => at !== null && Math.abs(now - at) <= ms;
  if (!hasChanged || isWithin(savedAt, OLD_MS) || isWithin(snoozedAt, SNOOZE_MS)) return false;
  return savedAt !== null || furniture.length + boxes.length + items.length >= WORTH_SAVING;
}
