import { usePreventRemove, useRouter } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { FurnitureInput } from '../../domain/inventory';
import { cleanName } from '../../domain/names';
import { findFurniture, isValidLetter, MAX_SLOTS, nextLetter } from '../../domain/places';
import type { Furniture, Snapshot } from '../../domain/types';
import { Button, IconButton, Options, ripple } from '../components/Button';
import { Field } from '../components/Field';
import { Footer, Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { slotWord } from '../labels';
import { run } from '../state/actions';
import { useFrozen } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { shelfHref, useGo, useLanding } from '../state/navigation';
import { colors, TOUCH } from '../theme';

const FIRST_ZONES = ['Mur de gauche', 'Mur du fond', 'Mur de droite'];
const KINDS: { value: Furniture['kind']; label: string }[] = [
  { value: 'shelves', label: 'Étagères' },
  { value: 'drawers', label: 'Tiroirs' },
];

function letterError(snapshot: Snapshot, letter: string, own?: Furniture | null): string | null {
  if (letter === own?.letter) return null;
  if (letter === 'M') return 'Pas de meuble M : on le confondrait avec les filetages M6, M8…';
  if (letter && !isValidLetter(letter)) return 'Choisis une lettre de A à Z.';
  const other = snapshot.furniture.find((f) => f.letter === letter);
  return other ? `La lettre ${letter} est déjà prise par « ${other.name} ».` : null;
}

export function FurnitureFormScreen({ furnitureId }: { furnitureId: string | null }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go, isHere } = useGo();
  const newLanding = useLanding();
  const found = furnitureId ? findFurniture(snapshot, furnitureId) : null;
  // Supprimé par l’autre téléphone, il reste à l’écran : enregistrer dira qu’il n’existe plus, au lieu d’en créer un.
  const existing = useFrozen(found, !found);

  const [blank] = useState<FurnitureInput>(() => ({ letter: nextLetter(snapshot), name: '', zone: snapshot.furniture.at(-1)?.zone ?? FIRST_ZONES[0], kind: 'shelves', slots: 6 }));
  const initial: FurnitureInput = existing ?? blank;
  /** Seulement ce qui a été touché ici : le reste suit le meuble, que la synchro peut changer entre-temps. */
  const [edits, setEdits] = useState<Partial<FurnitureInput>>({});
  const input: FurnitureInput = { letter: initial.letter, name: initial.name, zone: initial.zone, kind: initial.kind, slots: initial.slots, ...edits };
  const [submitted, setSubmitted] = useState(false);
  const [left, setLeft] = useState(false);
  const patch = (change: Partial<FurnitureInput>) => setEdits((now) => ({ ...now, ...change }));

  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const zoneY = useRef(0);
  const zoneFocused = useRef(false);
  const revealZone = () => {
    if (zoneFocused.current) scroller.current?.scrollTo({ y: zoneY.current });
  };

  const changed = (Object.keys(edits) as (keyof FurnitureInput)[]).filter((key) => edits[key] !== initial[key]);
  const dirty = changed.length > 0;
  const allowLeaving = usePreventRemove(dirty && !left, ({ repeat }) => {
    Alert.alert('Abandonner ta saisie ?', 'Ce que tu as changé ne sera pas enregistré.', [
      { text: 'Continuer la saisie', style: 'cancel' },
      {
        text: 'Abandonner',
        style: 'destructive',
        onPress: () => {
          setLeft(true);
          repeat();
        },
      },
    ]);
  });
  const leave = (navigate: () => void) => {
    if (!isHere()) return;
    setLeft(true);
    allowLeaving();
    navigate();
  };

  const badLetter = letterError(snapshot, input.letter, existing);
  const missing = { letter: !input.letter && 'Donne une lettre à ce meuble.', name: !cleanName(input.name) && 'Donne un nom à ce meuble.', zone: !cleanName(input.zone) && 'Indique où il se trouve.' };
  const zones = [...new Set([...snapshot.furniture.map((f) => f.zone), ...FIRST_ZONES])];

  const addSlots = (n: number) => patch({ slots: Math.min(MAX_SLOTS, Math.max(1, input.slots + n)) });

  const save = () => {
    setSubmitted(true);
    if (badLetter || missing.letter || missing.name || missing.zone) {
      scroller.current?.scrollTo({ y: badLetter || missing.letter || missing.name ? 0 : zoneY.current });
      return;
    }
    const clean = { ...input, name: cleanName(input.name), zone: cleanName(input.zone) };
    void run('save-furniture', async () => {
      if (existing) {
        const undo = await inventory.updateFurniture(existing.id, Object.fromEntries(changed.map((key) => [key, clean[key]])));
        leave(() => router.back());
        return { text: `Meuble ${clean.letter} : modifié`, undo };
      }
      const { id, undo } = await inventory.addFurniture(clean);
      const { token, leave: closeCreated } = newLanding();
      leave(() => router.replace(shelfHref({ furnitureId: id, slot: 1 }, undefined, token)));
      return { text: `Meuble ${clean.letter} : créé`, undo, restore: closeCreated };
    });
  };

  const remove = (furniture: Furniture) =>
    void run('remove-furniture', async () => {
      const undo = await inventory.removeFurniture(furniture.id);
      leave(() => router.dismissTo('/garage'));
      return { text: `Meuble ${furniture.letter} : supprimé`, undo };
    });

  return (
    <Screen>
      <Header title={existing ? `Modifier le meuble ${existing.letter}` : 'Ajouter un meuble'} onBack={() => go(() => router.back())} />
      {/* Le clavier réduit la partie qui défile : on y ramène alors le champ « Mur ou zone ». */}
      <ScrollView ref={scroller} onLayout={revealZone} style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field
          label="Lettre du meuble"
          value={input.letter}
          onChangeText={(text) => patch({ letter: text.trim().slice(-1).toUpperCase() })}
          autoCapitalize="characters"
          autoCorrect={false}
          selectTextOnFocus
          error={badLetter ?? (submitted ? missing.letter || null : null)}
          style={styles.letter}
        />
        <Field
          label="Nom"
          placeholder="Armoire métallique"
          value={input.name}
          onChangeText={(name) => patch({ name })}
          error={submitted ? missing.name || null : null}
        />
        <View
          style={styles.group}
          onLayout={(e) => {
            zoneY.current = e.nativeEvent.layout.y;
          }}>
          <Field
            label="Mur ou zone"
            placeholder="Mur de gauche"
            value={input.zone}
            onChangeText={(zone) => patch({ zone })}
            error={submitted ? missing.zone || null : null}
            onFocus={() => {
              zoneFocused.current = true;
              revealZone();
            }}
            onBlur={() => {
              zoneFocused.current = false;
            }}
          />
          <View style={styles.zones}>
            {zones.map((zone) => {
              const selected = zone === input.zone;
              return (
                <Pressable
                  key={zone}
                  onPress={() => patch({ zone })}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Zone : ${zone}`}
                  android_ripple={ripple}
                  style={[styles.zone, selected && styles.zoneOn]}>
                  <Txt weight="medium" color={selected ? colors.white : colors.ink}>
                    {zone}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.group}>
          <Txt weight="semibold">Ce meuble a des</Txt>
          <Options about="Ce meuble a des" options={KINDS} value={input.kind} onChange={(kind) => patch({ kind })} />
        </View>
        <View style={styles.group}>
          <Txt weight="semibold">Combien ?</Txt>
          <View style={styles.stepper}>
            <IconButton icon="minus" label={`Moins, ${slotWord(input, input.slots)}`} style={styles.step} onPress={() => addSlots(-1)} onLongPress={() => addSlots(-10)} />
            <Txt size={24} weight="bold" accessibilityLiveRegion="polite" style={styles.count}>
              {slotWord(input, input.slots)}
            </Txt>
            <IconButton icon="plus" label={`Plus, ${slotWord(input, input.slots)}`} style={styles.step} onPress={() => addSlots(1)} onLongPress={() => addSlots(10)} />
          </View>
          <Txt size={15} color={colors.muted}>
            Le numéro 1 est tout en haut. {MAX_SLOTS} au maximum. Un appui long compte pour 10.
          </Txt>
        </View>
        {existing && <Button label="Supprimer le meuble" variant="outline" onPress={() => remove(existing)} />}
      </ScrollView>
      <Footer atBottom>
        <Button label={existing ? 'Enregistrer' : 'Créer le meuble'} big onPress={save} />
      </Footer>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { gap: 20, padding: 16 },
  group: { gap: 8 },
  letter: { width: 84, textAlign: 'center', fontSize: 24 },
  zones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  zone: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 24, backgroundColor: colors.soft, overflow: 'hidden' },
  zoneOn: { backgroundColor: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  step: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  count: { flex: 1, textAlign: 'center' },
});
