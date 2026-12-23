// Space and shape tokens from docs/06-design.md.
import { colors } from './colors';

/** Spacing steps: 4, 8, 12, 16, 20, 28, 44. */
export const space = {
  xs: 4,
  s: 8,
  m: 12,
  l: 16,
  xl: 20,
  xxl: 28,
  xxxl: 44,
} as const;

export const screenMargin = space.xl;

export const radius = {
  photo: 14,
  button: 10,
  input: 10,
  requestBox: 12,
  sheet: 20,
  sentenceBar: 20,
  round: 999,
} as const;

/** The smallest area a finger can reliably hit, even if the drawn shape is smaller. */
export const minTouch = 48;

/**
 * The one soft shadow, only for the search bar and things that float over content.
 * Android 8 and older can't draw it, so a thin pale edge keeps white on white visible.
 */
export const floatShadow = {
  borderWidth: 1,
  borderColor: colors.pale,
  boxShadow: [
    {
      offsetX: 0,
      offsetY: 3,
      blurRadius: 10,
      spreadDistance: 0,
      color: `${colors.ink}1A`, // ink at 10%
    },
  ],
} as const;

export const hairline = 1;

/** Sentence marker animation, and nothing else moves on its own. */
export const markerDurationMs = 250;

/** Map pins: price pins and group pins. The chosen pin has a thicker border, not just a colour. */
export const pin = { border: 1.5, borderChosen: 3, paddingVertical: 6 } as const;
