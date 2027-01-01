import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { Button } from './Button';
import { Card } from './Rows';
import { Txt } from './Txt';

/** Demande l’appareil photo, puis appelle `onCode` une seule fois. */
export function CodeScanner({ onCode }: { onCode: (code: string) => void }) {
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
        <Txt>Ici, il sert seulement à lire le code de l’autre téléphone. Aucune photo n’est prise.</Txt>
        {permission.canAskAgain ? (
          <Button label="Autoriser l’appareil photo" big onPress={() => void request()} />
        ) : (
          <>
            <Txt>Autorise-le dans les réglages de l’appli, rubrique « Autorisations », puis reviens ici.</Txt>
            <Button label="Ouvrir les réglages de l’appli" big onPress={() => void Linking.openSettings()} />
          </>
        )}
        <Txt>Tu peux aussi inverser les rôles : affiche le code ici et scanne-le avec l’autre téléphone.</Txt>
      </Card>
    );
  }
  if (mountError) return <Txt color={colors.danger}>L’appareil photo ne s’ouvre pas : {mountError}</Txt>;
  return (
    <>
      <Txt accessibilityLiveRegion="polite">Vise le QR code affiché sur l’autre téléphone.</Txt>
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
