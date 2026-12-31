type Span = { top: number; bottom: number };

const MARGIN = 12;

/**
 * Défilement qui rend `target` visible, avec `companion` si les deux tiennent à l'écran.
 * null s'il n'y a rien à faire. Toutes les ordonnées sont relatives au contenu de la liste.
 */
export function revealOffset({ offset, height }: { offset: number; height: number }, target: Span, companion: Span | null): number | null {
  const both = companion && { top: Math.min(target.top, companion.top), bottom: Math.max(target.bottom, companion.bottom) };
  const { top, bottom } = both && both.bottom - both.top + 2 * MARGIN <= height ? both : target;
  if (top >= offset && bottom <= offset + height) return null;
  const lowest = Math.max(0, top - MARGIN);
  return top < offset ? lowest : Math.min(lowest, bottom + MARGIN - height);
}
