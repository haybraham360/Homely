/**
 * In a browser the whole page goes to Paystack, because browsers block a new window opened after a
 * wait. Paystack sends the person back to their trip, which loads the app again. This only ends if
 * they press Back and the browser brings this page back as it was.
 */
export function openPayPage(page: string): Promise<void> {
  return new Promise((done) => {
    window.addEventListener('pageshow', (e) => e.persisted && done(), { once: true });
    window.location.assign(page);
  });
}
