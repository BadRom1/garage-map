import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { readBoxCode, type BoxCode } from '../../domain/boxCode';
import { findBox } from '../../domain/places';
import type { Box } from '../../domain/types';
import { Button } from '../components/Button';
import { CodeScanner } from '../components/CodeScanner';
import { Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { scanProblem } from '../scan';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { boxHref, useGo } from '../state/navigation';

/** Lit une étiquette et mène à sa boîte, sans jamais rien modifier. `initialCode` : déjà lue par une autre appli. */
export function ScanScreen({ initialCode = null }: { initialCode?: string | null }) {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const [code, setCode] = useState(() => (initialCode === null ? null : readBoxCode(initialCode)));
  const box = code?.type === 'box' ? findBox(snapshot, code.id) : null;

  return (
    <Screen>
      <Header title="Scanner une boîte" onBack={() => go(() => router.back())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        {!code && <CodeScanner hint="Vise l’étiquette collée sur la boîte." purpose="lire l’étiquette d’une boîte" onCode={(text) => setCode(readBoxCode(text))} />}
        {/* Ce lien remplace cet écran : Retour ne repasse pas par l’appareil photo. */}
        {box && <Redirect href={boxHref(box)} />}
        {code && !box && (
          <>
            <Problem code={code} />
            <Button label="Scanner une autre étiquette" big onPress={() => setCode(null)} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Problem({ code }: { code: BoxCode }) {
  const inventory = useInventory();
  /** undefined tant qu’on ne sait pas. */
  const [removed, setRemoved] = useState<Box | null | undefined>(code.type === 'box' ? undefined : null);
  useEffect(() => {
    if (code.type === 'box') inventory.getRemovedBox(code.id).then(setRemoved, () => setRemoved(null));
  }, [inventory, code]);
  if (removed === undefined) return null;
  const { title, text } = scanProblem(code, removed);
  return (
    <Card style={styles.card}>
      <Txt size={20} weight="bold" accessibilityRole="header" accessibilityLiveRegion="polite">
        {title}
      </Txt>
      <Txt>{text}</Txt>
    </Card>
  );
}

const styles = StyleSheet.create({ content: { gap: 16, padding: 16 }, card: { gap: 12 } });
