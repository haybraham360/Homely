import { Pressable, StyleSheet } from 'react-native';

import { colors, floatShadow, minTouch, radius, space } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

type Props = {
  label?: string;
  icon?: IconName;
  onPress: () => void;
};

/** Floating pill at the bottom of results: "Map", or "List" on the map. */
export function MapButton({ label = 'Map', icon = 'map', onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
    >
      <Icon name={icon} size={20} color="white" />
      <Text variant="heading" color="white">
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: space.xl,
    borderRadius: radius.round,
    backgroundColor: colors.ink,
    alignSelf: 'center',
    ...floatShadow,
  },
  pressed: { opacity: 0.85 },
});
