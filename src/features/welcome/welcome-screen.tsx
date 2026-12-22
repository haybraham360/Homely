// Phase 0 placeholder. Phase 2 replaces it with the Explore tab, our Text component and fonts.
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/colors';

export function WelcomeScreen() {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.name}>
        Homely
      </Text>
      <Text style={styles.line}>Where do you want to stay?</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.white,
  },
  name: { color: colors.indigo, fontSize: 34, fontWeight: '600' },
  line: { color: colors.soft, fontSize: 16 },
});
