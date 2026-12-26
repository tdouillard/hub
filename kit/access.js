/* App access from the Supabase access token. The platform token hook writes `app_access` into the claims:
   {"<app id>":"member","<other app id>":"admin"}: one key per app the user may use, with its role. No key = no access.
   Reading the payload here is not a security check: RLS in the database enforces access. This only decides what to show. */

/* Payload (second segment) of a JWT as an object, or null when the token is missing or malformed. Base64url, no dependency. */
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

/* True when the token lists this app (any role). */
export function hasApp(token, appId) {
  return Boolean(appId) && Object.prototype.hasOwnProperty.call(appAccessOf(token), appId);
}

/* The role of the user in this app ('member', 'admin', ...), or '' when the token does not list the app. */
export function roleOf(token, appId) {
  if (!hasApp(token, appId)) return '';
  const role = appAccessOf(token)[appId];
  return typeof role === 'string' ? role : '';
}
