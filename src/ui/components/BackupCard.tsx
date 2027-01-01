import { StyleSheet, View } from 'react-native';
import { needsBackup } from '../../domain/backup';
import { dateText } from '../labels';
import { run } from '../state/actions';
import { shareBackup, snoozeBackup } from '../state/backup';
import { useNow } from '../state/clock';
import { useBackupStatus, useInventory, useSnapshot } from '../state/InventoryProvider';
import { Button } from './Button';
import { Card } from './Rows';
import { Txt } from './Txt';

/** Rien tant que la dernière sauvegarde suffit, ou si le rappel a été reporté. */
export function BackupCard() {
  const inventory = useInventory();
  const snapshot = useSnapshot();
  const status = useBackupStatus();
  const now = useNow();
  if (!needsBackup(snapshot, status, now)) return null;
  return (
    <Card style={styles.card}>
      <Txt weight="bold" accessibilityRole="header">
        Pense à sauvegarder
      </Txt>
      <Txt>
        {status.savedAt === null
          ? 'Aucune sauvegarde n’est encore confirmée sur cet appareil.'
          : `L’inventaire a changé depuis ta dernière sauvegarde, faite ${dateText(status.savedAt, now)}.`}
      </Txt>
      <View style={styles.buttons}>
        <Button label="Sauvegarder" style={styles.button} onPress={() => void run('backup', () => shareBackup(inventory))} />
        <Button label="Plus tard" variant="light" accessibilityLabel="Plus tard, me le rappeler dans une semaine" style={styles.button} onPress={() => void run('backup', () => snoozeBackup(inventory))} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 12 }, buttons: { flexDirection: 'row', gap: 12 }, button: { flex: 1 } });
