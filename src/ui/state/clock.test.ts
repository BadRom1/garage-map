import { afterEach, expect, it, vi } from 'vitest';
import { backupText } from '../labels';
import { clock } from './clock';

const listeners = vi.hoisted(() => new Set<() => void>());
vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_: string, listener: () => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  },
}));

afterEach(() => {
  vi.useRealTimers();
});

it('un écran resté ouvert ne dit plus « aujourd’hui » le lendemain', () => {
  vi.useFakeTimers({ now: new Date(2026, 1, 3, 18, 0, 10) });
  const savedAt = Date.now();
  let shown = '';
  const show = () => {
    shown = backupText(savedAt, clock.now());
  };
  show();
  expect(shown).toContain('aujourd’hui à 18:00');

  const stop = clock.subscribe(show);
  vi.setSystemTime(new Date(2026, 1, 4, 8, 0));
  listeners.forEach((listener) => listener());
  expect(shown).toContain('03/02/2026 à 18:00');

  stop();
  expect(listeners.size).toBe(0);
});

it('l’heure ne change pas d’une lecture à l’autre', () => {
  vi.useFakeTimers({ now: new Date(2026, 1, 3, 18, 0, 10) });
  const first = clock.now();
  vi.advanceTimersByTime(20_000);
  expect(clock.now()).toBe(first);
});
