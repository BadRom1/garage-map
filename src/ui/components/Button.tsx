import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, TOUCH } from '../theme';
import { Icon, type IconName } from './Icon';
import { Txt } from './Txt';

const VARIANTS = {
  primary: { background: colors.teal, text: colors.white },
  dark: { background: colors.ink, text: colors.white },
  light: { background: colors.soft, text: colors.ink },
  outline: { background: colors.white, text: colors.ink },
  link: { background: 'transparent', text: colors.ink },
};

type Props = {
  label: string;
  onPress: () => void;
  variant?: keyof typeof VARIANTS;
  /** Quand le libellé seul ne dit pas de quoi il s'agit. */
  accessibilityLabel?: string;
  color?: string;
  big?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, variant = 'primary', accessibilityLabel, color, big, style }: Props) {
  const { background, text } = VARIANTS[variant];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      android_ripple={ripple}
      style={[styles.button, { backgroundColor: background }, variant === 'link' && styles.link, variant === 'outline' && styles.outline, big && styles.big, style]}>
      <Txt size={big ? 18 : 16} weight={big ? 'bold' : 'semibold'} color={color ?? text} style={[styles.label, variant === 'link' && styles.underline]}>
        {label}
      </Txt>
    </Pressable>
  );
}

type IconButtonProps = { icon: IconName; label: string; onPress: () => void; onLongPress?: () => void; color?: string; size?: number; disabled?: boolean; style?: StyleProp<ViewStyle> };

export function IconButton({ icon, label, onPress, onLongPress, color, size = 24, disabled, style }: IconButtonProps) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} android_ripple={{ ...ripple, borderless: true, radius: 24 }} style={[styles.icon, disabled && styles.disabled, style]}>
      <Icon name={icon} color={color} size={size} />
    </Pressable>
  );
}

type OptionsProps<T> = {
  options: readonly { value: T; label: string }[];
  /** null : rien n'est encore choisi. */
  value: T | null;
  onChange: (value: T) => void;
  /** Ce que l'on règle, lu avant chaque choix par TalkBack. */
  about: string;
};

export function Options<T>({ options, value, onChange, about }: OptionsProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={about} style={styles.options}>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Pressable
            key={option.label}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            accessibilityLabel={`${about} : ${option.label}`}
            android_ripple={ripple}
            style={[styles.option, checked ? styles.optionOn : styles.outline]}>
            <Txt weight="semibold" color={checked ? colors.white : colors.ink} style={styles.label}>
              {option.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export const ripple = { color: 'rgba(125, 140, 137, 0.35)' };

const styles = StyleSheet.create({
  button: { minHeight: TOUCH, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  big: { minHeight: 56, borderRadius: 14 },
  link: { paddingHorizontal: 4 },
  outline: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  label: { textAlign: 'center' },
  underline: { textDecorationLine: 'underline' },
  icon: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.3 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // Chaque choix prend la largeur de son texte, et passe à la ligne si le texte est agrandi.
  option: { flexGrow: 1, minWidth: TOUCH, minHeight: TOUCH, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 10, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  optionOn: { backgroundColor: colors.ink, borderWidth: 1, borderColor: colors.ink },
});
