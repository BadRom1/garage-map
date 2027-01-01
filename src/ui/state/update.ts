import { Linking } from 'react-native';
import type { Release, Updates } from '../../domain/release';
import type { Done } from './actions';

/** Le navigateur télécharge l’APK, puis Android propose de l’installer : l’appli n’a pas à demander le droit d’en installer. */
export async function download({ url }: Release): Promise<void> {
  await Linking.openURL(url);
}

export async function checkUpdate(updates: Updates): Promise<Done> {
  const found = await updates.checkNow();
  return { text: found ? `La version ${found.version} est disponible` : 'Tu as la dernière version' };
}
