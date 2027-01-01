import { useMemo } from 'react';
import { SectionList, Share, StyleSheet, View } from 'react-native';
import { itemCode, shoppingList } from '../../domain/places';
import type { Item } from '../../domain/types';
import { Button } from '../components/Button';
import { ActionRow, Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { SectionTitle, Txt } from '../components/Txt';
import { kindLabel, plural, shoppingText } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useOpen } from '../state/navigation';

export function ShopScreen() {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const open = useOpen();
  const list = useMemo(() => shoppingList(snapshot), [snapshot]);
  const sections = useMemo(
    () =>
      [
        { title: 'À racheter', data: list.out },
        { title: 'Bientôt vide', data: list.low },
      ].filter((section) => section.data.length > 0),
    [list],
  );
  const count = list.out.length + list.low.length;

  const share = () =>
    void run('share', async () => {
      await Share.share({ message: shoppingText(list) });
    });

  const markBought = (item: Item) =>
    void run(`stock:${item.id}`, async () => ({ undo: await inventory.setStock(item.id, 'ok'), text: `${item.name} : racheté` }));

  return (
    <Screen>
      <Header
        title="À racheter"
        sub={`${plural(count, 'article')} à prévoir`}
        right={count > 0 && <Button label="Partager" variant="light" accessibilityLabel="Partager la liste à racheter" onPress={share} />}
      />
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
        renderItem={({ item, index, section }) => (
          <ActionRow
            name={item.name}
            sub={kindLabel(item.kind)}
            code={itemCode(snapshot, item)}
            action="Racheté"
            onPress={() => open.item(snapshot, item)}
            onAction={() => markBought(item)}
            first={index === 0}
            last={index === section.data.length - 1}
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 108 },
  gap: { height: 20 },
});
