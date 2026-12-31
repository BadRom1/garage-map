import type { PhotoRef } from '../domain/replica';

/** Le dossier des images. Des fichiers et non SQLite : l’écran les lit sans les faire passer par le JavaScript. */
export interface PhotoFiles {
  list(): Promise<{ name: string; size: number }[]>;
  read(name: string): Promise<Uint8Array>;
  /** Tout ou rien : le fichier n’apparaît sous ce nom qu’une fois entier. */
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
  uri(name: string): string;
  /** SHA-256, en hexadécimal minuscule. */
  digest(bytes: Uint8Array): Promise<string>;
}

const fileName = (id: string) => `${id}.jpg`;

/** Ouvre le dossier et y supprime tout ce qui n’est pas dans `useful`, écritures interrompues comprises. */
export async function openPhotoStore(files: PhotoFiles, useful: ReadonlySet<string>) {
  const wanted = new Set([...useful].map(fileName));
  /** Nom du fichier -> taille. Un dossier illisible n’empêche pas d’ouvrir l’inventaire : les images sont redemandées. */
  const sizes = new Map<string, number>();
  for (const { name, size } of await files.list().catch(() => [])) {
    if (wanted.has(name)) sizes.set(name, size);
    else await files.remove(name).catch(() => {});
  }

  const matches = async ({ id, size }: PhotoRef, bytes: Uint8Array) => bytes.length === size && (await files.digest(bytes)) === id;
  const has = ({ id, size }: PhotoRef) => sizes.get(fileName(id)) === size;

  return {
    matches,
    uri: (photo: PhotoRef): string | null => (has(photo) ? files.uri(fileName(photo.id)) : null),
    /** Une image abîmée est oubliée : elle redevient à recevoir. */
    async read(photo: PhotoRef): Promise<Uint8Array | null> {
      if (!has(photo)) return null;
      const name = fileName(photo.id);
      const bytes = await files.read(name).catch(() => null);
      if (bytes && (await matches(photo, bytes))) return bytes;
      sizes.delete(name);
      return null;
    },
    /** `bytes` a déjà été vérifié. */
    async add(photo: PhotoRef, bytes: Uint8Array): Promise<void> {
      if (has(photo)) return;
      await files.write(fileName(photo.id), bytes);
      sizes.set(fileName(photo.id), photo.size);
    },
  };
}

/** Par morceaux : `fromCharCode` prend un argument par octet. */
const CHUNK = 8192;

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += CHUNK) text += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  return btoa(text);
}

/** null si ce n’est pas du base64. */
export function fromBase64(base64: string): Uint8Array | null {
  try {
    const text = atob(base64);
    const bytes = new Uint8Array(text.length);
    for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at);
    return bytes;
  } catch {
    return null;
  }
}
