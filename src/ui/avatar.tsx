import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';

import { Text } from './text';

// One letter plus any combining marks (tone marks, dot below), without Unicode
// property escapes, which older JavaScript engines may not support.
const MARKS = '\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff';
const FIRST_LETTER = new RegExp(`^[^${MARKS}][${MARKS}]*`);

type Props = {
  name: string;
  photoUri?: string | null;
  size?: number;
};

/** A person's photo, or their first initial when there is none. */
export function Avatar({ name, photoUri, size = 44 }: Props) {
  // First letter with any tone marks, whether the name is stored composed or not.
  const initial = name.trim().normalize('NFC').match(FIRST_LETTER)?.[0]?.toUpperCase() ?? '?';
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
          maxFontSizeMultiplier={1}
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
