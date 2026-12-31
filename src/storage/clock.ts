/**
 * Horloge logique hybride : « millisecondes.compteur », à largeur fixe pour se trier comme du texte.
 * Elle avance toujours, même si l’heure du téléphone recule.
 */
export function nextClock(last: string | null, now: number): string {
  const [lastMs, lastCount] = last ? last.split('.').map(Number) : [-1, 0];
  const [ms, count] = now > lastMs ? [Math.floor(now), 0] : [lastMs, lastCount + 1];
  return `${String(ms).padStart(15, '0')}.${String(count).padStart(6, '0')}`;
}

export const clockMs = (clock: string): number => Number(clock.split('.')[0]);
