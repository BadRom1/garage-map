const CALM_MS = 1_000;
/** Quand la liste se met à défiler, elle prend le geste : on ne sait plus quand le doigt se lève. */
export const SCROLL_MS = 3_000;
/** L’autre téléphone attend notre réponse. */
const MAX_MS = 10_000;
const STEP_MS = 100;

/** Attend que le doigt ait quitté l’écran : une fusion automatique déplacerait sinon la liste juste avant un appui. */
export function createQuiet(now: () => number = Date.now, sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))) {
  let isDown = false;
  let calmAt = -Infinity;
  return {
    touch(down: boolean, calmMs = CALM_MS) {
      isDown = down;
      calmAt = now() + calmMs;
    },
    async wait() {
      const start = now();
      while ((isDown || now() < calmAt) && now() - start < MAX_MS) await sleep(STEP_MS);
    },
  };
}

export const quiet = createQuiet();
