import { createContext, use, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { BackupStatus, Inventory } from '../../domain/inventory';
import type { Updates, UpdateStatus } from '../../domain/release';
import type { AutoSync, AutoSyncStatus, Synchronizer } from '../../domain/synchronizer';
import type { Snapshot } from '../../domain/types';
import { Button } from '../components/Button';
import { Txt } from '../components/Txt';
import { colors } from '../theme';
import { errorText } from './actions';

/** Ce que `src/app` fournit à l’interface. */
export type Services = { inventory: Inventory; synchronizer: Synchronizer; autoSync: AutoSync; updates: Updates };

const ServicesContext = createContext<Services | null>(null);

type Opening = { services: Services } | { error: string } | null;

/** `open` vient de `src/app`, seul à connaître le stockage. Elle doit garder la même identité d'un rendu à l'autre. */
export function InventoryProvider({ open, children }: { open: () => Promise<Services>; children: ReactNode }) {
  const [opening, setOpening] = useState<Opening>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    open().then(
      (services) => active && setOpening({ services }),
      (error: unknown) => active && setOpening({ error: errorText(error) }),
    );
    return () => {
      active = false;
    };
  }, [attempt, open]);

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
  return <ServicesContext value={opening.services}>{children}</ServicesContext>;
}

function useServices(): Services {
  const services = use(ServicesContext);
  if (!services) throw new Error('InventoryProvider manquant');
  return services;
}

export const useInventory = (): Inventory => useServices().inventory;
export const useSynchronizer = (): Synchronizer => useServices().synchronizer;
export const useAutoSync = (): AutoSync => useServices().autoSync;
export const useUpdates = (): Updates => useServices().updates;

export function useSyncStatus(): AutoSyncStatus {
  const autoSync = useAutoSync();
  return useSyncExternalStore(autoSync.subscribe, autoSync.getStatus);
}

export function useUpdateStatus(): UpdateStatus {
  const updates = useUpdates();
  return useSyncExternalStore(updates.subscribe, updates.getStatus);
}

export function useSnapshot(): Snapshot {
  const inventory = useInventory();
  return useSyncExternalStore(
    (listener) => inventory.subscribe(listener),
    () => inventory.getSnapshot(),
  );
}

export function useBackupStatus(): BackupStatus {
  const inventory = useInventory();
  return useSyncExternalStore(
    (listener) => inventory.subscribe(listener),
    () => inventory.getBackupStatus(),
  );
}

export function useRecentIds(): readonly string[] {
  const inventory = useInventory();
  return useSyncExternalStore(
    (listener) => inventory.subscribe(listener),
    () => inventory.getRecentIds(),
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.teal },
});
