import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { run } from '../state/actions';
import { restoreBackup, shareBackup } from '../state/backup';
import { useInventory } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';

export function SettingsScreen() {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  return (
    <Screen>
      <Header title="Réglages" onBack={() => go(() => router.back())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <Card style={styles.card}>
          <Txt size={18} weight="bold" accessibilityRole="header">
            Sauvegarde
          </Txt>
          <Txt>L’inventaire n’existe que sur ce téléphone. Garde une copie ailleurs, par exemple dans ton Drive ou dans un message à toi-même.</Txt>
          <Button label="Sauvegarder dans un fichier" big onPress={() => void run('backup', () => shareBackup(inventory))} />
        </Card>
        <Card style={styles.card}>
          <Txt size={18} weight="bold" accessibilityRole="header">
            Restauration
          </Txt>
          <Txt>Remplace tout l’inventaire de ce téléphone par le contenu d’un fichier de sauvegarde.</Txt>
          <Button label="Restaurer une sauvegarde" variant="outline" big onPress={() => void run('backup', () => restoreBackup(inventory))} />
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { gap: 16, padding: 16 }, card: { gap: 12 } });
