/* Creates an account for a new user and returns its one-time invitation token (platform administrators only).
   POST { email } -> 200 { id, email, token }. Errors are { code, message }, the shape of the database's errors.

   Sign-up is closed on the project, so only the service key can create an account. The caller is checked first, with
   their own token and by the database: access_list_apps refuses everyone without app_access.platform = 'admin'.
   The function gives no access to any app: the page sets the rules afterwards with the access_* RPCs.
   No email is sent (the project has no SMTP): the administrator passes the link on.

   An account that was invited and never opened its link gets a new token (the old one stops working). An account that is
   already active is refused (email_exists), so an administrator cannot use this to enter someone's account.

   No Deno API here: tests/unit/invite-function.test.js runs it in Node. */

const ALLOWED_ORIGIN = 'https://hub.tdouillard.fr';
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX = 254;
const TIMEOUT_MS = 15_000;

function headersFor(origin) {
  const headers = { Vary: 'Origin', 'Cache-Control': 'no-store' };
  if (origin && (origin === ALLOWED_ORIGIN || LOCAL_ORIGIN.test(origin))) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

/* The status and a code only: never the email, the token or a key. */
const log = (step, detail) => console.warn(`access-invite-user ${step}: ${detail}`);

/* null when the caller is a platform administrator, else the [status, code, message] to answer. */
async function refusal(authorization, apikey, env, fetcher) {
  const res = await fetcher(`${env.supabaseUrl}/rest/v1/rpc/access_list_apps`, {
    method: 'POST',
    headers: { authorization, apikey, 'content-type': 'application/json', 'content-profile': 'public' },
    body: '{}',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return null;
  if (res.status === 401) return [401, 'unauthorized', 'unauthorized'];
  if (res.status === 403) return [403, '42501', 'forbidden'];
  log('caller check', res.status);
  return [503, 'unavailable', 'unavailable'];
}

async function route(request, env, fetcher, answer) {
  if (request.method === 'OPTIONS') {
    return answer(204, null, {
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST',
    });
  }
  const fail = (status, code, message = code) => answer(status, { code, message });
  if (request.method !== 'POST') return fail(405, 'method_not_allowed');
  if (!env.supabaseUrl || !env.serviceKey) return fail(503, 'unavailable');

  const authorization = request.headers.get('authorization') ?? '';
  const apikey = request.headers.get('apikey') ?? '';
  if (!/^bearer\s+\S+$/i.test(authorization) || !apikey) return fail(401, 'unauthorized');
  const refused = await refusal(authorization, apikey, env, fetcher);
  if (refused) return fail(...refused);

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > EMAIL_MAX) return fail(400, 'invalid_email');

  const res = await fetcher(`${env.supabaseUrl}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.serviceKey}`, apikey: env.serviceKey, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'invite', email }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.error_code ?? '';
    if (code === 'email_exists' || code === 'user_already_exists') return fail(409, 'email_exists');
    if (code === 'validation_failed' || code === 'email_address_invalid') return fail(400, 'invalid_email');
    log('generate_link', `${res.status} ${code}`);
    return fail(502, 'invite_failed');
  }
  if (!data?.id || !data?.hashed_token) {
    log('generate_link', 'bad answer');
    return fail(502, 'invite_failed');
  }
  return answer(200, { id: data.id, email, token: data.hashed_token });
}

/* Every answer has the CORS headers, even when something unexpected throws (network, timeout). */
export async function handle(request, env, fetcher = fetch) {
  const base = headersFor(request.headers.get('origin'));
  const answer = (status, body, extra = {}) => new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...base, ...extra, ...(body === null ? {} : { 'Content-Type': 'application/json' }) },
  });
  try {
    return await route(request, env, fetcher, answer);
  } catch (e) {
    log('unexpected', e instanceof Error ? e.name : 'unknown');
    return answer(503, { code: 'unavailable', message: 'unavailable' });
  }
}
