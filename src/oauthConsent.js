/* Pure decision logic of the /oauth/consent page (no DOM, no globals: unit tested in tests/unit).
   Supabase asks us, for each OAuth request from one of our apps, whether to approve it. We approve only when:
   - the client is one of ours (config.oauthClients),
   - the redirect goes to that app's own domain (or a development host listed in config.devRedirectHosts),
   - the signed-in user has access to that app (otherwise we deny and show "No access").
   `api` is the hub's auth client: getAuthorization(id) and consentAuthorization(id, action). */

import { hasApp } from './appAccess.js';

const AUTHORIZATION_ID = /^[A-Za-z0-9_-]{8,100}$/;

/* authorization_id from the query string, or '' when missing or malformed. */
export function parseAuthorizationId(search) {
  const id = new URLSearchParams(search || '').get('authorization_id')?.trim() || '';
  return AUTHORIZATION_ID.test(id) ? id : '';
}

const hostOf = (url) => {
  try { return new URL(url).hostname; } catch { return ''; }
};

/* The app id whose OAuth client has this id, or null. Placeholders from config never match. */
export function appIdForClient(clientId, oauthClients = {}) {
  if (!clientId || typeof clientId !== 'string') return null;
  return Object.keys(oauthClients).find((appId) => {
    const configured = oauthClients[appId];
    return typeof configured === 'string' && !configured.startsWith('REPLACE_') && configured === clientId;
  }) ?? null;
}

/* Is `url` a redirect we may send the browser to for this app? */
export function isAllowedRedirect(url, appId, cfg) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (!['https:', 'http:'].includes(u.protocol)) return false;
  if ((cfg.devRedirectHosts || []).includes(u.hostname)) return true;
  if (u.protocol !== 'https:') return false;
  const app = (cfg.apps || []).find((a) => a.id === appId);
  return Boolean(app) && hostOf(app.url) === u.hostname;
}

/* Same check for a redirect whose app is not known yet (already-approved requests). */
export function isAllowedRedirectAny(url, cfg) {
  return (cfg.apps || []).some((app) => isAllowedRedirect(url, app.id, cfg));
}

/* Checks the pending authorization returned by Supabase. Returns { ok: true, appId } or { ok: false, reason }. */
export function validateAuthorization(details, cfg) {
  if (!details?.authorization_id) return { ok: false, reason: 'bad-response' };
  const appId = appIdForClient(details.client?.id, cfg.oauthClients);
  if (!appId) return { ok: false, reason: 'unknown-client' };
  if (!isAllowedRedirect(details.redirect_uri, appId, cfg)) return { ok: false, reason: 'bad-redirect' };
  return { ok: true, appId };
}

/* Runs the whole decision. Returns one of:
   - { kind: 'redirect', url }                 approved (or already approved): send the browser to url
   - { kind: 'no-access', appId, redirectUrl } denied because the user has no access; redirectUrl may be null
   - { kind: 'rejected', reason }              not one of ours: nothing was approved or denied
   onApp(appId) is called once the app is known, before the approve or deny request. */
export async function runConsent({ authorizationId, api, cfg, access, onApp = () => {} }) {
  const details = await api.getAuthorization(authorizationId);

  if (!details?.authorization_id) {
    // Already approved earlier: Supabase returns the redirect directly.
    if (details?.redirect_url && isAllowedRedirectAny(details.redirect_url, cfg)) return { kind: 'redirect', url: details.redirect_url };
    return { kind: 'rejected', reason: 'bad-response' };
  }

  const checked = validateAuthorization(details, cfg);
  if (!checked.ok) return { kind: 'rejected', reason: checked.reason };
  onApp(checked.appId);

  if (!hasApp(access, checked.appId)) {
    const denied = await api.consentAuthorization(authorizationId, 'deny');
    const fromServer = denied?.redirect_url && isAllowedRedirect(denied.redirect_url, checked.appId, cfg) ? denied.redirect_url : null;
    const fallback = isAllowedRedirect(details.redirect_uri, checked.appId, cfg) ? details.redirect_uri : null;
    return { kind: 'no-access', appId: checked.appId, redirectUrl: fromServer ?? fallback };
  }

  const approved = await api.consentAuthorization(authorizationId, 'approve');
  if (!approved?.redirect_url || !isAllowedRedirect(approved.redirect_url, checked.appId, cfg)) return { kind: 'rejected', reason: 'bad-redirect' };
  return { kind: 'redirect', url: approved.redirect_url };
}
