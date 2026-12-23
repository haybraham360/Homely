// What to finish once the person has signed in, such as saving the stay they hearted.
// Kept in memory only: if the app closes mid sign-in, nothing is done without them.
import { router } from 'expo-router';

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

/** Closes the sheet, back to where the person was, and finishes what they started. */
export function finishSignIn() {
  const then = pending;
  pending = null;
  closeSheet();
  then?.();
}

/** Closed without signing in: nothing is done on their behalf. */
export function cancelSignIn() {
  pending = null;
  closeSheet();
}

function closeSheet() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
