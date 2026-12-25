/* Manage access (admin/): the platform's access administration, for platform administrators only. Entry of admin/index.html.
   Gate: no session -> the sign-in card; signed in without app_access.platform = 'admin' -> No access; otherwise the lists
   (apps, groups, users, domains). Each change is one RPC call, then the lists are read again. A failure is shown in the page's
   error notice, or in the users notice when it comes from a user's access or from adding a user. The database enforces the
   rights (admin.sql); this page only decides what to show. */
import { HubAuth } from './auth.js';
import { appAccessOf, isPlatformAdmin } from './appAccess.js';
import { createT, applyI18n, normalizeLang } from './i18n.js';
import { inviteLink } from './invite.js';
import { esc, toast, emailOk, setFieldError } from './ui.js';
import { paintIcons } from './icons.js';
import { initialLang, initialTheme, saveLang, saveTheme, paintPrefs, bindPrefs } from './prefs.js';
import { resolveSession } from './session.js';
import { mountSignIn } from './signinView.js';
import { fetchRegistry } from './registry.js';
import {
  AccessRepository, appName, errorText, ruleText, nonMembers, personLabel,
  blankRule, blankDomain, blankUser, blankFilter, filterUsers, rulesOf, defaultText, expiryIso, cellOf, sourceText, ownChoice,
} from './accessAdmin.js';

const $ = (sel) => document.querySelector(sel);
const cfg = window.HUB_CONFIG;
const client = new HubAuth({ url: cfg.supabaseUrl, key: cfg.supabaseKey });
const repo = new AccessRepository(client);

const state = {
  lang: initialLang(),
  theme: initialTheme(),
  view: 'gate',            // 'gate' (progress, sign-in, error, no access) | 'admin'
  gate: { name: 'progress' },
  retry: null,             // what the gate's Retry button does
  signin: null,
  registry: [],            // apps.json: names in the page's language (the names the RPCs give are the fallback)
  data: null,              // { apps, groups, users, domains } as the RPCs return them
  loadFailed: false,       // the last read failed: the page offers Retry
  error: '',               // message of the last failed change, shown at the top of the page
  userError: '',           // message of the last failed access change or user addition, shown next to the users table
  lastTxt: null,           // the TXT record of the last domain added
  invite: null,            // { email, link } of the last user added: the link is shown once, it is not stored
  inviting: false,
  adding: false,           // the add-user form is open
  editing: null,           // { userId, appId } while the access dialog is open. Its choice is not kept here: it is set on open.
  // What the forms hold: kept here so a re-render does not lose what was typed.
  forms: { newGroup: '', renames: {}, groupRules: {}, domain: blankDomain(), newUser: blankUser(), userFilter: blankFilter() },
};
let translate = createT(state.lang);
const t = (key, vars) => translate(key, vars);
const appNameOf = (id) => appName(id, state.data?.apps, state.registry, state.lang);

/* ---------- gate: progress, sign-in, error, no access ---------- */

function paintGate() {
  const name = state.gate.name;
  $('#signin-slot').hidden = name !== 'signin';
  $('#c-progress').hidden = name !== 'progress';
  $('#c-error').hidden = name !== 'error';
  $('#c-noaccess').hidden = name !== 'noaccess';
  if (name === 'error') {
    $('#c-error-text').textContent = t(state.gate.key);
    $('#c-retry').hidden = !state.retry;
  }
}

function showGate(gate, retry = null) {
  state.view = 'gate';
  state.gate = gate;
  state.retry = retry;
  paint();
}

/* Session check, then the sign-in card when needed, then the access decision. */
async function resolve() {
  showGate({ name: 'progress' });
  const r = await resolveSession(client);
  if (r.view === 'home' && r.offline) return showGate({ name: 'error', key: 'errNetwork' }, resolve);
  if (r.view === 'signin') {
    state.signin.setEmail(r.email || '');
    showGate({ name: 'signin' });
    if (r.expired) toast(t('expired'));
    return;
  }
  if (r.view === 'mfa') {
    showGate({ name: 'signin' });
    return state.signin.startMfa(r.factor);
  }
  return enterAdmin();
}

