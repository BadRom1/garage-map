import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { SectionList, Share, StyleSheet, View } from 'react-native';
import { itemCode, shoppingList } from '../../domain/places';
import { findProject, projectsNeeding } from '../../domain/project';
import type { Item, Need, Snapshot } from '../../domain/types';
import { Button } from '../components/Button';
import { ActionRow, Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { SectionTitle, Txt } from '../components/Txt';
import { kindLabel, plural, shoppingText } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo, useOpen } from '../state/navigation';

export function ShopScreen() {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const open = useOpen();
  const router = useRouter();
  const { go } = useGo();
  const list = useMemo(() => shoppingList(snapshot), [snapshot]);
  const sections = useMemo(
    () =>
      [
        { title: 'À racheter', data: list.out.map(itemRow) },
        { title: 'Bientôt vide', data: list.low.map(itemRow) },
        { title: 'Pour tes projets', data: list.needs.map(needRow) },
      ].filter((section) => section.data.length > 0),
    [list],
  );
  const count = list.out.length + list.low.length + list.needs.length;

  const share = () =>
    void run('share', async () => {
      await Share.share({ message: shoppingText(list) });
    });

  const markBought = ({ id, name, item }: Row) =>
    void run(`bought:${id}`, async () => ({ undo: item ? await inventory.setStock(id, 'ok') : await inventory.setNeedState(id, 'here'), text: `${name} : racheté` }));

  return (
    <Screen>
      <Header
        title="Courses"
        sub={`${plural(count, 'article')} à prévoir`}
        right={count > 0 && <Button label="Partager" variant="light" accessibilityLabel="Partager la liste à racheter" onPress={share} />}
      />
      <SectionList
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        sections={sections}
        keyExtractor={({ id }) => id}
        ListEmptyComponent={
          <Card>
            <Txt>Rien à racheter. Marque une fourniture ou un consommable « Bientôt vide » pour le retrouver ici.</Txt>
          </Card>
        }
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        renderSectionFooter={() => <View style={styles.gap} />}
        renderItem={({ item: row, index, section }) => (
          <ActionRow
            name={row.name}
            sub={rowSub(snapshot, row)}
            code={row.item && itemCode(snapshot, row.item)}
            action="Racheté"
            onPress={() => (row.item ? open.item(snapshot, row.item) : go(() => router.push({ pathname: '/projet/besoin', params: { id: row.id } })))}
            onAction={() => markBought(row)}
            first={index === 0}
            last={index === section.data.length - 1}
          />
        )}
      />
    </Screen>
  );
}

type Row = { id: string; name: string; item?: Item; need?: Need };
const itemRow = (item: Item): Row => ({ id: item.id, name: item.name, item });
const needRow = (need: Need): Row => ({ id: need.id, name: need.name, need });

/** « Consommable · pour Étagère du salon ». */
function rowSub(snapshot: Snapshot, { item, need }: Row): string {
  const projects = need ? [findProject(snapshot, need.projectId)?.name] : item ? projectsNeeding(snapshot, item.id).map(({ name }) => name) : [];
  return [item && kindLabel(item.kind), need?.quantity, projects.length > 0 && `pour ${projects.join(', ')}`].filter(Boolean).join(' · ');
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 108 },
  gap: { height: 20 },
});
