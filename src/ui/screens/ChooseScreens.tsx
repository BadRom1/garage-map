import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { findBox, findFurniture, isSamePlace, shelfCode, shelfContents } from '../../domain/places';
import type { Box, Furniture, Item, Place, ShelfPlace, Snapshot } from '../../domain/types';
import { Button } from '../components/Button';
import { FurnitureDrawing } from '../components/FurnitureDrawing';
import { FurnitureGrid } from '../components/FurnitureGrid';
import { ChoiceBanner, FurnitureHeader, Header, Screen } from '../components/Screen';
import { TabBar } from '../components/TabBar';
import { Txt } from '../components/Txt';
import { plural, resolvePlace, shelfPhrase } from '../labels';
import { run } from '../state/actions';
import { useBack } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { shelfHref, useGo, useLanding } from '../state/navigation';
import { session } from '../state/session';
import { colors } from '../theme';

/** Ce que l'on range : un objet, une boîte, ou le prochain ajout si les deux manquent. */
export type ChoiceParams = { objet?: string; boite?: string };

function findMoved(snapshot: Snapshot, { objet, boite }: ChoiceParams): { item: Item | null; box: Box | null } {
  return { item: snapshot.items.find((i) => i.id === objet) ?? null, box: boite ? findBox(snapshot, boite) : null };
}

function Banner({ params, snapshot, onCancel }: { params: ChoiceParams; snapshot: Snapshot; onCancel: () => void }) {
  const { item, box } = findMoved(snapshot, params);
  const moved = item?.name ?? (box && `Boîte ${box.number}`);
  return (
    <>
      <StatusBar style="dark" />
      <ChoiceBanner name={moved ? `« ${moved} »` : 'le prochain ajout'} cancelLabel={moved ? 'Annuler le déplacement' : 'Annuler le choix d’emplacement'} onCancel={onCancel} />
    </>
  );
}

export function ChooseFurnitureScreen({ params }: { params: ChoiceParams }) {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  return (
    <Screen>
      <Banner params={params} snapshot={snapshot} onCancel={() => go(() => router.back())} />
      <Header title="Le garage" sub={plural(snapshot.furniture.length, 'meuble')} atTop={false} />
      <ScrollView contentContainerStyle={styles.content}>
        <FurnitureGrid snapshot={snapshot} onOpen={(f) => go(() => router.push({ pathname: '/choisir/[id]', params: { id: f.id, ...params } }))} />
      </ScrollView>
      <TabBar active="garage" stacked />
    </Screen>
  );
}

export function ChooseShelfScreen({ furnitureId, params }: { furnitureId: string; params: ChoiceParams }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go, isHere } = useGo();
  const newLanding = useLanding();
  const [choiceSlot, setChoiceSlot] = useState<number | null>(null);
  useBack(choiceSlot !== null, () => setChoiceSlot(null));

  const furniture = findFurniture(snapshot, furnitureId);
  // Cet écran et la liste des meubles.
  const close = () => router.dismiss(2);
  if (!furniture) {
    return (
      <Screen>
        <Banner params={params} snapshot={snapshot} onCancel={() => go(close)} />
        <View style={styles.content}>
          <Txt>Ce meuble n’existe plus.</Txt>
        </View>
      </Screen>
    );
  }

  const { item, box } = findMoved(snapshot, params);

  const place = (target: Place) => {
    if (!params.objet && !params.boite) {
      session.set({ addPlace: target });
      return close();
    }
    void run('move', async () => {
      const spot = resolvePlace(snapshot, target);
      const moved = item ?? box;
      const from = moved && resolvePlace(snapshot, moved.place);
      if (!spot || !moved) throw new Error('cet objet ou cet emplacement n’existe plus.');
      const undo = item ? await inventory.moveItem(item.id, target) : await inventory.moveBox(moved.id, spot.shelf);
      const text = item ? `${item.name} : rangé en ${spot.where}` : `Boîte ${box!.number} : rangée en ${spot.code}`;
      if (!isHere()) return { text, undo };
      close();
      if (from && isSamePlace(from.shelf, spot.shelf)) return { text, undo };
      const { token, leave } = newLanding();
      router.push(shelfHref(spot.shelf, item?.id, token));
      return { text, undo, restore: leave };
    });
  };

  const pick = (slot: number) => {
    const shelf = { furnitureId, slot };
    // Une boîte ne va jamais dans une boîte : pas de choix à proposer.
    if (!params.boite && shelfContents(snapshot, shelf).boxes.length > 0) return setChoiceSlot(choiceSlot === slot ? null : slot);
    place(shelf);
  };

  return (
    <Screen>
      <Banner params={params} snapshot={snapshot} onCancel={() => go(close)} />
      <FurnitureHeader furniture={furniture} all={snapshot.furniture} onBack={() => go(() => router.back())} atTop={false} />
      <ScrollView contentContainerStyle={styles.content}>
        <FurnitureDrawing
          snapshot={snapshot}
          furniture={furniture}
          litSlot={choiceSlot}
          onPick={(picked) => go(() => pick(picked))}
          below={(slot) => slot === choiceSlot && <ShelfOrBox snapshot={snapshot} furniture={furniture} shelf={{ furnitureId, slot }} onPick={(target) => go(() => place(target))} />}
        />
      </ScrollView>
      <TabBar active="garage" stacked />
    </Screen>
  );
}

function ShelfOrBox({ snapshot, furniture, shelf, onPick }: { snapshot: Snapshot; furniture: Furniture; shelf: ShelfPlace; onPick: (place: Place) => void }) {
  const code = shelfCode(snapshot, shelf);
  return (
    <View style={styles.choice}>
      <Txt weight="semibold" accessibilityLiveRegion="polite">
        Où exactement en {code} ?
      </Txt>
      <Button label={shelfPhrase(furniture, code)} onPress={() => onPick(shelf)} />
      {shelfContents(snapshot, shelf).boxes.map((box) => (
        <Button key={box.id} label={`Dans la boîte ${box.number} (${box.name})`} onPress={() => onPick({ boxId: box.id })} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 108 },
  choice: { gap: 6, padding: 10, borderRadius: 3, backgroundColor: colors.highlight },
});
