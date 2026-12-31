import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, getRandomBytes } from 'expo-crypto';

import type { SyncCrypto } from './ports';

/** AES-GCM d’Android : vecteur d’initialisation de 12 octets tiré au hasard à chaque trame, signature de 16 octets. */
export const expoCrypto: SyncCrypto = {
  randomBytes: getRandomBytes,
  async importKey(bytes) {
    const key = await AESEncryptionKey.import(bytes);
    return {
      seal: async (plain, context) => (await aesEncryptAsync(plain, key, { additionalData: context })).combined(),
      open: (sealed, context) => aesDecryptAsync(AESSealedData.fromCombined(sealed), key, { additionalData: context }),
    };
  },
};
