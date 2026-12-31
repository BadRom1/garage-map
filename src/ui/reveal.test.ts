import { describe, expect, it } from 'vitest';

import { revealOffset } from './reveal';

const view = (offset: number, height = 500) => ({ offset, height });

describe('revealOffset', () => {
  it('ne bouge pas si l’objet et son étagère sont visibles', () => {
    expect(revealOffset(view(0), { top: 400, bottom: 460 }, { top: 50, bottom: 98 })).toBeNull();
  });
  it('montre l’objet et l’étagère ensemble quand ils tiennent', () => {
    const offset = revealOffset(view(0), { top: 600, bottom: 660 }, { top: 250, bottom: 298 })!;
    expect(offset).toBeLessThanOrEqual(250);
    expect(offset + 500).toBeGreaterThanOrEqual(660);
  });
  it('préfère l’objet quand l’étagère est trop loin', () => {
    const offset = revealOffset(view(0), { top: 2_000, bottom: 2_100 }, { top: 10, bottom: 58 })!;
    expect(offset).toBeLessThanOrEqual(2_000);
    expect(offset + 500).toBeGreaterThanOrEqual(2_100);
  });
  it('remonte vers ce qui est au-dessus, sans dépasser le haut', () => {
    expect(revealOffset(view(900), { top: 5, bottom: 60 }, null)).toBe(0);
  });
  it('montre le début d’un objet plus haut que l’écran', () => {
    expect(revealOffset(view(0, 100), { top: 300, bottom: 600 }, null)).toBeLessThanOrEqual(300);
  });
});
