import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { findFurniture } from '../../domain/places';
import type { Furniture } from '../../domain/types';
import { Button } from '../components/Button';
import { FurniturePhoto } from '../components/FurniturePhoto';
import { Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { slotWord } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { addPhoto, PHOTO_KEY, type PhotoSource } from '../state/photo';
import { colors } from '../theme';

export function PhotoScreen({ furnitureId }: { furnitureId: string }) {
  const furniture = findFurniture(useSnapshot(), furnitureId);
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  return (
    <Screen>
      <Header title={furniture ? `Photo du meuble ${furniture.letter}` : 'Meuble introuvable'} onBack={() => go(() => router.back())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>{furniture ? <Content furniture={furniture} /> : <Txt>Ce meuble n’existe plus.</Txt>}</ScrollView>
    </Screen>
  );
}

function Content({ furniture }: { furniture: Furniture }) {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const [isPreparing, setIsPreparing] = useState(false);
  const [brokenId, setBrokenId] = useState<string | null>(null);
  const { photo } = furniture;
  const uri = photo && inventory.getPhotoUri(photo);
  const slots = furniture.kind === 'drawers' ? 'tiroirs' : 'étagères';

  const add = (source: PhotoSource) =>
    void run(PHOTO_KEY, async () => {
      try {
        return await addPhoto(inventory, furniture.id, source, () => setIsPreparing(true));
      } finally {
        setIsPreparing(false);
      }
    });
  const remove = () =>
    void run(PHOTO_KEY, async () => ({ undo: await inventory.removePhoto(furniture.id), text: `Meuble ${furniture.letter} : photo supprimée` }));
  const trace = (slot: number) => router.push({ pathname: '/meuble/tracer', params: { id: furniture.id, etagere: String(slot) } });

  if (isPreparing) {
    return (
      <Card style={styles.card}>
        <ActivityIndicator size="large" color={colors.teal} />
        <Txt accessibilityLiveRegion="polite" style={styles.center}>
          Préparation de la photo…
        </Txt>
      </Card>
    );
  }
  const traced = photo ? Object.keys(photo.frames).filter((slot) => Number(slot) <= furniture.slots).length : 0;
  return (
    <>
      {!photo && (
        <Card style={styles.card}>
          <Txt>Prends le meuble de face, en entier. Tu traceras ensuite un cadre autour de chacun de ses {slots}, et la photo remplacera le dessin.</Txt>
        </Card>
      )}
      {photo && !uri && (
        <Card style={styles.card}>
          <Txt>La photo de ce meuble n’est pas encore sur ce téléphone. Elle arrivera à la prochaine synchro.</Txt>
        </Card>
      )}
      {photo && uri && photo.id === brokenId && (
        <Card style={styles.card}>
          <Txt>Cette photo ne s’affiche pas. Prends-en une autre.</Txt>
        </Card>
      )}
      {photo && uri && photo.id !== brokenId && (
        <>
          <FurniturePhoto uri={uri} photo={photo} furniture={furniture} litSlot={null} onPick={(slot) => go(() => trace(slot))} onBroken={() => setBrokenId(photo.id)} />
          <Txt style={styles.center}>
            {traced} sur {slotWord(furniture, furniture.slots)} avec un cadre.
          </Txt>
          <Button label={traced ? `Corriger les ${slots}` : `Tracer les ${slots}`} big onPress={() => go(() => trace(1))} />
        </>
      )}
      <View style={styles.actions}>
        <Button label={photo ? 'Prendre une autre photo' : 'Prendre une photo'} variant={photo ? 'outline' : 'primary'} big onPress={() => add('camera')} />
        <Button label="Choisir dans la galerie" variant="outline" big onPress={() => add('library')} />
        {photo && <Button label="Supprimer la photo" variant="outline" big onPress={remove} />}
      </View>
      {photo && <Txt color={colors.muted}>Une autre photo n’aura pas les mêmes cadres : il faudra les retracer.</Txt>}
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, padding: 16 },
  card: { gap: 12 },
  center: { textAlign: 'center' },
  actions: { gap: 10 },
});
