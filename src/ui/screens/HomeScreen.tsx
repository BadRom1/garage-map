import { useRouter } from 'expo-router';
import { useDeferredValue, useMemo } from 'react';
import { Pressable, ScrollView, SectionList, StyleSheet, TextInput, View } from 'react-native';
import { outTools } from '../../domain/loan';
import { boxOf, itemCode, shoppingList } from '../../domain/places';
import { search, type SearchHit, type SearchResult } from '../../domain/search';
import type { Item, Snapshot } from '../../domain/types';
import { Button, IconButton, ripple } from '../components/Button';
import { Icon, type IconName } from '../components/Icon';
import { EmptyCard, PlaceRow } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { SectionTitle, Txt } from '../components/Txt';
import { UpdateCard } from '../components/UpdateCard';
import { boxTitle, furnitureSubtitle, itemStatus, plural } from '../labels';
import { useBack } from '../state/hooks';
import { useRecentIds, useSnapshot } from '../state/InventoryProvider';
import { useGo, useOpen } from '../state/navigation';
import { session } from '../state/session';
import { useStore } from '../state/store';
import { colors, fonts } from '../theme';

const setQuery = (query: string) => session.set({ query });

export function HomeScreen() {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const query = useStore(session, (s) => s.query);
  useBack(query !== '', () => setQuery(''));

  return (
    <Screen>
      <Header title="Que cherches-tu ?">
        <View style={styles.searchBox}>
          <Icon name="search" size={22} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="12, foret béton, B5…"
            placeholderTextColor={colors.mutedOnWhite}
            accessibilityLabel="Rechercher un objet ou un emplacement"
            autoComplete="off"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.input}
          />
          {query !== '' ? (
            <IconButton icon="close" size={20} label="Effacer la recherche" onPress={() => setQuery('')} />
          ) : (
            <IconButton icon="scan" label="Scanner l’étiquette d’une boîte" onPress={() => go(() => router.push('/scanner'))} />
          )}
        </View>
      </Header>
      {query.trim() ? <Results snapshot={snapshot} query={query} /> : <Idle snapshot={snapshot} />}
    </Screen>
  );
}

function Results({ snapshot, query }: { snapshot: Snapshot; query: string }) {
  const router = useRouter();
  const open = useOpen();
  const { go } = useGo();
  const deferred = useDeferredValue(query);
  const result = useMemo(() => search(snapshot, deferred), [snapshot, deferred]);
  const sections = useMemo(() => result.groups.map(({ title, hits }) => ({ title, data: hits })), [result]);

  const row = (hit: SearchHit) => {
    switch (hit.type) {
      case 'item':
        return { name: hit.item.name, sub: itemSub(hit.item, hit.box?.number), onPress: () => open.item(snapshot, hit.item) };
      case 'box':
        return { name: boxTitle(hit.box), sub: hit.itemCount ? `${plural(hit.itemCount, 'objet')} dedans` : 'Vide', onPress: () => open.shelf(hit.box.place) };
      case 'shelf':
        return { name: `Voir ${hit.code} dans le meuble ${hit.furniture.letter}`, sub: furnitureSubtitle(hit.furniture), onPress: () => open.shelf(hit.place) };
    }
  };

  return (
    <SectionList
      style={styles.fill}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      stickySectionHeadersEnabled={false}
      sections={sections}
      keyExtractor={hitKey}
      ListHeaderComponent={
        <Txt size={15} color={colors.muted} accessibilityLiveRegion="polite">
          {countLabel(result)}
        </Txt>
      }
      renderSectionHeader={({ section }) => (
        <View style={styles.sectionHeader}>
          <SectionTitle>{section.title}</SectionTitle>
        </View>
      )}
      renderItem={({ item: hit, index, section }) => <PlaceRow {...row(hit)} code={hit.code} first={index === 0} last={index === section.data.length - 1} />}
      ListFooterComponent={
        sections.length === 0 ? (
          <Button
            label={`Ajouter « ${query.trim()} » à l’inventaire`}
            big
            style={styles.addFromQuery}
            onPress={() => {
              go(() => {
                session.set({ draft: { text: query.trim(), kind: null } });
                router.navigate('/ajouter');
              });
            }}
          />
        ) : undefined
      }
    />
  );
}

