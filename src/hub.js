/* Home page: sign-in card when signed out, the launcher when signed in. Entry point of index.html. */
import { HubAuth } from './auth.js';
import { appAccessOf, hasApp, isAppAdmin, isPlatformAdmin } from './appAccess.js';
import { createT, applyI18n, normalizeLang } from './i18n.js';
import { iconSvg, paintIcons } from './icons.js';
import { esc, initials, toast } from './ui.js';
import { initialLang, initialTheme, saveLang, saveTheme, paintPrefs, bindPrefs } from './prefs.js';
import { resolveSession } from './session.js';
import { mountSignIn } from './signinView.js';
import { localized, fetchRegistry, accessAdminUrl } from './registry.js';

const GITHUB = 'https://github.com/tdouillard/';
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const cfg = window.HUB_CONFIG;
const client = new HubAuth({ url: cfg.supabaseUrl, key: cfg.supabaseKey });

const state = {
  lang: initialLang(),
  theme: initialTheme(),
  view: 'signin',        // 'signin' | 'home'
  access: null,          // app_access from the token; null while not known yet (skeleton badges)
  offline: false,        // sign-in service unreachable: home shows the notice, tiles still work
  filter: 'all',
  catalog: { apps: [], projects: [] }, // apps.json
  catalogError: false,                 // apps.json could not be loaded: the lists are empty
  signin: null,
};
let translate = createT(state.lang);
const t = (key, vars) => translate(key, vars);

const host = (url) => { try { return new URL(url).host; } catch { return ''; } };
const nameOf = (item) => localized(item.name, state.lang, item.id);
const descriptionOf = (item) => localized(item.description, state.lang, item.id);

/* ---------- rendering ---------- */

function accessBadge(appId) {
  if (state.access === null) {
    return `<span class="badge badge--skeleton" role="img" aria-label="${esc(t('st_loading'))}"></span>`;
  }
  if (!hasApp(state.access, appId)) {
    return `<span class="badge badge--neutral">${iconSvg('minus')}<span>${esc(t('st_none'))}</span></span>`;
  }
  const label = isAppAdmin(state.access, appId) ? t('st_admin') : t('st_access');
  return `<span class="badge badge--ok">${iconSvg('check')}<span>${esc(label)}</span></span>`;
}

function renderStatus() {
  $('#status-list').innerHTML = state.catalog.apps.map((app) => `
    <div class="status__row">
      <span class="icon-tile">${iconSvg(app.icon)}</span>
      <div class="od-fill">
        <span class="status__name od-truncate">${esc(nameOf(app))}</span>
        <span class="status__note od-truncate">${esc(state.access ? host(app.url) : t('stNote'))}</span>
      </div>
      ${state.access ? accessBadge(app.id) : ''}
    </div>`).join('');
}

function appCard(app) {
  const name = nameOf(app);
  const allowed = Boolean(state.access && hasApp(state.access, app.id));
  const denied = Boolean(state.access) && !allowed;
  const description = denied ? t('noAccessHelp', { app: name }) : descriptionOf(app);
  const open = allowed
    ? `<a class="btn btn--primary" href="${esc(app.url)}">${iconSvg('external')}<span>${esc(t('openApp', { app: name }))}</span></a>`
    : '';
  return `
    <article class="card app" aria-labelledby="app-${esc(app.id)}">
      <div class="app__head">
        <span class="icon-tile">${iconSvg(app.icon)}</span>
        <div class="od-fill">
          <h3 class="app__name" id="app-${esc(app.id)}">${esc(name)}</h3>
          <p class="app__desc">${esc(description)}</p>
        </div>
      </div>
      <div>${accessBadge(app.id)}</div>
      <div class="app__foot">
        ${open}
        <a class="btn btn--ghost btn--sm" href="${GITHUB}${esc(app.repo)}" target="_blank" rel="noopener" aria-label="${esc(t('codeOf', { app: name }))}">${iconSvg('code')}<span>${esc(t('code'))}</span></a>
      </div>
    </article>`;
}

