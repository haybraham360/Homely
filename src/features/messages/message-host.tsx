// "Message Ngozi" on the stay and trip pages: opens the one chat about that stay (docs/09).
import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';

import { askToSignIn } from '@/features/account/after-sign-in';
import { useSession } from '@/features/account/session';
import { space } from '@/theme';
import { Button } from '@/ui/button';
import { Notice } from '@/ui/notice';

import { startConversation, StartError } from './api';
import { startWords } from './present';

type Props = { listingId: string; host: string; label?: string };

export function MessageHost({ listingId, host, label = `Message ${host}` }: Props) {
  const { session, keptUserId } = useSession();
  const start = useMutation({
    networkMode: 'always',
    mutationFn: () => startConversation(listingId),
    onSuccess: (id) => router.push({ pathname: '/chat/[id]', params: { id } }),
  });
  const code = start.error instanceof StartError ? start.error.code : 'unavailable';
  return (
    <View style={{ gap: space.m }}>
      <Button
        label={label}
        icon="message-square"
        variant="quiet"
        fullWidth
        loading={start.isPending}
        onPress={() => {
          if (start.isPending) return;
          // A sign-in that can't be renewed offline: the answer says to connect.
          if (session || keptUserId) start.mutate();
          else askToSignIn(() => start.mutate());
        }}
      />
      {start.error ? <Notice tone="error" messages={startWords(code)} /> : null}
    </View>
  );
}
