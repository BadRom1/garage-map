import type { ComponentRef, Ref } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { fitInside, slotAt } from '../../domain/photo';
import type { Frame, Furniture, Photo } from '../../domain/types';
import { colors } from '../theme';
import { Txt } from './Txt';

type Props = {
  uri: string;
  photo: Photo;
  furniture: Furniture;
  litSlot: number | null;
  /** La photo, pour la mesurer. */
  photoRef?: Ref<ComponentRef<typeof View>>;
  onPick: (slot: number) => void;
  /** Le fichier ne s’affiche pas. */
  onBroken: () => void;
};

/** Assez bas pour laisser voir dessous le contenu de l’étagère. */
const MAX_HEIGHT = 0.45;
const MARGINS = 32;

/** TalkBack l’ignore : `SlotButtons` donne les mêmes choix. */
export function FurniturePhoto({ uri, photo, furniture, litSlot, photoRef, onPick, onBroken }: Props) {
  const { width, height } = useWindowDimensions();
  const size = fitInside(photo, { width: width - MARGINS, height: height * MAX_HEIGHT });
  return (
    <View ref={photoRef} collapsable={false} style={[styles.photo, size]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Pressable
        style={size}
        onPress={({ nativeEvent: { locationX: x, locationY: y } }) => {
          const slot = slotAt(photo.frames, furniture.slots, { x, y }, size);
          if (slot) onPick(slot);
        }}>
        <Frames uri={uri} frames={photo.frames} furniture={furniture} litSlot={litSlot} onBroken={onBroken} />
      </Pressable>
    </View>
  );
}

type FramesProps = { uri: string; frames: Photo['frames']; furniture: Furniture; litSlot: number | null; onBroken?: () => void };

/** L’image et ses cadres, qui laissent passer les appuis. Remplit son parent. */
export function Frames({ uri, frames, furniture, litSlot, onBroken }: FramesProps) {
  const shown = Object.entries(frames).filter(([slot]) => Number(slot) <= furniture.slots);
  // Le cadre allumé par-dessus les autres.
  const ordered = [...shown.filter(([slot]) => Number(slot) !== litSlot), ...shown.filter(([slot]) => Number(slot) === litSlot)];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" resizeMethod="resize" fadeDuration={0} onError={onBroken} />
      {ordered.map(([slot, frame]) => {
        const lit = Number(slot) === litSlot;
        return (
          <View key={slot} style={[styles.frame, position(frame), lit && styles.lit]}>
            <Txt size={lit ? 20 : 14} weight="condensed" maxFontSizeMultiplier={1.2} style={[styles.code, lit && styles.codeLit]}>
              {furniture.letter}
              {slot}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

const percent = (ratio: number) => `${ratio * 100}%` as const;
const position = ({ left, top, right, bottom }: Frame) => ({ left: percent(left), top: percent(top), width: percent(right - left), height: percent(bottom - top) });

const styles = StyleSheet.create({
  photo: { alignSelf: 'center', borderRadius: 8, overflow: 'hidden', backgroundColor: colors.ink },
  frame: { position: 'absolute', alignItems: 'flex-start', borderRadius: 3, borderWidth: 1.5, borderColor: 'rgba(255, 255, 255, 0.75)', overflow: 'hidden' },
  // Sur un tiroir très fin, son code dépasse au lieu d’être coupé.
  lit: { overflow: 'visible', borderWidth: 4, borderColor: colors.yellow, backgroundColor: 'rgba(255, 210, 31, 0.28)' },
  code: { paddingHorizontal: 4, borderBottomRightRadius: 3, backgroundColor: 'rgba(255, 255, 255, 0.75)' },
  codeLit: { paddingHorizontal: 6, backgroundColor: colors.yellow },
});
