import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { shelfCode, shelfContents } from '../../domain/places';
import type { Furniture, Item, Snapshot } from '../../domain/types';
import { plural, slotNumbers } from '../labels';
import { colors, TOUCH } from '../theme';
import { Txt } from './Txt';

type Props = {
  snapshot: Snapshot;
  furniture: Furniture;
  litSlot: number | null;
  /** L'étagère allumée, pour la mesurer. */
  litRef?: Ref<ComponentRef<typeof View>>;
  onPick: (slot: number) => void;
  /** Contenu déplié sous une étagère. */
  below?: (slot: number) => ReactNode;
};

export function FurnitureDrawing({ snapshot, furniture, litSlot, litRef, onPick, below }: Props) {
  return (
    <View style={styles.furniture}>
      {slotNumbers(furniture).map((slot) => {
        const place = { furnitureId: furniture.id, slot };
        const code = shelfCode(snapshot, place);
        const { boxes, loose } = shelfContents(snapshot, place);
        const count = boxes.length + loose.length;
        const lit = slot === litSlot;
        return (
          <View key={slot} ref={lit ? litRef : undefined} style={styles.slot}>
            <Pressable
              onPress={() => onPick(slot)}
              accessibilityRole="button"
              accessibilityState={{ selected: lit }}
              accessibilityLabel={`${code}, ${count ? plural(count, 'élément') : 'vide'}`}
              style={[styles.shelf, lit && styles.shelfLit]}>
              <View style={[styles.tag, furniture.slots > 9 && styles.wideTag, lit && styles.tagLit]}>
                <Txt size={22} weight="condensed" style={styles.code}>
                  {code}
                </Txt>
              </View>
              <View style={styles.things}>
                {boxes.slice(0, MAX_DRAWN).map((box) => (
                  <View key={box.id} style={styles.box}>
                    <Txt size={14} weight="semibold" numberOfLines={1} maxFontSizeMultiplier={1.4}>
                      Boîte {box.number}
                    </Txt>
                  </View>
                ))}
                {loose.slice(0, MAX_DRAWN).map((item) => (
                  <View key={item.id} style={item.kind === 'tool' ? styles.tool : [styles.jar, jarLook(item)]} />
                ))}
              </View>
            </Pressable>
            {below?.(slot)}
          </View>
        );
      })}
    </View>
  );
}

const MAX_DRAWN = 14;
const JARS = ['#5fa8b8', '#e9edec', '#7fa06a'];

/** Allure tirée de l'identifiant : un objet garde toujours le même dessin. */
function jarLook(item: Item) {
  let sum = 0;
  for (let i = 0; i < item.id.length; i++) sum += item.id.charCodeAt(i);
  return { height: 24 + (sum % 13), backgroundColor: JARS[sum % JARS.length] };
}

const styles = StyleSheet.create({
  furniture: { gap: 5, padding: 8, borderTopLeftRadius: 10, borderTopRightRadius: 10, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, backgroundColor: '#33413f' },
  slot: { gap: 5 },
  shelf: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 8, paddingRight: 10, borderRadius: 3, borderBottomWidth: 5, borderBottomColor: '#1c2725', backgroundColor: '#5a6a67' },
  shelfLit: { borderBottomColor: '#e07a00', backgroundColor: '#ffe98a' },
  tag: { minWidth: 42, paddingHorizontal: 5, borderRadius: 4, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.line },
  wideTag: { minWidth: 52 },
  tagLit: { borderColor: colors.ink, backgroundColor: colors.yellow },
  code: { textAlign: 'center' },
  things: { flex: 1, height: 40, overflow: 'hidden', flexDirection: 'row', alignItems: 'flex-end', gap: 5 },
  box: { flexShrink: 0, height: 32, justifyContent: 'center', paddingHorizontal: 9, borderRadius: 2, backgroundColor: colors.cardboard },
  tool: { flexShrink: 0, width: 38, height: 20, borderTopLeftRadius: 4, borderTopRightRadius: 4, borderBottomLeftRadius: 1, borderBottomRightRadius: 1, backgroundColor: '#c8442b' },
  jar: { flexShrink: 0, width: 18, borderTopWidth: 5, borderTopColor: colors.ink, borderTopLeftRadius: 3, borderTopRightRadius: 3, borderBottomLeftRadius: 1, borderBottomRightRadius: 1 },
});
