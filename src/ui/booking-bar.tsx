import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, hairline, screenMargin, space } from '@/theme';

import { Button } from './button';
import { Text } from './text';

type Props = {
  /** Already formatted with formatNaira: "₦313,500". */
  price: string;
  /** "2 nights, all fees included" or "a night". */
  caption: string;
  actionLabel: string;
  onAction: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** Shown above the row, such as "When you tap pay, we hold these dates for 15 minutes." */
  note?: string;
};

/** Fixed at the bottom of the stay and pay screens. */
export function BookingBar({
  price,
  caption,
  actionLabel,
  onAction,
  loading,
  disabled,
  note,
}: Props) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.m) }]}>
      {note ? (
        <Text variant="small" color="soft">
          {note}
        </Text>
      ) : null}
      <View style={styles.row}>
        <View accessible accessibilityLabel={`${price}, ${caption}`} style={styles.price}>
          <Text variant="bodyStrong" tabular>
            {price}
          </Text>
          <Text variant="small" color="soft">
            {caption}
          </Text>
        </View>
        <Button label={actionLabel} onPress={onAction} loading={loading} disabled={disabled} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.white,
    borderTopWidth: hairline,
    borderTopColor: colors.pale,
    paddingHorizontal: screenMargin,
    paddingTop: space.m,
    gap: space.s,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.m,
  },
  price: { flexShrink: 1 },
});
