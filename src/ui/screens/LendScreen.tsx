import { useRouter } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { lendableTools } from '../../domain/loan';
import { itemCode } from '../../domain/places';
import { search } from '../../domain/search';
import type { Item } from '../../domain/types';
import { Field } from '../components/Field';
import { LoanForm } from '../components/NameForm';
import { Card, PlaceRow } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { itemStatus } from '../labels';
import { run } from '../state/actions';
import { useBack, useFrozen } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';

export function LendScreen() {
  const live = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go, isHere } = useGo();
  const { bottom } = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const snapshot = useFrozen(live, pickedId !== null);
  const deferred = useDeferredValue(query);

  const tools = useMemo(() => lendableTools(snapshot), [snapshot]);
  const shown = useMemo(() => {
    if (!deferred.trim()) return tools;
    const found = new Set(search(snapshot, deferred).groups.flatMap(({ hits }) => hits.flatMap((hit) => (hit.type === 'item' ? [hit.item.id] : []))));
    return tools.filter(({ id }) => found.has(id));
  }, [snapshot, tools, deferred]);
  const picked = tools.find(({ id }) => id === pickedId);
  useBack(!!picked, () => setPickedId(null));

  const lend = (item: Item, to: string) =>
    void run(`out:${item.id}`, async () => {
      const undo = await inventory.setOut(item.id, true, to);
      if (isHere()) router.back();
      return { text: `${item.name} : prêté à ${to}`, undo };
    });

  return (
    <Screen>
      <Header title="Prêter un outil" sub={picked ? undefined : 'Lequel ?'} onBack={() => go(() => (picked ? setPickedId(null) : router.back()))} />
      {picked ? (
        <View style={styles.content}>
          <Card style={styles.form}>
            <Txt size={20} weight="bold" accessibilityRole="header">
              {picked.name}
            </Txt>
            <LoanForm item={picked.name} borrower="" onSubmit={(to) => lend(picked, to)} onCancel={() => setPickedId(null)} />
          </Card>
        </View>
      ) : (
        <FlatList
          contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          data={shown}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            tools.length > 0 ? (
              <View style={styles.search}>
                <Field label="Chercher un outil" placeholder="Perceuse" value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <Card>
              <Txt>{tools.length ? 'Aucun outil ne correspond, ou il est déjà prêté.' : 'Aucun outil à prêter pour l’instant.'}</Txt>
            </Card>
          }
          renderItem={({ item, index }) => (
            <PlaceRow name={item.name} sub={itemStatus(item)} code={itemCode(snapshot, item)} onPress={() => setPickedId(item.id)} first={index === 0} last={index === shown.length - 1} />
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  search: { marginBottom: 16 },
  form: { gap: 14 },
});
