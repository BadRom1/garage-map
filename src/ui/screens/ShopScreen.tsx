import { useMemo } from 'react';
import { Pressable, SectionList, StyleSheet, View } from 'react-native';
import { itemCode, shoppingList } from '../../domain/places';
import type { Item } from '../../domain/types';
import { Button, ripple } from '../components/Button';
import { blockEdge, Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { SectionTitle, Txt } from '../components/Txt';
import { kindLabel, plural } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useOpen } from '../state/navigation';
import { colors } from '../theme';

export function ShopScreen() {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const open = useOpen();
  const sections = useMemo(() => {
    const { out, low } = shoppingList(snapshot);
    return [
      { title: 'À racheter', data: out },
      { title: 'Bientôt vide', data: low },
    ].filter((section) => section.data.length > 0);
  }, [snapshot]);
  const count = sections.reduce((n, section) => n + section.data.length, 0);

  const markBought = (item: Item) =>
    void run(`stock:${item.id}`, async () => ({ undo: await inventory.setStock(item.id, 'ok'), text: `${item.name} : racheté` }));

  return (
    <Screen>
      <Header title="À racheter" sub={`${plural(count, 'article')} à prévoir`} />
      <SectionList
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        sections={sections}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <Card>
            <Txt>Rien à racheter. Marque une fourniture ou un consommable « Bientôt vide » pour le retrouver ici.</Txt>
          </Card>
        }
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        renderSectionFooter={() => <View style={styles.gap} />}
        renderItem={({ item, index, section }) => {
          const code = itemCode(snapshot, item);
          return (
            <View style={[styles.row, blockEdge(index === 0, index === section.data.length - 1)]}>
              <Pressable onPress={() => open.item(snapshot, item)} accessibilityRole="button" accessibilityLabel={`${item.name}, ${kindLabel(item.kind).toLowerCase()}, se range en ${code}`} android_ripple={ripple} style={styles.name}>
                <Txt weight="semibold">{item.name}</Txt>
                <Txt size={14} color={colors.muted}>
                  {kindLabel(item.kind)} · se range en {code}
                </Txt>
              </Pressable>
              <Button label="Racheté" variant="light" accessibilityLabel={`Racheté : ${item.name}`} onPress={() => markBought(item)} />
            </View>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 108 },
  gap: { height: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingLeft: 14, paddingRight: 10, backgroundColor: colors.white },
  name: { flex: 1, minHeight: 50, justifyContent: 'center' },
});