/* Only the platform administrators see the lists. The database refuses the others anyway (this is only a message). */
function enterAdmin() {
  if (!isPlatformAdmin(appAccessOf(client.session?.access_token))) return showGate({ name: 'noaccess' });
  state.view = 'admin';
  paint();
  refresh();
}

/* ---------- reading and changing the data ---------- */

/* Reads the four lists. A session that ended while the page was open goes back to the sign-in card. */
async function refresh() {
  try {
    state.data = await repo.overview();
    state.loadFailed = false;
    seedForms();
  } catch (e) {
    if (!client.session) return resolve();
    state.loadFailed = true;
    state.error = errorText(e, t);
  }
  paint();
}

/* Forms for the rows that exist now: the rename box shows the current name, the group rule forms start blank. */
function seedForms() {
  for (const g of state.data.groups) {
    state.forms.renames[g.id] ??= g.name;
    state.forms.groupRules[g.id] ??= blankRule();
  }
}

/* Runs one change, then reads the lists again. A failure is shown in the notice named by `where` ('error' or 'userError'),
   not thrown. Returns true when the change worked. A new change clears both notices. */
async function run(action, where = 'error') {
  state.error = '';
  state.userError = '';
  let ok = true;
  try {
    await action();
  } catch (e) {
    ok = false;
    if (!client.session) return resolve();
    state[where] = errorText(e, t);
  }
  await refresh();
  return ok;
}

/* ---------- rendering ---------- */

