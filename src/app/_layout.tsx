import { Barlow_400Regular } from '@expo-google-fonts/barlow/400Regular';
import { Barlow_500Medium } from '@expo-google-fonts/barlow/500Medium';
import { Barlow_600SemiBold } from '@expo-google-fonts/barlow/600SemiBold';
import { Barlow_700Bold } from '@expo-google-fonts/barlow/700Bold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { getAndroidId, getInstallationTimeAsync, nativeApplicationVersion } from 'expo-application';
import { randomUUID } from 'expo-crypto';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { openExpoDb, openExpoLocalDb } from '../storage/expoDb';
import { openExpoPhotos } from '../storage/expoPhotos';
import { openInventory } from '../storage/sqliteInventory';
import { androidDiscovery, createAndroidTransport } from '../sync/androidTransport';
import { openAutoSync } from '../sync/autoSync';
import { systemClock } from '../sync/clock';
import { expoCrypto } from '../sync/expoCrypto';
import { createSynchronizer } from '../sync/synchronizer';
import { AutoSyncHost } from '../ui/components/AutoSyncHost';
import { Button } from '../ui/components/Button';
import { PhotoRecovery } from '../ui/components/PhotoRecovery';
import { ToastHost } from '../ui/components/ToastHost';
import { Txt } from '../ui/components/Txt';
import { InventoryProvider, type Services } from '../ui/state/InventoryProvider';
import { quiet, SCROLL_MS } from '../ui/state/quiet';
import { colors } from '../ui/theme';
import { fetchLatest } from '../update/github';
import { createUpdates } from '../update/updates';

export const unstable_settings = { anchor: '(tabs)' };

/** Change avec le téléphone, et à chaque réinstallation : une base remise par Android peut être en retard sur la synchro. Une mise à jour ne le change pas. */
async function readPhoneId(): Promise<string | null> {
  const androidId = getAndroidId();
  return androidId ? `${androidId}:${(await getInstallationTimeAsync()).getTime()}` : null;
}

async function openServices(): Promise<Services> {
  const inventory = await openInventory(await openExpoDb(), {
    newId: randomUUID,
    now: Date.now,
    phoneId: await readPhoneId(),
    photos: openExpoPhotos(),
    openLocalDb: openExpoLocalDb,
  });
  const transport = createAndroidTransport();
  const autoSync = await openAutoSync({
    replica: {
      ...inventory,
      async merge(lines) {
        if (lines.length) await quiet.wait();
        return inventory.merge(lines);
      },
      // Une image qui arrive remplace un dessin, de hauteur différente.
      async addPhoto(photo, bytes) {
        await quiet.wait();
        return inventory.addPhoto(photo, bytes);
      },
    },
    transport,
    discovery: androidDiscovery,
    crypto: expoCrypto,
    clock: systemClock,
  });
  const updates = createUpdates({ version: nativeApplicationVersion, fetchLatest, now: Date.now });
  return { inventory, autoSync, updates, synchronizer: createSynchronizer(inventory, transport, expoCrypto, autoSync.membership) };
}

export default function RootLayout() {
  const [loaded, error] = useFonts({ Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold, Barlow_700Bold, BarlowCondensed_700Bold });
  // Sans ses polices, l'appli reste utilisable avec celle du système.
  if (!loaded && !error) return <View style={styles.cover} />;
  return (
    <View style={styles.cover} onTouchStart={() => quiet.touch(true)} onTouchEnd={() => quiet.touch(false)} onTouchCancel={() => quiet.touch(false, SCROLL_MS)}>
      <StatusBar style="light" />
      <InventoryProvider open={openServices}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
        <ToastHost />
        <AutoSyncHost />
        <PhotoRecovery />
      </InventoryProvider>
    </View>
  );
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={[styles.cover, styles.error]}>
      <Txt size={24} weight="bold" color={colors.white} accessibilityRole="header">
        L’appli a rencontré un problème
      </Txt>
      <Txt color={colors.white}>{error.message}</Txt>
      <Button label="Réessayer" variant="light" onPress={() => void retry()} />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { flex: 1, backgroundColor: colors.teal },
  error: { justifyContent: 'center', gap: 16, padding: 24 },
});
