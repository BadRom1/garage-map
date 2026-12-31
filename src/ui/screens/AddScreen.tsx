import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { itemCode } from '../../domain/places';
import { formatDimension, guess } from '../../domain/search';
import { Button, Options } from '../components/Button';
import { Field } from '../components/Field';
import { Card, CodeTag, EmptyCard, PlaceRow } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { TabBar } from '../components/TabBar';
import { SectionTitle, Txt } from '../components/Txt';
import { boxTitle, capital, furnitureSubtitle, resolvePlace } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useOpen } from '../state/navigation';
import { session } from '../state/session';
import { useStore } from '../state/store';
import { colors } from '../theme';

const KINDS = [
  { value: true, label: 'Outil' },
  { value: false, label: 'Consommable' },
];

export function AddScreen({ onBack }: { onBack?: () => void }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const open = useOpen();
  const { draft, draftIsTool, addPlace, addedIds } = useStore(session, (s) => s);
  const added = useMemo(() => addedIds.flatMap((id) => snapshot.items.find((item) => item.id === id) ?? []), [addedIds, snapshot]);

  const spot = addPlace && resolvePlace(snapshot, addPlace);
  const name = capital(draft.trim());
  const understood = guess(name);
  const isTool = draftIsTool ?? understood.isTool;
  const choosePlace = () => router.push('/choisir');

  const save = () => {
    if (!name) return;
    if (!spot || !addPlace) return choosePlace();
    void run('add-item', async () => {
      const { id, undo } = await inventory.addItem(name, isTool, addPlace);
      session.set({ draft: '', draftIsTool: null, addedIds: [id, ...session.get().addedIds] });
      return {
        text: `${name} : rangé en ${spot.where}`,
        undo,
        restore: () => {
          const now = session.get();
          // Une saisie commencée depuis ne doit pas être écrasée.
          session.set({ addedIds: now.addedIds.filter((x) => x !== id), ...(now.draft.trim() ? {} : { draft, draftIsTool }) });
        },
      };
    });
  };

  return (
    <Screen>
      <Header title="Ajouter" sub="L’emplacement reste le même d’un ajout à l’autre" onBack={onBack} />
      {snapshot.furniture.length === 0 ? (
        <View style={[styles.fill, styles.content]}>
          <EmptyCard
            title="Il faut d’abord un meuble"
            text="Chaque objet se range sur une étagère ou dans une boîte. Décris un premier meuble pour commencer."
            action="Ajouter un meuble"
            onPress={() => router.push('/meuble/formulaire')}
          />
        </View>
      ) : (
        <FlatList
          style={styles.fill}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          data={added}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <View style={styles.form}>
              <Card style={styles.place}>
                {spot ? (
                  <>
                    <CodeTag code={spot.code} size={32} />
                    <View style={styles.fill}>
                      {spot.box && <Txt weight="bold">{boxTitle(spot.box)}</Txt>}
                      <Txt size={15}>{furnitureSubtitle(spot.furniture)}</Txt>
                    </View>
                    <Button label="Changer" variant="link" accessibilityLabel="Changer d’emplacement" onPress={choosePlace} />
                  </>
                ) : (
                  <>
                    <Txt style={styles.fill}>Où vas-tu le ranger ?</Txt>
                    <Button label="Choisir" accessibilityLabel="Choisir l’emplacement" onPress={choosePlace} />
                  </>
                )}
              </Card>
              <Field
                label="Écris-le comme tu le dirais"
                placeholder="mèche béton 12x160"
                value={draft}
                onChangeText={(text) => session.set({ draft: text })}
                returnKeyType="done"
                submitBehavior="submit"
                onSubmitEditing={save}
                style={styles.input}
              />
              {!!name && (
                <>
                  <View style={styles.understood}>
                    <Txt weight="semibold">Compris par l’appli</Txt>
                    <View style={styles.chips}>
                      {[understood.categoryLabel, ...understood.dimensions.map(formatDimension), ...understood.fractions].map((chip, i) => (
                        <View key={i} style={styles.chip}>
                          <Txt weight="medium">{chip}</Txt>
                        </View>
                      ))}
                    </View>
                  </View>
                  <Options about="Type d’objet" options={KINDS} value={isTool} onChange={(value) => session.set({ draftIsTool: value })} />
                  <Button label={spot ? `Ranger en ${spot.where}` : 'Choisir où le ranger'} big onPress={save} />
                </>
              )}
              {added.length > 0 && <SectionTitle>Ajoutés à l’instant</SectionTitle>}
            </View>
          }
          renderItem={({ item, index }) => (
            <PlaceRow name={item.name} code={itemCode(snapshot, item)} onPress={() => open.item(snapshot, item)} first={index === 0} last={index === added.length - 1} />
          )}
        />
      )}
      {onBack && <TabBar active="ajouter" stacked />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 108 },
  form: { gap: 16 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  input: { minHeight: 56, borderRadius: 14 },
  understood: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.soft },
});