const opt = (value, label, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
const effectOptions = (current) => opt('allow', t('allow'), current) + opt('deny', t('deny'), current);
const roleOptions = (current) => opt('member', t('member'), current) + opt('admin', t('roleAdmin'), current);
const appOptions = (current, blank) => opt('', blank, current) + (state.data?.apps ?? []).map((a) => opt(a.id, appNameOf(a.id), current)).join('');
const chip = (cls, text, attrs, removeLabel) => `<span class="pill ${cls}"><span>${esc(text)}</span>`
  + `<button class="pill__x chip-x" type="button" ${attrs} aria-label="${esc(removeLabel)}">✕</button></span>`;

function renderApps() {
  $('#apps-body').innerHTML = (state.data?.apps ?? []).map((a) => {
    const name = appNameOf(a.id);
    return `
      <tr data-app="${esc(a.id)}">
        <td data-label="${esc(t('colApp'))}"><b>${esc(name)}</b> <small class="muted">${esc(a.id)}</small></td>
        <td data-label="${esc(t('colDefaultAccess'))}"><select class="select app-access" data-change="app-default" data-id="${esc(a.id)}" aria-label="${esc(`${t('colDefaultAccess')} ${name}`)}">${effectOptions(a.default_access)}</select></td>
        <td data-label="${esc(t('colDefaultRole'))}"><select class="select app-role" data-change="app-default" data-id="${esc(a.id)}" aria-label="${esc(`${t('colDefaultRole')} ${name}`)}">${roleOptions(a.default_role)}</select></td>
      </tr>`;
  }).join('');
}

function renderGroups() {
  $('#access-group-form [name="new-group"]').value = state.forms.newGroup;
  const users = state.data?.users ?? [];
  $('#access-groups').innerHTML = (state.data?.groups ?? []).map((g) => {
    const id = esc(g.id);
    const rule = state.forms.groupRules[g.id] ?? blankRule();
    const members = g.members.map((m) => chip('member-chip', personLabel(m),
      `data-action="remove-member" data-id="${id}" data-member="${esc(m.user_id)}"`, t('removeNamed', { name: personLabel(m) }))).join('');
    const rules = g.rules.map((r) => chip('rule-chip', ruleText(r, appNameOf, t),
      `data-action="remove-group-rule" data-id="${id}" data-app="${esc(r.app_id)}"`, t('removeNamed', { name: appNameOf(r.app_id) }))).join('');
    return `
      <div class="admin-group" data-group="${esc(g.name)}">
        <div class="admin-row">
          <input class="input" data-form="rename" data-id="${id}" value="${esc(state.forms.renames[g.id] ?? g.name)}" aria-label="${esc(`${t('rename')} ${g.name}`)}">
          <button class="btn btn--sm group-rename" type="button" data-action="rename-group" data-id="${id}">${esc(t('rename'))}</button>
          <button class="btn btn--sm btn--danger group-delete" type="button" data-action="delete-group" data-id="${id}">${esc(t('delete'))}</button>
        </div>
        <div class="admin-row">
          <b>${esc(t('members'))}</b>
          ${members}
          ${g.members.length ? '' : `<span class="muted">${esc(t('noMembers'))}</span>`}
          <select class="select member-pick" data-change="add-member" data-id="${id}" aria-label="${esc(t('addMember'))}">
            ${opt('', t('addMember'), '')}${nonMembers(users, g).map((u) => opt(u.id, personLabel(u), '')).join('')}
          </select>
        </div>
        <div class="admin-row">
          <b>${esc(t('rules'))}</b>
          ${rules}
          ${g.rules.length ? '' : `<span class="muted">${esc(t('noRules'))}</span>`}
        </div>
        <div class="admin-row rule-form">
          <select class="select rule-app" data-form="groupRule" data-id="${id}" data-field="app" aria-label="${esc(t('colApp'))}">${appOptions(rule.app, t('colApp'))}</select>
          <select class="select rule-effect" data-form="groupRule" data-id="${id}" data-field="effect" aria-label="${esc(t('colDefaultAccess'))}">${effectOptions(rule.effect)}</select>
          <select class="select rule-role" data-form="groupRule" data-id="${id}" data-field="role" aria-label="${esc(t('colDefaultRole'))}">${roleOptions(rule.role)}</select>
          <button class="btn btn--sm rule-set" type="button" data-action="set-group-rule" data-id="${id}">${esc(t('setRule'))}</button>
        </div>
      </div>`;
  }).join('');
}

/* The add-user form, opened by the button of the users heading: groups to join, one choice per app. The invitation link of
   the last user added stays visible whether the form is open or not. */
function renderUserForm() {
  const f = state.forms.newUser;
  const groups = state.data?.groups ?? [];
  const toggle = $('#new-user-toggle');
  toggle.textContent = t(state.adding ? 'cancel' : 'addUser');
  toggle.classList.toggle('btn--primary', !state.adding);
  toggle.setAttribute('aria-expanded', String(state.adding));
  $('#new-user-form').hidden = !state.adding;
  $('#new-user-email').value = f.email;
  $('#new-user-groups').hidden = !groups.length;
  $('#new-user-groups-list').innerHTML = groups.map((g) => `
    <label class="check"><input type="checkbox" data-form="newUserGroup" data-id="${esc(g.id)}"${f.groups.includes(g.id) ? ' checked' : ''}> ${esc(g.name)}</label>`).join('');
  $('#new-user-apps').innerHTML = (state.data?.apps ?? []).map((a) => {
    const choice = f.apps[a.id] ?? '';
    return `
      <div class="field">
        <span class="new-user__app">${esc(appNameOf(a.id))}</span>
        <select class="select" data-form="newUserApp" data-id="${esc(a.id)}" aria-label="${esc(appNameOf(a.id))}">
          ${opt('', t('defaultIs', { value: defaultText(a, t) }), choice)}${roleOptions(choice)}${opt('deny', t('noAccess'), choice)}
        </select>
      </div>`;
  }).join('');
  $('#new-user-submit').disabled = state.inviting || !state.data;
  $('#invite').hidden = !state.invite;
  $('#invite-text').textContent = state.invite ? t('inviteReady', { email: state.invite.email }) : '';
  $('#invite-link').value = state.invite?.link ?? '';
}

/* One cell of the access matrix: the tags of the user's access to the app, and where it comes from. The button opens the dialog. */
function accessCell(u, app, groups) {
  const cell = cellOf(u, app.id, groups);
  const tags = cell.role
    ? [['tag tag--ok', t('st_access')], cell.role === 'admin' ? ['tag tag--admin', t('st_admin')] : ['tag', t('member')]]
    : [['tag tag--bad', t('tagDenied')]];
  const name = appNameOf(app.id);
  const source = sourceText(cell, t);
  const label = `${personLabel(u)}, ${name}: ${tags.map(([, text]) => text).join(', ')} (${source})`;
  return `
    <td data-cell="${esc(app.id)}" data-label="${esc(name)}">
      <button class="access-cell" type="button" data-action="edit-access" data-id="${esc(u.id)}" data-app="${esc(app.id)}" aria-label="${esc(label)}">
        <span class="access-tags">${tags.map(([cls, text]) => `<span class="${cls}">${esc(text)}</span>`).join(' ')}</span>
        <small class="muted access-source">${esc(source)}</small>
      </button>
    </td>`;
}

/* The filter row. Its values come from state, so a reload or a language change keeps them. The app list follows the apps,
   and is only usable while the access filter is set (the app alone does not filter). */
function renderFilter() {
  const f = state.forms.userFilter;
  const apps = state.data?.apps ?? [];
  if (f.app && !apps.some((a) => a.id === f.app)) f.app = '';
  const query = $('#users-query');
  if (query.value !== f.query) query.value = f.query; // not while typing: the same text is never written back
  $('#users-access').value = f.access;
  $('#users-app').innerHTML = opt('', t('anyApp'), f.app) + apps.map((a) => opt(a.id, appNameOf(a.id), f.app)).join('');
  $('#users-app').disabled = !f.access;
}

/* The users table is a matrix: one row per user, one cell per app. The filter decides which rows are drawn. The count
   shows while a filter is set; the empty text when no user matches. */
function renderUsers() {
  const apps = state.data?.apps ?? [];
  const groups = state.data?.groups ?? [];
  const all = state.data?.users ?? [];
  const f = state.forms.userFilter;
  const shown = filterUsers(all, apps.map((a) => a.id), f);
  $('#users-head').innerHTML = `<th scope="col">${esc(t('colUser'))}</th>`
    + apps.map((a) => `<th scope="col">${esc(appNameOf(a.id))}</th>`).join('');
  $('#users-body').innerHTML = shown.map((u) => `
    <tr data-user="${esc(u.email)}">
      <th class="access-user" scope="row" data-label="${esc(t('colUser'))}"><b>${esc(personLabel(u))}</b><small class="muted block">${esc(u.email)}</small></th>
      ${apps.map((a) => accessCell(u, a, groups)).join('')}
    </tr>`).join('');
  $('#users-count').hidden = !(f.query.trim() || f.access);
  $('#users-count').textContent = t('usersCount', { shown: shown.length, total: all.length });
  const none = all.length > 0 && shown.length === 0;
  $('#access-users').hidden = none;
  $('#users-empty').hidden = !none;
  $('#users-empty').textContent = t('noUserMatch');
}

function renderDomains() {
  $('#domains-body').innerHTML = (state.data?.domains ?? []).map((d) => `
    <tr data-domain="${esc(d.hostname)}">
      <td data-label="${esc(t('hostname'))}">${esc(d.hostname)}</td>
      <td data-label="${esc(t('colApp'))}">${esc(d.app_id ? appNameOf(d.app_id) : t(d.kind === 'auth' ? 'kindAuth' : 'noAppOption'))}</td>
      <td data-label="${esc(t('status'))}">${d.verified_at
        ? `<span class="badge badge--ok">${esc(t('verified'))}</span>`
        : `<span class="badge badge--warn">${esc(t('pending'))}</span>
           <small class="muted block">${esc(t('txtHint'))}</small>
           <code class="txt-name">${esc(d.txt_name)}</code> = <code class="txt-value">${esc(d.txt_value)}</code>
           <button class="btn btn--sm domain-verify" type="button" data-action="mark-verified" data-id="${esc(d.hostname)}">${esc(t('markVerified'))}</button>`}
      </td>
    </tr>`).join('');
}

/* The add-domain form: its values come from state; the TXT record of the last domain added is shown under it. */
function renderDomainForm() {
  const f = state.forms.domain;
  $('#domain-host').value = f.host;
  $('#domain-app').innerHTML = opt('', t('noAppOption'), f.app)
    + (state.data?.apps ?? []).map((a) => opt(a.id, appNameOf(a.id), f.app)).join('');
  $('#domain-kind').value = f.kind;
  const txt = state.lastTxt;
  const note = $('#access-txt');
  note.hidden = !txt;
  note.textContent = txt ? t('txtCreated', { name: txt.txt_name, value: txt.txt_value }) : '';
}

function paintAdmin() {
  $('#view-admin').setAttribute('aria-busy', String(!state.data));
  $('#access-error').hidden = !state.error;
  $('#access-error-text').textContent = state.error;
  $('#access-retry').hidden = !state.loadFailed;
  $('#users-error').hidden = !state.userError;
  $('#users-error-text').textContent = state.userError;
  renderApps();
  renderGroups();
  renderUserForm();
  renderFilter();
  renderUsers();
  renderDomains();
  renderDomainForm();
}

function paint() {
  paintPrefs({ lang: state.lang, theme: state.theme, t });
  applyI18n(t, document);
  paintIcons(document);
  state.signin?.refresh();
  const admin = state.view === 'admin';
  $('#view-gate').hidden = admin;
  $('#view-admin').hidden = !admin;
  if (admin) paintAdmin();
  else paintGate();
  paintEditor();
}

/* ---------- events (delegated: the rows are re-rendered after every change) ---------- */

/* Form fields keep their value in state, so a later re-render shows what was typed. */
function onFormInput(e) {
  const el = e.target;
  const form = el.dataset.form;
  if (!form) return;
  const { id, field } = el.dataset;
  const value = el.value;
  if (form === 'newGroup') state.forms.newGroup = value;
  else if (form === 'rename') state.forms.renames[id] = value;
  else if (form === 'groupRule') (state.forms.groupRules[id] ??= blankRule())[field] = value;
  else if (form === 'newUser') state.forms.newUser.email = value;
  else if (form === 'newUserApp') state.forms.newUser.apps[id] = value;
  else if (form === 'userFilter') {
    const f = state.forms.userFilter;
    // A 'change' after an 'input' with the same value, or one fired on blur, must not redraw the table: a click on a cell would be lost.
    if (f[field] === value) return;
    f[field] = value;
    if (field === 'access') renderFilter();
    renderUsers();
  }
  else if (form === 'newUserGroup') {
    const others = state.forms.newUser.groups.filter((g) => g !== id);
    state.forms.newUser.groups = el.checked ? [...others, id] : others;
  } else if (form === 'domain') state.forms.domain[field] = value;
}

/* A default changed in the apps table: the row's two selects are sent together. */
function onChange(e) {
  const el = e.target;
  if (el.dataset.change === 'app-default') {
    const row = el.closest('tr');
    const access = row.querySelector('.app-access').value;
    const role = row.querySelector('.app-role').value;
    run(() => repo.setAppDefault(el.dataset.id, access, role));
  } else if (el.dataset.change === 'add-member' && el.value) {
    run(() => repo.addGroupMember(el.dataset.id, el.value));
  } else if (el.name === 'access-choice') {
    showExpires(el.value);
  }
}

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const id = el.dataset.id;
  switch (el.dataset.action) {
    case 'rename-group': {
      const group = state.data?.groups.find((g) => g.id === id);
      const name = (state.forms.renames[id] || '').trim();
      if (group && name && name !== group.name) run(() => repo.renameGroup(id, name));
      break;
    }
    case 'delete-group': {
      const group = state.data?.groups.find((g) => g.id === id);
      if (group && confirm(t('confirmDeleteGroup', { name: group.name }))) run(() => repo.deleteGroup(id));
      break;
    }
    case 'remove-member': run(() => repo.removeGroupMember(id, el.dataset.member)); break;
    case 'set-group-rule': {
      const f = state.forms.groupRules[id];
      if (f?.app) run(() => repo.setGroupRule(id, f.app, f.effect, f.role));
      break;
    }
    case 'remove-group-rule': run(() => repo.removeGroupRule(id, el.dataset.app)); break;
    case 'toggle-new-user': toggleNewUser(); break;
    case 'edit-access': openAccess(id, el.dataset.app); break;
    case 'close-access': $('#dlg-access').close(); break;
    case 'mark-verified': run(() => repo.markDomainVerified(id)); break;
    case 'copy-invite': copyInvite(); break;
    case 'reload': state.error = ''; refresh(); break;
  }
}

