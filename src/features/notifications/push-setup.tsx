// Runs once for the whole app: registers this phone while someone is signed in, and opens the
// right screen when a notification is tapped.
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useSession } from '@/features/account/session';
import { bookingKeys } from '@/features/booking/keys';
import { hostingKeys } from '@/features/hosting/keys';
import { messageKeys } from '@/features/messages/keys';
import { tripKeys } from '@/features/trips/keys';

import { pushLibrary, refreshPush, releasePhone, screenFor } from './push';

export function PushSetup() {
  const { ready, session, keptUserId } = useSession();
  const client = useQueryClient();
  const nobody = ready && !keptUserId;
  const userId = session?.user.id ?? null;
  const someone = Boolean(keptUserId);
  const path = usePathname();
  const showing = useRef(path);
  useEffect(() => {
    showing.current = path;
  }, [path]);

  useEffect(() => {
    // Signed out with no network: the server still has to be told.
    if (!userId && !nobody) return;
    const go = () => void (userId ? refreshPush(userId) : releasePhone());
    go();
    const offOnline = onlineManager.subscribe((online) => {
      if (online) go();
    });
    // The person may have changed it in the phone's settings.
    const app = AppState.addEventListener('change', (next) => {
      if (next === 'active') go();
    });
    const token = userId
      ? pushLibrary()?.addPushTokenListener(() => void refreshPush(userId, true))
      : undefined;
    return () => {
      offOnline();
      app.remove();
      token?.remove();
    };
  }, [userId, nobody]);

  useEffect(() => {
    // Not while signed out: loading the library can sign the phone up again.
    const lib = someone ? pushLibrary() : null;
    if (!lib) return;
    // What the news is about may be on screen, or read from before it happened.
    const readAgain = (to: ReturnType<typeof screenFor>) => {
      if (to?.screen === 'chat') void client.invalidateQueries({ queryKey: messageKeys.all });
      if (to?.screen === 'hosting') {
        void client.invalidateQueries({ queryKey: hostingKeys.all });
      }
      if (to?.screen === 'trip') {
        void client.invalidateQueries({ queryKey: bookingKeys.booking(to.id) });
        void client.invalidateQueries({ queryKey: tripKeys.all });
      }
    };
    lib.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const to = screenFor(request.content.data);
        readAgain(to);
        // A chat on screen shows the message itself.
        const seen = to?.screen === 'chat' && showing.current === `/chat/${to.id}`;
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
      readAgain(to);
      if (!to) return;
      const path = to.screen === 'hosting' ? '/hosting' : `/${to.screen}/${to.id}`;
      if (showing.current === path) return;
      if (to.screen === 'hosting') router.push('/hosting');
      else if (to.screen === 'chat') router.push({ pathname: '/chat/[id]', params: { id: to.id } });
      else router.push({ pathname: '/trip/[id]', params: { id: to.id } });
    };
    // The tap that started the app came before anyone was listening.
    const first = lib.getLastNotificationResponse();
    if (first) open(first.notification.request.content.data);
    const taps = lib.addNotificationResponseReceivedListener((r) =>
      open(r.notification.request.content.data),
    );
    return () => taps.remove();
  }, [someone, client]);

  return null;
}
