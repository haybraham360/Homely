// Fonts and text styles from docs/06-design.md.
// Font names are the keys given to useFonts, so they match on Android and iOS.
// Never set fontWeight with these: each weight is its own font file.
import { Anybody_600SemiBold } from '@expo-google-fonts/anybody/600SemiBold';
import { RedditSans_400Regular } from '@expo-google-fonts/reddit-sans/400Regular';
import { RedditSans_600SemiBold } from '@expo-google-fonts/reddit-sans/600SemiBold';
import { RedditSans_700Bold } from '@expo-google-fonts/reddit-sans/700Bold';

export const fontFiles = {
  Anybody_600SemiBold,
  RedditSans_400Regular,
  RedditSans_600SemiBold,
  RedditSans_700Bold,
};

export const fonts = {
  display: 'Anybody_600SemiBold',
  regular: 'RedditSans_400Regular',
  semibold: 'RedditSans_600SemiBold',
  bold: 'RedditSans_700Bold',
} as const satisfies Record<string, keyof typeof fontFiles>;

type TextStyleToken = {
  fontFamily: (typeof fonts)[keyof typeof fonts];
  fontSize: number;
  lineHeight: number;
};

export const textStyles = {
  question: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38 },
  sentence: { fontFamily: fonts.display, fontSize: 20, lineHeight: 28 },
  sentenceSmall: { fontFamily: fonts.display, fontSize: 16, lineHeight: 23 },
  rowTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24 },
  title: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29 },
  heading: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 21 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  smallStrong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  tabLabel: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
} as const satisfies Record<string, TextStyleToken>;

export type TextVariant = keyof typeof textStyles;
