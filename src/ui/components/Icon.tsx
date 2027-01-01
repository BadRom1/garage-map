import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme';

const PATHS = {
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 21 21',
  projects: 'M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M11 6h10M11 13h10M11 20h10M5 20h2',
  garage: 'M4 3h16v18H4zM4 9h16M4 15h16',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  cart: 'M3 4h3l2.5 11h9.5l2.5-8H7M10 20h.01M17 20h.01',
  close: 'M5 5 19 19M19 5 5 19',
  back: 'M15 5 8 12l7 7',
  down: 'M5 9l7 7 7-7',
  up: 'M5 15l7-7 7 7',
  check: 'M5 12.5 10 17.5 19 7',
  scan: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M7 12h10',
  lend: 'M4 12h15M13 6l6 6-6 6',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24, color = colors.ink, width = 2.4 }: { name: IconName; size?: number; color?: string; width?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      <Path d={PATHS[name]} />
    </Svg>
  );
}
