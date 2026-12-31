const MAX_COUNT = 999_999;

/**
 * Horloge logique hybride : « millisecondes.compteur », à largeur fixe pour se trier comme du texte.
 * Elle avance toujours, même si l’heure du téléphone recule.
 */
export function nextClock(last: string | null, now: number): string {
  const [lastMs, lastCount] = last ? last.split('.').map(Number) : [-1, 0];
  const [ms, count] = now > lastMs ? [Math.floor(now), 0] : lastCount < MAX_COUNT ? [lastMs, lastCount + 1] : [lastMs + 1, 0];
  return `${String(ms).padStart(15, '0')}.${String(count).padStart(6, '0')}`;
}

/** Le zéro de tête borne l’heure à l’an 5138 : une horloge reçue ne peut pas empêcher la nôtre d’avancer. */
export const isClock = (value: unknown): value is string => typeof value === 'string' && /^0\d{14}\.\d{6}$/.test(value);

export const clockMs = (clock: string): number => Number(clock.split('.')[0]);
