import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { findDuplicates, shelfCode } from '../../domain/places';
import type { Box } from '../../domain/types';
import { Button } from '../components/Button';
import { NameForm } from '../components/NameForm';
import { Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { SectionTitle, Txt } from '../components/Txt';
import { boxTitle, furnitureSubtitle } from '../labels';
import { run } from '../state/actions';
import { useBack, useFrozen } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

export function DuplicatesScreen() {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const [openBoxId, setOpenBoxId] = useState<string | null>(null);
  const snapshot = useFrozen(useSnapshot(), openBoxId !== null);
  useBack(openBoxId !== null, () => setOpenBoxId(null));
  const { furniture, boxes } = useMemo(() => findDuplicates(snapshot), [snapshot]);
  const nextNumber = Math.max(0, ...snapshot.boxes.map(({ number }) => number)) + 1;

  const renumber = (box: Box, text: string) =>
    void run(`number:${box.id}`, async () => {
      const number = Number(text);
      const undo = await inventory.setBoxNumber(box.id, number);
      setOpenBoxId(null);
      return { text: `${box.name} : boîte ${number}`, undo };
    });

  return (
    <Screen>
      <Header title="Étiquettes en double" onBack={() => go(() => router.back())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <Txt>
          {furniture.length || boxes.length
            ? 'Chaque téléphone a donné la même étiquette de son côté. Change l’une des deux, puis corrige-la aussi dans le garage. L’autre téléphone suivra à la prochaine synchro.'
            : 'Il n’y a plus d’étiquette en double.'}
        </Txt>
        {furniture.map((group) => (
          <View key={group[0].letter}>
            <SectionTitle>{`Meubles ${group[0].letter}`}</SectionTitle>
            <Card style={styles.card}>
              {group.map((f, i) => (
                <View key={f.id} style={[styles.entry, i > 0 && styles.next]}>
                  <Txt weight="semibold">{furnitureSubtitle(f)}</Txt>
                  <Button
                    label="Changer la lettre"
                    variant="outline"
                    accessibilityLabel={`Changer la lettre du meuble ${f.letter}, ${furnitureSubtitle(f)}`}
                    onPress={() => go(() => router.push({ pathname: '/meuble/formulaire', params: { id: f.id } }))}
                  />
                </View>
              ))}
            </Card>
          </View>
        ))}
        {boxes.map((group) => (
          <View key={group[0].number}>
            <SectionTitle>{`Boîtes ${group[0].number}`}</SectionTitle>
            <Card style={styles.card}>
              {group.map((box, i) => (
                <View key={box.id} style={[styles.entry, i > 0 && styles.next]}>
                  <Txt weight="semibold">
                    {box.name}, rangée en {shelfCode(snapshot, box.place)}
                  </Txt>
                  {openBoxId === box.id ? (
                    <NameForm
                      label="Nouveau numéro"
                      initial={String(nextNumber)}
                      keyboardType="number-pad"
                      submitLabel="Enregistrer"
                      cancelLabel="Annuler le changement de numéro"
                      onSubmit={(text) => renumber(box, text)}
                      onCancel={() => setOpenBoxId(null)}
                    />
                  ) : (
                    <Button label="Changer le numéro" variant="outline" accessibilityLabel={`Changer le numéro de ${boxTitle(box)}`} onPress={() => setOpenBoxId(box.id)} />
                  )}
                </View>
              ))}
            </Card>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 20, padding: 16 },
  card: { gap: 12 },
  entry: { gap: 8 },
  next: { paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
});
