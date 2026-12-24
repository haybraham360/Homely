/** Still here after this long: the person stopped the page, or it never answered. */
const GIVE_UP_MS = 30_000;

/**
 * In a browser the whole page goes to Paystack, because browsers block a new window opened after a
 * wait. Paystack sends the person back to their trip, which loads the app again. This only ends if
 * they press Back and the browser brings this page back as it was, or if it never left.
 */
export function openPayPage(page: string, bookingId: string): Promise<void> {
  return new Promise((done) => {
    const end = () => {
      clearTimeout(late);
      window.removeEventListener('pageshow', back);
      done();
    };
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) end();
    };
    const late = setTimeout(end, GIVE_UP_MS);
    window.addEventListener('pageshow', back);
    // Back or reload then opens the status page, which asks Paystack first. Otherwise it could
    // show a new pay button to someone whose first payment is still on its way.
    window.history.replaceState(
      window.history.state,
      '',
      `/trip/${encodeURIComponent(bookingId)}?from=payment`,
    );
    window.location.assign(page);
  });
}
