import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { Button } from './Button';
import { Card } from './Rows';
import { Txt } from './Txt';

type Props = { /** Ce qu’il faut viser. */ hint: string; /** À quoi sert l’appareil photo. */ purpose: string; /** Que faire sans lui. */ fallback?: string; onCode: (code: string) => void };

/** Demande l’appareil photo, puis appelle `onCode` une seule fois. */
export function CodeScanner({ hint, purpose, fallback, onCode }: Props) {
  const [permission, request, refresh] = useCameraPermissions({ request: true });
  const [mountError, setMountError] = useState<string | null>(null);
  const isRead = useRef(false);

  // L’autorisation a pu être donnée dans les réglages du téléphone.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  if (!permission) return <ActivityIndicator size="large" color={colors.teal} />;
  if (!permission.granted) {
    return (
      <Card style={styles.card}>
        <Txt size={18} weight="bold" accessibilityRole="header">
          L’appareil photo est bloqué
        </Txt>
        <Txt>Ici, il sert seulement à {purpose}. Aucune photo n’est prise.</Txt>
        {permission.canAskAgain ? (
          <Button label="Autoriser l’appareil photo" big onPress={() => void request()} />
        ) : (
          <>
            <Txt>Autorise-le dans les réglages de l’appli, rubrique « Autorisations », puis reviens ici.</Txt>
            <Button label="Ouvrir les réglages de l’appli" big onPress={() => void Linking.openSettings()} />
          </>
        )}
        {!!fallback && <Txt>{fallback}</Txt>}
      </Card>
    );
  }
  if (mountError) return <Txt color={colors.danger}>L’appareil photo ne s’ouvre pas : {mountError}</Txt>;
  return (
    <>
      <Txt accessibilityLiveRegion="polite">{hint}</Txt>
      <View style={styles.frame} accessible accessibilityLabel="Image de l’appareil photo">
        <CameraView
          style={styles.camera}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onMountError={({ message }) => setMountError(message)}
          onBarcodeScanned={({ data }) => {
            if (isRead.current) return;
            isRead.current = true;
            onCode(data);
          }}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  frame: { aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.ink },
  camera: { flex: 1 },
});
