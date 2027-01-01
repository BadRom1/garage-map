import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardOpen } from '../state/hooks';
import { useGo } from '../state/navigation';
import { session } from '../state/session';
import { colors, TAB_BAR_HEIGHT } from '../theme';
import { ripple } from './Button';
import { Icon, type IconName } from './Icon';
import { Txt } from './Txt';

export type TabName = 'index' | 'projets' | 'garage' | 'ajouter' | 'racheter';

const TABS: { name: TabName; href: '/' | '/projets' | '/garage' | '/ajouter' | '/racheter'; label: string; icon: IconName }[] = [
  { name: 'index', href: '/', label: 'Chercher', icon: 'search' },
  { name: 'projets', href: '/projets', label: 'Projets', icon: 'projects' },
  { name: 'garage', href: '/garage', label: 'Garage', icon: 'garage' },
  { name: 'ajouter', href: '/ajouter', label: 'Ajouter', icon: 'plus' },
  { name: 'racheter', href: '/racheter', label: 'Courses', icon: 'cart' },
];

/** `stacked` : affichée par un écran posé au-dessus des onglets, qu'il faut alors refermer. */
export function TabBar({ active, stacked }: { active: TabName; stacked?: boolean }) {
  const router = useRouter();
  const { go, isHere } = useGo();
  const { bottom } = useSafeAreaInsets();
  const isKeyboardOpen = useKeyboardOpen();
  if (isKeyboardOpen) return null;
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Navigation principale" style={[styles.bar, { paddingBottom: bottom }]}>
      {TABS.map(({ name, href, label, icon }) => {
        const selected = name === active;
        const color = selected ? colors.teal : colors.mutedOnWhite;
        return (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            android_ripple={ripple}
            style={[styles.tab, selected && styles.selected]}
            onPress={() => {
              const show = (navigate: () => void) => {
                if (name === 'index') session.set({ query: '' });
                navigate();
              };
              if (stacked) go(() => show(() => router.dismissTo(href)));
              // Passer vite d'un onglet à l'autre n'empile rien : pas de délai.
              else if (isHere()) show(() => router.navigate(href));
            }}>
            <Icon name={icon} color={color} width={2.2} />
            <Txt size={14} weight="semibold" color={color} maxFontSizeMultiplier={1.3} numberOfLines={1}>
              {label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: '#c5cfcc' },
  tab: { flex: 1, minHeight: TAB_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 3, borderTopWidth: 4, borderTopColor: 'transparent', paddingBottom: 4 },
  selected: { borderTopColor: colors.teal },
});
