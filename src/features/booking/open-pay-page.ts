import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

/** Opens Paystack over the app. Ends however it closes: paid, cancelled or sent back. */
export async function openPayPage(page: string, _bookingId: string): Promise<void> {
  await WebBrowser.openAuthSessionAsync(page, Linking.createURL('/trip'));
}
