import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../theme';
import { Button, ripple } from './Button';
import { Txt } from './Txt';

export function CodeTag({ code, size = 24 }: { code: string; size?: number }) {
  return (
    <View style={styles.tag}>
      <Txt size={size} weight="condensed">
        {code}
      </Txt>
    </View>
  );
}

/** Arrondis d'une ligne selon sa place dans le bloc : les listes virtualisées n'ont pas de conteneur par bloc. */
export const blockEdge = (first: boolean, last: boolean): ViewStyle => ({
  borderTopLeftRadius: first ? 14 : 0,
  borderTopRightRadius: first ? 14 : 0,
  borderBottomLeftRadius: last ? 14 : 0,
  borderBottomRightRadius: last ? 14 : 0,
  borderBottomWidth: last ? 0 : 1,
  borderBottomColor: colors.line,
  overflow: 'hidden',
});

type PlaceRowProps = { name: string; sub?: string; code: string; onPress: () => void; first: boolean; last: boolean };

export function PlaceRow({ name, sub, code, onPress, first, last }: PlaceRowProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[name, sub, `rangé en ${code}`].filter(Boolean).join(', ')}
      android_ripple={ripple}
      style={[styles.row, blockEdge(first, last)]}>
      <View style={styles.text}>
        <Txt weight="semibold">{name}</Txt>
        {!!sub && (
          <Txt size={14} color={colors.muted}>
            {sub}
          </Txt>
        )}
      </View>
      <CodeTag code={code} />
    </Pressable>
  );
}

export function Card({ children, style, ref }: { children: ReactNode; style?: StyleProp<ViewStyle>; ref?: Ref<ComponentRef<typeof View>> }) {
  return <View ref={ref} style={[styles.card, style]}>{children}</View>;
}

export function EmptyCard({ title, text, action, onPress }: { title: string; text: string; action: string; onPress: () => void }) {
  return (
    <Card style={styles.empty}>
      <Txt size={20} weight="bold" accessibilityRole="header">
        {title}
      </Txt>
      <Txt>{text}</Txt>
      <Button label={action} big onPress={onPress} />
    </Card>
  );
}

const styles = StyleSheet.create({
  tag: { paddingHorizontal: 10, paddingVertical: 1, borderRadius: 5, backgroundColor: colors.yellow },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 14, paddingRight: 12, backgroundColor: colors.white },
  text: { flex: 1 },
  card: { padding: 16, borderRadius: 14, backgroundColor: colors.white },
  empty: { gap: 12 },
});
