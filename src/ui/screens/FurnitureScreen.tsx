import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, FlatList, StyleSheet, View } from 'react-native';
import type { Undo } from '../../domain/inventory';
import { findFurniture, itemsInBox, shelfCode, shelfContents } from '../../domain/places';
import type { Box, Item, ItemKind } from '../../domain/types';
import { Button, IconButton } from '../components/Button';
import { FurnitureDrawing } from '../components/FurnitureDrawing';
import { FurniturePhoto } from '../components/FurniturePhoto';
import { ItemLine } from '../components/ItemLine';
import { NameForm } from '../components/NameForm';
import { blockEdge, Card, EmptyCard } from '../components/Rows';
import { FurnitureHeader, Header, Screen } from '../components/Screen';
import { SlotButtons } from '../components/SlotButtons';
import { TabBar } from '../components/TabBar';
import { Txt } from '../components/Txt';
import { boxTitle, shelfPhrase, STOCKS } from '../labels';
import { revealOffset } from '../reveal';
import { run } from '../state/actions';
import { useBack, useFrozen } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { landing, useGo } from '../state/navigation';
import { session } from '../state/session';
import { colors } from '../theme';

type Form = { kind: 'rename' | 'lend'; id: string } | { kind: 'box'; id: string } | { kind: 'new-box'; name: string };
const NEW_BOX = 'new-box';
type Edges = { first: boolean; last: boolean };
type Row = { key: string } & Edges & ({ type: 'box'; box: Box; count: number } | { type: 'box-empty' } | { type: 'item'; item: Item });

type Props = { furnitureId: string; initialSlot: number; initialItemId: string | null; /** La boîte dont on a lu l’étiquette. */ initialBoxId: string | null; token: string | null };

