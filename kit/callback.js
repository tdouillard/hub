/* The callback of the Hub sign-in (auth/callback.html): checks the state, exchanges the code with the PKCE verifier, and
   tells the page where to go next. Nothing is sent to the server before the state check. */
import { OAUTH_KEY, safeReturnTo } from './oauth.js';

/* Finishes a sign-in. `params` is the query string of the callback URL (a string, URLSearchParams or an object).
   `client` is a SupabaseClient (see client.js). Returns:
     { ok: true, returnTo, session, user }
     { ok: false, reason, returnTo, message? }
   where reason is 'state' (no pending sign-in, or a missing or wrong state), 'denied' (the Hub refused access to this app)
   or 'error' (anything else). `returnTo` is always a same-site path (`base` when the saved one is not). */
export async function handleCallback({ params, client, storage, redirectUri, base = '/', storageKey = OAUTH_KEY }) {
  const query = new URLSearchParams(params);
  let pending = null;
  try { pending = JSON.parse(storage.getItem(storageKey)); } catch { pending = null; }
  storage.removeItem(storageKey);
  const returnTo = safeReturnTo(pending?.returnTo, base);

  const state = query.get('state');
  if (!pending?.state || !state || pending.state !== state) return { ok: false, reason: 'state', returnTo };
  if (query.get('error') === 'access_denied') return { ok: false, reason: 'denied', returnTo };
  if (query.get('error')) return { ok: false, reason: 'error', returnTo, message: query.get('error_description') || query.get('error') };

  const code = query.get('code');
  if (!code) return { ok: false, reason: 'error', returnTo, message: '' };
  try {
    await client.exchangeCode({ code, verifier: pending.verifier, redirectUri });
    return { ok: true, returnTo, session: client.session, user: client.user };
  } catch (e) {
    return { ok: false, reason: 'error', returnTo, message: e.message };
  }
}
