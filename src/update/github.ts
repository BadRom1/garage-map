const LATEST = 'https://api.github.com/repos/BadRom1/garage-map/releases/latest';
const TIMEOUT_MS = 15_000;

/** Sans compte ni identifiant. Le dépôt est public. */
export async function fetchLatest(): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: controller.signal });
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
