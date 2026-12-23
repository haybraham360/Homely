// Calls to Supabase Auth and the person's own profile. Errors are thrown as they come;
// the screen turns them into words with signInErrorCode().
import { supabase } from '@/lib/supabase';

/** Emails a 6-digit code. Makes the account the first time, which starts with no name. */
export async function sendCode(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  });
  if (error) throw error;
}

/** Checks the code and starts the session. Returns the signed-in person's id. */
export async function verifyCode(email: string, token: string): Promise<string> {
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw error;
  if (!data.user) throw new Error('no_user');
  return data.user.id;
}

export async function fetchFirstName(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from('profiles')
    .select('first_name')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data.first_name;
}

export async function saveFirstName(userId: string, firstName: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ first_name: firstName })
    .eq('id', userId);
  if (error) throw error;
}

/** Signs out on this phone only. Other phones stay signed in. */
export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}
