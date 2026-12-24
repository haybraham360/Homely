// The account Apple's and Google's reviewers sign in with (docs/13). An ordinary guest with a long
// random password, open only while a store is reviewing.
import { randomInt } from 'node:crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';

import type { Database } from '../src/lib/database.types.ts';

type Db = SupabaseClient<Database>;
/** No letters or numbers that look alike: a reviewer may type it by hand. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const FOREVER = '876000h';

/** Six groups of four, about 118 bits. */
export function newPassword(): string {
  const group = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return Array.from({ length: 6 }, group).join('-');
}

async function find(db: Db, email: string): Promise<User | null> {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error('The accounts could not be read.');
    const user = data.users.find((u) => u.email?.toLowerCase() === email);
    if (user) return user;
    if (data.users.length < 1000) return null;
  }
}

/** Only an account this made. A mistyped address must never open, or shut, a real person's. */
function refuseUnlessOurs(user: User) {
  if (user.app_metadata.store_reviewer !== true) {
    throw new Error('That email belongs to someone else. Use one that is only for reviewers.');
  }
}

/** Never for someone with more rights than a guest, whose account a shared password would open. */
async function refuseIfStaff(db: Db, id: string) {
  const { data, error } = await db.from('user_roles').select('role').eq('user_id', id);
  if (error) throw new Error('The roles could not be read.');
  const role = data[0]?.role; // guests have none
  if (role)
    throw new Error(
      `That account has the ${role} role. Use an address that is only for reviewers.`,
    );
}

/** Makes the account if needed and gives it a new password, which it returns once. */
export async function openReviewer(db: Db, address: string): Promise<string> {
  const email = address.trim().toLowerCase();
  const password = newPassword();
  let user = await find(db, email);
  if (user) {
    refuseUnlessOurs(user);
    await refuseIfStaff(db, user.id);
    const { error } = await db.auth.admin.updateUserById(user.id, {
      password,
      email_confirm: true,
      ban_duration: 'none',
    });
    if (error) throw new Error(`The account could not be opened: ${error.message}`);
  } else {
    const made = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { store_reviewer: true }, // people can't change this themselves
    });
    if (made.error) throw new Error(`The account could not be made: ${made.error.message}`);
    user = made.data.user;
  }
  // So the reviewer isn't asked for a name. One they chose themselves stays.
  const named = await db
    .from('profiles')
    .update({ first_name: 'Reviewer' })
    .eq('id', user.id)
    .eq('first_name', '');
  if (named.error) throw new Error('The account is open, but its name could not be saved.');
  return password;
}

/** Nobody can sign in to it again, by password or by code. A phone signed in now stops within an hour. */
export async function closeReviewer(db: Db, address: string): Promise<void> {
  const user = await find(db, address.trim().toLowerCase());
  if (!user) throw new Error('There is no account with that email.');
  refuseUnlessOurs(user);
  const { error } = await db.auth.admin.updateUserById(user.id, {
    password: newPassword(),
    ban_duration: FOREVER,
  });
  if (error) throw new Error(`The account could not be closed: ${error.message}`);
}
