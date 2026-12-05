import { decodeJwtPayload } from './appAccess.js';

/* Supabase client for the hub: GoTrue (sign-in, MFA, sign-out, OAuth consent) and PostgREST/Storage calls over fetch.
   Adapted from expense-split/src/services/supabase.js (same refresh and 401-retry logic), with its own storage key
   and the `public` schema (the hub only calls public RPCs). The session lives on hub.tdouillard.fr only. */

export const SESSION_KEY = 'hub.session';
const EXPIRY_SKEW_SECONDS = 60;
export const AVATAR_BUCKET = 'avatars';

export class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/* A GoTrue/PostgREST error body: { error_code, msg } (auth), { code, message } (PostgREST), { error, error_description }. */
function errorOf(data, status) {
  const code = typeof data?.error_code === 'string' ? data.error_code : typeof data?.code === 'string' ? data.code : '';
  const message = data?.msg || data?.message || data?.error_description || data?.error || `Error ${status}`;
  return new ApiError(String(message), status, code);
}

/* PostgREST picks the schema from Accept-Profile (reads) or Content-Profile (writes and RPC calls). */
export function profileHeaders(method, schema) {
  if (!schema) return {};
  return method === 'GET' || method === 'HEAD' ? { 'Accept-Profile': schema } : { 'Content-Profile': schema };
}

export class HubAuth {
  constructor({ url, key, storage = globalThis.localStorage, fetchFn = (...a) => globalThis.fetch(...a), now = Date.now, schema = 'public' }) {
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

  /* Drops the local session first, then tells GoTrue (this browser only). Never throws. */
  async signOut() {
    const token = this.session?.access_token;
    this.#writeSession(null);
    if (token) await this.#call('/auth/v1/logout', { method: 'POST', token }).catch(() => {});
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

  async refresh() {
    const refreshToken = this.session?.refresh_token;
    if (!refreshToken) throw new ApiError('session expired', 401, 'session_expired');
    try {
      this.#storeTokens(await this.#call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: refreshToken } }));
    } catch (e) {
      // The server refused the refresh token (revoked, reused, expired): the session is over.
      if (e.status >= 400 && e.status < 500) this.#writeSession(null);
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

  /* Deletes the signed-in account with the public RPC (needs a sign-in under 10 minutes). */
  async deleteAccount() {
    await this.rest('/rpc/delete_my_account', { method: 'POST', schema: 'public', body: {} });
    this.forgetSession();
  }

  /* PostgREST call as the signed-in user, in `schema` (RPCs and profiles live in public). Refreshes once on a 401. */
  async rest(path, { schema = this.schema, method = 'GET', headers = {}, ...options } = {}) {
    return this.#authorized(`/rest/v1${path}`, { ...options, method, headers: { ...profileHeaders(method, schema), ...headers } });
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
