export const colors = {
  teal: '#0f4c4a',
  tealLight: '#1d6562',
  tealBar: '#3d7a77',
  ink: '#14211f',
  muted: '#4a5a57',
  mutedOnWhite: '#5c6b68',
  background: '#e9edec',
  white: '#ffffff',
  line: '#dfe5e3',
  border: '#7d8c89',
  floor: '#a9b6b3',
  yellow: '#ffd21f',
  highlight: '#fff6cf',
  soft: '#cfe0dd',
  cardboard: '#d9b98c',
  danger: '#a3261a',
};

export const fonts = {
  regular: 'Barlow_400Regular',
  medium: 'Barlow_500Medium',
  semibold: 'Barlow_600SemiBold',
  bold: 'Barlow_700Bold',
  condensed: 'BarlowCondensed_700Bold',
};

export type Weight = keyof typeof fonts;

/** Taille minimale d'une cible tactile, en dp. */
export const TOUCH = 48;
export const TAB_BAR_HEIGHT = 72;
