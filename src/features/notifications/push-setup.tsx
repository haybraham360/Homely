// Runs once for the whole app: registers this phone while someone is signed in, and opens the
// right screen when a notification is tapped.
import { onlineManager } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/features/account/session';

import { pushLibrary, refreshPush, screenFor } from './push';

export function PushSetup() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const path = usePathname();
  const showing = useRef(path);
  useEffect(() => {
    showing.current = path;
  }, [path]);

  useEffect(() => {
    if (!userId) return;
    const go = () => void refreshPush(userId);
    go();
    const offOnline = onlineManager.subscribe((online) => {
      if (online) go();
    });
    // The person may have changed it in the phone's settings.
    const app = AppState.addEventListener('change', (next) => {
      if (next === 'active') go();
    });
    const token = pushLibrary()?.addPushTokenListener(() => void refreshPush(userId, true));
    return () => {
      offOnline();
      app.remove();
      token?.remove();
    };
  }, [userId]);

  useEffect(() => {
    const lib = pushLibrary();
    if (!lib) return;
    lib.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const to = screenFor(request.content.data);
        // The chat it is about is already on screen.
        const seen = to !== null && showing.current === `/${to.screen}/${to.id}`;
        return {
          shouldShowBanner: !seen,
          shouldShowList: !seen,
          shouldPlaySound: !seen,
          shouldSetBadge: false,
        };
      },
    });
    const open = (data: unknown) => {
      // Once only: it is kept, and would open again next time.
      lib.clearLastNotificationResponse();
      const to = screenFor(data);
      if (!to || showing.current === `/${to.screen}/${to.id}`) return;
      if (to.screen === 'chat') router.push({ pathname: '/chat/[id]', params: { id: to.id } });
      else router.push({ pathname: '/trip/[id]', params: { id: to.id } });
    };
    // The tap that started the app came before anyone was listening.
    const first = lib.getLastNotificationResponse();
    if (first) open(first.notification.request.content.data);
    const taps = lib.addNotificationResponseReceivedListener((r) =>
      open(r.notification.request.content.data),
    );
    return () => taps.remove();
  }, []);

  return null;
}
