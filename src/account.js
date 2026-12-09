/* The account page (/account/): the Hub's own account settings. It mounts the kit's <hub-settings> with three app sections:
   profile (photo, username), security (email, password, other devices) and delete account. Signed out, the sign-in card
   is shown on this page (as on /oauth/consent), and the page appears once the user is signed in. Entry of account/index.html. */
import { HubAuth, avatarProblem, safeReturn } from './auth.js';
import { createT, applyI18n, normalizeLang } from './i18n.js';
import { paintIcons } from './icons.js';
import { initialLang, saveLang } from './prefs.js';
import { resolveSession } from './session.js';
import { mountSignIn } from './signinView.js';
import { emailOk, initials, toast } from './ui.js';
import { fetchRegistry, localized } from './registry.js';
import { defineHubElements } from '../kit/elements/index.js';

const cfg = window.HUB_CONFIG;
const client = new HubAuth({ url: cfg.supabaseUrl, key: cfg.supabaseKey });
const ACCOUNT_PATH = '/account/';
const RESET_COOLDOWN_MS = 60_000;
const AVATAR_SIZE = 512;

const state = {
  lang: initialLang(),
  apps: [],           // apps.json: the names of the apps a return link may point to
  returnTo: null,     // a valid `return` of the URL: { href, appId }
  settings: null,     // the <hub-settings> element, created once signed in
  signin: null,       // the sign-in card
  resetAt: 0,         // when the next password reset link may be asked for
};
let translate = createT(state.lang);
const t = (key, vars) => translate(key, vars);
const $ = (sel) => document.querySelector(sel);

/* The auth object the kit elements read (the shape of kit/auth.js createAuth). The account card is off on this page,
   so the links go to this page and the sign-out signs out this browser only. */
const auth = {
  hubUrl: '/',
  get signedIn() { return Boolean(client.user); },
  get user() { return client.user; },
  get email() { return client.email; },
  get displayName() { return client.user?.user_metadata?.username || client.email.split('@')[0] || ''; },
  accountUrl() { return ACCOUNT_PATH; },
  async signIn() { showSignin(); },
  async signOut() {
    await client.signOut();
    showSignin();
  },
};

/* ---------- small DOM helpers (textContent only: no data is ever parsed as HTML) ---------- */

function node(tag, className = '', text = '') {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/* A status line under a control: polite for the outcome, an alert for a problem. */
function statusLine() {
  const line = node('p', 'account-status');
  line.setAttribute('role', 'status');
  return line;
}

function say(line, message, error = false) {
  line.textContent = message;
  line.classList.toggle('account-status--error', error);
  line.setAttribute('role', error ? 'alert' : 'status');
}

/* variant: '' (plain), 'primary', 'ghost' or 'danger' (the Pebble button styles). */
function button(label, { variant = '', onClick } = {}) {
  const btn = node('button', variant ? `pb-btn pb-btn--${variant}` : 'pb-btn', label);
  btn.type = 'button';
  if (onClick) btn.addEventListener('click', onClick);
  return btn;
}

function textInput(type, id, { value = '', maxLength, autocomplete } = {}) {
  const input = node('input', 'pb-input');
  input.type = type;
  input.id = id;
  input.value = value;
  if (maxLength) input.maxLength = maxLength;
  if (autocomplete) input.autocomplete = autocomplete;
  return input;
}

/* One row of a section: the label and hint on the left, the controls on the right. */
function settingRow({ id = '', label, hint = '', controls = [] }) {
  const row = node('div', 'pb-setting');
  const head = node('div');
  const labelEl = node(id ? 'label' : 'div', 'pb-setting__label', label);
  if (id) labelEl.htmlFor = id;
  head.append(labelEl);
  if (hint) head.append(node('div', 'pb-setting__hint', hint));
  const control = node('div', 'pb-setting__control');
  control.append(...controls);
  row.append(head, control);
  return row;
}

/* A square JPEG of the picture, 512 pixels, redrawn on a canvas: only the pixels survive (no EXIF or GPS metadata). */
async function toAvatarBlob(file) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: AVATAR_SIZE, height: AVATAR_SIZE });
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), 'image/jpeg', 0.88);
  });
}

