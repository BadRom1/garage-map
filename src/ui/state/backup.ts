import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert } from 'react-native';
import type { Inventory } from '../../domain/inventory';
import { plural } from '../labels';
import type { Done } from './actions';
import { resetSession } from './session';

export async function shareBackup(inventory: Inventory): Promise<void> {
  const json = await inventory.exportJson();
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const file = new File(Paths.cache, `garage-map-${day}.json`);
  file.create({ overwrite: true });
  await file.write(json);
  if (!(await Sharing.isAvailableAsync())) throw new Error('ce téléphone ne permet pas de partager un fichier.');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Sauvegarder l’inventaire' });
}

export async function restoreBackup(inventory: Inventory): Promise<Done | void> {
  // Selon l'appli d'où il vient, un .json n'est pas toujours déclaré comme tel : on accepte tout, l'import vérifie.
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return;
  const { uri, name } = picked.assets[0];
  if (!(await confirmReplace(inventory, name))) return;
  await inventory.importJson(await new File(uri).text());
  resetSession();
  const { furniture, items } = inventory.getSnapshot();
  return { text: `Inventaire restauré : ${plural(furniture.length, 'meuble')}, ${plural(items.length, 'objet')}` };
}

function confirmReplace(inventory: Inventory, fileName: string): Promise<boolean> {
  const { furniture, boxes, items } = inventory.getSnapshot();
  const photos = furniture.filter(({ photo }) => photo).length;
  const current = `${plural(furniture.length, 'meuble')}, ${plural(boxes.length, 'boîte')}, ${plural(items.length, 'objet')} et ${plural(photos, 'photo')}`;
  return new Promise((resolve) => {
    Alert.alert(
      'Remplacer tout l’inventaire ?',
      `Le contenu actuel (${current}) sera effacé et remplacé par « ${fileName} ». À la prochaine synchro, tes autres appareils reviendront eux aussi à cette sauvegarde. Tu ne pourras pas annuler.`,
      [
        { text: 'Garder l’actuel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Tout remplacer', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
