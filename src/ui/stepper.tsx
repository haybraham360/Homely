import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { space } from '@/theme';

import { IconButton } from './icon-button';
import { Text } from './text';

type Props = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max: number;
  /** How to say the value, such as n => `${n} guests`. */
  describe?: (value: number) => string;
};

/** Minus and plus around a number. A screen reader can swipe up or down to change it. */
export function Stepper({ label, value, onChange, min = 0, max, describe = String }: Props) {
  const canLower = value > min;
  const canRaise = value < max;
  const change = (next: number) => onChange(Math.min(max, Math.max(min, next)));
  // The buttons say only "More guests", so say the new number too.
  const press = (next: number) => {
    change(next);
    AccessibilityInfo.announceForAccessibility(describe(next));
  };

  return (
    <View style={styles.row}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: describe(value), min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment' && canRaise) change(value + 1);
          if (event.nativeEvent.actionName === 'decrement' && canLower) change(value - 1);
        }}
        style={styles.text}
      >
        <Text variant="heading">{label}</Text>
      </View>
      <View style={styles.controls}>
        <IconButton
          icon="minus"
          label={`Fewer ${label.toLowerCase()}`}
          onPress={() => press(value - 1)}
          disabled={!canLower}
          variant="floating"
        />
        <Text
          variant="heading"
          tabular
          align="center"
          style={styles.value}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {value}
        </Text>
        <IconButton
          icon="plus"
          label={`More ${label.toLowerCase()}`}
          onPress={() => press(value + 1)}
          disabled={!canRaise}
          variant="floating"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.s,
    paddingVertical: space.s,
  },
  text: { flexShrink: 1, minHeight: 48, justifyContent: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center' },
  value: { minWidth: 32 },
});
