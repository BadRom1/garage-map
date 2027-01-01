import { isDevelopment, isNewer, readRelease, type Release, type Updates, type UpdateStatus } from '../domain/release';

export const CHECK_EVERY_MS = 6 * 3600 * 1000;

type Deps = {
  /** Celle de l’appli installée. */
  version: string | null;
  /** La réponse de GitHub, telle quelle. */
  fetchLatest(): Promise<unknown>;
  now(): number;
};

export function createUpdates({ version, fetchLatest, now }: Deps): Updates {
  let status: UpdateStatus = { available: null, isHidden: false };
  let checkedAt: number | null = null;
  let running: Promise<Release | null> | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: UpdateStatus) => {
    status = next;
    listeners.forEach((listener) => listener());
  };

  async function check(): Promise<Release | null> {
    const json = await fetchLatest().catch(() => {
      throw new Error('pas de connexion à Internet, ou GitHub ne répond pas.');
    });
    const latest = readRelease(json);
    if (!latest) throw new Error('GitHub n’a pas donné la dernière version. Réessaie plus tard.');
    checkedAt = now();
    const available = isNewer(latest.version, version) ? latest : null;
    if (available?.version !== status.available?.version) publish({ available, isHidden: false });
    return available;
  }

  const checkNow = () => (running ??= check().finally(() => (running = null)));

  return {
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async checkIfDue() {
      // `abs` : une heure corrigée en arrière ne doit pas tout arrêter.
      if (isDevelopment(version) || (checkedAt !== null && Math.abs(now() - checkedAt) < CHECK_EVERY_MS)) return;
      await checkNow().catch(() => undefined);
    },
    checkNow,
    hide: () => publish({ ...status, isHidden: true }),
  };
}
