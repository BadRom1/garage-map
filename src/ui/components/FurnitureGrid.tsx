import { useMemo } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { Furniture, Snapshot } from '../../domain/types';
import { byZone, slotNumbers, slotWord } from '../labels';
import { colors } from '../theme';
import { ripple } from './Button';
import { SectionTitle, Txt } from './Txt';

const GAP = 8;
/** Au-delà, un meuble de 40 étagères occuperait tout l'écran : ses lignes s'affinent. */
const MAX_BARS_HEIGHT = 160;
const slotKey = (furnitureId: string, slot: number) => `${furnitureId}:${slot}`;

export function FurnitureGrid({ snapshot, onOpen }: { snapshot: Snapshot; onOpen: (furniture: Furniture) => void }) {
  const { width, fontScale } = useWindowDimensions();
  const columns = fontScale > 1.6 ? 3 : 4;
  const cell = Math.floor((width - 32 - GAP * (columns - 1)) / columns);
  const zones = useMemo(() => byZone(snapshot.furniture), [snapshot.furniture]);
  const filled = useMemo(() => {
    const keys = new Set<string>();
    for (const { place } of [...snapshot.boxes, ...snapshot.items]) if ('slot' in place) keys.add(slotKey(place.furnitureId, place.slot));
    return keys;
  }, [snapshot]);

  return (
    <View style={styles.zones}>
      {zones.map(({ zone, furniture }) => (
        <View key={zone}>
          <SectionTitle>{zone}</SectionTitle>
          <View style={styles.wall}>
            {furniture.map((f) => {
              const slots = slotNumbers(f).map((n) => filled.has(slotKey(f.id, n)));
              const step = Math.min(9, MAX_BARS_HEIGHT / f.slots);
              return (
                <Pressable
                  key={f.id}
                  onPress={() => onOpen(f)}
                  accessibilityRole="button"
                  accessibilityLabel={`Meuble ${f.letter}, ${f.name}, ${slotWord(f, f.slots)}, ${slots.filter(Boolean).length} avec du contenu`}
                  android_ripple={ripple}
                  style={[styles.cell, { width: cell }]}>
                  <Txt size={28} weight="condensed" color={colors.white}>
                    {f.letter}
                  </Txt>
                  <View style={{ gap: step * 0.4 }}>
                    {slots.map((isFilled, i) => (
                      <View key={i} style={[styles.bar, { height: step * 0.6 }, isFilled && styles.filled]} />
                    ))}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <Txt size={15} color={colors.muted}>
        Une ligne jaune est une étagère déjà inventoriée.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  zones: { gap: 20 },
  wall: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: GAP, paddingBottom: 8, borderBottomWidth: 6, borderBottomColor: colors.floor },
  cell: { gap: 6, padding: 8, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: colors.teal, overflow: 'hidden' },
  bar: { borderRadius: 1, backgroundColor: colors.tealBar },
  filled: { backgroundColor: colors.yellow },
});
