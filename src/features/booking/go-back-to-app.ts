import * as Linking from 'expo-linking';

/** Leaves the pretend payment page for our own return address, as Paystack's page would. */
export function goBackToApp(address: string): void {
  void Linking.openURL(address).catch(() => undefined);
}
