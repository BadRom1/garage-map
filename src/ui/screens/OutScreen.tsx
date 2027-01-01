import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { outTools } from '../../domain/loan';
import { itemCode } from '../../domain/places';
import type { Item } from '../../domain/types';
import { ActionRow, Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { outText } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo, useOpen } from '../state/navigation';

export function OutScreen() {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const open = useOpen();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const tools = useMemo(() => outTools(snapshot), [snapshot]);

  const putBack = (item: Item) =>
    void run(`out:${item.id}`, async () => ({ undo: await inventory.setOut(item.id, false), text: `${item.name} : à sa place` }));

  return (
    <Screen>
      <Header title="Outils sortis" sub="Du plus ancien au plus récent" onBack={() => go(() => router.back())} />
      <FlatList
        // Le message « Annuler » ne doit pas cacher la dernière ligne.
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 108 }]}
        data={tools}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <Card>
            <Txt>Tous tes outils sont à leur place.</Txt>
          </Card>
        }
        renderItem={({ item, index }) => (
          <ActionRow
            name={item.name}
            sub={outText(item)}
            code={itemCode(snapshot, item)}
            action="Rangé"
            onPress={() => open.item(snapshot, item)}
            onAction={() => putBack(item)}
            first={index === 0}
            last={index === tools.length - 1}
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { padding: 16 } });
