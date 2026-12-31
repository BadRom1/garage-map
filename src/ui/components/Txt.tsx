import { Text, type TextProps } from 'react-native';
import { colors, fonts, type Weight } from '../theme';

type Props = TextProps & { size?: number; weight?: Weight; color?: string };

export function Txt({ size = 16, weight = 'regular', color = colors.ink, style, ...props }: Props) {
  const lineHeight = Math.round(size * (size >= 24 ? 1.15 : 1.35));
  return <Text {...props} style={[{ fontFamily: fonts[weight], fontSize: size, lineHeight, color }, style]} />;
}

export function SectionTitle({ children }: { children: string }) {
  return (
    <Txt size={18} weight="bold" accessibilityRole="header" style={{ marginBottom: 8 }}>
      {children}
    </Txt>
  );
}
