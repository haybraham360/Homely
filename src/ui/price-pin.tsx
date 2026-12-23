import { StyleSheet, View } from 'react-native';

import { formatNairaShort } from '@/lib/money';
import { colors, floatShadow, pin, radius, space } from '@/theme';

import { Text } from './text';

type Props = {
  priceKobo: number;
  selected?: boolean;
};

/**
 * Map pin. The short form (₦135k) is used here and nowhere else.
 * Drawing only: on Android a map marker is drawn as a picture, so taps and the
 * screen reader label belong on the map's Marker, not inside this view.
 */
export function PricePin({ priceKobo, selected = false }: Props) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.pin, selected && styles.selected]}
    >
      <Text variant="smallStrong" tabular maxFontSizeMultiplier={1.3}>
        {formatNairaShort(priceKobo)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pin: {
    backgroundColor: colors.white,
    borderRadius: radius.round,
    paddingHorizontal: space.m,
    paddingVertical: pin.paddingVertical,
    ...floatShadow,
    borderWidth: pin.border,
    borderColor: colors.line,
  },
  // The chosen pin is one of the three places yellow is allowed.
  selected: {
    backgroundColor: colors.danfo,
    borderColor: colors.ink,
    borderWidth: pin.borderChosen,
  },
});
