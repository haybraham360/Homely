// The logo page while the app opens. Only for Expo Go, which shows its own loading page in place
// of ours; an installed app has the real one from app.json, and this copies how it looks.
import { Image } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

const SHOWN_MS = 1200;

export function Opening({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [onDone]);

  return (
    <View style={styles.page} accessible accessibilityRole="image" accessibilityLabel="Homely">
      <Image
        source={require('../../assets/images/splash-icon.png')}
        style={styles.logo}
        contentFit="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.indigo,
  },
  logo: { width: 120, height: 120 },
});
