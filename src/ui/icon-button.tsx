import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { colors, floatShadow, minTouch, radius } from '@/theme';

import { Icon, type IconName } from './icon';

type Props = {
  icon: IconName;
  /** Required: what the button does, for screen readers. */
  label: string;
  onPress: () => void;
  /** 'plain' sits on a surface. 'floating' is a white circle over photos or the map. 'solid' is a main action. */
  variant?: 'plain' | 'floating' | 'solid';
  disabled?: boolean;
  /** For toggles such as the heart. */
  selected?: boolean;
  /** Drawn circle size. The touch area is always at least 48. */
  size?: number;
  iconColor?: keyof typeof colors;
  testID?: string;
};

export function IconButton({
  icon,
  label,
  onPress,
  variant = 'plain',
  disabled = false,
  selected,
  size = 36,
  iconColor = 'ink',
  testID,
}: Props) {
  return (
    <Pressable
      accessibilityRole={
        selected === undefined || Platform.OS === 'web' ? 'button' : 'togglebutton'
      }
      // Browsers have no toggle role: they say "pressed" instead.
      {...(Platform.OS === 'web' && selected !== undefined ? { 'aria-pressed': selected } : null)}
      accessibilityLabel={label}
      accessibilityState={{ disabled, ...(selected === undefined ? {} : { checked: selected }) }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.touch,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.circle,
          { width: size, height: size },
          variant === 'floating' && styles.floating,
          variant === 'solid' && styles.solid,
          selected && styles.selected,
        ]}
      >
        <Icon
          name={icon}
          size={Math.round(size * 0.55)}
          color={selected || variant === 'solid' ? 'white' : iconColor}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touch: {
    minWidth: minTouch,
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floating: { backgroundColor: colors.white, ...floatShadow },
  // Feather icons are outlines only, so a chosen toggle fills its circle instead.
  selected: { backgroundColor: colors.indigo },
  solid: { backgroundColor: colors.indigo },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
});
