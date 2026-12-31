import { useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { encode } from 'uqr';
import { colors } from '../theme';

/** Noir sur blanc, avec la marge de 4 modules que demande la norme. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { width } = useWindowDimensions();
  const { size, path } = useMemo(() => {
    const { data, size: modules } = encode(text, { ecc: 'M', border: 4 });
    return { size: modules, path: data.flatMap((row, y) => row.map((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : ''))).join('') };
  }, [text]);
  const side = Math.min(width - 64, 340);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ alignSelf: 'center' }}>
      <Svg width={side} height={side} viewBox={`0 0 ${size} ${size}`}>
        <Path d={`M0 0h${size}v${size}h-${size}z`} fill={colors.white} />
        <Path d={path} fill="#000000" />
      </Svg>
    </View>
  );
}
