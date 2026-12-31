/** Refuse un appui si l'écran n'est plus au premier plan, ou trop tôt après le dernier accepté. */
export function createGate(delayMs: number, now: () => number = Date.now) {
  let last = -Infinity;
  return (isFocused: boolean): boolean => {
    if (!isFocused || now() - last < delayMs) return false;
    last = now();
    return true;
  };
}
