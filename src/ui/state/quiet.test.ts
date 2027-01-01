import { expect, it } from 'vitest';

import { createQuiet } from './quiet';

/** `at` : ce que fait le doigt, à chaque instant. Renvoie combien de temps l’attente a duré. */
async function waited(at: Record<number, 'down' | 'up'>) {
  let now = 0;
  const quiet = createQuiet(
    () => now,
    async (ms) => {
      for (const end = now + ms; now < end; ) {
        now++;
        if (at[now]) quiet.touch(at[now] === 'down');
      }
    },
  );
  if (at[0]) quiet.touch(at[0] === 'down');
  await quiet.wait();
  return now;
}

it('n’attend pas si personne ne touche l’écran', async () => expect(await waited({})).toBe(0));
it('attend un instant après le dernier appui', async () => expect(await waited({ 0: 'up' })).toBe(1_000));
it('attend que le doigt se lève, même s’il se repose aussitôt', async () => {
  expect(await waited({ 0: 'down', 2_000: 'up', 2_500: 'down', 3_000: 'up' })).toBe(4_000);
});
it('n’attend pas pour toujours', async () => expect(await waited({ 0: 'down' })).toBe(10_000));
