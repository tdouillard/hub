/* Supabase client for an app that signs in through the Hub: the OAuth session (PKCE, see callback.js) and calls made as the
   signed-in user over fetch: PostgREST (`rest`), Edge Functions (`functions`). Token refresh uses the app's OAuth client id.
   There is no password sign-in here: accounts live on the Hub. */

import { browserStorage, withLock } from './storage.js';

export const DEFAULT_STORAGE_KEY = 'hub-kit.session';
const EXPIRY_SKEW_SECONDS = 60;

export class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/* A GoTrue/PostgREST/Functions error body: { msg } or { error_description } or { message } or { error }. */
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

export class SupabaseClient {
  constructor({
    url,
    key,
    schema = 'public',
    oauthClientId = '',
    storageKey = DEFAULT_STORAGE_KEY,
    storage = browserStorage(),
    fetchFn = (...args) => globalThis.fetch(...args),
    now = Date.now,
  }) {
    Object.assign(this, { url: String(url).replace(/\/$/, ''), key, schema, oauthClientId, storageKey, storage, fetchFn, now });
    this.session = this.#readSession();
  }

  get user() { return this.session?.user ?? null; }
  get email() { return this.session?.user?.email ?? ''; }

  #readSession() {
    try { return JSON.parse(this.storage?.getItem(this.storageKey)) || null; } catch { return null; }
  }

  #writeSession(session) {
    this.session = session;
    if (!this.storage) return;
    if (session) this.storage.setItem(this.storageKey, JSON.stringify(session));
    else this.storage.removeItem(this.storageKey);
  }

  /* `form` sends an application/x-www-form-urlencoded body (the OAuth token endpoint takes that, not JSON). A string or Blob
     body is sent as it is (Edge Functions may take any payload). */
  async #call(path, { method = 'GET', body, form, token, headers = {} } = {}) {
    const raw = body instanceof Blob || typeof body === 'string';
    let contentType = 'application/json';
    if (form) contentType = 'application/x-www-form-urlencoded';
    else if (body instanceof Blob && body.type) contentType = body.type;
    let res;
    try {
      res = await this.fetchFn(this.url + path, {
        method,
        headers: { apikey: this.key, 'Content-Type': contentType, Authorization: 'Bearer ' + (token || this.key), ...headers },
        body: form ? new URLSearchParams(form).toString() : body === undefined ? undefined : raw ? body : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('Network error', 0, 'network');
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
      via: 'oauth',
    });
  }

  /* Second half of the sign-in: exchanges the authorization code (with the PKCE verifier) for this app's session. */
  async exchangeCode({ code, verifier, redirectUri }) {
    const data = await this.#call('/auth/v1/oauth/token', {
      method: 'POST',
      form: { grant_type: 'authorization_code', code, client_id: this.oauthClientId, redirect_uri: redirectUri, code_verifier: verifier },
    });
    const user = data.user || await this.#call('/auth/v1/user', { token: data.access_token });
    this.#storeTokens({ ...data, user });
    return this.user;
  }

  /* The session another tab renewed since this one read it, or null. A refresh token works once: a tab that sends an old
     one makes the server end the whole session. */
  #renewedElsewhere(sent) {
    const stored = this.#readSession();
    return stored?.refresh_token && stored.refresh_token !== sent && stored.user?.id === this.session?.user?.id ? stored : null;
  }

  /* Refreshes the access token with the refresh token and this app's client id. A refused refresh ends the session.
     Calls made at the same time share one refresh, and the tabs of the browser take turns. */
  refresh() {
    this.refreshing ??= withLock(`${this.storageKey}.refresh`, () => this.#refreshOnce()).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async #refreshOnce() {
    const refreshToken = this.session?.refresh_token;
    if (!refreshToken) throw new ApiError('Session expired', 401, 'session_expired');
    const newer = this.#renewedElsewhere(refreshToken);
    if (newer) { this.#writeSession(newer); return; }
    const previous = this.session;
    try {
      const data = await this.#call('/auth/v1/oauth/token', {
        method: 'POST',
        form: { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: this.oauthClientId },
      });
      this.#storeTokens({ user: previous.user, ...data });
    } catch (e) {
      const renewed = this.#renewedElsewhere(refreshToken);
      if (renewed) { this.#writeSession(renewed); return; }
      if (refused(e)) this.#writeSession(null);
      throw e;
    }
  }

  /* Access token of the session, refreshed when close to expiry. Throws ApiError (401) when there is no session. */
  async accessToken() {
    if (!this.session) throw new ApiError('Not signed in', 401, 'not_signed_in');
    if (this.session.expires_at - EXPIRY_SKEW_SECONDS <= this.now() / 1000) await this.refresh();
    return this.session.access_token;
  }

  /* Any call with the user's access token. On a 401 the token is refreshed once and the call repeated. */
  async #authorized(path, options = {}) {
    try {
      return await this.#call(path, { ...options, token: await this.accessToken() });
    } catch (e) {
      if (e.status !== 401 || !this.session) throw e;
      await this.refresh();
      return this.#call(path, { ...options, token: this.session.access_token });
    }
  }

  /* PostgREST call as the signed-in user, in `schema` (the app's own schema by default). `init`: { method, headers, body, schema }. */
  async rest(path, { schema = this.schema, method = 'GET', headers = {}, ...options } = {}) {
    return this.#authorized(`/rest/v1${path}`, { ...options, method, headers: { ...profileHeaders(method, schema), ...headers } });
  }

  /* Edge Function `name`, called at <url>/functions/v1/<name> with the user's bearer token.
     `init`: { method, headers, body } (method POST by default when there is a body). */
  async functions(name, { method, headers = {}, body } = {}) {
    if (typeof name !== 'string' || !name.trim()) throw new ApiError('A function name is required', 0, 'bad_request');
    const verb = method || (body === undefined ? 'GET' : 'POST');
    return this.#authorized(`/functions/v1/${encodeURIComponent(name.trim())}`, { method: verb, headers, body });
  }

  /* Updates the signed-in user (PUT /auth/v1/user): `attributes` such as { data: {...} } for user_metadata, or { email, nonce }
     and { password }. The stored session takes the user the server returns. Returns that user. */
  async updateUser(attributes) {
    const user = await this.#authorized('/auth/v1/user', { method: 'PUT', body: attributes });
    if (this.session) this.#writeSession({ ...this.session, user });
    return user;
  }

  /* Ends the local session first, then tells the server (this browser only). Never throws. */
  async signOut() {
    const token = this.session?.access_token;
    this.#writeSession(null);
    if (token) await this.#call('/auth/v1/logout?scope=local', { method: 'POST', token }).catch(() => {});
  }

  /* Drops the local session without calling the server. */
  forgetSession() {
    this.#writeSession(null);
  }
}
