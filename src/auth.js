import { decodeJwtPayload } from './appAccess.js';
import { browserStorage, withLock } from '../kit/storage.js';

/* Supabase client for the hub: GoTrue (sign-in, MFA, sign-out, OAuth consent) and PostgREST/Storage calls over fetch.
   Same refresh and 401-retry logic as the apps' own Supabase clients, with its own storage key
   and the `public` schema (the hub only calls public RPCs). The session lives on hub.tdouillard.fr only. */

export const SESSION_KEY = 'hub.session';
const EXPIRY_SKEW_SECONDS = 60;
export const AVATAR_BUCKET = 'avatars';
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/* The translation key of the problem with a picked photo, or '' when it can be used. */
export function avatarProblem(file) {
  if (!AVATAR_TYPES.includes(file?.type)) return 'account.photoType';
  if (file.size > AVATAR_MAX_BYTES) return 'account.photoSize';
  return '';
}

export class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/* The `return` page of the account page (/account/?return=…). Accepted: a path of this site (`/…`, not `//`), or an https
   URL whose host is the host of a registered app (apps[].url). Returns { href, appId } (appId '' for a path of this site),
   or null for anything else. Pure: `origin` is the site's origin. */
export function safeReturn(value, apps = [], origin = '') {
  if (typeof value !== 'string' || !value) return null;
  if (value[0] === '/') {
    // `//host` and `/\host` are protocol-relative: they leave the site.
    if (value[1] === '/' || value[1] === '\\') return null;
    try { return { href: new URL(value, origin).href, appId: '' }; } catch { return null; }
  }
  let u;
  try { u = new URL(value); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const app = (apps || []).find((a) => {
    try { return new URL(a.url).host === u.host; } catch { return false; }
  });
  return app ? { href: u.href, appId: app.id } : null;
}

/* A GoTrue/PostgREST error body: { error_code, msg } (auth), { code, message } (PostgREST), { error, error_description }. */
function errorOf(data, status) {
  const code = typeof data?.error_code === 'string' ? data.error_code : typeof data?.code === 'string' ? data.code : '';
  const message = data?.msg || data?.message || data?.error_description || data?.error || `Error ${status}`;
  return new ApiError(String(message), status, code);
}

/* The server refused the refresh token. Too many requests (429) or a timeout (408) say nothing about the session. */
const refused = (e) => e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

/* PostgREST picks the schema from Accept-Profile (reads) or Content-Profile (writes and RPC calls). */
export function profileHeaders(method, schema) {
  if (!schema) return {};
  return method === 'GET' || method === 'HEAD' ? { 'Accept-Profile': schema } : { 'Content-Profile': schema };
}

export class HubAuth {
  constructor({ url, key, storage = browserStorage(), fetchFn = (...a) => globalThis.fetch(...a), now = Date.now, schema = 'public' }) {
    Object.assign(this, { url: url.replace(/\/$/, ''), key, storage, fetchFn, now, schema });
    this.session = this.#readSession();
  }

  get user() { return this.session?.user ?? null; }
  get email() { return this.session?.user?.email ?? ''; }

  #readSession() {
    try { return JSON.parse(this.storage?.getItem(SESSION_KEY)) || null; } catch { return null; }
  }

  #writeSession(session) {
    this.session = session;
    if (!this.storage) return;
    if (session) this.storage.setItem(SESSION_KEY, JSON.stringify(session));
    else this.storage.removeItem(SESSION_KEY);
  }

  async #call(path, { method = 'GET', body, token, headers = {} } = {}) {
    let res;
    const raw = body instanceof Blob;
    try {
      res = await this.fetchFn(this.url + path, {
        method,
        headers: { apikey: this.key, 'Content-Type': raw ? body.type : 'application/json', Authorization: 'Bearer ' + (token || this.key), ...headers },
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('network', 0, 'network');
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { message: text }; }
    }
    if (!res.ok) throw errorOf(data, res.status);
    return data;
  }

  #storeTokens(data) {
    const expiresAt = data.expires_at || Math.floor(this.now() / 1000) + (data.expires_in || 3600);
    this.#writeSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: expiresAt,
      user: data.user,
    });
  }

  /* Email and password. Returns the user; the session may still need a second factor (see mfaFactor). */
  async signIn(email, password) {
    const data = await this.#call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    this.#storeTokens(data);
    return this.user;
  }

  /* Uses the one-time token of an invitation link: the account becomes active and this browser is signed in as it. */
  async acceptInvite(token) {
    this.#storeTokens(await this.#call('/auth/v1/verify', { method: 'POST', body: { type: 'invite', token_hash: token } }));
    return this.user;
  }

  /* Drops the local session first, then tells GoTrue (this browser only). Never throws. */
  async signOut() {
    const token = this.session?.access_token;
    this.#writeSession(null);
    if (token) await this.#call('/auth/v1/logout?scope=local', { method: 'POST', token }).catch(() => {});
  }

  /* Ends the user's sessions on every app (scope=global). The local session is cleared even when the call fails;
     the error is rethrown so the UI can say so. Other apps follow within a few minutes (access tokens live 15 min). */
  async signOutEverywhere() {
    try {
      const token = await this.accessToken();
      await this.#call('/auth/v1/logout?scope=global', { method: 'POST', token });
    } finally {
      this.#writeSession(null);
    }
  }

  /* Drops the local session without calling the server. */
  forgetSession() {
    this.#writeSession(null);
  }

  /* The session another tab renewed since this one read it, or null. A refresh token works once: a tab that sends an old
     one makes the server end the whole session. */
  #renewedElsewhere(sent) {
    const stored = this.#readSession();
    return stored?.refresh_token && stored.refresh_token !== sent && stored.user?.id === this.session?.user?.id ? stored : null;
  }

  /* Renews the session. Calls made at the same time share one refresh, and the tabs of the browser take turns. */
  refresh() {
    this.refreshing ??= withLock(`${SESSION_KEY}.refresh`, () => this.#refreshOnce()).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async #refreshOnce() {
    const refreshToken = this.session?.refresh_token;
    if (!refreshToken) throw new ApiError('session expired', 401, 'session_expired');
    const newer = this.#renewedElsewhere(refreshToken);
    if (newer) { this.#writeSession(newer); return; }
    try {
      this.#storeTokens(await this.#call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }));
    } catch (e) {
      const renewed = this.#renewedElsewhere(refreshToken);
      if (renewed) { this.#writeSession(renewed); return; }
      // The server refused the refresh token (revoked, reused, expired): the session is over.
      if (refused(e)) this.#writeSession(null);
      throw e;
    }
  }

  /* Access token of the current session, refreshed when close to expiry. Throws ApiError when there is no session. */
  async accessToken() {
    if (!this.session) throw new ApiError('not signed in', 401, 'not_signed_in');
    if (this.session.expires_at - EXPIRY_SKEW_SECONDS <= this.now() / 1000) await this.refresh();
    return this.session.access_token;
  }

  /* Authentication assurance of the current access token: 'aal1' or 'aal2'. */
  get aal() {
    return decodeJwtPayload(this.session?.access_token)?.aal ?? '';
  }

  /* The verified TOTP factor the user must answer, or null. Refreshes the stored user (factors are listed there). */
  async mfaFactor() {
    const user = await this.#authorized('/auth/v1/user', { method: 'GET' });
    this.#writeSession({ ...this.session, user });
    return user?.factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified') ?? null;
  }

  async mfaChallenge(factorId) {
    return this.#authorized(`/auth/v1/factors/${encodeURIComponent(factorId)}/challenge`, { method: 'POST', body: {} });
  }

  /* Verifies the 6-digit code; the response is a new session at aal2. */
  async mfaVerify(factorId, challengeId, code) {
    const data = await this.#authorized(`/auth/v1/factors/${encodeURIComponent(factorId)}/verify`, {
      method: 'POST',
      body: { challenge_id: challengeId, code },
    });
    this.#storeTokens(data);
    return this.user;
  }

  /* Updates the signed-in user: user_metadata (language) is merged by GoTrue. */
  async updateUser(attributes) {
    const user = await this.#authorized('/auth/v1/user', { method: 'PUT', body: attributes });
    this.#writeSession({ ...this.session, user });
    return user;
  }

  /* OAuth 2.1 server (Supabase): the pending authorization, or { redirect_url } when the app was already approved. */
  async getAuthorization(authorizationId) {
    return this.#authorized(`/auth/v1/oauth/authorizations/${encodeURIComponent(authorizationId)}`, { method: 'GET' });
  }

  /* action: 'approve' | 'deny'. Returns { redirect_url }. */
  async consentAuthorization(authorizationId, action) {
    return this.#authorized(`/auth/v1/oauth/authorizations/${encodeURIComponent(authorizationId)}/consent`, {
      method: 'POST',
      body: { action },
    });
  }

  /* Removes the profile photo of a user (the Storage object is <uid>/avatar.jpg). A missing photo is not an error. */
  async deleteAvatar(userId) {
    try {
      await this.#authorized(`/storage/v1/object/${AVATAR_BUCKET}/${userId}/avatar.jpg`, { method: 'DELETE' });
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }

  #userId() {
    const id = this.user?.id;
    if (!id) throw new ApiError('not signed in', 401, 'not_signed_in');
    return id;
  }

  /* Uploads the profile photo (a JPEG Blob) as <uid>/avatar.jpg, replacing the one there. */
  async uploadAvatar(blob) {
    await this.#authorized(`/storage/v1/object/${AVATAR_BUCKET}/${this.#userId()}/avatar.jpg`, {
      method: 'POST',
      body: blob,
      headers: { 'x-upsert': 'true' },
    });
  }

  /* A signed URL of the profile photo (valid an hour), or '' when there is none. */
  async avatarUrl() {
    try {
      const data = await this.#authorized(`/storage/v1/object/sign/${AVATAR_BUCKET}/${this.#userId()}/avatar.jpg`, {
        method: 'POST',
        body: { expiresIn: 3600 },
      });
      return data?.signedURL ? `${this.url}/storage/v1${data.signedURL}` : '';
    } catch (e) {
      if (e.status === 400 || e.status === 404) return ''; // no photo: Storage answers "not found"
      throw e;
    }
  }

  /* Removes the profile photo of the signed-in user. */
  async removeAvatar() {
    await this.deleteAvatar(this.#userId());
  }

  /* Step one of an email change: a 6-digit code is emailed to the current address. */
  async reauthenticate() {
    await this.#authorized('/auth/v1/reauthenticate', { method: 'GET' });
  }

  /* Step two: the new address with the code from reauthenticate(). Confirmation links follow. */
  async changeEmail(email, nonce) {
    return this.updateUser({ email, nonce });
  }

  /* Ends every other session of the user; this browser stays signed in. */
  async signOutOthers() {
    await this.#authorized('/auth/v1/logout?scope=others', { method: 'POST' });
  }

  /* Emails a link to choose a new password. Needs no sign-in. */
  async resetPassword(email) {
    await this.#call('/auth/v1/recover', { method: 'POST', body: { email } });
  }

  /* Deletes the signed-in account with the public RPC (needs a sign-in under 10 minutes). */
  async deleteAccount() {
    await this.rest('/rpc/delete_my_account', { method: 'POST', schema: 'public', body: {} });
    this.forgetSession();
  }

  /* PostgREST call as the signed-in user, in `schema` (RPCs and profiles live in public). Refreshes once on a 401. */
  async rest(path, { schema = this.schema, method = 'GET', headers = {}, ...options } = {}) {
    return this.#authorized(`/rest/v1${path}`, { ...options, method, headers: { ...profileHeaders(method, schema), ...headers } });
  }

  /* Calls an Edge Function of the project as the signed-in user. */
  async invoke(name, body = {}) {
    return this.#authorized(`/functions/v1/${name}`, { method: 'POST', body });
  }

  /* Any call with the current access token; on a 401 the token is refreshed once and the call repeated. */
  async #authorized(path, options = {}) {
    try {
      return await this.#call(path, { ...options, token: await this.accessToken() });
    } catch (e) {
      if (e.status !== 401 || !this.session) throw e;
      await this.refresh();
      return this.#call(path, { ...options, token: this.session.access_token });
    }
  }
}
