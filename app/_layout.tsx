import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ForgetOnSignOut } from '@/features/account/forget';
import { MessagesLive } from '@/features/messages/hooks';
import { PushSetup } from '@/features/notifications/push-setup';
import { QueryProvider } from '@/lib/query';
import { fontFiles } from '@/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts(fontFiles);

  useEffect(() => {
    // If the fonts fail, carry on with the phone's own font rather than a blank screen.
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={styles.root}>
      <QueryProvider>
        <ForgetOnSignOut />
        <MessagesLive />
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }}>
          {/* A sheet over whatever the person was doing (docs/07, Sign in). */}
          <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
        </Stack>
        <PushSetup />
      </QueryProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
