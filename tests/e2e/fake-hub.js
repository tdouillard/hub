/* In-memory fake of the Supabase endpoints the hub calls (GoTrue, OAuth server, Storage, the account RPC), and of
   apps.json (the registry, see tests/fixtures/registry.js). Installed with page.route, so no request ever reaches
   the real project. Unknown requests get 404 and are logged. */
import { TEST_REGISTRY, ALPHA, BETA } from '../fixtures/registry.js';

export const SUPABASE = 'https://mjmgvomutmbvrkipszlv.supabase.co';

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
/* Unsigned token: the hub only reads its payload (RLS enforces access in the database). */
export const fakeToken = (payload) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.fake`;

export const PASSWORD = 'correct-password';
/* The code GoTrue emails after reauthenticate(); the fake accepts only this one as the email change nonce. */
export const REAUTH_CODE = '654321';
/* A 1x1 PNG, the photo the fake serves from a signed URL. */
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/* The platform data the access_* RPCs serve (admin.sql). The RPCs change it, so a test sees the effect of its changes.
   The apps are the registry's test apps, plus one app that only the database knows (its name comes from the RPC). */
function platformData(email) {
  return {
    apps: [
      { id: ALPHA.id, name: 'Alpha', default_access: 'deny', default_role: 'member' },
      { id: BETA.id, name: 'Beta', default_access: 'allow', default_role: 'member' },
      { id: 'delta', name: 'Delta', default_access: 'deny', default_role: 'member' },
    ],
    groups: [{ id: 'g-family', name: 'family', members: [{ user_id: 'u1', email, name: '' }], rules: [{ app_id: ALPHA.id, effect: 'allow', role: 'member' }] }],
    users: [
      { id: 'u1', email, name: '', rules: [] },
      { id: 'u2', email: 'ana@example.com', name: 'Ana', rules: [] },
    ],
    domains: [],
    seq: 0,
  };
}

/* What a user has, as the database resolves it: a rule of the user, else a rule of one of their groups, else the default. */
function resolveAccess(p, u) {
  const out = {};
  for (const a of p.apps) {
    const rule = u.rules.find((r) => r.app_id === a.id);
    const groupRule = p.groups.filter((g) => g.members.some((m) => m.user_id === u.id)).flatMap((g) => g.rules).find((r) => r.app_id === a.id);
    const effective = rule ?? groupRule;
    if (effective) {
      if (effective.effect === 'allow') out[a.id] = effective.role;
    } else if (a.default_access === 'allow') {
      out[a.id] = a.default_role;
    }
  }
  return out;
}

/* One access_* RPC: { status, body }. A null body is an empty 204 (a void function). Errors are raised as admin.sql raises them. */
function platformRpc(p, name, b) {
  const ok = (body = null) => ({ status: 200, body });
  const fail = (message, status = 400) => ({ status, body: { code: '22023', message } });
  const ROLES = ['member', 'admin'];
  const app = (id) => p.apps.find((a) => a.id === id);
  const group = (id) => p.groups.find((g) => g.id === id);
  const person = (id) => p.users.find((u) => u.id === id);
  const upsert = (list, key, row) => {
    const i = list.findIndex((r) => r[key] === row[key]);
    if (i >= 0) list[i] = row; else list.push(row);
  };
  switch (name) {
    case 'access_list_apps': return ok(p.apps);
    case 'access_list_groups': return ok(p.groups);
    case 'access_list_users': return ok(p.users.map((u) => ({ ...u, access: resolveAccess(p, u) })));
    case 'access_list_domains': return ok(p.domains);
    case 'access_set_app_default':
      if (!app(b.app_id)) return fail(`unknown_app: ${b.app_id}`);
      if (!ROLES.includes(b.role)) return fail(`invalid_role: ${b.role}`);
      Object.assign(app(b.app_id), { default_access: b.access, default_role: b.role });
      return ok(null);
    case 'access_create_group':
      if (!String(b.group_name ?? '').trim()) return fail('invalid_name');
      p.groups.push({ id: `g${++p.seq}`, name: b.group_name.trim(), members: [], rules: [] });
      return ok(null);
    case 'access_rename_group': group(b.group_id).name = b.group_name; return ok(null);
    case 'access_delete_group': p.groups = p.groups.filter((g) => g.id !== b.group_id); return ok(null);
    case 'access_add_group_member': {
      const u = person(b.member_id);
      upsert(group(b.group_id).members, 'user_id', { user_id: u.id, email: u.email, name: u.name });
      return ok(null);
    }
    case 'access_remove_group_member': group(b.group_id).members = group(b.group_id).members.filter((m) => m.user_id !== b.member_id); return ok(null);
    case 'access_set_group_rule':
      if (!ROLES.includes(b.role)) return fail(`invalid_role: ${b.role}`);
      upsert(group(b.group_id).rules, 'app_id', { app_id: b.app_id, effect: b.effect, role: b.role });
      return ok(null);
    case 'access_remove_group_rule': group(b.group_id).rules = group(b.group_id).rules.filter((r) => r.app_id !== b.app_id); return ok(null);
    case 'access_set_user_rule':
      if (!ROLES.includes(b.role)) return fail(`invalid_role: ${b.role}`);
      upsert(person(b.user_id).rules, 'app_id', { app_id: b.app_id, effect: b.effect, role: b.role, expires_at: b.expires_at ?? null });
      return ok(null);
    case 'access_remove_user_rule': person(b.user_id).rules = person(b.user_id).rules.filter((r) => r.app_id !== b.app_id); return ok(null);
    case 'access_add_domain': {
      const hostname = String(b.host ?? '').trim().toLowerCase();
      const row = { hostname, app_id: b.app ?? null, kind: b.domain_kind, verified_at: null, txt_name: `_platform-verify.${hostname}`, txt_value: 'c'.repeat(64) };
      p.domains.push(row);
      return ok({ hostname, txt_name: row.txt_name, txt_value: row.txt_value });
    }
    case 'access_mark_domain_verified': {
      const d = p.domains.find((x) => x.hostname === b.host);
      if (!d) return fail('unknown_domain');
      d.verified_at = '2026-01-01T00:00:00Z';
      return ok(null);
    }
    default: return fail(`no such function ${name}`, 404);
  }
}

/* The claims of a bearer token (the fake signs nothing: the database reads the same claims). */
const bearerClaims = (authorization) => {
  try {
    return JSON.parse(Buffer.from(String(authorization ?? '').replace('Bearer ', '').split('.')[1] ?? '', 'base64url').toString());
  } catch {
    return null;
  }
};

/* Options:
   access          app_access claim of the user's token
   email           the user
   language        user_metadata.language stored on the account
   factors         TOTP factors on the account, e.g. [{ id: 'f1', factor_type: 'totp', status: 'verified' }]
   session         true: the browser already has a hub session (stored before the page loads)
   refresh         'ok' | 'rejected' (refresh token refused) | 'offline' (network down)
   signinOffline   true: the password sign-in cannot reach the server
   authorization   the pending OAuth authorization for /oauth/consent (see authorization() below)
   registry        the apps.json served to the page (default: the test registry)
   catalogFailures how many requests for apps.json fail before one succeeds (default 0)
   rpcErrors       { access_create_group: { status, code, message } }: that access_* RPC fails with this error (the database's)
   avatar          true: the account has a profile photo (the account page shows it)
   The access_* RPCs (the Manage access page) answer from db.platform; db.accessCalls logs each call with its headers. */
export async function fakeHub(page, options = {}) {
  const {
    access = { [ALPHA.id]: 'member', [BETA.id]: 'member' },
    email = 'me@example.com',
    language,
    factors = [],
    session = false,
    refresh = 'ok',
    signinOffline = false,
    authorization = null,
    registry = TEST_REGISTRY,
    catalogFailures = 0,
    rpcErrors = {},
    avatar = false,
  } = options;

  const db = {
    requests: [],
    logouts: [],
    consents: [],
    deletes: [],
    rpcs: [],
    metadataUpdates: [],
    uploads: [],
    emailChanges: [],
    reauths: 0,
    recovers: [],
    avatar,            // whether the account has a profile photo in Storage
    challenges: 0,
    unknown: [],
    metadata: language ? { language } : {},
    factors: [...factors],
    authorization,
    mfaCode: '123456',
    platform: platformData(email),
    accessCalls: [],
    invites: [],       // emails sent to the access-invite-user function
    verifies: [],      // invitation tokens used
    passwords: [],     // passwords set
  };
  const user = () => ({ id: 'u1', email, user_metadata: db.metadata, factors: db.factors });
  const tokenFor = (aal) => fakeToken({ sub: 'u1', email, role: 'authenticated', aal, app_access: access });
  const sessionFor = (aal = 'aal1') => ({
    access_token: tokenFor(aal),
    refresh_token: 'refresh-1',
    expires_in: 900,
    user: user(),
  });

  /* The registry the page loads. Some requests can be made to fail, to test the notice and Retry. */
  let failures = catalogFailures;
  await page.route('**/apps.json', (route) => {
    if (failures > 0) {
      failures -= 1;
      return route.abort('internetdisconnected');
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(registry) });
  });

  /* The apps the consent page may send the browser to: answered by a stub, so the navigation can be asserted. */
  for (const app of registry.apps) {
    await page.route(`${new URL(app.url).origin}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>app stub</p>' }));
  }

  if (session) {
    // A token that is still valid, unless the refresh behaviour is under test: then it must be renewed at load.
    const expiresAt = Math.floor(Date.now() / 1000) + (refresh === 'ok' ? 600 : -60);
    await page.addInitScript((stored) => {
      if (!sessionStorage.getItem('fake-session-seeded')) {
        localStorage.setItem('hub.session', JSON.stringify(stored));
        sessionStorage.setItem('fake-session-seeded', '1');
      }
    }, { ...sessionFor('aal1'), expires_at: expiresAt });
  }

  await page.route(`${SUPABASE}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: body === null ? '' : JSON.stringify(body) });
    // A photo upload is binary, not JSON: it is logged without a body.
    const body = (() => { try { return req.postDataJSON?.() ?? null; } catch { return null; } })();
    db.requests.push({ method, path, search: url.search, headers: req.headers(), body });

    if (method === 'POST' && path === '/auth/v1/token') {
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        if (refresh === 'offline') return route.abort('internetdisconnected');
        if (refresh === 'rejected') return json(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        return json(200, sessionFor(db.lastAal || 'aal1'));
      }
      if (signinOffline) return route.abort('internetdisconnected');
      const body = req.postDataJSON();
      if (body.password !== PASSWORD) return json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      db.lastAal = 'aal1';
      return json(200, sessionFor('aal1'));
    }
    if (path === '/auth/v1/verify' && method === 'POST') {
      db.verifies.push(body);
      if (body.token_hash === 'expired') return json(403, { code: 403, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' });
      return json(200, sessionFor('aal1'));
    }
    // The Edge Function: refuses an active account, else creates the user without any rule.
    if (path === '/functions/v1/access-invite-user' && method === 'POST') {
      if (bearerClaims(req.headers().authorization)?.app_access?.platform !== 'admin') return json(403, { code: '42501', message: 'forbidden' });
      db.invites.push(body.email);
      if (db.platform.users.some((u) => u.email === body.email)) return json(409, { code: 'email_exists', message: 'email_exists' });
      const id = `new-${db.invites.length}`;
      db.platform.users.push({ id, email: body.email, name: '', rules: [] });
      return json(200, { id, email: body.email, token: `invite-${db.invites.length}` });
    }
    if (path === '/auth/v1/user' && method === 'GET') return json(200, user());
    if (path === '/auth/v1/user' && method === 'PUT') {
      const body = req.postDataJSON();
      if (body.email !== undefined) {
        // An email change needs the code of reauthenticate().
        if (body.nonce !== REAUTH_CODE) return json(422, { code: 'reauth_nonce_missing', msg: 'Invalid nonce' });
        db.emailChanges.push(body.email);
        return json(200, user());
      }
      if (body.password !== undefined) {
        if (body.password === 'weak-password') return json(422, { code: 422, error_code: 'weak_password', msg: 'Password is too weak' });
        db.passwords.push(body.password);
      }
      db.metadataUpdates.push(body);
      db.metadata = { ...db.metadata, ...(body.data || {}) };
      return json(200, user());
    }
    if (path === '/auth/v1/logout' && url.searchParams.get('scope') === 'global' && method === 'POST') {
      db.logouts.push('global');
      return json(204, null);
    }
    const factorMatch = path.match(/^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/);
    if (factorMatch && method === 'POST') {
      if (factorMatch[2] === 'challenge') {
        db.challenges += 1;
        return json(200, { id: `challenge-${db.challenges}`, expires_at: 0 });
      }
      const body = req.postDataJSON();
      if (body.code !== db.mfaCode) return json(400, { code: 400, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' });
      db.lastAal = 'aal2';
      return json(200, sessionFor('aal2'));
    }
    const authMatch = path.match(/^\/auth\/v1\/oauth\/authorizations\/([^/]+)(\/consent)?$/);
    if (authMatch && !authMatch[2] && method === 'GET') {
      if (!db.authorization) return json(404, { error_code: 'not_found', msg: 'Authorization not found' });
      return json(200, db.authorization.details);
    }
    if (authMatch && authMatch[2] && method === 'POST') {
      const { action } = req.postDataJSON();
      db.consents.push(action);
      const redirect = db.authorization?.redirects?.[action];
      return json(200, { redirect_url: redirect });
    }
    if (method === 'POST' && path.startsWith('/storage/v1/object/avatars/')) {
      db.uploads.push({ path, type: req.headers()['content-type'], upsert: req.headers()['x-upsert'] });
      db.avatar = true;
      return json(200, { Key: `avatars${path.slice('/storage/v1/object/avatars'.length)}` });
    }
    if (method === 'POST' && path.startsWith('/storage/v1/object/sign/avatars/')) {
      if (!db.avatar) return json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      return json(200, { signedURL: `/object/sign/avatars/u1/avatar.jpg?token=fake-${db.uploads.length}` });
    }
    if (method === 'GET' && path.startsWith('/storage/v1/object/sign/avatars/')) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX });
    }
    if (method === 'DELETE' && path.startsWith('/storage/v1/object/avatars/')) {
      db.deletes.push(path);
      db.avatar = false;
      return json(200, {});
    }
    if (method === 'GET' && path === '/auth/v1/reauthenticate') {
      db.reauths += 1;
      return json(200, {});
    }
    if (method === 'POST' && path === '/auth/v1/recover') {
      db.recovers.push(req.postDataJSON().email);
      return json(200, {});
    }
    if (method === 'POST' && path === '/auth/v1/logout' && url.searchParams.get('scope') === 'others') {
      db.logouts.push('others');
      return json(204, null);
    }
    if (method === 'POST' && path === '/rest/v1/rpc/delete_my_account') {
      db.rpcs.push({ path, profile: req.headers()['content-profile'] });
      return json(200, null);
    }
    if (method === 'POST' && path.startsWith('/rest/v1/rpc/access_')) {
      const name = path.slice('/rest/v1/rpc/'.length);
      const body = req.postDataJSON() ?? {};
      const caller = bearerClaims(req.headers().authorization);
      db.accessCalls.push({ name, body, contentProfile: req.headers()['content-profile'], admin: caller?.app_access?.platform === 'admin' });
      // The database refuses a caller without the platform admin role (42501).
      if (caller?.app_access?.platform !== 'admin') return json(403, { code: '42501', message: 'permission denied' });
      if (rpcErrors[name]) return json(rpcErrors[name].status, { code: rpcErrors[name].code, message: rpcErrors[name].message });
      const reply = platformRpc(db.platform, name, body);
      return reply.body === null ? route.fulfill({ status: 204, body: '' }) : json(reply.status, reply.body);
    }
    db.unknown.push(`${method} ${path}`);
    return json(404, { message: 'not stubbed' });
  });

  return db;
}

/* Sign-in form filled and submitted. */
export async function signIn(page, { email = 'me@example.com', password = PASSWORD } = {}) {
  await page.fill('#signin-slot [data-role="email"]', email);
  await page.fill('#signin-slot [data-role="password"]', password);
  await page.click('#signin-slot [data-role="submit"]');
}

/* The redirect URL of an app's callback, with an optional query (e.g. '?code=x'). */
export const callbackOf = (app, query = '') => new URL(`/auth/callback${query}`, app.url).href;

/* Pending OAuth authorization for /oauth/consent, for one app of the registry (default: the first test app). */
export function authorization({ app = ALPHA, clientId = app.oauthClientId, id = 'auth-0001-abcdef' } = {}) {
  const redirectUri = callbackOf(app);
  return {
    details: {
      authorization_id: id,
      redirect_uri: redirectUri,
      client: { id: clientId, name: app.id, uri: app.url, logo_uri: '' },
      user: { id: 'u1', email: 'me@example.com' },
      scope: 'openid',
    },
    redirects: {
      approve: callbackOf(app, '?code=test-code'),
      deny: callbackOf(app, '?error=access_denied'),
    },
  };
}