/* Opens or closes the add-user form. Closing keeps what was typed. */
function toggleNewUser() {
  state.adding = !state.adding;
  paint();
  if (state.adding) $('#new-user-email').focus();
}

/* Creates the account, then gives its groups and rules. The link is shown even when a rule fails: the account exists by then,
   and the form keeps its values so sending it again finishes the work (with a new link). The form closes and the filter is
   reset only when all of it worked, so the new row shows. */
async function addUser() {
  const email = state.forms.newUser.email.trim();
  const bad = !emailOk(email);
  setFieldError($('#new-user-email'), $('#new-user-email-err'), bad);
  if (bad) return $('#new-user-email').focus();
  if (state.inviting) return;
  // Read now: the form stays usable while the calls run.
  const known = new Set(state.data.groups.map((g) => g.id));
  const grants = { groups: state.forms.newUser.groups.filter((id) => known.has(id)), rules: rulesOf(state.forms.newUser.apps) };
  state.inviting = true;
  state.invite = null;
  paint();
  const ok = await run(async () => {
    try {
      const invited = await repo.inviteUser(email);
      state.invite = { email: invited.email, link: inviteLink(location.origin, invited) };
      await repo.grant(invited.id, grants);
      state.forms.newUser = blankUser();
      state.adding = false;
      state.forms.userFilter = blankFilter();
    } finally {
      state.inviting = false;
    }
  }, 'userError');
  if (ok) $('#invite-copy').focus();
}

