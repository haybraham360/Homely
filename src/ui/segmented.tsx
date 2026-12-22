import { Pressable, StyleSheet, View } from 'react-native';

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

/** Two or three choices side by side. Exactly one is chosen. */
export function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.track}>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: chosen }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, chosen && styles.chosen]}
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
  segment: {
    flex: 1,
    minHeight: minTouch - space.s,
    paddingHorizontal: space.s,
    borderRadius: radius.button - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chosen: { backgroundColor: colors.indigo },
});
