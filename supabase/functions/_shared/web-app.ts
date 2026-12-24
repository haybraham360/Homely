// The web version of the app. Browsers let a page call our functions only if we name its address,
// so exactly one is named: WEB_APP_URL. Unset means no web page may call them.

const HOME_NETWORK =
  /^(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/;

/** The address without a path, or null when it isn't one we can trust. */
export function webAppAddress(value = Deno.env.get('WEB_APP_URL')): string | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (value.replace(/\/$/, '') !== url.origin) return null;
  const safe =
    url.protocol === 'https:' || (url.protocol === 'http:' && HOME_NETWORK.test(url.hostname));
  return safe ? url.origin : null;
}

type Handler = (req: Request) => Response | Promise<Response>;

/** Lets our own web version call a function. Phones send no origin and see no difference. */
export function forWebApp(handler: Handler, allowed: string | null = webAppAddress()): Handler {
  return async (req) => {
    const ours = allowed !== null && req.headers.get('origin') === allowed;
    if (!ours) return await handler(req);
    // The browser asks first, with nothing in it to read or change.
    const res = req.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handler(req);
    const headers = new Headers(res.headers);
    headers.set('access-control-allow-origin', allowed);
    headers.append('vary', 'Origin');
    if (req.method === 'OPTIONS') {
      headers.set('access-control-allow-methods', 'POST');
      headers.set(
        'access-control-allow-headers',
        'authorization, apikey, content-type, x-client-info',
      );
      headers.set('access-control-max-age', '600');
    }
    return new Response(res.body, { status: res.status, headers });
  };
}