/* ---------- the sections (each one is a render(container) of <hub-settings>) ---------- */

function renderProfile(container) {
  const photoBox = node('span', 'pb-settings__avatar');
  const photoStatus = statusLine();
  const fileInput = node('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/jpeg,image/png,image/webp';
  fileInput.hidden = true;
  let hasPhoto = false;
  const removeBtn = button(t('account.removePhoto'), { variant: 'ghost' });
  const chooseBtn = button(t('account.choosePhoto'), { variant: 'ghost', onClick: () => fileInput.click() });

  async function showPhoto() {
    const url = await client.avatarUrl().catch(() => '');
    hasPhoto = Boolean(url);
    photoBox.replaceChildren();
    if (url) {
      const img = node('img');
      img.alt = '';
      img.src = url;
      photoBox.append(img);
    } else {
      photoBox.textContent = initials(client.email);
    }
    removeBtn.hidden = !hasPhoto;
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const problem = avatarProblem(file);
    if (problem) { say(photoStatus, t(problem), true); return; }
    say(photoStatus, '');
    try {
      await client.uploadAvatar(await toAvatarBlob(file));
      say(photoStatus, t('account.photoSaved'));
      await showPhoto();
    } catch {
      say(photoStatus, t('account.photoFailed'), true);
    }
  });

  removeBtn.addEventListener('click', async () => {
    removeBtn.disabled = true;
    try {
      await client.removeAvatar();
      say(photoStatus, t('account.photoRemoved'));
      await showPhoto();
    } catch {
      say(photoStatus, t('account.photoFailed'), true);
    } finally {
      removeBtn.disabled = false;
    }
  });

  const nameStatus = statusLine();
  const nameInput = textInput('text', 'account-username', {
    value: client.user?.user_metadata?.username || '',
    maxLength: 40,
    autocomplete: 'nickname',
  });
  const saveName = button(t('account.save'), {
    variant: 'primary',
    onClick: async () => {
      const username = nameInput.value.trim();
      saveName.disabled = true;
      try {
        await client.updateUser({ data: { username } });
        say(nameStatus, t('account.saved'));
        renderHeader(); // the menu shows the new name
      } catch {
        say(nameStatus, t('account.saveFailed'), true);
      } finally {
        saveName.disabled = false;
      }
    },
  });

  container.replaceChildren(
    settingRow({ label: t('account.photo'), hint: t('account.photoHint'), controls: [photoBox, chooseBtn, removeBtn, fileInput, photoStatus] }),
    settingRow({ id: 'account-username', label: t('account.username'), hint: t('account.usernameHint'), controls: [nameInput, saveName, nameStatus] }),
  );
  showPhoto();
}

