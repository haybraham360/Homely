import { StyleSheet, View, type DimensionValue } from 'react-native';

import { colors, radius, space } from '@/theme';

type Props = {
  width?: DimensionValue;
  height: number;
  round?: boolean;
};

/** A still grey block where content will appear. No shimmer: nothing moves on its own. */
export function Skeleton({ width = '100%', height, round = false }: Props) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.block, { width, height }, round && styles.round]}
    />
  );
}

/** One grey block that screen readers hear as "Loading" and what. */
export function Loading({ what, height }: { what: string; height: number }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`Loading ${what}`}>
      <Skeleton height={height} />
    </View>
  );
}

/** Placeholder for a StayCard while it loads. Screen readers hear "Loading" once. */
export function StayCardSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <View accessible accessibilityLabel="Loading" style={styles.card}>
      <Skeleton height={compact ? 150 : 262} />
      <Skeleton width="70%" height={18} />
      <Skeleton width="45%" height={16} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: { backgroundColor: colors.mist, borderRadius: radius.button },
  round: { borderRadius: radius.round },
  card: { gap: space.s },
});
