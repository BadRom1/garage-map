import { describe, expect, it } from 'vitest';
import { GARAGE } from '../domain/fixtures';
import { scanProblem } from './scan';

describe('étiquette qui ne mène à rien', () => {
  it.each([
    ['boîte supprimée', { type: 'box', id: 'b-4' } as const, GARAGE.boxes[0], 'supprimée', 'boîte 4 · Chevilles'],
    ['autre inventaire', { type: 'box', id: 'x' } as const, null, 'pas dans ton inventaire', 'autre inventaire'],
    ['code de synchro', { type: 'sync' } as const, null, 'synchro', '« Synchro entre appareils »'],
    ['étiquette plus récente ou abîmée', { type: 'unreadable' } as const, null, 'ne se lit pas', 'à jour'],
    ['autre QR code', { type: 'other' } as const, null, 'pas une étiquette', 'Garage Map'],
  ])('%s', (_, code, removed, title, text) => {
    const problem = scanProblem(code, removed);
    expect(problem.title).toContain(title);
    expect(problem.text).toContain(text);
  });
});
