/* "Sign in with your account": OAuth 2.1 authorization code + PKCE through the Supabase OAuth server, whose consent page is
   the Hub. Pure logic: storage, randomness and the hashing come from the caller, so it runs in Node tests. */
import { createState, createVerifier, challengeFor } from './pkce.js';

/* Default sessionStorage key of the pending sign-in: { verifier, state, returnTo }. Removed as soon as the callback reads it.
   An app that runs several clients on one origin passes its own `storageKey`. */
export const OAUTH_KEY = 'hub-kit.oauth';
export const CALLBACK_PATH = 'auth/callback.html';
export const DEFAULT_HUB_URL = 'https://hub.tdouillard.fr/';

/* Redirect URI to register on the Hub for an app: <origin><base>auth/callback.html, for example
   https://example.github.io/my-app/auth/callback.html, or http://localhost:5173/my-app/auth/callback.html in development. */
export const redirectUriFor = (origin, base = '/') => origin + base + CALLBACK_PATH;

/* Only same-site paths may be the page to return to: never an absolute, protocol-relative or backslash URL. */
export function safeReturnTo(value, fallback = '/') {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') ? value : fallback;
}

export function buildAuthorizeUrl({ supabaseUrl, clientId, redirectUri, state, challenge }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${supabaseUrl.replace(/\/$/, '')}/auth/v1/oauth/authorize?${params}`;
}

/* Starts a sign-in: stores the verifier, the state and the return path, and returns the authorize URL to navigate to.
   The verifier never leaves the browser; only its challenge is sent. */
export async function beginSignIn({
  supabaseUrl, clientId, origin, base = '/', returnTo = base, storage, storageKey = OAUTH_KEY, random, subtle,
}) {
  const verifier = createVerifier(random);
  const state = createState(random);
  const challenge = await challengeFor(verifier, subtle);
  storage.setItem(storageKey, JSON.stringify({ verifier, state, returnTo: safeReturnTo(returnTo, base) }));
  return buildAuthorizeUrl({ supabaseUrl, clientId, redirectUri: redirectUriFor(origin, base), state, challenge });
}

/* The Hub page that ends the Hub's own session and then continues to `authorizeUrl` (an app's sign-in, from beginSignIn's URL).
   With no Hub session left, the Hub shows its sign-in card, then sends the user back to the app. */
export const hubSignOutUrl = (hubUrl, authorizeUrl) => `${hubUrl.endsWith('/') ? hubUrl : hubUrl + '/'}signout/?return=${encodeURIComponent(authorizeUrl)}`;
