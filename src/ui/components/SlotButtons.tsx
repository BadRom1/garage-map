import { Pressable, StyleSheet, View } from 'react-native';
import { shelfCode, shelfContents } from '../../domain/places';
import type { Furniture, Snapshot } from '../../domain/types';
import { plural, slotNumbers } from '../labels';
import { colors, TOUCH } from '../theme';
import { ripple } from './Button';
import { Txt } from './Txt';

type Props = { snapshot: Snapshot; furniture: Furniture; litSlot: number; onPick: (slot: number) => void };

/** Sous la photo : un bouton par étagère, pour TalkBack et pour celles qui n’ont pas de cadre. */
export function SlotButtons({ snapshot, furniture, litSlot, onPick }: Props) {
  return (
    <View style={styles.row}>
      {slotNumbers(furniture).map((slot) => {
        const place = { furnitureId: furniture.id, slot };
        const code = shelfCode(snapshot, place);
        const { boxes, loose } = shelfContents(snapshot, place);
        const count = boxes.length + loose.length;
        const lit = slot === litSlot;
        return (
          <Pressable
            key={slot}
            onPress={() => onPick(slot)}
            accessibilityRole="button"
            accessibilityState={{ selected: lit }}
            accessibilityLabel={`${code}, ${count ? plural(count, 'élément') : 'vide'}`}
            android_ripple={ripple}
            style={[styles.slot, lit && styles.lit]}>
            <Txt size={20} weight="condensed">
              {code}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 10 },
  slot: { minWidth: TOUCH, minHeight: TOUCH, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.white, overflow: 'hidden' },
  lit: { borderColor: colors.ink, backgroundColor: colors.yellow },
});
