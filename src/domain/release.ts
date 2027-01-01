const RELEASES = 'https://github.com/BadRom1/garage-map/releases/download';

/** Une version publiée, avec l’adresse de son APK. */
export type Release = { version: string; url: string };

export type UpdateStatus = {
  /** Plus récente que l’appli installée. */
  available: Release | null;
  /** L’utilisateur a répondu « Plus tard », jusqu’à la prochaine ouverture ou la version suivante. */
  isHidden: boolean;
};

/** Port implémenté par `src/update`. C’est tout ce que l’appli demande à Internet, et rien de l’inventaire n’est envoyé. */
export interface Updates {
  /** Le même objet tant que rien ne change. */
  getStatus(): UpdateStatus;
  /** Renvoie le désabonnement. */
  subscribe(listener: () => void): () => void;
  /** De temps en temps, à chaque retour dans l’appli. Ne rejette jamais : sans connexion, on réessaiera. */
  checkIfDue(): Promise<void>;
  /** null si l’appli est à jour. */
  checkNow(): Promise<Release | null>;
  hide(): void;
}

function parse(version: string | null): number[] | null {
  const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '');
  return found && found.slice(1).map(Number);
}

/** La CI numérote à partir de 1. */
export const isDevelopment = (version: string | null): boolean => !parse(version)?.[2];

export function isNewer(latest: string, current: string | null): boolean {
  const [a, b] = [parse(latest), parse(current)];
  if (!a || !b) return false;
  const index = a.findIndex((part, i) => part !== b[i]);
  return index >= 0 && a[index] > b[index];
}

/** La réponse de GitHub, ou null si ce n’est pas une version publiée de cette appli avec son APK. */
export function readRelease(json: unknown): Release | null {
  const { tag_name: tag, draft, prerelease, assets } = (json ?? {}) as Record<string, unknown>;
  if (typeof tag !== 'string' || !tag.startsWith('v') || draft || prerelease || !Array.isArray(assets)) return null;
  const version = tag.slice(1);
  const url = `${RELEASES}/${tag}/garage-map-${version}.apk`;
  return parse(version) && assets.some((asset) => asset?.browser_download_url === url) ? { version, url } : null;
}