async function copyInvite() {
  try {
    await navigator.clipboard.writeText(state.invite.link);
    toast(t('linkCopied'));
  } catch {
    $('#invite-link').select(); // clipboard refused: the link is selected, ready for a manual copy
  }
}

function onSubmit(e) {
  const form = e.target;
  const kind = form.dataset?.submit;
  if (!kind) return;
  e.preventDefault();
  if (kind === 'create-group') {
    const name = state.forms.newGroup.trim();
    if (name) run(async () => { await repo.createGroup(name); state.forms.newGroup = ''; });
  } else if (kind === 'add-user') {
    addUser();
  } else if (kind === 'save-access') {
    saveAccess();
  } else if (kind === 'add-domain') {
    const f = state.forms.domain;
    const host = f.host.trim();
    if (!host) return;
    run(async () => {
      state.lastTxt = await repo.addDomain(host, f.app, f.kind);
      state.forms.domain = blankDomain();
    });
  }
}

/* ---------- the access dialog: one user's own rule for one app ---------- */

/* Opens the dialog on a cell. The choice and the date are the user's own rule, if there is one. */
function openAccess(userId, appId) {
  const user = state.data?.users.find((u) => u.id === userId);
  if (!user) return;
  const choice = ownChoice(user, appId);
  state.editing = { userId, appId };
  for (const input of document.querySelectorAll('#access-form input[name="access-choice"]')) {
    input.checked = input.value === choice.choice;
  }
  $('#access-expires').value = choice.expires;
  showExpires(choice.choice);
  paintEditor();
  $('#dlg-access').showModal();
}

