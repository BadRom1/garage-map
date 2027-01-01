import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Linking } from 'react-native';
import type { Inventory } from '../../domain/inventory';
import { shrink, type NewImage } from '../../domain/photo';
import { findFurniture } from '../../domain/places';
import type { Done } from './actions';

export type PhotoSource = 'camera' | 'library';

/** La clé de `run` pour tout ce qui passe par ces fichiers : jamais deux à la fois. */
export const PHOTO_KEY = 'photo';

/** Le meuble dont on prend la photo : Android peut fermer l’appli pendant que l’appareil photo est ouvert. */
const waitingFile = () => new File(Paths.cache, 'photo-en-attente.txt');

/** Un échec ne compte pas : `recoverPhoto` repassera à la prochaine ouverture. */
const remove = (entry: File | Directory) => {
  try {
    if (entry.exists) entry.delete();
  } catch (error) {
    console.warn(error);
  }
};

/** Redessine l’image dans un nouveau JPEG : l’orientation est appliquée, et aucune donnée de l’originale (position GPS, date, appareil) n’est recopiée. */
const reencode = (uri: string): Promise<NewImage> =>
  shrink(async ({ side, quality }) => {
    const image = await ImageManipulator.manipulate(uri, { maxWidth: side, maxHeight: side }).renderAsync();
    const saved = await image.saveAsync({ compress: quality, format: SaveFormat.JPEG });
    const file = new File(saved.uri);
    try {
      return { bytes: await file.bytes(), width: saved.width, height: saved.height };
    } finally {
      remove(file);
    }
  });

async function save(inventory: Inventory, furnitureId: string, uri: string): Promise<Done> {
  try {
    const undo = await inventory.setPhoto(furnitureId, await reencode(uri));
    const letter = findFurniture(inventory.getSnapshot(), furnitureId)?.letter ?? '';
    return { text: `Meuble ${letter} : photo enregistrée`, undo };
  } finally {
    remove(new File(uri));
  }
}

async function canUseCamera(): Promise<boolean> {
  const { granted, canAskAgain } = await ImagePicker.requestCameraPermissionsAsync();
  if (granted) return true;
  if (!canAskAgain) {
    Alert.alert('L’appareil photo est bloqué', 'Autorise-le dans les réglages de l’appli, rubrique « Autorisations ». Tu peux aussi choisir une photo dans la galerie.', [
      { text: 'Fermer', style: 'cancel' },
      { text: 'Ouvrir les réglages', onPress: () => void Linking.openSettings() },
    ]);
  }
  return false;
}

/** `onPicked` : la photo est choisie, reste à la préparer. */
export async function addPhoto(inventory: Inventory, furnitureId: string, source: PhotoSource, onPicked: () => void): Promise<Done | void> {
  if (source === 'camera' && !(await canUseCamera())) return;
  const waiting = waitingFile();
  waiting.create({ overwrite: true });
  await waiting.write(furnitureId);
  try {
    const launch = source === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    // Qualité 1 : le fichier est copié tel quel, une seule recompression suffit.
    const picked = await launch({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled) return;
    onPicked();
    return await save(inventory, furnitureId, picked.assets[0].uri);
  } finally {
    remove(waiting);
  }
}

/** À l’ouverture : enregistre la photo prise juste avant qu’Android ferme l’appli, puis efface ce qui reste de l’originale. */
export async function recoverPhoto(inventory: Inventory): Promise<Done | void> {
  const waiting = waitingFile();
  try {
    if (!waiting.exists) return;
    const furnitureId = await waiting.text();
    const picked = await ImagePicker.getPendingResultAsync();
    if (!picked || !('assets' in picked) || !picked.assets?.length) return;
    return await save(inventory, furnitureId, picked.assets[0].uri);
  } finally {
    // Les dossiers temporaires des deux bibliothèques.
    for (const entry of [waiting, new Directory(Paths.cache, 'ImagePicker'), new Directory(Paths.cache, 'ImageManipulator')]) remove(entry);
  }
}
