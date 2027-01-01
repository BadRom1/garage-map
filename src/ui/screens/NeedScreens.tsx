import { useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cleanName } from '../../domain/names';
import { itemCode } from '../../domain/places';
import { findProject, needStatus } from '../../domain/project';
import { search } from '../../domain/search';
import type { Item, Need } from '../../domain/types';
import { Button, Options } from '../components/Button';
import { Field } from '../components/Field';
import { Card, PlaceRow } from '../components/Rows';
import { Footer, Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { itemStatus } from '../labels';
import { run } from '../state/actions';
import { useFrozen, useUnsaved } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo, useOpen } from '../state/navigation';
import { colors } from '../theme';

const STATES: readonly { value: Need['state']; label: string }[] = [
  { value: 'missing', label: 'Il manque' },
  { value: 'toBuy', label: 'À racheter' },
  { value: 'here', label: 'Je l’ai' },
];

/** Reste ouvert après chaque ajout : on en choisit plusieurs d’affilée. */
export function AddNeedScreen({ projectId }: { projectId: string }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [quantity, setQuantity] = useState('');
  const deferred = useDeferredValue(query);
  const needs = useMemo(() => snapshot.needs.filter((need) => need.projectId === projectId), [snapshot, projectId]);
  const found = useMemo(() => {
    const taken = new Set(needs.map(({ itemId }) => itemId));
    return search(snapshot, deferred).groups.flatMap(({ hits }) => hits.flatMap((hit) => (hit.type === 'item' && !taken.has(hit.item.id) ? [hit.item] : [])));
  }, [snapshot, deferred, needs]);
  const typed = cleanName(query);

  const add = (name: string, item: Item | null) =>
    void run('add-need', async () => {
      // La liste en dessous le montre : un message couvrirait la flèche de retour.
      await inventory.addNeed(projectId, { name, itemId: item?.id ?? null, quantity });
      setQuery('');
      setQuantity('');
    });

  return (
    <Screen>
      <Header title="Ajouter un besoin" sub={findProject(snapshot, projectId)?.name} onBack={() => go(() => router.back())} />
      <FlatList
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        data={found}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          <View style={styles.form}>
            <Field label="De quoi as-tu besoin ?" placeholder="Perceuse" value={query} onChangeText={setQuery} autoFocus autoCorrect={false} returnKeyType="search" />
            <Field label="Combien ? (facultatif)" placeholder="6, 1 L…" value={quantity} onChangeText={setQuantity} />
          </View>
        }
        ListEmptyComponent={
          typed ? undefined : needs.length ? (
            <Card style={styles.list}>
              <Txt weight="semibold">Déjà dans le projet</Txt>
              {needs.map((need) => (
                <Txt key={need.id}>{needStatus(snapshot, need).item?.name ?? need.name}</Txt>
              ))}
            </Card>
          ) : (
            <Card>
              <Txt>Écris un nom : l’appli cherche dans ton garage. Si tu ne l’as pas, ajoute-le quand même, il sera marqué comme manquant.</Txt>
            </Card>
          )
        }
        // Après ce qui est dans le garage : c’est là qu’il faut regarder d’abord.
        ListFooterComponent={typed ? <Button label={`Ajouter « ${typed} », pas dans le garage`} variant="outline" style={found.length > 0 && styles.add} onPress={() => add(typed, null)} /> : undefined}
        renderItem={({ item, index }) => (
          <PlaceRow name={item.name} sub={itemStatus(item)} code={itemCode(snapshot, item)} onPress={() => add(item.name, item)} first={index === 0} last={index === found.length - 1} />
        )}
      />
    </Screen>
  );
}

export function EditNeedScreen({ needId }: { needId: string }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const open = useOpen();
  const { go } = useGo();
  const found = snapshot.needs.find(({ id }) => id === needId);
  // Supprimé sur un autre appareil, il reste à l’écran : enregistrer dira qu’il n’existe plus.
  const need = useFrozen(found, !found);
  const item = need ? needStatus(snapshot, need).item : null;
  const [edits, setEdits] = useState<{ name?: string; quantity?: string }>({});
  const initial = { name: need?.name ?? '', quantity: need?.quantity ?? '' };
  const input = { ...initial, ...edits };
  const changed = (['name', 'quantity'] as const).filter((key) => input[key] !== initial[key]);
  const leave = useUnsaved(changed.length > 0, 'Abandonner ta saisie ?', 'Continuer la saisie');
  const name = item?.name ?? cleanName(input.name);

  const save = () => {
    if (!name) return;
    void run('save-need', async () => {
      const undo = await inventory.updateNeed(needId, Object.fromEntries(changed.map((key) => [key, input[key]])));
      leave(() => router.back());
      return changed.length ? { text: `${name} : modifié`, undo } : undefined;
    });
  };

  const setState = (state: Need['state']) =>
    void run('need-state', async () => {
      await inventory.setNeedState(needId, state);
    });

  const remove = () =>
    void run('remove-need', async () => {
      const undo = await inventory.removeNeed(needId);
      leave(() => router.back());
      return { text: `${name} : retiré du projet`, undo };
    });

  return (
    <Screen>
      <Header title={item?.name ?? 'Modifier le besoin'} sub={need && findProject(snapshot, need.projectId)?.name} onBack={() => go(() => router.back())} />
      <ScrollView style={styles.fill} contentContainerStyle={[styles.content, styles.form]} keyboardShouldPersistTaps="handled">
        {item ? (
          <PlaceRow name="Voir dans le garage" sub={itemStatus(item)} code={itemCode(snapshot, item)} onPress={() => open.item(snapshot, item)} first last />
        ) : (
          <>
            <Field label="De quoi as-tu besoin ?" value={input.name} onChangeText={(text) => setEdits((now) => ({ ...now, name: text }))} error={name ? null : 'Ce besoin n’a plus de nom.'} />
            {need && <Options about="Ce besoin" options={STATES} value={need.state} onChange={setState} />}
          </>
        )}
        <Field label="Combien ? (facultatif)" placeholder="6, 1 L…" value={input.quantity} onChangeText={(quantity) => setEdits((now) => ({ ...now, quantity }))} />
        <Button label="Retirer du projet" variant="outline" color={colors.danger} onPress={remove} />
      </ScrollView>
      <Footer atBottom>
        <Button label="Enregistrer" big onPress={save} />
      </Footer>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16 },
  list: { gap: 8 },
  add: { marginTop: 16 },
  form: { gap: 16, marginBottom: 16 },
});
