// payment-return (docs/05): Paystack sends the browser here after paying. It changes nothing.
// Supabase shows HTML pages only on a custom domain, so this redirects to the app with a short
// plain-text line instead of a page with a button (docs/13). The app checks the payment itself.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `web` is our web version's address from the settings, never from the link. */
export function handler(req: Request, web: string | null): Response {
  if (req.method !== 'GET') return new Response(null, { status: 405 });
  const asked = new URL(req.url).searchParams;
  const id = asked.get('booking_id') ?? '';
  const home = web && asked.get('from') === 'web' ? `${web}/` : 'homely://';
  const location = home + (UUID.test(id) ? `trip/${id.toLowerCase()}?from=payment` : 'trips');
  return new Response('Payment finished. Go back to the Homely app to see your booking.', {
    status: 302,
    headers: { location, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
