// Asking to turn on notifications (docs/09): only after a first booking or message, and why.
import { useState } from 'react';
import { Linking, View } from 'react-native';

import { space } from '@/theme';
import { Button } from '@/ui/button';
import { Text } from '@/ui/text';

import { dontAskAgain, turnOnPush, usePush } from './push';

function TurnOn({ userId }: { userId: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      label="Turn on notifications"
      variant="quiet"
      loading={busy}
      onPress={() => {
        if (busy) return;
        setBusy(true);
        void turnOnPush(userId).finally(() => setBusy(false));
      }}
    />
  );
}

export function PushOffer({ userId, why }: { userId: string; why: string }) {
  const { state, asked } = usePush();
  if (state !== 'ask' || asked) return null;
  return (
    <View style={{ gap: space.s, marginBottom: space.m }}>
      <Text>{why}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
        <TurnOn userId={userId} />
        <Button label="Not now" variant="quiet" onPress={() => void dontAskAgain()} />
      </View>
    </View>
  );
}

/** On the Account tab. Shows nothing where this phone can't have them. */
export function PushSetting({ userId }: { userId: string }) {
  const { state } = usePush();
  if (state === 'unknown' || state === 'unavailable') return null;
  return (
    <View style={{ gap: space.s }}>
      <Text variant="heading" accessibilityRole="header">
        Notifications
      </Text>
      <Text>
        {state === 'on'
          ? 'On. We tell you about messages and bookings.'
          : 'Off. Turn them on to hear about messages and bookings.'}
      </Text>
      {state === 'ask' ? (
        <TurnOn userId={userId} />
      ) : (
        <Button
          label="Open phone settings"
          variant="quiet"
          onPress={() => void Linking.openSettings()}
        />
      )}
    </View>
  );
}
