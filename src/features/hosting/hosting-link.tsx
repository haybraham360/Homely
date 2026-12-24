// "Hosting" on the Account tab, only for people with the host role (docs/07).
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import { Button } from '@/ui/button';

import { fetchIsHost } from './api';
import { hostingKeys } from './keys';

export function HostingLink({ userId }: { userId: string }) {
  const host = useQuery({ queryKey: hostingKeys.role(userId), queryFn: () => fetchIsHost(userId) });
  if (!host.data) return null;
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
