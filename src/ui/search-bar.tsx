import { Pressable, StyleSheet, View } from 'react-native';

import { colors, floatShadow, minTouch, radius, space } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

type Props = {
  onPress: () => void;
  /** A sample request shown under the prompt. */
  example?: string;
};

/** The round bar at the top of Explore. Tapping it opens Search. */
export function SearchBar({ onPress, example }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Where do you want to stay?"
      accessibilityHint="Opens search"
      onPress={onPress}
      style={({ pressed }) => [styles.bar, pressed && styles.pressed]}
    >
      <Icon name="search" size={22} color="ink" />
      <View style={styles.text}>
        <Text variant="heading">Where do you want to stay?</Text>
        {example ? (
          <Text variant="small" color="soft" numberOfLines={1}>
            {example}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: minTouch + space.s,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    paddingHorizontal: space.xl,
    paddingVertical: space.m,
    borderRadius: radius.round,
    backgroundColor: colors.white,
    ...floatShadow,
  },
  text: { flex: 1 },
  pressed: { opacity: 0.85 },
});
