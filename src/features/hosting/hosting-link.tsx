// "Hosting" on the Account tab, only for people with the host role (docs/07). A host is remembered
// on this phone, so a weak network doesn't hide the way in. The database decides what they see.
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { z } from 'zod';

import { readStored, removeStored, writeStored } from '@/lib/device-store';
import { Button } from '@/ui/button';

import { fetchIsHost } from './api';
import { hostingKeys } from './keys';

const KEY = 'homely.host';

async function checkHost(userId: string): Promise<boolean> {
  const host = await fetchIsHost(userId);
  await (host ? writeStored(KEY, userId) : removeStored(KEY));
  return host;
}

export const forgetHost = () => removeStored(KEY);

export function HostingLink({ userId }: { userId: string }) {
  const host = useQuery({ queryKey: hostingKeys.role(userId), queryFn: () => checkHost(userId) });
  const kept = useQuery({
    queryKey: hostingKeys.onPhone(userId),
    queryFn: async () => (await readStored(KEY, z.string())) === userId,
    networkMode: 'always',
  });
  if (!(host.data ?? kept.data)) return null;
  return (
    <Button
      label="Hosting"
      variant="quiet"
      icon="home"
      hint="Your bookings, calendar and money"
      onPress={() => router.push('/hosting')}
    />
  );
}
