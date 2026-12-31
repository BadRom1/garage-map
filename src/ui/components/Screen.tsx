import type { ReactNode } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Furniture } from '../../domain/types';
import { furnitureSubtitle } from '../labels';
import { useKeyboardOpen } from '../state/hooks';
import { colors } from '../theme';
import { Button, IconButton } from './Button';
import { Txt } from './Txt';

/** Racine de chaque écran : elle part du haut de la fenêtre, sinon le calcul du clavier est faux. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      {children}
    </KeyboardAvoidingView>
  );
}

/**
 * Bouton principal d'un formulaire, sous la zone qui défile : il reste visible, juste au-dessus du clavier s'il est ouvert.
 * `atBottom` : rien en dessous (pas de barre d'onglets), il faut alors laisser la place des boutons du téléphone.
 */
export function Footer({ children, atBottom }: { children: ReactNode; atBottom?: boolean }) {
  const { bottom } = useSafeAreaInsets();
  const isKeyboardOpen = useKeyboardOpen();
  return <View style={[styles.footer, { paddingBottom: 8 + (atBottom && !isKeyboardOpen ? bottom : 0) }]}>{children}</View>;
}

type HeaderProps = {
  title: string;
  sub?: string;
  onBack?: () => void;
  right?: ReactNode;
  children?: ReactNode;
  /** Faux quand un bandeau occupe déjà le haut de l'écran. */
  atTop?: boolean;
};

export function Header({ title, sub, onBack, right, children, atTop = true }: HeaderProps) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, onBack && styles.compact, { paddingTop: (atTop ? top : 0) + (onBack ? 10 : 22) }]}>
      <View style={styles.bar}>
        {onBack && <IconButton icon="back" label="Retour" color={colors.white} onPress={onBack} />}
        <View style={styles.titles}>
          <Txt size={onBack ? 24 : 28} weight="bold" color={colors.white} accessibilityRole="header">
            {title}
          </Txt>
          {!!sub && (
            <Txt size={onBack ? 15 : 16} color={colors.white}>
              {sub}
            </Txt>
          )}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

const NEIGHBOURS = 5;

export function FurnitureHeader({ furniture, all, onBack, atTop }: { furniture: Furniture; all: readonly Furniture[]; onBack: () => void; atTop?: boolean }) {
  const zone = all.filter((f) => f.zone === furniture.zone);
  const index = zone.findIndex((f) => f.id === furniture.id);
  const start = Math.max(0, Math.min(index - Math.floor(NEIGHBOURS / 2), zone.length - NEIGHBOURS));
  return (
    <Header
      title={`Meuble ${furniture.letter}`}
      sub={furnitureSubtitle(furniture)}
      onBack={onBack}
      atTop={atTop}
      right={
        <View style={styles.neighbours} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {zone.slice(start, start + NEIGHBOURS).map((f) => (
            <View key={f.id} style={[styles.neighbour, f.id === furniture.id && styles.current]}>
              <Txt size={17} weight="condensed" color={f.id === furniture.id ? colors.ink : colors.white} maxFontSizeMultiplier={1.2}>
                {f.letter}
              </Txt>
            </View>
          ))}
        </View>
      }
    />
  );
}

export function ChoiceBanner({ name, cancelLabel, onCancel }: { name: string; cancelLabel: string; onCancel: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.banner, { paddingTop: top + 14 }]}>
      <Txt weight="semibold" style={styles.titles}>
        Où ranges-tu {name} ? Choisis un meuble, puis une étagère.
      </Txt>
      <Button label="Annuler" variant="dark" accessibilityLabel={cancelLabel} onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  footer: { paddingTop: 8, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.background },
  header: { paddingHorizontal: 16, paddingBottom: 18, backgroundColor: colors.teal, gap: 14 },
  compact: { paddingLeft: 6, paddingBottom: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  titles: { flex: 1 },
  neighbours: { flexDirection: 'row', gap: 4 },
  neighbour: { width: 22, height: 34, borderRadius: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tealLight },
  current: { backgroundColor: colors.yellow },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 14, backgroundColor: colors.yellow },
});
