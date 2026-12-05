/* /oauth/consent: Supabase sends the browser here to approve or refuse a sign-in request from one of our apps
   (any app of the registry). Signed out: the sign-in card first. Then the decision (src/oauthConsent.js). Entry of oauth/consent/index.html. */
import { HubAuth } from './auth.js';
import { appAccessOf } from './appAccess.js';
import { createT, applyI18n, normalizeLang } from './i18n.js';
import { paintIcons } from './icons.js';
import { initialLang, initialTheme, saveLang, saveTheme, paintPrefs, bindPrefs } from './prefs.js';
import { resolveSession } from './session.js';
import { mountSignIn } from './signinView.js';
import { parseAuthorizationId, runConsent } from './oauthConsent.js';
import { appById, localized, fetchRegistry } from './registry.js';

const $ = (sel) => document.querySelector(sel);
const cfg = window.HUB_CONFIG;
const client = new HubAuth({ url: cfg.supabaseUrl, key: cfg.supabaseKey });

const state = {
  lang: initialLang(),
  theme: initialTheme(),
  authorizationId: parseAuthorizationId(location.search),
  config: null,     // HUB_CONFIG plus the apps list (apps.json)
  appId: '',        // set once the request has been validated
  screen: { name: 'progress', key: 'checking' },
  retry: null,      // what the Retry button does
  signin: null,
};
let translate = createT(state.lang);
const t = (key, vars) => translate(key, vars);
const appName = (appId) => {
  const app = appId ? appById(state.config?.apps, appId) : null;
  return app ? localized(app.name, state.lang, app.id) : '';
};

/* ---------- screens ---------- */

function paint() {
  paintPrefs({ lang: state.lang, theme: state.theme, t });
  applyI18n(t, document);
  paintIcons(document);
  state.signin?.refresh();

  const s = state.screen;
  $('#signin-slot').hidden = s.name !== 'signin';
  $('#c-progress').hidden = s.name !== 'progress';
  $('#c-error').hidden = s.name !== 'error';
  $('#c-noaccess').hidden = s.name !== 'noaccess';

  if (s.name === 'progress') $('#c-progress-text').textContent = t(s.key, { app: appName(state.appId) });
  if (s.name === 'error') {
    const key = s.key === 'consentErr' && !state.appId ? 'errGeneric' : s.key;
    $('#c-error-text').textContent = t(key, { app: appName(state.appId) });
    $('#c-retry').hidden = !state.retry;
  }
  if (s.name === 'noaccess') {
    const name = appName(s.appId);
    $('#c-noaccess-help').textContent = t('noAccessHelp', { app: name });
    const link = $('#c-return');
    link.hidden = !s.redirectUrl;
    if (s.redirectUrl) {
      link.href = s.redirectUrl;
      link.textContent = t('returnTo', { app: name });
    }
  }
}

function showProgress(key) {
  state.screen = { name: 'progress', key };
  paint();
}

function showError(key, retry) {
  state.screen = { name: 'error', key };
  state.retry = retry;
  paint();
}

/* ---------- flow ---------- */

/* Session check, then the sign-in card when needed, then the decision. */
async function resume() {
  showProgress('checking');
  const r = await resolveSession(client);
  if (r.view === 'home' && r.offline) return showError('errNetwork', resume);
  if (r.view === 'signin') {
    state.signin.setEmail(r.email || '');
    state.screen = { name: 'signin' };
    return paint();
  }
  if (r.view === 'mfa') {
    state.screen = { name: 'signin' };
    paint();
    return state.signin.startMfa(r.factor);
  }
  return proceed();
}

async function proceed() {
  showProgress('checking');
  const email = client.email;
  try {
    await client.accessToken();
    const outcome = await runConsent({
      authorizationId: state.authorizationId,
      api: client,
      cfg: state.config,
      access: appAccessOf(client.session?.access_token),
      onApp: (appId) => {
        state.appId = appId;
        showProgress('consentSigningIn');
      },
    });
    finish(outcome);
  } catch (e) {
    if (!client.session) {
      // The session ended while the page was open: ask again, with the email filled in.
      state.signin.setEmail(email);
      state.screen = { name: 'signin' };
      paint();
      return;
    }
    showError('consentErr', proceed);
  }
}

function finish(outcome) {
  if (outcome.kind === 'redirect') {
    // Back to the app with a one-time code. Nothing is shown from here on.
    showProgress('consentSigningIn');
    window.location.replace(outcome.url);
    return;
  }
  if (outcome.kind === 'no-access') {
    state.appId = outcome.appId;
    state.screen = { name: 'noaccess', appId: outcome.appId, redirectUrl: outcome.redirectUrl };
    state.retry = null;
    paint();
    return;
  }
  // Not one of our clients or redirects: nothing was approved or denied.
  state.appId = '';
  showError(outcome.reason === 'bad-response' ? 'consentBad' : 'consentUnknown', null);
}

/* ---------- preferences ---------- */

function setLang(value) {
  const lang = normalizeLang(value);
  if (lang === state.lang) return;
  state.lang = lang;
  translate = createT(lang);
  saveLang(lang);
  paint();
  if (client.session) client.updateUser({ data: { language: lang } }).catch(() => {});
}

function setTheme(theme) {
  if (theme !== 'light' && theme !== 'dark') return;
  state.theme = theme;
  saveTheme(theme);
  paint();
}

function adoptLanguage(user) {
  const remote = user?.user_metadata?.language;
  if (remote && normalizeLang(remote) === remote && remote !== state.lang) {
    state.lang = remote;
    translate = createT(remote);
    saveLang(remote);
  }
}

/* ---------- start ---------- */

/* The registry (apps.json) is needed to decide: without it the page can only offer a retry. */
async function loadApps() {
  const registry = await fetchRegistry();
  if (!registry) return showError('catalogErr', loadApps);
  state.config = { ...cfg, apps: registry.apps };
  resume();
}

async function start() {
  bindPrefs({ onLang: setLang, onTheme: setTheme });
  state.signin = mountSignIn($('#signin-slot'), {
    client,
    t,
    onSignedIn: () => { adoptLanguage(client.user); proceed(); },
  });
  $('#c-retry').addEventListener('click', () => state.retry?.());

  if (!state.authorizationId) {
    showError('consentBad', null);
    return;
  }
  loadApps();
}

if (!document.documentElement.hasAttribute('data-framed')) {
  start();
}
