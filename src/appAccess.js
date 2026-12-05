/* App access from the Supabase access token. The platform token hook writes `app_access` into the claims:
   {"expenses":"member","library":"admin","platform":"admin"}: one key per app the user may use. No key = no access.
   Reading the payload here is not a security check: RLS in the database enforces access. This only decides what to show.
   Same logic as libray-app/frontend/src/services/appAccess.ts. */

/* Payload (second segment) of a JWT as an object, or null when the token is missing or malformed. Base64url, no library. */
export function decodeJwtPayload(token) {
  const part = String(token ?? '').split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

/* The `app_access` claim as an object ({} when absent or not an object). */
export function appAccessOf(token) {
  const access = decodeJwtPayload(token)?.app_access;
  return access && typeof access === 'object' && !Array.isArray(access) ? access : {};
}

/* Authenticator assurance level of a token: 'aal1' (password only) or 'aal2' (after the second factor), or ''. */
export function aalOf(token) {
  return decodeJwtPayload(token)?.aal ?? '';
}

export const hasApp = (access, app) => Object.prototype.hasOwnProperty.call(access || {}, app);
export const isAppAdmin = (access, app) => access?.[app] === 'admin';
export const isPlatformAdmin = (access) => access?.platform === 'admin';
