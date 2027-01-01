import { nativeApplicationVersion } from 'expo-application';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/Button';
import { Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { run } from '../state/actions';
import { restoreBackup, shareBackup } from '../state/backup';
import { useNow } from '../state/clock';
import { useBackupStatus, useInventory, useSnapshot } from '../state/InventoryProvider';
import { backupText, photosText } from '../labels';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

export function SettingsScreen() {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const photos = photosText(useSnapshot());
  const { savedAt } = useBackupStatus();
  const now = useNow();
  return (
    <Screen>
      <Header title="Réglages" onBack={() => go(() => router.back())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        <Card style={styles.card}>
          <Txt size={18} weight="bold" accessibilityRole="header">
            Synchro
          </Txt>
          <Txt>Une fois associés, tes appareils se mettent d’accord tout seuls quand l’appli est ouverte, sur le même Wi-Fi. Rien ne passe par Internet.</Txt>
          <Button label="Synchro entre appareils" big onPress={() => go(() => router.push('/synchro'))} />
        </Card>
        <Card style={styles.card}>
          <Txt size={18} weight="bold" accessibilityRole="header">
            Sauvegarde
          </Txt>
          <Txt>
            Android peut copier ton inventaire sur ton compte Google, et l’inventaire avec ses photos vers un nouveau téléphone. Il ne met pas les photos sur ton compte Google, et ne copie pas la clé de ton groupe.
          </Txt>
          <Txt>Garde aussi un fichier ailleurs, par exemple dans ton Drive ou dans un message à toi-même.{photos}</Txt>
          <Txt weight="semibold">{backupText(savedAt, now)}</Txt>
          <Button label="Sauvegarder dans un fichier" big onPress={() => void run('backup', () => shareBackup(inventory))} />
        </Card>
        <Card style={styles.card}>
          <Txt size={18} weight="bold" accessibilityRole="header">
            Restauration
          </Txt>
          <Txt>Remplace tout l’inventaire de ce téléphone par le contenu d’un fichier de sauvegarde. Tes autres appareils suivront à la prochaine synchro.</Txt>
          <Button label="Restaurer une sauvegarde" variant="outline" big onPress={() => void run('backup', () => restoreBackup(inventory))} />
        </Card>
        {!!nativeApplicationVersion && (
          <Txt size={15} color={colors.muted} style={styles.version}>
            Version {nativeApplicationVersion}
          </Txt>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { gap: 16, padding: 16 }, card: { gap: 12 }, version: { textAlign: 'center' } });
