// payment-return (docs/05): Paystack sends the browser here after paying. It changes nothing.
// Supabase shows HTML pages only on a custom domain, so this redirects to the app with a short
// plain-text line instead of a page with a button (docs/13). The app checks the payment itself.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function handler(req: Request): Response {
  if (req.method !== 'GET') return new Response(null, { status: 405 });
  const id = new URL(req.url).searchParams.get('booking_id') ?? '';
  const location = UUID.test(id) ? `homely://trip/${id.toLowerCase()}?from=payment` : 'homely://trips';
  return new Response('Payment finished. Go back to the Homely app to see your booking.', {
    status: 302,
    headers: { location, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
