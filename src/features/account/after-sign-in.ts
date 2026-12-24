// What to finish once the person has signed in, such as saving the stay they hearted.
// Kept in memory only: if the app closes mid sign-in, nothing is done without them.
import { router } from 'expo-router';
import { Platform } from 'react-native';

let pending: (() => void) | null = null;
let openedAt = 0;

/** Opens the sign-in sheet over the current screen, then runs `then` once signed in. */
export function askToSignIn(then?: () => void) {
  // A quick double tap opens one sheet, not two.
  const now = Date.now();
  if (now - openedAt < 1000) return;
  openedAt = now;
  pending = then ?? null;
  router.push('/sign-in');
}

/**
 * Runs what the person started if they are signed in, or drops it if not. Safe to call more
 * than once: the sheet calls it however it closes (button, swipe down or Android back).
 */
export function settleSignIn(signedIn: boolean) {
  const then = pending;
  pending = null;
  if (signedIn) then?.();
}

/** Closes the sheet, back to where the person was, and finishes what they started. */
export function finishSignIn() {
  // Close first: closing after a new page opened would close that page instead.
  const then = pending;
  pending = null;
  if (then && Platform.OS === 'web') afterGoingBack(then);
  closeSheet();
  if (Platform.OS !== 'web') then?.();
}

/** A browser goes back a moment later, and would take a page opened before then with it. */
function afterGoingBack(then: () => void) {
  const run = () => {
    clearTimeout(late);
    removeEventListener('popstate', run);
    // The router hears about it first, then this.
    setTimeout(then, 0);
  };
  // There is no "gone back" when the sheet was the first page.
  const late = setTimeout(run, 1000);
  addEventListener('popstate', run);
}

/** Closed without signing in: nothing is done on their behalf. */
export function cancelSignIn() {
  settleSignIn(false);
  closeSheet();
}

function closeSheet() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