/* The date is only asked when the choice sets a rule. */
function showExpires(choice) {
  $('#access-expires-field').hidden = choice === '';
}

/* The title and the person follow the language and the data. The choice and the date are not touched here. */
function paintEditor() {
  const ed = state.editing;
  if (!ed) return;
  const user = state.data?.users.find((u) => u.id === ed.userId);
  if (!user) return;
  $('#dlg-access-title').textContent = t('accessTo', { app: appNameOf(ed.appId) });
  const label = personLabel(user);
  $('#dlg-access-user').textContent = label === user.email ? label : `${label} (${user.email})`;
}

/* The values are read before the dialog closes. '' removes the user's own rule (only when there is one), the others set it.
   Then the lists are read again. The same cell gets the focus again: it is drawn again, so it is found by its ids. When the
   filter hides its row now, the search box gets the focus instead. A failure is shown next to the table, and scrolled to. */
async function saveAccess() {
  const ed = state.editing;
  if (!ed) return;
  const { userId, appId } = ed;
  const choice = $('#access-form input[name="access-choice"]:checked')?.value ?? '';
  const expires = $('#access-expires').value;
  const user = state.data?.users.find((u) => u.id === userId);
  const hasOwn = Boolean(user?.rules.some((r) => r.app_id === appId));
  $('#dlg-access').close();
  const ok = await run(async () => {
    if (choice === '') {
      if (hasOwn) await repo.removeUserRule(userId, appId);
    } else if (choice === 'deny') {
      await repo.setUserRule(userId, appId, 'deny', 'member', expiryIso(expires));
    } else {
      await repo.setUserRule(userId, appId, 'allow', choice, expiryIso(expires));
    }
  }, 'userError');
  if (!focusCell(userId, appId)) $('#users-query').focus();
  if (!ok) $('#users-error').scrollIntoView({ block: 'nearest' });
}

