import { StyleSheet, View } from 'react-native';

import { formatNaira } from '@/lib/money';
import { colors, hairline, space } from '@/theme';

import { Text } from './text';

export type PriceLine = { label: string; amountKobo: number };

type Props = {
  /** Lines and total come from quote_booking(). Nothing is added up here. */
  lines: PriceLine[];
  totalKobo: number;
};

export function PriceBreakdown({ lines, totalKobo }: Props) {
  return (
    <View style={styles.box}>
      {lines.map((line) => (
        <View
          key={line.label}
          accessible
          accessibilityLabel={`${line.label}, ${formatNaira(line.amountKobo)}`}
          style={styles.row}
        >
          <Text style={styles.label}>{line.label}</Text>
          <Text tabular align="right">
            {formatNaira(line.amountKobo)}
          </Text>
        </View>
      ))}
      <View
        accessible
        accessibilityLabel={`Total, ${formatNaira(totalKobo)}`}
        style={[styles.row, styles.total]}
      >
        <Text variant="bodyStrong" style={styles.label}>
          Total
        </Text>
        <Text variant="bodyStrong" tabular align="right">
          {formatNaira(totalKobo)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.m },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.l, flexWrap: 'wrap' },
  label: { flexShrink: 1 },
  total: { borderTopWidth: hairline, borderTopColor: colors.line, paddingTop: space.m },
});
