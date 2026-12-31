import { Barlow_400Regular } from '@expo-google-fonts/barlow/400Regular';
import { Barlow_500Medium } from '@expo-google-fonts/barlow/500Medium';
import { Barlow_600SemiBold } from '@expo-google-fonts/barlow/600SemiBold';
import { Barlow_700Bold } from '@expo-google-fonts/barlow/700Bold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { randomUUID } from 'expo-crypto';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { openExpoDb } from '../storage/expoDb';
import { openInventory } from '../storage/sqliteInventory';
import { Button } from '../ui/components/Button';
import { ToastHost } from '../ui/components/ToastHost';
import { Txt } from '../ui/components/Txt';
import { InventoryProvider } from '../ui/state/InventoryProvider';
import { colors } from '../ui/theme';

export const unstable_settings = { anchor: '(tabs)' };

const openPhoneInventory = async () => openInventory(await openExpoDb(), { newId: randomUUID, now: Date.now });

export default function RootLayout() {
  const [loaded, error] = useFonts({ Barlow_400Regular, Barlow_500Medium, Barlow_600SemiBold, Barlow_700Bold, BarlowCondensed_700Bold });
  // Sans ses polices, l'appli reste utilisable avec celle du système.
  if (!loaded && !error) return <View style={styles.cover} />;
  return (
    <View style={styles.cover}>
      <StatusBar style="light" />
      <InventoryProvider open={openPhoneInventory}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
        <ToastHost />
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
