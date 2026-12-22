import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { colors, minTouch, radius, space } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

export type ButtonVariant = 'main' | 'quiet' | 'danger';

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  /** Read after the label by screen readers, for what happens next. */
  hint?: string;
  fullWidth?: boolean;
  testID?: string;
};

const look = {
  main: { background: colors.indigo, border: colors.indigo, text: 'white' },
  quiet: { background: colors.white, border: colors.line, text: 'indigo' },
  danger: { background: colors.white, border: colors.error, text: 'error' },
} as const;

/** Buttons name the action, and keep that name all the way through. */
export function Button({
  label,
  onPress,
  variant = 'main',
  loading = false,
  disabled = false,
  icon,
  hint,
  fullWidth = false,
  testID,
}: Props) {
  const inactive = disabled || loading;
  const colorsFor = look[variant];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: colorsFor.background, borderColor: colorsFor.border },
        fullWidth && styles.fullWidth,
        disabled && !loading && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator color={colors[colorsFor.text]} />
        ) : icon ? (
          <Icon name={icon} size={20} color={colorsFor.text} />
        ) : null}
        <Text variant="heading" color={colorsFor.text} align="center" style={styles.label}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: minTouch,
    paddingHorizontal: space.xl,
    paddingVertical: space.m,
    borderRadius: radius.button,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  fullWidth: { alignSelf: 'stretch' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.s,
    flexShrink: 1,
  },
  label: { flexShrink: 1 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
});
