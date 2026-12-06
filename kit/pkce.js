/* PKCE (RFC 7636, method S256) for the Hub sign-in. Randomness and hashing are injectable for tests. */

/* Base64url without padding (RFC 4648 section 5), as PKCE requires. */
export function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* 64 random bytes give an 86-character verifier (RFC 7636 accepts 43 to 128 characters). */
export function createVerifier(random = globalThis.crypto) {
  return base64url(random.getRandomValues(new Uint8Array(64)));
}

/* Opaque value that ties the callback to the request that started it (CSRF protection). */
export function createState(random = globalThis.crypto) {
  return base64url(random.getRandomValues(new Uint8Array(16)));
}

/* code_challenge = BASE64URL(SHA-256(ASCII(code_verifier))). */
export async function challengeFor(verifier, subtle = globalThis.crypto.subtle) {
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}