function renderSecurity(container) {
  // Email change: a code is emailed to the current address first (reauthenticate), then the new address is set with it.
  const emailStatus = statusLine();
  const newEmail = textInput('email', 'account-new-email', { autocomplete: 'email' });
  const code = textInput('text', 'account-code', { autocomplete: 'one-time-code', maxLength: 6 });
  code.inputMode = 'numeric';
  code.hidden = true;
  const changeBtn = button(t('account.changeEmail'), { variant: 'primary' });
  changeBtn.hidden = true;
  const sendCodeBtn = button(t('account.sendCode'), { variant: 'ghost' });

  sendCodeBtn.addEventListener('click', async () => {
    const next = newEmail.value.trim();
    if (!emailOk(next)) { say(emailStatus, t('emailErr'), true); return; }
    if (next.toLowerCase() === client.email.toLowerCase()) { say(emailStatus, t('account.emailSame'), true); return; }
    sendCodeBtn.disabled = true;
    try {
      await client.reauthenticate();
      code.hidden = false;
      changeBtn.hidden = false;
      say(emailStatus, t('account.codeSent', { email: client.email }));
      code.focus();
    } catch {
      say(emailStatus, t('account.codeFailed'), true);
    } finally {
      sendCodeBtn.disabled = false;
    }
  });

  changeBtn.addEventListener('click', async () => {
    const nonce = code.value.trim();
    if (!nonce) { say(emailStatus, t('account.codeEmpty'), true); return; }
    changeBtn.disabled = true;
    try {
      await client.changeEmail(newEmail.value.trim(), nonce);
      say(emailStatus, t('account.emailSent'));
      newEmail.value = '';
      code.value = '';
      code.hidden = true;
      changeBtn.hidden = true;
    } catch {
      say(emailStatus, t('account.emailFailed'), true);
    } finally {
      changeBtn.disabled = false;
    }
  });

  const resetStatus = statusLine();
  const resetBtn = button(t('account.sendReset'), { variant: 'ghost' });
  resetBtn.addEventListener('click', async () => {
    if (Date.now() < state.resetAt) { say(resetStatus, t('account.resetWait'), true); return; }
    resetBtn.disabled = true;
    try {
      await client.resetPassword(client.email);
      state.resetAt = Date.now() + RESET_COOLDOWN_MS;
      say(resetStatus, t('account.resetSent'));
    } catch {
      say(resetStatus, t('account.resetFailed'), true);
    } finally {
      resetBtn.disabled = false;
    }
  });

  const devicesStatus = statusLine();
  const devicesBtn = button(t('account.signOutOthers'), { variant: 'ghost' });
  devicesBtn.addEventListener('click', async () => {
    devicesBtn.disabled = true;
    try {
      await client.signOutOthers();
      say(devicesStatus, t('account.devicesSignedOut'));
    } catch {
      say(devicesStatus, t('account.devicesFailed'), true);
    } finally {
      devicesBtn.disabled = false;
    }
  });

  container.replaceChildren(
    settingRow({ label: t('account.currentEmail'), controls: [node('span', '', client.email)] }),
    settingRow({
      id: 'account-new-email',
      label: t('account.newEmail'),
      hint: t('account.emailHint'),
      controls: [newEmail, sendCodeBtn, code, changeBtn, emailStatus],
    }),
    settingRow({ label: t('password'), hint: t('account.passwordHint'), controls: [resetBtn, resetStatus] }),
    settingRow({ label: t('account.devices'), hint: t('account.devicesHint'), controls: [devicesBtn, devicesStatus] }),
  );
}

function renderDanger(container) {
  const errorLine = statusLine();
  const password = textInput('password', 'account-delete-password', { autocomplete: 'current-password' });
  const email = textInput('email', 'account-delete-email', { autocomplete: 'off' });
  const confirm = button(t('account.deleteButton'), { variant: 'danger' });

  // The button stays off until the typed email is the account's (the same check as the home page).
  const updateConfirm = () => {
    const typed = email.value.trim().toLowerCase();
    confirm.disabled = !client.email || typed !== client.email.toLowerCase();
  };
  email.addEventListener('input', updateConfirm);
  updateConfirm();

  confirm.addEventListener('click', async () => {
    if (!password.value) {
      say(errorLine, t('pwErr'), true);
      password.focus();
      return;
    }
    confirm.disabled = true;
    say(errorLine, '');
    try {
      // The deletion needs a sign-in from the last 10 minutes: sign in again with the password, as the home page does.
      const user = await client.signIn(client.email, password.value);
      await client.deleteAvatar(user.id);
      await client.deleteAccount();
    } catch (e) {
      updateConfirm();
      if (e.code === 'invalid_credentials' || e.status === 400) {
        say(errorLine, t('errInvalid'), true);
        password.select();
      } else {
        say(errorLine, t('delErr'), true);
      }
      return;
    }
    showSignin();
    toast(t('account.deleted'));
  });

  container.replaceChildren(
    settingRow({ id: 'account-delete-password', label: t('password'), hint: t('delPwHelp'), controls: [password] }),
    settingRow({
      id: 'account-delete-email',
      label: t('delEmail', { email: client.email }),
      hint: t('account.deleteBody'),
      controls: [email, confirm, errorLine],
    }),
  );
}

/* ---------- the settings element ---------- */

function buildConfig() {
  return {
    appId: 'hub',
    title: t('account.title'),
    subtitle: t('account.subtitle'),
    account: 'none',
    preferences: 'after',
    store: { load: () => ({}), save: () => {} },
    sections: [
      { id: 'profile', title: t('account.profileTitle'), icon: '👤', hint: t('account.profileHint'), render: renderProfile },
      { id: 'security', title: t('account.securityTitle'), icon: '🔐', hint: t('account.securityHint'), render: renderSecurity },
      { id: 'danger', title: t('account.dangerTitle'), icon: '⚠️', hint: t('account.dangerHint'), danger: true, render: renderDanger },
    ],
  };
}

