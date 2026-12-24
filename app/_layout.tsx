import { isRunningInExpoGo } from 'expo';
import { useFonts } from 'expo-font';
import { Stack, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CrashScreen } from '@/features/crash/crash-screen';
import { ForgetOnSignOut } from '@/features/account/forget';
import { MessagesLive } from '@/features/messages/hooks';
import { PushSetup } from '@/features/notifications/push-setup';
import { showingScreen, startCrashReports } from '@/lib/crash';
import { QueryProvider } from '@/lib/query';
import { fontFiles } from '@/theme';
import { AlertHost } from '@/ui/alert';
import '@/ui/browser-keys';
import { Opening } from '@/ui/opening';

SplashScreen.preventAutoHideAsync();
startCrashReports();

/** Shown by Expo Router when the app itself broke. */
export { CrashScreen as ErrorBoundary };
/** The same for each screen, so one that breaks leaves the rest of the app standing. */
export const unstable_settings = { screenErrorBoundary: CrashScreen };

export default function RootLayout() {
  const [loaded, error] = useFonts(fontFiles);
  const [opening, setOpening] = useState(isRunningInExpoGo);
  const opened = useCallback(() => setOpening(false), []);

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
        <StatusBar style={opening ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false }}>
          {/* A sheet over whatever the person was doing (docs/07, Sign in). */}
          <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
        </Stack>
        <PushSetup />
        <WhichScreen />
        <AlertHost />
        {opening ? <Opening onDone={opened} /> : null}
      </QueryProvider>
    </GestureHandlerRootView>
  );
}

/** For crash reports: the screen's pattern, never its id. */
function WhichScreen() {
  const segments = useSegments();
  useEffect(() => showingScreen(segments), [segments]);
  return null;
}

const styles = StyleSheet.create({ root: { flex: 1 } });