function Idle({ snapshot }: { snapshot: Snapshot }) {
  const router = useRouter();
  const open = useOpen();
  const { go } = useGo();
  const recentIds = useRecentIds();
  const recents = recentIds.flatMap((id) => snapshot.items.find((item) => item.id === id) ?? []);
  const shopping = useMemo(() => shoppingList(snapshot), [snapshot]);
  const toBuy = shopping.out.length + shopping.low.length + shopping.needs.length;
  const outCount = useMemo(() => outTools(snapshot).length, [snapshot]);
  const outText = outCount > 1 ? 'sortis ou prêtés' : 'sorti ou prêté';

  return (
    <ScrollView style={styles.fill} contentContainerStyle={[styles.content, styles.idle]} keyboardShouldPersistTaps="handled">
      <UpdateCard />
      {snapshot.furniture.length === 0 ? (
        <EmptyCard
          title="Ton garage est vide"
          text="Commence par décrire un meuble : sa lettre, son mur et son nombre d’étagères. Tu pourras ensuite y ranger tes outils, tes fournitures et tes consommables."
          action="Ajouter un meuble"
          onPress={() => go(() => router.push('/meuble/formulaire'))}
        />
      ) : (
        snapshot.items.length === 0 && (
          <EmptyCard title="Rien d’inventorié pour l’instant" text="Ajoute un premier objet, tu le retrouveras ici en tapant son nom." action="Ajouter un objet" onPress={() => go(() => router.navigate('/ajouter'))} />
        )
      )}
      {snapshot.furniture.length > 0 && (
        <View style={styles.tiles}>
          <Shortcut icon="scan" text="Scanner" label="Scanner une étiquette" onPress={() => go(() => router.push('/scanner'))} />
          <Shortcut icon="plus" text="Ajouter" label="Ajouter un objet" onPress={() => go(() => router.navigate('/ajouter'))} />
          <Shortcut icon="lend" text="Prêter" label="Prêter un outil" onPress={() => go(() => router.push('/preter'))} />
        </View>
      )}
      {toBuy + outCount > 0 && (
        <View style={styles.tiles}>
          {toBuy > 0 && <CountCard count={toBuy} text="à racheter" label={`${plural(toBuy, 'article')} à racheter`} onPress={() => go(() => router.navigate('/racheter'))} />}
          {outCount > 0 && <CountCard count={outCount} text={outText} label={`${plural(outCount, 'outil')} ${outText}`} onPress={() => go(() => router.push('/sortis'))} />}
        </View>
      )}
      {recents.length > 0 && (
        <View>
          <SectionTitle>Consultés récemment</SectionTitle>
          {recents.map((item, i) => (
            <PlaceRow
              key={item.id}
              name={item.name}
              sub={itemSub(item, boxOf(snapshot, item)?.number)}
              code={itemCode(snapshot, item)}
              onPress={() => open.item(snapshot, item)}
              first={i === 0}
              last={i === recents.length - 1}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

type TileProps = { text: string; /** Lu par TalkBack : le texte affiché, seul, est trop court. */ label: string; onPress: () => void };

function Shortcut({ icon, text, label, onPress }: TileProps & { icon: IconName }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} android_ripple={ripple} style={[styles.tile, styles.shortcut]}>
      <Icon name={icon} size={28} color={colors.white} />
      {/* Plus grand, « Scanner » serait coupé. */}
      <Txt weight="semibold" color={colors.white} maxFontSizeMultiplier={1.5}>
        {text}
      </Txt>
    </Pressable>
  );
}

function CountCard({ count, text, label, onPress }: TileProps & { count: number }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} android_ripple={ripple} style={[styles.tile, styles.count]}>
      <Txt size={34} weight="condensed" color={colors.yellow}>
        {count}
      </Txt>
      <Txt size={15} weight="semibold" color={colors.white}>
        {text}
      </Txt>
    </Pressable>
  );
}

const itemSub = (item: Item, boxNumber?: number) => (boxNumber === undefined ? '' : `Boîte ${boxNumber} · `) + itemStatus(item);
const hitKey = (hit: SearchHit) => (hit.type === 'item' ? hit.item.id : hit.type === 'box' ? hit.box.id : `${hit.furniture.id}:${hit.place.slot}`);

function countLabel({ groups, itemCount, boxCount }: SearchResult): string {
  if (itemCount + boxCount === 0) return groups.length ? 'Rien d’inventorié à cet emplacement' : 'Aucun objet trouvé';
  const counts = [itemCount && plural(itemCount, 'objet'), boxCount && plural(boxCount, 'boîte')].filter(Boolean).join(' et ');
  return `${counts} ${itemCount ? 'trouvé' : 'trouvée'}${itemCount + boxCount > 1 ? 's' : ''}`;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 108 },
  idle: { gap: 22 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingLeft: 16, paddingRight: 8, borderRadius: 14, backgroundColor: colors.white },
  input: { flex: 1, minHeight: 50, padding: 0, color: colors.ink, fontFamily: fonts.medium, fontSize: 20 },
  sectionHeader: { marginTop: 18 },
  addFromQuery: { marginTop: 18 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, borderRadius: 14, overflow: 'hidden' },
  shortcut: { flexBasis: 96, minHeight: 84, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8, backgroundColor: colors.teal },
  count: { flexBasis: 148, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: colors.ink },
});
