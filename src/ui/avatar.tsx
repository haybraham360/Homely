import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';

import { Text } from './text';

type Props = {
  name: string;
  photoUri?: string | null;
  size?: number;
};

/** A person's photo, or their first initial when there is none. */
export function Avatar({ name, photoUri, size = 44 }: Props) {
  const initial = [...name.trim()][0]?.toUpperCase() ?? '?';
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[styles.circle, { width: size, height: size }]}
    >
      {photoUri ? (
        <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
      ) : (
        <Text
          variant="heading"
          color="white"
          style={{ fontSize: size * 0.42, lineHeight: size * 0.6 }}
        >
          {initial}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    borderRadius: radius.round,
    backgroundColor: colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