function mountSettings() {
  if (!state.settings) {
    state.settings = document.createElement('hub-settings');
    state.settings.setAttribute('hash-nav', '');
    $('#settings-slot').append(state.settings);
  }
  state.settings.auth = auth;
  state.settings.config = buildConfig();
}

/* The id of the open section (its tab is the current one), or null. */
function activeTabId() {
  const current = state.settings?.querySelector('.pb-settings__nav [aria-current="true"]');
  return current?.dataset.sectionId ?? null;
}

/* The settings page reads its titles when its config is set: after a language change the config is set again, and the
   tab that was open is shown again. */
function relabelSettings() {
  if (!state.settings || $('#view-account').hidden) return;
  const current = activeTabId();
  state.settings.config = buildConfig();
  if (current) requestAnimationFrame(() => state.settings.show(current));
}

/* ---------- header, back link, views ---------- */

function menuLabels() {
  return {
    menu: t('account'),
    signedInAs: t('signedInAs'),
    openHub: t('backHub'),
    account: t('account.title'),
    language: t('lang'),
    signIn: t('signin'),
    signOut: t('signOut'),
  };
}

function renderHeader() {
  const header = $('hub-app-header');
  if (!header) return;
  header.auth = auth;
  header.labels = menuLabels();
}

/* The link back to the app that sent the user here, when its `return` is valid. */
function renderBack() {
  const ret = state.returnTo;
  $('#back-line').hidden = !ret;
  if (!ret) return;
  const app = ret.appId ? state.apps.find((item) => item.id === ret.appId) : null;
  const link = $('#back-link');
  link.href = ret.href;
  link.textContent = app ? t('account.back', { app: localized(app.name, state.lang, app.id) }) : t('backHub');
}

function paintPage() {
  document.documentElement.lang = state.lang;
  applyI18n(t, document);
  paintIcons(document);
  state.signin?.refresh();
  renderHeader();
  renderBack();
}

function showSignin() {
  paintPage();
  $('#view-account').hidden = true;
  $('#view-signin').hidden = false;
  state.signin?.focus();
}

function showAccount(offline) {
  $('#view-signin').hidden = true;
  $('#view-account').hidden = false;
  $('#offline').hidden = !offline;
  mountSettings();
  paintPage();
}

/* ---------- preferences ---------- */

/* The language saved on the account wins when the page opens (it follows the user to every app). */
function adoptLanguage(user) {
  const remote = user?.user_metadata?.language;
  if (!remote || normalizeLang(remote) !== remote || remote === state.lang) return;
  saveLang(remote);
  state.lang = remote;
  translate = createT(remote);
}

/* Set by the settings page or the header menu (the kit has saved it on the device already): saved on the account too. */
function changeLanguage(value) {
  const lang = normalizeLang(value);
  if (lang === state.lang) return;
  state.lang = lang;
  translate = createT(lang);
  paintPage();
  relabelSettings();
  if (client.session) client.updateUser({ data: { language: lang } }).catch(() => {});
}

/* ---------- start ---------- */

async function start() {
  defineHubElements();
  document.addEventListener('hub-language', (event) => changeLanguage(event.detail?.lang));
  state.signin = mountSignIn($('#signin-slot'), {
    client,
    t,
    onSignedIn: () => {
      adoptLanguage(client.user);
      showAccount(false);
    },
  });

  const registry = await fetchRegistry();
  state.apps = registry?.apps ?? [];
  state.returnTo = safeReturn(new URLSearchParams(location.search).get('return'), state.apps, location.origin);

  const r = await resolveSession(client);
  if (r.view === 'signin') {
    if (r.expired) toast(t('expired'));
    state.signin.setEmail(r.email || '');
    showSignin();
    return;
  }
  if (r.view === 'mfa') {
    showSignin();
    state.signin.startMfa(r.factor);
    return;
  }
  adoptLanguage(client.user);
  showAccount(r.offline);
}

if (!document.documentElement.hasAttribute('data-framed')) {
  start();
}
