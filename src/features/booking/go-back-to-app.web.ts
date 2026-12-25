/** In the same tab, and in place of the payment page, so Back doesn't return to a finished one. */
export function goBackToApp(address: string): void {
  window.location.replace(address);
}
