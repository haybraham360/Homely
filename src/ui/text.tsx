import { Text as NativeText, type TextProps } from 'react-native';

import { colors, textStyles, type TextVariant } from '@/theme';

type Props = TextProps & {
  variant?: TextVariant;
  /** Never yellow: yellow text on white can't be read. */
  color?: Exclude<keyof typeof colors, 'danfo'>;
  /** Line up digits, for money and counts. */
  tabular?: boolean;
  align?: 'left' | 'center' | 'right';
};

// Large display text can grow, but not so far that a word no longer fits a line.
const DISPLAY_MAX_SCALE = 1.6;
const DISPLAY: ReadonlySet<TextVariant> = new Set(['question', 'title']);

/** The only text component screens use. Grows with the phone's text size. */
export function Text({
  variant = 'body',
  color = 'ink',
  tabular = false,
  align,
  style,
  maxFontSizeMultiplier,
  ...rest
}: Props) {
  return (
    <NativeText
      {...rest}
      maxFontSizeMultiplier={
        maxFontSizeMultiplier ?? (DISPLAY.has(variant) ? DISPLAY_MAX_SCALE : undefined)
      }
      style={[
        textStyles[variant],
        { color: colors[color] },
        tabular && { fontVariant: ['tabular-nums'] },
        align && { textAlign: align },
        style,
      ]}
    />
  );
}
