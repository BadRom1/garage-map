import { nativeApplicationVersion } from 'expo-application';
import { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { run } from '../state/actions';
import { useUpdates, useUpdateStatus } from '../state/InventoryProvider';
import { download } from '../state/update';
import { Button } from './Button';
import { Card } from './Rows';
import { Txt } from './Txt';

/** Cherche une nouvelle version à l’ouverture et au retour dans l’appli. Rien s’il n’y en a pas. */
export function UpdateCard() {
  const updates = useUpdates();
  const { available, isHidden } = useUpdateStatus();

  useEffect(() => {
    void updates.checkIfDue();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void updates.checkIfDue();
    });
    return () => subscription.remove();
  }, [updates]);

  if (!available || isHidden) return null;
  return (
    <Card style={styles.card}>
      <Txt weight="bold" accessibilityRole="header">
        Nouvelle version {available.version}
      </Txt>
      <Txt>Tu as la {nativeApplicationVersion}. Mets à jour tous tes appareils en même temps, sinon ils risquent de ne plus se synchroniser.</Txt>
      <View style={styles.buttons}>
        <Button label="Télécharger" accessibilityLabel={`Télécharger la version ${available.version}`} style={styles.button} onPress={() => void run('update', () => download(available))} />
        <Button label="Plus tard" variant="light" accessibilityLabel="Plus tard, à la prochaine ouverture de l’appli" style={styles.button} onPress={updates.hide} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 12 }, buttons: { flexDirection: 'row', gap: 12 }, button: { flex: 1 } });
