import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { Button, IconButton } from '../components/Button';
import { BackupCard } from '../components/BackupCard';
import { DuplicatesCard } from '../components/DuplicatesCard';
import { FurnitureGrid } from '../components/FurnitureGrid';
import { EmptyCard } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { plural } from '../labels';
import { useSnapshot } from '../state/InventoryProvider';
import { useGo, useOpen } from '../state/navigation';
import { colors } from '../theme';

export function GarageScreen() {
  const snapshot = useSnapshot();
  const router = useRouter();
  const open = useOpen();
  const { go } = useGo();
  const count = snapshot.furniture.length;
  const addFurniture = () => go(() => router.push('/meuble/formulaire'));

  return (
    <Screen>
      <Header
        title="Le garage"
        sub={count ? `${plural(count, 'meuble')}, rangé${count > 1 ? 's' : ''} par mur` : 'Aucun meuble pour l’instant'}
        right={<IconButton icon="settings" label="Réglages, synchro et sauvegarde" color={colors.white} onPress={() => go(() => router.push('/reglages'))} />}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {count === 0 ? (
          <EmptyCard
            title="Ajoute ton premier meuble"
            text="Armoire, étagère, établi, bloc à tiroirs : chaque meuble reçoit une lettre, et chaque étagère un numéro."
            action="Ajouter un meuble"
            onPress={addFurniture}
          />
        ) : (
          <>
            <DuplicatesCard />
            <BackupCard />
            <FurnitureGrid snapshot={snapshot} onOpen={(f) => open.shelf({ furnitureId: f.id, slot: 1 })} />
            <Button label="Ajouter un meuble" variant="outline" big onPress={addFurniture} />
            {snapshot.boxes.length > 0 && <Button label="Imprimer les étiquettes des boîtes" variant="outline" big onPress={() => go(() => router.push('/etiquettes'))} />}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { gap: 20, padding: 16, paddingBottom: 108 } });
