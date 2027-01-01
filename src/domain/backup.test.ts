import { describe, expect, it } from 'vitest';
import { needsBackup } from './backup';
import { GARAGE } from './fixtures';
import type { BackupStatus } from './inventory';

const DAY = 24 * 3600 * 1000;
const NOW = 1_000 * DAY;
const EMPTY = { furniture: [], boxes: [], items: [], projects: [], steps: [], needs: [] };
const never: BackupStatus = { savedAt: null, hasChanged: true, snoozedAt: null };
const daysAgo = (days: number): BackupStatus => ({ ...never, savedAt: NOW - days * DAY });

describe('rappel de sauvegarde', () => {
  it.each([
    ['jamais faite', GARAGE, never, true],
    ['jamais faite, mais presque rien à perdre', { ...EMPTY, furniture: GARAGE.furniture.slice(0, 2) }, never, false],
    ['récente', GARAGE, daysAgo(30), false],
    ['ancienne', GARAGE, daysAgo(31), true],
    ['ancienne, même s’il reste peu de choses', EMPTY, daysAgo(31), true],
    ['ancienne, mais rien n’a changé', GARAGE, { ...daysAgo(400), hasChanged: false }, false],
    ['restaurée, sans changement depuis', GARAGE, { ...never, hasChanged: false }, false],
    ['reportée', GARAGE, { ...daysAgo(31), snoozedAt: NOW - 6 * DAY }, false],
    ['reportée il y a plus d’une semaine', GARAGE, { ...daysAgo(31), snoozedAt: NOW - 8 * DAY }, true],
    ['faite et reportée quand le téléphone était réglé dans le futur', GARAGE, { ...daysAgo(-900), snoozedAt: NOW + 900 * DAY }, true],
  ])('%s', (_, snapshot, status, expected) => expect(needsBackup(snapshot, status, NOW)).toBe(expected));
});