/* Projects without a GitHub Pages site (url null) get the Code link only. */
function projectCard(p) {
  const name = nameOf(p);
  const open = p.url
    ? `<a class="btn btn--sm" href="${esc(p.url)}" aria-label="${esc(t('openApp', { app: name }))}">${iconSvg('external')}<span>${esc(t('open'))}</span></a>`
    : '';
  return `
    <article class="card project" aria-labelledby="p-${esc(p.id)}">
      <div class="project__head">
        <span class="icon-tile">${iconSvg(p.icon)}</span>
        <div class="od-fill">
          <h3 class="project__name od-truncate" id="p-${esc(p.id)}">${esc(name)}</h3>
          <span class="tag">${esc(t(p.kind))}</span>
        </div>
      </div>
      <p class="project__desc od-clamp-2 od-lines-2">${esc(descriptionOf(p))}</p>
      <div class="project__actions">
        ${open}
        <a class="btn btn--ghost btn--sm" href="${GITHUB}${esc(p.repo)}" target="_blank" rel="noopener" aria-label="${esc(t('codeOf', { app: name }))}">${iconSvg('code')}<span>${esc(t('code'))}</span></a>
      </div>
    </article>`;
}

function renderProjects() {
  const list = state.catalog.projects.filter((p) => state.filter === 'all' || p.kind === state.filter);
  const el = $('#projects');
  el.innerHTML = list.map(projectCard).join('');
  [...el.children].forEach((node, i) => node.style.setProperty('--i', String(i)));
  $$('#chips [data-filter]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.filter === state.filter)));
}

function renderHome() {
  $('#menu-email').textContent = client.email;
  $('#avatar').textContent = initials(client.email);
  const manage = $('#manage-access');
  const adminUrl = accessAdminUrl(state.catalog.apps);
  const platformAdmin = Boolean(state.access) && isPlatformAdmin(state.access) && Boolean(adminUrl);
  manage.hidden = !platformAdmin;
  if (platformAdmin) {
    manage.href = adminUrl;
    manage.innerHTML = `${iconSvg('shield')}<span>${esc(t('manageAccess'))}</span>`;
  }
  $('#apps').innerHTML = state.catalog.apps.map(appCard).join('');
  $('#apps').setAttribute('aria-busy', String(state.access === null));
  renderProjects();
}

function renderAll() {
  paintPrefs({ lang: state.lang, theme: state.theme, t });
  applyI18n(t, document);
  paintIcons(document);
  state.signin?.refresh();
  $('#view-signin').hidden = state.view !== 'signin';
  $('#view-home').hidden = state.view !== 'home';
  if (state.view === 'signin') renderStatus();
  if (state.view === 'home') renderHome();
  $('#offline').hidden = !(state.view === 'home' && state.offline);
  $$('[data-catalog-error]').forEach((el) => { el.hidden = !state.catalogError; });
}

/* ---------- preferences ---------- */

function setLang(value, { remote = true } = {}) {
  const lang = normalizeLang(value);
  if (lang === state.lang) return;
  state.lang = lang;
  translate = createT(lang);
  saveLang(lang);
  renderAll();
  // Saved on the account too, so every app follows the choice.
  if (remote && client.session) client.updateUser({ data: { language: lang } }).catch(() => {});
}

function setTheme(theme) {
  if (theme !== 'light' && theme !== 'dark') return;
  state.theme = theme;
  saveTheme(theme);
  renderAll();
}

/* The language saved on the account wins on sign-in (it follows the user to every app). */
function adoptLanguage(user) {
  const remote = user?.user_metadata?.language;
  if (remote && normalizeLang(remote) === remote) setLang(remote, { remote: false });
}

/* ---------- session flow ---------- */

function enterHome(message) {
  state.access = appAccessOf(client.session?.access_token);
  state.offline = false;
  state.view = 'home';
  adoptLanguage(client.user);
  renderAll();
  window.scrollTo(0, 0);
  if (message) toast(message);
  $('#menu-btn').focus();
}

function toSignin() {
  state.view = 'signin';
  state.access = null;
  state.offline = false;
  state.signin.setEmail('');
  renderAll();
  state.signin.focus();
}

function applyResolved(r) {
  if (r.view === 'home') {
    state.offline = r.offline;
    state.access = appAccessOf(client.session?.access_token);
    state.view = 'home';
    adoptLanguage(client.user);
    renderAll();
    return;
  }
  state.view = 'signin';
  state.access = null;
  state.offline = false;
  state.signin.setEmail(r.email || '');
  renderAll();
  if (r.view === 'mfa') state.signin.startMfa(r.factor);
  if (r.expired) toast(t('expired'));
}

async function retry() {
  const btn = $('[data-action="retry"]');
  btn.disabled = true;
  try {
    applyResolved(await resolveSession(client));
  } finally {
    btn.disabled = false;
  }
}

/* ---------- the registry (apps.json: the apps and projects) ---------- */

async function loadCatalog() {
  const registry = await fetchRegistry();
  state.catalogError = !registry;
  state.catalog = registry ?? { apps: [], projects: [] };
}

async function retryCatalog() {
  await loadCatalog();
  renderAll();
}

/* ---------- menu ---------- */

function setMenu(open) {
  $('#menu').hidden = !open;
  $('#menu-btn').setAttribute('aria-expanded', String(open));
  if (open) $('#menu').querySelector('button, a:not([hidden])')?.focus();
}

/* ---------- sign out of all apps ---------- */

async function signOutEverywhere() {
  const btn = $('#dlg-signout [data-action="signout"]');
  btn.disabled = true;
  let failed = false;
  try {
    await client.signOutEverywhere();
  } catch {
    failed = true; // this browser's session is cleared anyway
  }
  btn.disabled = false;
  $('#dlg-signout').close();
  toSignin();
  toast(failed ? t('signOutErr') : t('toastOut'));
}

/* ---------- delete the account everywhere ---------- */

function setDeleteError(message) {
  $('#del-err-text').textContent = message || '';
  $('#del-err').hidden = !message;
}

function setPasswordError(message) {
  $('#del-pw-err-text').textContent = message || '';
  $('#del-pw-err').hidden = !message;
}

function updateDeleteButton() {
  const typed = $('#del-email').value.trim().toLowerCase();
  $('#del-btn').disabled = !client.email || typed !== client.email.toLowerCase();
}

function openDelete() {
  $('#del-password').value = '';
  $('#del-email').value = '';
  setDeleteError('');
  setPasswordError('');
  $('#del-email-label').textContent = t('delEmail', { email: client.email });
  updateDeleteButton();
  $('#dlg-delete').showModal();
  requestAnimationFrame(() => $('#del-password').focus());
}

async function deleteAccount() {
  const password = $('#del-password').value;
  if (!password) {
    setPasswordError(t('pwErr'));
    $('#del-password').focus();
    return;
  }
  const btn = $('#del-btn');
  btn.disabled = true;
  setDeleteError('');
  setPasswordError('');
  try {
    // The deletion RPC needs a sign-in from the last 10 minutes: sign in again with the password.
    const user = await client.signIn(client.email, password);
    await client.deleteAvatar(user.id);
    await client.deleteAccount();
  } catch (e) {
    btn.disabled = false;
    if (e.code === 'invalid_credentials' || e.status === 400) {
      setPasswordError(t('errInvalid'));
      $('#del-password').select();
    } else {
      setDeleteError(t('delErr'));
    }
    return;
  }
  $('#dlg-delete').close();
  toSignin();
  toast(t('toastDeleted'));
}

/* ---------- events ---------- */

function onAction(e) {
  const filter = e.target.closest('[data-filter]');
  if (filter) { state.filter = filter.dataset.filter; renderProjects(); return; }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'ask-signout': setMenu(false); $('#dlg-signout').showModal(); break;
    case 'signout': signOutEverywhere(); break;
    case 'ask-delete': setMenu(false); openDelete(); break;
    case 'delete': deleteAccount(); break;
    case 'retry': retry(); break;
    case 'retry-catalog': retryCatalog(); break;
    case 'close-dialog': {
      const dialog = el.closest('dialog');
      dialog.close();
      $('#menu-btn').focus();
      break;
    }
  }
}

function bindEvents() {
  $('#menu-btn').addEventListener('click', () => setMenu($('#menu').hidden));
  document.addEventListener('click', (e) => {
    if (!$('#menu').hidden && !e.target.closest('.menu-wrap')) setMenu(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#menu').hidden) { setMenu(false); $('#menu-btn').focus(); }
  });
  document.addEventListener('click', onAction);
  bindPrefs({ onLang: (lang) => setLang(lang), onTheme: setTheme });
  $('#del-email').addEventListener('input', updateDeleteButton);
  $('#del-password').addEventListener('input', () => setPasswordError(''));
  $('#del-password').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); deleteAccount(); } });
}

/* ---------- start ---------- */

async function start() {
  await loadCatalog();
  state.signin = mountSignIn($('#signin-slot'), { client, t, onSignedIn: () => enterHome(t('toastIn')) });
  bindEvents();

  if (client.session) {
    // Show the launcher skeleton while the session is checked (a token refresh may be needed).
    state.view = 'home';
    state.access = null;
    renderAll();
  }
  applyResolved(await resolveSession(client));
}

if (!document.documentElement.hasAttribute('data-framed')) {
  start();
}
