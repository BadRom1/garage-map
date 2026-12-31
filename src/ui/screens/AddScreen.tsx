import { useRouter } from 'expo-router';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Keyboard, StyleSheet, View, type TextInput } from 'react-native';
import { cleanName } from '../../domain/names';
import { itemCode } from '../../domain/places';
import { formatDimension, guess } from '../../domain/search';
import { Button, Options } from '../components/Button';
import { Field } from '../components/Field';
import { Card, CodeTag, EmptyCard, PlaceRow } from '../components/Rows';
import { Footer, Header, Screen } from '../components/Screen';
import { TabBar } from '../components/TabBar';
import { SectionTitle, Txt } from '../components/Txt';
import { boxTitle, furnitureSubtitle, KINDS, resolvePlace } from '../labels';
import { run } from '../state/actions';
import { clearDraft, draftKind, editDraft, nextStep, restoreDraft } from '../state/draft';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo, useOpen } from '../state/navigation';
import { session } from '../state/session';
import { useStore } from '../state/store';
import { colors } from '../theme';

export function AddScreen({ onBack }: { onBack?: () => void }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const open = useOpen();
  const { go, isHere } = useGo();
  const { draft, addPlace, addedIds } = useStore(session, (s) => s);
  const added = useMemo(() => addedIds.flatMap((id) => snapshot.items.find((item) => item.id === id) ?? []), [addedIds, snapshot]);

  const spot = addPlace && resolvePlace(snapshot, addPlace);
  const name = cleanName(draft.text);
  const understood = guess(name);
  const kind = draftKind(draft);
  const [isKindAsked, setIsKindAsked] = useState(false);
  const choosePlace = () => go(() => router.push('/choisir'));

  const input = useRef<ComponentRef<typeof TextInput>>(null);
  /** Le champ garde le focus quand l'utilisateur ferme le clavier : focus() seul ne le rouvrirait pas. */
  const keepTyping = () => {
    if (input.current?.isFocused() && Keyboard.isVisible()) return;
    input.current?.blur();
    input.current?.focus();
  };

  const save = () => {
    const step = nextStep(draft, spot && addPlace);
    if (step === 'place') return choosePlace();
    if (step === 'kind') return setIsKindAsked(true);
    if (step === 'nothing' || !spot || !addPlace || !kind) return;
    void run('add-item', async () => {
      const { id, undo } = await inventory.addItem(name, kind, addPlace);
      const now = session.get();
      session.set({ draft: clearDraft(now.draft, draft), addedIds: [id, ...now.addedIds] });
      setIsKindAsked(false);
      if (isHere()) keepTyping();
      return {
        text: `${name} : rangé en ${spot.where}`,
        undo,
        restore: () => {
          const now = session.get();
          session.set({ addedIds: now.addedIds.filter((x) => x !== id), draft: restoreDraft(now.draft, draft) });
        },
      };
    });
  };

  return (
    <Screen>
      <Header title="Ajouter" onBack={onBack} />
      {snapshot.furniture.length === 0 ? (
        <View style={[styles.fill, styles.content]}>
          <EmptyCard
            title="Il faut d’abord un meuble"
            text="Chaque objet se range sur une étagère ou dans une boîte. Décris un premier meuble pour commencer."
            action="Ajouter un meuble"
            onPress={() => go(() => router.push('/meuble/formulaire'))}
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
                    <CodeTag code={spot.code} />
                    <Txt size={15} numberOfLines={2} style={styles.fill}>
                      {spot.box ? boxTitle(spot.box) : furnitureSubtitle(spot.furniture)}
                    </Txt>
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
                ref={input}
                label="Écris-le comme tu le dirais"
                placeholder="mèche béton 12x160"
                value={draft.text}
                onChangeText={(text) => {
                  session.set({ draft: editDraft(session.get().draft, text) });
                  setIsKindAsked(false);
                }}
                returnKeyType="done"
                submitBehavior="submit"
                onSubmitEditing={save}
              />
              {!!name && (
                <>
                  <View style={styles.kind}>
                    <Txt size={15} weight="semibold" color={isKindAsked && !kind ? colors.danger : colors.ink} accessibilityLiveRegion="polite">
                      {kind ? 'Type d’objet' : isKindAsked ? 'Choisis d’abord le type de cet objet' : 'Type d’objet, à choisir'}
                    </Txt>
                    <Options about="Type d’objet" options={KINDS} value={kind} onChange={(value) => session.set({ draft: { ...draft, kind: value } })} />
                    {!understood.kind && <Txt size={15}>Fourniture : ce qu’on pose (vis, câble). Consommable : ce qui s’use ou se vide (lame, colle).</Txt>}
                  </View>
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
      {!!name && snapshot.furniture.length > 0 && (
        <Footer>
          <Button label={spot ? `Ranger en ${spot.where}` : 'Choisir où le ranger'} big onPress={save} />
        </Footer>
      )}
      {onBack && <TabBar active="ajouter" stacked />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24 },
  form: { gap: 10 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 2, paddingHorizontal: 12 },
  kind: { gap: 4 },
  understood: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.soft },
});
