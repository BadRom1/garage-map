import { randomUUID } from 'expo-crypto';
import { createContext, use, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Inventory } from '../../domain/inventory';
import type { Snapshot } from '../../domain/types';
import { openExpoDb } from '../../storage/expoDb';
import { openInventory } from '../../storage/sqliteInventory';
import { Button } from '../components/Button';
import { Txt } from '../components/Txt';
import { colors } from '../theme';
import { errorText } from './actions';

const InventoryContext = createContext<Inventory | null>(null);

type Opening = { inventory: Inventory } | { error: string } | null;

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [opening, setOpening] = useState<Opening>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    openExpoDb()
      .then((db) => openInventory(db, { newId: randomUUID, now: Date.now }))
      .then(
        (inventory) => active && setOpening({ inventory }),
        (error: unknown) => active && setOpening({ error: errorText(error) }),
      );
    return () => {
      active = false;
    };
  }, [attempt]);

  if (!opening) return <View style={styles.cover} />;
  if ('error' in opening) {
    return (
      <View style={styles.cover}>
        <Txt size={24} weight="bold" color={colors.white} accessibilityRole="header">
          L’inventaire ne s’ouvre pas
        </Txt>
        <Txt color={colors.white}>{opening.error}</Txt>
        <Button
          label="Réessayer"
          variant="light"
          onPress={() => {
            setOpening(null);
            setAttempt((n) => n + 1);
          }}
        />
      </View>
    );
  }
  return <InventoryContext value={opening.inventory}>{children}</InventoryContext>;
}

export function useInventory(): Inventory {
  const inventory = use(InventoryContext);
  if (!inventory) throw new Error('InventoryProvider manquant');
  return inventory;
}

export function useSnapshot(): Snapshot {
  const inventory = useInventory();
  return useSyncExternalStore(
    (listener) => inventory.subscribe(listener),
    () => inventory.getSnapshot(),
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.teal },
});
