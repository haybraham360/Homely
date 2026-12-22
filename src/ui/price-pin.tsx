import { Pressable, StyleSheet } from 'react-native';

import { formatNairaShort } from '@/lib/money';
import { colors, floatShadow, radius, space } from '@/theme';

import { Text } from './text';

type Props = {
  priceKobo: number;
  /** Full words for screen readers, such as "Quiet two-bedroom, ₦135,000 a night". */
  label: string;
  selected?: boolean;
  onPress: () => void;
};

/** Map pin. The short form (₦135k) is used here and nowhere else. */
export function PricePin({ priceKobo, label, selected = false, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={10}
      style={[styles.pin, selected && styles.selected]}
    >
      <Text variant="smallStrong" tabular maxFontSizeMultiplier={1.3}>
        {formatNairaShort(priceKobo)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pin: {
    backgroundColor: colors.white,
    borderRadius: radius.round,
    paddingHorizontal: space.m,
    paddingVertical: space.xs + 2,
    borderWidth: 1.5,
    borderColor: colors.white,
    ...floatShadow,
  },
  // The chosen pin is one of the three places yellow is allowed.
  selected: { backgroundColor: colors.danfo, borderColor: colors.ink },
});
