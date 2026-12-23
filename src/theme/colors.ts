// Colour tokens from docs/06-design.md.
export const colors = {
  ink: '#10183A',
  indigo: '#17255A',
  mid: '#3F5BA9',
  pale: '#DCE6F5',
  mist: '#F1F4F9',
  danfo: '#FFC21A',
  soft: '#55607F',
  line: '#7C89AB',
  white: '#FFFFFF',
  error: '#B3261E',
  success: '#1B6B45',
} as const;

/** The approximate-area circle on maps: `mid` at 18% so streets still show through. */
export const mapAreaFill = 'rgba(63, 91, 169, 0.18)';