export function FurnitureScreen({ furnitureId, initialSlot, initialItemId, initialBoxId, token }: Props) {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const [pickedSlot, setPickedSlot] = useState(initialSlot);
  const [openItemId, setOpenItemId] = useState(initialItemId);
  const [form, setForm] = useState<Form | null>(null);
  const [brokenPhotoId, setBrokenPhotoId] = useState<string | null>(null);
  const snapshot = useFrozen(useSnapshot(), form !== null);

  const list = useRef<FlatList<Row>>(null);
  const scroll = useRef({ offset: 0, height: 0, titleY: 0 });

  useFocusEffect(
    useCallback(() => {
      landing.current = token;
      return () => {
        landing.current = null;
      };
    }, [token]),
  );
  useBack(form !== null, () => setForm(null));

  const furniture = findFurniture(snapshot, furnitureId);
  const slot = Math.min(pickedSlot, furniture?.slots ?? pickedSlot);
  const photo = furniture?.photo ?? null;
  const photoUri = photo && photo.id !== brokenPhotoId ? inventory.getPhotoUri(photo) : null;
  const rows = useMemo(() => {
    const { boxes, loose } = shelfContents(snapshot, { furnitureId, slot });
    const itemRows = (items: Item[], underBox: boolean): Row[] =>
      items.map((item, i) => ({ type: 'item', key: item.id, item, first: !underBox && i === 0, last: i === items.length - 1 }));
    return [
      ...boxes.flatMap((box): Row[] => {
        const items = itemsInBox(snapshot, box.id);
        const content: Row[] = items.length ? itemRows(items, true) : [{ type: 'box-empty', key: `${box.id}:vide`, first: false, last: true }];
        return [{ type: 'box', key: box.id, box, count: items.length, first: true, last: false }, ...content];
      }),
      ...itemRows(loose, false),
    ];
  }, [snapshot, furnitureId, slot]);

  /** Ce qui doit rester visible : le formulaire ouvert, sinon l'objet ou la boîte pour lesquels on est venu. */
  const targetKey = !form ? (initialItemId ?? initialBoxId) : form.kind === 'new-box' ? NEW_BOX : form.id;
  /** Une boîte se montre avec son contenu : jusqu’à sa dernière ligne. */
  const boxIndex = form ? -1 : rows.findIndex((row) => row.key === initialBoxId);
  const endIndex = boxIndex < 0 ? -1 : rows.findIndex((row, i) => i > boxIndex && row.last);
  const target = useRef<ComponentRef<typeof View>>(null);
  const targetEnd = useRef<ComponentRef<typeof View>>(null);
  const litShelf = useRef<ComponentRef<typeof View>>(null);
  const isArriving = useRef(initialItemId !== null || initialBoxId !== null);
  // La liste ne dessine d'abord que ses premières lignes : il lui faut aller jusqu'à l'objet ou à la boîte visés.
  const [firstRows] = useState(() => Math.max(10, endIndex + 1, rows.findIndex((row) => row.key === initialItemId) + 1));

  const scrollTo = async (offset: number) => {
    const isReduced = await AccessibilityInfo.isReduceMotionEnabled().catch(() => true);
    list.current?.scrollToOffset({ offset, animated: !isReduced });
  };

  /** Appelée quand la liste ou son contenu change de taille : à l'arrivée, à l'ouverture d'un formulaire, puis du clavier. */
  const reveal = async () => {
    const content = list.current?.getNativeScrollRef();
    if (!content || !target.current || !scroll.current.height || !(form || isArriving.current)) return;
    const spanOf = (view: ComponentRef<typeof View>) =>
      new Promise<{ top: number; bottom: number } | null>((resolve) =>
        view.measureLayout(content, (_x, y, _width, height) => resolve({ top: y, bottom: y + height }), () => resolve(null)),
      );
    const [span, end, shelfSpan] = await Promise.all([
      spanOf(target.current),
      targetEnd.current ? spanOf(targetEnd.current) : null,
      !form && litShelf.current ? spanOf(litShelf.current) : null,
    ]);
    // Une autre étagère a pu être choisie pendant la mesure.
    if (!span || !(form || isArriving.current)) return;
    isArriving.current = false;
    if (end) span.bottom = end.bottom;
    // La photo montre où chercher : elle passe avant la ligne de l’objet, mais pas avant la boîte qu’on a déjà sous les yeux.
    const offset = photoUri && shelfSpan && !end ? revealOffset(scroll.current, shelfSpan, span) : revealOffset(scroll.current, span, shelfSpan);
    if (offset !== null) await scrollTo(offset);
  };

  if (!furniture) {
    return (
      <Screen>
        <Header title="Meuble introuvable" onBack={() => go(() => router.back())} />
        <View style={styles.content}>
          <EmptyCard title="Ce meuble n’existe plus" text="Il a été supprimé, ou l’inventaire a été remplacé." action="Voir le garage" onPress={() => go(() => router.dismissTo('/garage'))} />
        </View>
        <TabBar active="garage" stacked />
      </Screen>
    );
  }

  const shelf = { furnitureId, slot };
  const code = shelfCode(snapshot, shelf);

  const pickSlot = (next: number) => {
    isArriving.current = false;
    setPickedSlot(next);
    setOpenItemId(null);
    setForm(null);
    // Sur un meuble haut, le contenu de l'étagère serait sinon sous le bas de l'écran.
    const { offset, height, titleY } = scroll.current;
    const wanted = titleY - height + 240;
    if (height > 0 && offset < wanted) void scrollTo(wanted);
  };

  const change = (key: string, text: string, write: () => Promise<Undo>, after?: () => void, restore?: () => void) =>
    void run(key, async () => {
      const undo = await write();
      after?.();
      return { text, undo, restore };
    });

  /** N’enregistre que ce qui a été changé dans le formulaire : un autre appareil a pu changer le reste. */
  const editItem = (item: Item, name: string, kind: ItemKind) => {
    const newKind = kind === item.kind ? undefined : kind;
    if (name === item.name && !newKind) return setForm(null);
    change(
      `rename:${item.id}`,
      `${name} : modifié`,
      () => (name === item.name && newKind ? inventory.setKind(item.id, newKind) : inventory.renameItem(item.id, name, newKind)),
      () => setForm(null),
    );
  };

  const renameBox = (box: Box, name: string) => {
    if (name === box.name) return setForm(null);
    change(`rename:${box.id}`, `Boîte ${box.number} : renommée`, () => inventory.renameBox(box.id, name), () => setForm(null));
  };

  const createBox = (name: string) =>
    void run('new-box', async () => {
      const { number, undo } = await inventory.addBox(name, shelf);
      setForm(null);
      return { text: `Boîte ${number} : créée en ${code}`, undo, restore: () => setForm({ kind: 'new-box', name }) };
    });

  const renderRow = ({ item: row, index }: { item: Row; index: number }) => {
    const edge = [blockEdge(row.first, row.last), row.first && styles.block];
    const ref = row.key === targetKey ? target : index === endIndex ? targetEnd : undefined;
    if (row.type === 'box') {
      return (
        <View ref={ref} style={edge}>
          {renderBox(row.box, row.count)}
        </View>
      );
    }
    if (row.type === 'box-empty') {
      return (
        <View ref={ref} style={[edge, styles.emptyBox]}>
          <Txt>Cette boîte est vide pour l’instant.</Txt>
        </View>
      );
    }
    const { item } = row;
    const open = openItemId === item.id;
    return (
      <View ref={ref} style={row.first && styles.block}>
        <ItemLine
          item={item}
          open={open}
          first={row.first}
          last={row.last}
          form={(form?.kind === 'rename' || form?.kind === 'lend') && form.id === item.id ? form.kind : null}
          onToggle={() => {
            setOpenItemId(open ? null : item.id);
            setForm(null);
            if (!open) void inventory.rememberItem(item.id);
          }}
          onStock={(stock) => change(`stock:${item.id}`, `${item.name} : ${STOCKS.find((s) => s.value === stock)!.label.toLowerCase()}`, () => inventory.setStock(item.id, stock))}
          onOut={(isOut, to) =>
            change(`out:${item.id}`, `${item.name} : ${to ? `prêté à ${to}` : isOut ? 'sorti' : 'à sa place'}`, () => inventory.setOut(item.id, isOut, to), to ? () => setForm(null) : undefined)
          }
          onStartLend={() => setForm({ kind: 'lend', id: item.id })}
          onMove={() => {
            go(() => {
              setForm(null);
              router.push({ pathname: '/choisir', params: { objet: item.id } });
            });
          }}
          onStartRename={() => setForm({ kind: 'rename', id: item.id })}
          onCancel={() => setForm(null)}
          onRename={(name, kind) => editItem(item, name, kind)}
          onRemove={() =>
            change(`remove:${item.id}`, `${item.name} : supprimé`, () => inventory.removeItem(item.id), () => setOpenItemId(null), () => setOpenItemId(item.id))
          }
        />
      </View>
    );
  };

  const renderBox = (box: Box, count: number) => {
    const editing = form?.kind === 'box' && form.id === box.id;
    const isScanned = box.id === initialBoxId;
    return (
      <View style={[styles.box, isScanned && styles.scanned]}>
        <View style={styles.boxBar}>
          <Txt weight="bold" style={styles.boxName} accessibilityRole="header" accessibilityState={isScanned ? { selected: true } : undefined}>
            {boxTitle(box)}
          </Txt>
          {!editing && (
            <View style={styles.boxActions}>
              <Button
                label="Déplacer"
                variant="link"
                accessibilityLabel={`Déplacer la boîte ${box.number}`}
                onPress={() => {
                  go(() => {
                    setForm(null);
                    router.push({ pathname: '/choisir', params: { boite: box.id } });
                  });
                }}
              />
              <Button label="Modifier" variant="link" accessibilityLabel={`Modifier la boîte ${box.number}`} onPress={() => setForm({ kind: 'box', id: box.id })} />
            </View>
          )}
        </View>
        {editing && (
          <>
            <NameForm
              label={`Que contient la boîte ${box.number} ?`}
              initial={box.name}
              submitLabel="Enregistrer"
              cancelLabel="Annuler la modification"
              onSubmit={(name) => renameBox(box, name)}
              onCancel={() => setForm(null)}
            />
            {count === 0 ? (
              <Button
                label="Supprimer la boîte"
                variant="outline"
                accessibilityLabel={`Supprimer la boîte ${box.number}`}
                onPress={() => change(`remove:${box.id}`, `Boîte ${box.number} : supprimée`, () => inventory.removeBox(box.id), () => setForm(null))}
              />
            ) : (
              <Txt size={15}>Pour supprimer cette boîte, range d’abord son contenu ailleurs.</Txt>
            )}
          </>
        )}
      </View>
    );
  };

  /** Passe à l’étagère voisine sans remonter jusqu’au dessin du meuble. */
  const renderStep = (icon: 'up' | 'down', next: number) => {
    const word = furniture.kind === 'drawers' ? `Tiroir ${icon === 'up' ? 'précédent' : 'suivant'}` : `Étagère ${icon === 'up' ? 'précédente' : 'suivante'}`;
    const exists = next >= 1 && next <= furniture.slots;
    return <IconButton icon={icon} label={exists ? `${word}, ${furniture.letter}${next}` : word} disabled={!exists} onPress={() => pickSlot(next)} />;
  };

  return (
    <Screen>
      <FurnitureHeader furniture={furniture} all={snapshot.furniture} onBack={() => go(() => router.back())} />
      <FlatList
        ref={list}
        style={styles.fill}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        data={rows}
        extraData={[openItemId, form]}
        initialNumToRender={firstRows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        onScroll={(e) => {
          scroll.current.offset = e.nativeEvent.contentOffset.y;
        }}
        onLayout={(e) => {
          scroll.current.height = e.nativeEvent.layout.height;
          void reveal();
        }}
        onContentSizeChange={() => void reveal()}
        ListHeaderComponent={
          <View>
            {photo && photoUri ? (
              <>
                <FurniturePhoto uri={photoUri} photo={photo} furniture={furniture} litSlot={slot} photoRef={litShelf} onPick={pickSlot} onBroken={() => setBrokenPhotoId(photo.id)} />
                <SlotButtons snapshot={snapshot} furniture={furniture} litSlot={slot} onPick={pickSlot} />
                {!photo.frames[slot] && (
                  <Button
                    label={`Pas de cadre pour ${code} : le tracer`}
                    variant="link"
                    onPress={() => go(() => router.push({ pathname: '/meuble/tracer', params: { id: furniture.id, etagere: String(slot) } }))}
                  />
                )}
              </>
            ) : (
              <>
                <FurnitureDrawing snapshot={snapshot} furniture={furniture} litSlot={slot} litRef={litShelf} onPick={pickSlot} />
                {photo && !inventory.getPhotoUri(photo) && <Txt style={styles.waiting}>La photo de ce meuble arrivera à la prochaine synchro.</Txt>}
              </>
            )}
            <View
              style={styles.shelfBar}
              onLayout={(e) => {
                scroll.current.titleY = e.nativeEvent.layout.y;
              }}>
              <View style={styles.shelfTitle}>
                <Txt size={18} weight="bold" accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.fill}>
                  {shelfPhrase(furniture, code)}
                </Txt>
                {renderStep('up', slot - 1)}
                {renderStep('down', slot + 1)}
              </View>
              <Button
                label="Ajouter ici"
                accessibilityLabel={`Ajouter ici, en ${code}`}
                onPress={() => {
                  go(() => {
                    session.set({ addPlace: shelf });
                    router.push('/ajouter-ici');
                  });
                }}
              />
            </View>
          </View>
        }
        ListEmptyComponent={
          <Card>
            <Txt>Rien d’inventorié ici pour l’instant.</Txt>
          </Card>
        }
        ListFooterComponent={
          <View style={styles.footer}>
            {form?.kind === 'new-box' ? (
              <Card ref={target}>
                <NameForm
                  label="Que contient la nouvelle boîte ?"
                  placeholder="Raccords de plomberie"
                  initial={form.name}
                  submitLabel="Créer la boîte"
                  cancelLabel="Annuler la nouvelle boîte"
                  onSubmit={createBox}
                  onCancel={() => setForm(null)}
                />
              </Card>
            ) : (
              <Button
                label="Nouvelle boîte"
                variant="outline"
                accessibilityLabel={`Nouvelle boîte en ${code}`}
                style={styles.newBox}
                onPress={() => {
                  setOpenItemId(null);
                  setForm({ kind: 'new-box', name: '' });
                }}
              />
            )}
            <Button
              label={photo ? 'Photo et cadres' : 'Ajouter une photo'}
              variant="link"
              accessibilityLabel={photo ? `Photo et cadres du meuble ${furniture.letter}` : `Ajouter une photo du meuble ${furniture.letter}`}
              onPress={() => go(() => router.push({ pathname: '/meuble/photo', params: { id: furniture.id } }))}
            />
            <Button
              label="Modifier le meuble"
              variant="link"
              accessibilityLabel={`Modifier le meuble ${furniture.letter}`}
              onPress={() => go(() => router.push({ pathname: '/meuble/formulaire', params: { id: furniture.id } }))}
            />
          </View>
        }
      />
      <TabBar active="garage" stacked />
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, paddingBottom: 108 },
  // Sur un écran étroit, « Ajouter ici » passe à la ligne.
  shelfBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 8 },
  shelfTitle: { flexGrow: 1, flexShrink: 1, flexBasis: 240, flexDirection: 'row', alignItems: 'center' },
  waiting: { marginTop: 10 },
  block: { marginTop: 10 },
  box: { gap: 8, paddingVertical: 6, paddingLeft: 14, paddingRight: 10, backgroundColor: colors.cardboard },
  scanned: { backgroundColor: colors.yellow },
  boxBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  boxName: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  boxActions: { flexDirection: 'row', gap: 10 },
  emptyBox: { padding: 14, backgroundColor: colors.white },
  footer: { gap: 10, marginTop: 10 },
  newBox: { borderRadius: 14 },
});
