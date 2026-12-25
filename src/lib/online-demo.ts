/**
 * The online demo (docs/13): sample stays and pretend payments, so anyone may look around without
 * an account. Only what the app shows depends on this. What is allowed is up to the server.
 */
export function isOnlineDemo(): boolean {
  return process.env.EXPO_PUBLIC_ONLINE_DEMO === 'true';
}