/* Gives the focus to the cell of a user and an app. Returns false when no such cell is drawn (the filter hides it). */
function focusCell(userId, appId) {
  for (const cell of document.querySelectorAll('.access-cell')) {
    if (cell.dataset.id === userId && cell.dataset.app === appId) {
      cell.focus();
      return true;
    }
  }
  return false;
}

/* ---------- preferences ---------- */

function setLang(value, { remote = true } = {}) {
  const lang = normalizeLang(value);
  if (lang === state.lang) return;
  state.lang = lang;
  translate = createT(lang);
  saveLang(lang);
  paint();
  // Saved on the account too, so every app follows the choice.
  if (remote && client.session) client.updateUser({ data: { language: lang } }).catch(() => {});
}

function setTheme(theme) {
  if (theme !== 'light' && theme !== 'dark') return;
  state.theme = theme;
  saveTheme(theme);
  paint();
}

/* The language saved on the account wins on sign-in, as on the other pages. */
function adoptLanguage(user) {
  const remote = user?.user_metadata?.language;
  if (remote && normalizeLang(remote) === remote) setLang(remote, { remote: false });
}

/* ---------- start ---------- */

async function start() {
  bindPrefs({ onLang: setLang, onTheme: setTheme });
  document.addEventListener('click', onClick);
  document.addEventListener('input', onFormInput);
  document.addEventListener('change', (e) => { onFormInput(e); onChange(e); });
  document.addEventListener('submit', onSubmit);
  // Closed by Save, Cancel or Escape: the choice is no longer being edited.
  $('#dlg-access').addEventListener('close', () => { state.editing = null; });
  state.signin = mountSignIn($('#signin-slot'), {
    client,
    t,
    onSignedIn: () => { adoptLanguage(client.user); enterAdmin(); },
  });
  $('#c-retry').addEventListener('click', () => state.retry?.());
  // Names come from apps.json when it can be read; the page works without it (the names the RPCs give are shown).
  fetchRegistry().then((registry) => { state.registry = registry?.apps ?? []; if (state.view === 'admin') paint(); });
  await resolve();
}

if (!document.documentElement.hasAttribute('data-framed')) {
  start();
}
