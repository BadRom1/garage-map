import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { shelfCode } from '../../domain/places';
import { Button, ripple } from '../components/Button';
import { Icon } from '../components/Icon';
import { blockEdge, CodeTag } from '../components/Rows';
import { Footer, Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { boxTitle, plural } from '../labels';
import { run } from '../state/actions';
import { useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { printStickers } from '../state/print';
import { PER_SHEET, sheetCount } from '../stickers';
import { colors } from '../theme';

export function StickersScreen() {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const { boxes } = snapshot;
  const [pickedIds, setPickedIds] = useState<ReadonlySet<string>>(() => new Set(boxes.map(({ id }) => id)));
  // Une synchro peut avoir supprimé une boîte cochée.
  const picked = boxes.filter(({ id }) => pickedIds.has(id));

  const toggle = (id: string) => {
    const next = new Set(pickedIds);
    if (!next.delete(id)) next.add(id);
    setPickedIds(next);
  };

  return (
    <Screen>
      <Header title="Étiquettes des boîtes" onBack={() => go(() => router.back())} />
      <FlatList
        style={styles.fill}
        contentContainerStyle={styles.content}
        data={boxes}
        extraData={pickedIds}
        keyExtractor={({ id }) => id}
        ListHeaderComponent={
          <View style={styles.top}>
            <Txt>
              Colle une étiquette sur chaque boîte : son QR code, lu depuis l’écran « Chercher », montre ce qu’elle contient. Il reste valable si la boîte change de nom, de numéro ou de place, et sur tous tes
              appareils synchronisés.
            </Txt>
            <Txt>Une feuille A4 contient {PER_SHEET} étiquettes, à découper. Imprime à 100 %, sans réduire.</Txt>
            <View style={styles.buttons}>
              <Button label="Tout cocher" variant="outline" style={styles.button} onPress={() => setPickedIds(new Set(boxes.map(({ id }) => id)))} />
              <Button label="Tout décocher" variant="outline" style={styles.button} onPress={() => setPickedIds(new Set())} />
            </View>
          </View>
        }
        renderItem={({ item: box, index }) => {
          const checked = pickedIds.has(box.id);
          const code = shelfCode(snapshot, box.place);
          return (
            <Pressable
              onPress={() => toggle(box.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={`${boxTitle(box)}, rangée en ${code}`}
              android_ripple={ripple}
              style={[styles.row, blockEdge(index === 0, index === boxes.length - 1)]}>
              <View style={[styles.check, checked && styles.checked]}>{checked && <Icon name="check" size={20} color={colors.white} width={3} />}</View>
              <Txt weight="semibold" style={styles.fill}>
                {boxTitle(box)}
              </Txt>
              <CodeTag code={code} />
            </Pressable>
          );
        }}
      />
      <Footer atBottom>
        {picked.length ? (
          <Button label={`Imprimer ${plural(picked.length, 'étiquette')} (${plural(sheetCount(picked.length), 'feuille')})`} big onPress={() => void run('print', () => printStickers(picked))} />
        ) : (
          <Txt style={styles.none}>Coche au moins une boîte.</Txt>
        )}
      </Footer>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16 },
  top: { gap: 12, marginBottom: 16 },
  buttons: { flexDirection: 'row', gap: 12 },
  button: { flex: 1 },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: colors.white },
  check: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.border, borderRadius: 6 },
  checked: { borderColor: colors.teal, backgroundColor: colors.teal },
  none: { minHeight: 56, textAlign: 'center', textAlignVertical: 'center' },
});
