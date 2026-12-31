/// <reference types="node" />
import { createHash } from 'node:crypto';

import type { PhotoFiles } from './photos';

/** Réservé aux tests : l’appli utilise `expoPhotos.ts`. */
export function createMemoryPhotos(): PhotoFiles & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    list: async () => [...files].map(([name, { length }]) => ({ name, size: length })),
    read: async (name) => files.get(name)!,
    write: async (name, bytes) => void files.set(name, bytes),
    remove: async (name) => void files.delete(name),
    uri: (name) => `memoire:${name}`,
    digest: async (bytes) => createHash('sha256').update(bytes).digest('hex'),
  };
}
