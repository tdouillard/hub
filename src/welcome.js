/* Invitation page (welcome/): a person invited from Manage access chooses their password. Entry of welcome/index.html.
   The link is /welcome/#token=…&email=…: the fragment is never sent to a server, and the token is only used when the form is
   submitted, so the link preview of a messaging app cannot use it up. Keep this page free of third-party code. */
import { HubAuth } from './auth.js';
import { createT, applyI18n, normalizeLang } from './i18n.js';
import { setFieldError } from './ui.js';
import { paintIcons } from './icons.js';
import { initialLang, initialTheme, saveLang, saveTheme, paintPrefs, bindPrefs } from './prefs.js';
import { readInvite, PASSWORD_MIN } from './invite.js';

const $ = (sel) => document.querySelector(sel);
const cfg = window.HUB_CONFIG;
const client = new HubAuth({ url: cfg.supabaseUrl, key: cfg.supabaseKey });
const invite = readInvite(location.hash);

const state = {
  lang: initialLang(),
  theme: initialTheme(),
  valid: Boolean(invite),
  accepted: false,   // the token was used: a retry (password refused by the server) only sends the password
  busy: false,
  error: '',         // i18n key
};

function paint() {
  const t = createT(state.lang);
  paintPrefs({ lang: state.lang, theme: state.theme, t });
  applyI18n(t, document);
  paintIcons(document);
  $('#w-form').hidden = !state.valid;
  $('#w-invalid').hidden = state.valid;
  $('#w-submit').disabled = state.busy;
  $('#w-error').hidden = !state.error;
  $('#w-error-text').textContent = state.error ? t(state.error) : '';
}

function errorKeyOf(e) {
  if (e.status === 0) return 'errNetwork';
  return e.code === 'weak_password' ? 'passwordWeak' : 'errGeneric';
}

async function submit(e) {
  e.preventDefault();
  if (state.busy) return;
  const password = $('#w-password');
  const confirm = $('#w-confirm');
  const short = password.value.length < PASSWORD_MIN;
  const different = !short && confirm.value !== password.value;
  setFieldError(password, $('#w-password-err'), short);
  setFieldError(confirm, $('#w-confirm-err'), different);
  if (short) return password.focus();
  if (different) return confirm.focus();

  state.busy = true;
  state.error = '';
  paint();
  try {
    if (!state.accepted) {
      await client.acceptInvite(invite.token);
      state.accepted = true;
      history.replaceState(null, '', location.pathname);
    }
    await client.updateUser({ password: password.value, data: { language: state.lang } });
    location.replace('/');
  } catch (err) {
    state.busy = false;
    // Before the token is accepted, a refusal means the link itself is no good.
    if (!state.accepted && err.status >= 400 && err.status < 500 && err.status !== 429) state.valid = false;
    else state.error = errorKeyOf(err);
    paint();
  }
}

if (!document.documentElement.hasAttribute('data-framed')) {
  bindPrefs({
    onLang: (value) => { state.lang = normalizeLang(value); saveLang(state.lang); paint(); },
    onTheme: (theme) => { state.theme = theme; saveTheme(theme); paint(); },
  });
  $('#w-email').value = invite?.email ?? '';
  $('#w-form').addEventListener('submit', submit);
  // Another invitation pasted into the same tab only changes the fragment: start again with it.
  window.addEventListener('hashchange', () => location.reload());
  paint();
}
