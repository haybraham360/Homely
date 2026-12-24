// delete-account: deletes the signed-in person's account (docs/10, Deleting an account).
// The person comes only from their session token. Nothing about them is logged.
// Order: database data first (it refuses with an upcoming booking), then every session,
// then the sign-in itself, then its lines in Supabase's sign-in log. Each step is safe to repeat, so a failed attempt can be retried.

export type RefusalCode = 'has_upcoming_booking' | 'host_contact_support';

export type DeleteDeps = {
  /** Every publishable key the project has. Sent by the app in the apikey header. */
  publishableKeys: string[];
  /** The user id for a session token, or null when it isn't a valid sign-in. */
  readUser: (token: string) => Promise<string | null>;
  /** delete_account_data(). Returns a refusal code, or null when done. */
  deleteData: (userId: string) => Promise<RefusalCode | null>;
  /** Ends every session for this person. */
  signOutEverywhere: (token: string) => Promise<boolean>;
  /** Soft-deletes the sign-in with Supabase's admin method. */
  softDeleteSignIn: (userId: string) => Promise<boolean>;
  /** Removes their email from Supabase's own sign-in log. */
  forgetSignIns: (userId: string) => Promise<boolean>;
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function error(status: number, code: string): Response {
  return reply(status, { error: { code } });
}

export function createHandler(deps: DeleteDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return error(405, 'invalid_request');
    const apikey = req.headers.get('apikey') ?? '';
    if (!apikey || !deps.publishableKeys.includes(apikey)) return error(401, 'invalid_request');

    const auth = req.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return error(401, 'not_signed_in');

    try {
      const userId = await deps.readUser(token);
      if (!userId) return error(401, 'not_signed_in');

      const refused = await deps.deleteData(userId);
      if (refused) return error(409, refused);

      // Sessions end first: once the sign-in is gone the token can no longer be used to do it.
      await deps.signOutEverywhere(token);
      if (!(await deps.softDeleteSignIn(userId))) return error(500, 'unavailable');
      // The account is gone either way: the daily clean-up does this again.
      if (!(await deps.forgetSignIns(userId).catch(() => false))) {
        console.error(JSON.stringify({ event: 'sign_in_log_not_cleared' }));
      }
      return reply(200, { deleted: true });
    } catch {
      console.error(JSON.stringify({ event: 'delete_account_failed' }));
      return error(500, 'unavailable');
    }
  };
}
