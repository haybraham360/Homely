import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { colors, minTouch, radius, space } from '@/theme';

import { Text } from './text';

type Option<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  /** Names the whole choice for screen readers, such as "Price for". */
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
};

// Three labels stop fitting side by side on a narrow phone at about 1.15 times text size.
const FITS = 3.4;

/** Two or three choices side by side, or stacked when the text is large. Exactly one is chosen. */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale * options.length > FITS;
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.track, stacked && styles.trackStacked]}
    >
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: chosen }}
            aria-checked={chosen}
            onPress={() => onChange(option.value)}
            style={[styles.segment, !stacked && styles.share, chosen && styles.chosen]}
          >
            <Text variant="heading" color={chosen ? 'white' : 'ink'} align="center">
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.mist,
    borderRadius: radius.button,
    padding: space.xs,
    gap: space.xs,
  },
  trackStacked: { flexDirection: 'column' },
  share: { flex: 1 },
  segment: {
    minHeight: minTouch,
    paddingHorizontal: space.s,
    borderRadius: radius.button - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chosen: { backgroundColor: colors.indigo },
});
