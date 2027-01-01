import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';

import type { PhotoFiles } from './photos';

export function openExpoPhotos(): PhotoFiles {
  const folder = new Directory(Paths.document, 'photos');
  const file = (name: string) => new File(folder, name);
  return {
    async list() {
      folder.create({ intermediates: true, idempotent: true });
      return folder.list().flatMap((entry) => (entry instanceof File ? [{ name: entry.name, size: entry.size }] : []));
    },
    read: (name) => file(name).bytes(),
    async write(name, bytes) {
      folder.create({ intermediates: true, idempotent: true });
      const draft = file(`${name}.tmp`);
      draft.create({ overwrite: true });
      await draft.write(bytes);
      const target = file(name);
      if (target.exists) target.delete();
      draft.rename(name);
    },
    remove: async (name) => file(name).delete(),
    uri: (name) => file(name).uri,
    digest: async (bytes) =>
      [...new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, new Uint8Array(bytes)))].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
  };
}
