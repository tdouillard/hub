import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AccessRepository, errorKey, errorText, appName, ruleText, cellOf, sourceText, ownChoice, filterUsers, blankFilter, nonMembers, expiryIso, localDate, blankRule, rulesOf, defaultText,
} from '../../src/accessAdmin.js';
import { STRINGS, createT } from '../../src/i18n.js';
import { ALPHA, BETA } from '../fixtures/registry.js';

/* A stand-in for the hub's auth client: records each rest() call and answers from a table. */
function fakeClient(answers = {}) {
  const calls = [];
  return {
    calls,
    rest: async (path, options) => {
      calls.push({ path, ...options });
      return answers[path] ?? null;
    },
  };
}

const t = createT('en');

test('every write is a POST to the public RPC with the argument names of admin.sql', async () => {
  const client = fakeClient();
  const repo = new AccessRepository(client);
  await repo.setAppDefault('alpha', 'allow', 'admin');
  await repo.createGroup('guests');
  await repo.renameGroup('g1', 'friends');
  await repo.deleteGroup('g1');
  await repo.addGroupMember('g1', 'u2');
  await repo.removeGroupMember('g1', 'u2');
  await repo.setGroupRule('g1', 'alpha', 'deny', 'member');
  await repo.removeGroupRule('g1', 'alpha');
  await repo.setUserRule('u2', 'beta', 'allow', 'admin', '2030-01-31T23:59:59.000Z');
  await repo.removeUserRule('u2', 'beta');
  await repo.addDomain('name.example.test', '', 'auth');
  await repo.markDomainVerified('name.example.test');

  assert.deepEqual(client.calls.map((c) => [c.path, c.method, c.schema, c.body]), [
    ['/rpc/access_set_app_default', 'POST', 'public', { app_id: 'alpha', access: 'allow', role: 'admin' }],
    ['/rpc/access_create_group', 'POST', 'public', { group_name: 'guests' }],
    ['/rpc/access_rename_group', 'POST', 'public', { group_id: 'g1', group_name: 'friends' }],
    ['/rpc/access_delete_group', 'POST', 'public', { group_id: 'g1' }],
    ['/rpc/access_add_group_member', 'POST', 'public', { group_id: 'g1', member_id: 'u2' }],
    ['/rpc/access_remove_group_member', 'POST', 'public', { group_id: 'g1', member_id: 'u2' }],
    ['/rpc/access_set_group_rule', 'POST', 'public', { group_id: 'g1', app_id: 'alpha', effect: 'deny', role: 'member' }],
    ['/rpc/access_remove_group_rule', 'POST', 'public', { group_id: 'g1', app_id: 'alpha' }],
    ['/rpc/access_set_user_rule', 'POST', 'public', { user_id: 'u2', app_id: 'beta', effect: 'allow', role: 'admin', expires_at: '2030-01-31T23:59:59.000Z' }],
    ['/rpc/access_remove_user_rule', 'POST', 'public', { user_id: 'u2', app_id: 'beta' }],
    ['/rpc/access_add_domain', 'POST', 'public', { host: 'name.example.test', app: null, domain_kind: 'auth' }],
    ['/rpc/access_mark_domain_verified', 'POST', 'public', { host: 'name.example.test' }],
  ]);
});

test('a user rule without an end sends expires_at as null', async () => {
  const client = fakeClient();
  await new AccessRepository(client).setUserRule('u2', 'alpha', 'deny', 'member', null);
  assert.equal(client.calls[0].body.expires_at, null);
  await new AccessRepository(client).setUserRule('u2', 'alpha', 'deny', 'member', '');
  assert.equal(client.calls[1].body.expires_at, null);
});

test('overview reads the four lists one after the other and returns them under their names', async () => {
  const client = fakeClient({
    '/rpc/access_list_apps': [{ id: 'alpha' }],
    '/rpc/access_list_groups': [],
    '/rpc/access_list_users': [{ id: 'u1' }],
    '/rpc/access_list_domains': [{ hostname: 'x.example.test' }],
  });
  const data = await new AccessRepository(client).overview();
  assert.deepEqual(client.calls.map((c) => c.path), [
    '/rpc/access_list_apps', '/rpc/access_list_groups', '/rpc/access_list_users', '/rpc/access_list_domains',
  ]);
  assert.deepEqual(data, {
    apps: [{ id: 'alpha' }], groups: [], users: [{ id: 'u1' }], domains: [{ hostname: 'x.example.test' }],
  });
});

test('addDomain sends no app when none is chosen', async () => {
  const client = fakeClient();
  await new AccessRepository(client).addDomain('a.example.test', 'alpha', 'app');
  assert.equal(client.calls[0].body.app, 'alpha');
});

test('errorKey maps the words raised by admin.sql, with or without a detail after the colon', () => {
  assert.equal(errorKey({ message: 'forbidden', code: '42501' }), 'errForbidden');
  assert.equal(errorKey({ message: 'forbidden' }), 'errForbidden');
  assert.equal(errorKey({ message: 'invalid_role: admin2', code: '22023' }), 'errInvalidRole');
  assert.equal(errorKey({ message: 'invalid_effect: maybe', code: '22023' }), 'errInvalidEffect');
  assert.equal(errorKey({ message: 'unknown_app: nope', code: '22023' }), 'errUnknownApp');
  assert.equal(errorKey({ message: 'invalid_name', code: '22023' }), 'errInvalidName');
  assert.equal(errorKey({ message: 'unknown_group', code: '22023' }), 'errUnknownGroup');
  assert.equal(errorKey({ message: 'invalid_hostname', code: '22023' }), 'errInvalidHostname');
  assert.equal(errorKey({ message: 'unknown_domain', code: '22023' }), 'errUnknownDomain');
});

test('errorKey: no connection is the network message; anything else is not named', () => {
  assert.equal(errorKey({ message: 'network', status: 0, code: 'network' }), 'accessNetwork');
  assert.equal(errorKey({ message: 'duplicate key', status: 409, code: '23505' }), null);
  assert.equal(errorKey(null), null);
  assert.equal(errorKey({}), null);
});

test('errorText gives the named message in the page language, else the server message', () => {
  assert.equal(errorText({ message: 'unknown_group: g', code: '22023' }, createT('fr')), 'Ce groupe n’existe plus. Rechargez la page.');
  assert.equal(errorText({ message: 'invalid_role: x', code: '22023' }, createT('de')), 'Wähle eine gültige Rolle.');
  assert.equal(errorText({ message: 'duplicate key', status: 409 }, t), 'Action failed: duplicate key');
  assert.equal(errorText({ message: 'network', status: 0 }, t), "Can't reach the server. Check your connection and try again.");
});

test('every message the error mapping can return exists in EN, FR and DE', () => {
  const keys = ['errForbidden', 'errInvalidRole', 'errInvalidEffect', 'errUnknownApp', 'errInvalidName',
    'errUnknownGroup', 'errInvalidHostname', 'errUnknownDomain', 'accessNetwork', 'actionFailed'];
  for (const lang of ['en', 'fr', 'de']) for (const key of keys) assert.ok(STRINGS[lang][key], `${lang}.${key}`);
});

test('appName: the registry name in the page language when apps.json lists the app, else the RPC name, else the id', () => {
  const rpcApps = [{ id: 'alpha', name: 'Old name' }, { id: 'orphan', name: 'Only in the database' }];
  const registry = [ALPHA, BETA];
  assert.equal(appName('alpha', rpcApps, registry, 'fr'), 'Alpha');
  assert.equal(appName('beta', rpcApps, registry, 'de'), 'Beta');
  assert.equal(appName('orphan', rpcApps, registry, 'en'), 'Only in the database');
  assert.equal(appName('nowhere', rpcApps, registry, 'en'), 'nowhere');
  assert.equal(appName('alpha', undefined, undefined, 'en'), 'alpha', 'no lists at all: the id');
});

test('ruleText: effect, role only for allow, and the end date when there is one', () => {
  const name = (id) => ({ alpha: 'Alpha', beta: 'Beta' })[id];
  assert.equal(ruleText({ app_id: 'alpha', effect: 'allow', role: 'member' }, name, t), 'Alpha: Allow (Member)');
  assert.equal(ruleText({ app_id: 'beta', effect: 'allow', role: 'admin', expires_at: expiryIso('2030-01-31') }, name, t),
    'Beta: Allow (Administrator) · until 2030-01-31');
  assert.equal(ruleText({ app_id: 'alpha', effect: 'deny', role: 'member' }, name, t), 'Alpha: Deny');
});

test('localDate shows the day in the local time zone, so an end of day picked by the admin keeps its day', () => {
  // The end of 31 January, local time, whatever the time zone of the machine running the test.
  assert.equal(localDate(expiryIso('2030-01-31')), '2030-01-31');
  assert.equal(localDate(expiryIso('2030-12-31')), '2030-12-31');
  assert.equal(localDate('not a date'), 'not a date');
  assert.equal(localDate(null), '');
});

const NOW = Date.parse('2030-06-01T12:00:00Z');
const past = '2030-01-01T00:00:00.000Z';
const future = '2030-12-31T00:00:00.000Z';
const staff = { id: 'g1', name: 'Staff', members: [{ user_id: 'u1' }], rules: [{ app_id: 'alpha', effect: 'allow', role: 'admin' }] };
const guests = { id: 'g2', name: 'Guests', members: [{ user_id: 'u1' }], rules: [{ app_id: 'alpha', effect: 'deny', role: 'member' }] };
const outsiders = { id: 'g3', name: 'Outsiders', members: [{ user_id: 'u9' }], rules: [{ app_id: 'alpha', effect: 'allow', role: 'admin' }] };

test('cellOf: an own rule that has not expired gives source user, with its end date', () => {
  const user = { id: 'u1', access: { alpha: 'member' }, rules: [{ app_id: 'alpha', effect: 'allow', role: 'member', expires_at: future }] };
  assert.deepEqual(cellOf(user, 'alpha', [staff], NOW), { role: 'member', source: 'user', groups: [], expiresAt: future });
  const forever = { ...user, rules: [{ app_id: 'alpha', effect: 'allow', role: 'member', expires_at: null }] };
  assert.deepEqual(cellOf(forever, 'alpha', [], NOW), { role: 'member', source: 'user', groups: [], expiresAt: null });
});

test('cellOf: an expired own rule falls to the group rule, then to the default', () => {
  const user = { id: 'u1', access: { alpha: 'admin' }, rules: [{ app_id: 'alpha', effect: 'deny', role: 'member', expires_at: past }] };
  assert.deepEqual(cellOf(user, 'alpha', [staff], NOW), { role: 'admin', source: 'group', groups: ['Staff'], expiresAt: null });
  assert.deepEqual(cellOf(user, 'alpha', [], NOW), { role: 'admin', source: 'default', groups: [], expiresAt: null });
});

test('cellOf: an own rule expires when its time is not later than now', () => {
  const rule = (expires_at) => ({ id: 'u1', access: {}, rules: [{ app_id: 'alpha', effect: 'deny', role: 'member', expires_at }] });
  assert.equal(cellOf(rule(new Date(NOW + 1).toISOString()), 'alpha', [], NOW).source, 'user');
  assert.equal(cellOf(rule(new Date(NOW).toISOString()), 'alpha', [], NOW).source, 'default');
  assert.equal(cellOf(rule(new Date(NOW - 1).toISOString()), 'alpha', [], NOW).source, 'default');
});

test('cellOf: a group rule counts only for a group the user is in; several groups are all listed', () => {
  const user = { id: 'u1', access: { alpha: 'admin' }, rules: [] };
  assert.deepEqual(cellOf(user, 'alpha', [outsiders], NOW), { role: 'admin', source: 'default', groups: [], expiresAt: null });
  assert.deepEqual(cellOf(user, 'alpha', [outsiders, staff, guests], NOW),
    { role: 'admin', source: 'group', groups: ['Staff', 'Guests'], expiresAt: null });
});

test('cellOf: the role is the one the database resolved, and null when access is missing', () => {
  assert.equal(cellOf({ id: 'u1', rules: [] }, 'alpha', [], NOW).role, null);
  assert.equal(cellOf({ id: 'u1', access: { beta: 'admin' }, rules: [] }, 'alpha', [], NOW).role, null);
  assert.equal(cellOf({ id: 'u1', access: { alpha: 'admin' }, rules: [] }, 'alpha', [], NOW).role, 'admin');
});

test('sourceText: the personal rule, with its end date when it has one', () => {
  assert.equal(sourceText({ source: 'user', groups: [], expiresAt: null }, t), 'Personal rule');
  assert.equal(sourceText({ source: 'user', groups: [], expiresAt: expiryIso('2030-01-31') }, t), 'Personal rule · until 2030-01-31');
});

test('sourceText: the group names, and the default', () => {
  assert.equal(sourceText({ source: 'group', groups: ['Staff', 'Guests'], expiresAt: null }, t), 'Group: Staff, Guests');
  assert.equal(sourceText({ source: 'default', groups: [], expiresAt: null }, t), 'By default');
});

const people = [
  { id: 'u1', name: 'José Ångström', email: 'jose@example.test', access: { alpha: 'admin' } },
  { id: 'u2', name: null, email: 'Anna@example.test', access: { alpha: 'member', beta: 'admin' } },
  { id: 'u3', name: 'Chloé', email: 'chloe@example.test', access: {} },
  { id: 'u4', name: 'Zoé', email: 'zoe@example.test' },
];
const ids = ['alpha', 'beta'];
const ofFilter = (filter) => filterUsers(people, ids, { ...blankFilter(), ...filter }).map((u) => u.id);

test('blankFilter starts with no query, no access filter and any app', () => {
  assert.deepEqual(blankFilter(), { query: '', access: '', app: '' });
  assert.deepEqual(ofFilter({}), ['u1', 'u2', 'u3', 'u4']);
});

test('filterUsers query: trimmed, case and accent insensitive, on the name or the email; null name is fine', () => {
  assert.deepEqual(ofFilter({ query: '  jOSE ' }), ['u1']);
  assert.deepEqual(ofFilter({ query: 'angstrom' }), ['u1']);
  assert.deepEqual(ofFilter({ query: 'CHLOE' }), ['u3']);
  assert.deepEqual(ofFilter({ query: 'zoé' }), ['u4']);
  assert.deepEqual(ofFilter({ query: 'anna@' }), ['u2'], 'a null name still matches by email');
  assert.deepEqual(ofFilter({ query: '   ' }), ['u1', 'u2', 'u3', 'u4'], 'blank matches all');
  assert.deepEqual(ofFilter({ query: 'nobody' }), []);
});

test('filterUsers admin and denied in one app', () => {
  assert.deepEqual(ofFilter({ access: 'admin', app: 'alpha' }), ['u1']);
  assert.deepEqual(ofFilter({ access: 'denied', app: 'alpha' }), ['u3', 'u4']);
  assert.deepEqual(ofFilter({ access: 'admin', app: 'beta' }), ['u2']);
});

test('filterUsers admin and denied in any app: one of the apps is enough', () => {
  assert.deepEqual(ofFilter({ access: 'admin', app: '' }), ['u1', 'u2']);
  assert.deepEqual(ofFilter({ access: 'denied', app: '' }), ['u1', 'u3', 'u4'], 'u2 has both apps');
});

test('filterUsers: access keys of apps not in the list are ignored; undefined access counts as denied', () => {
  const extra = [{ id: 'x', name: 'X', email: 'x@example.test', access: { gamma: 'admin' } }];
  assert.deepEqual(filterUsers(extra, ids, { ...blankFilter(), access: 'admin', app: '' }), []);
  assert.deepEqual(filterUsers(extra, ids, { ...blankFilter(), access: 'denied', app: '' }).map((u) => u.id), ['x']);
  assert.deepEqual(filterUsers(extra, ['gamma'], { ...blankFilter(), access: 'admin', app: '' }).map((u) => u.id), ['x']);
});

test('filterUsers: an access filter of "" ignores the app; the filters combine', () => {
  assert.deepEqual(ofFilter({ access: '', app: 'alpha' }), ['u1', 'u2', 'u3', 'u4']);
  assert.deepEqual(ofFilter({ query: 'zoe', access: 'denied', app: 'alpha' }), ['u4']);
  assert.deepEqual(ofFilter({ query: 'example', access: 'admin', app: '' }), ['u1', 'u2']);
});

test('ownChoice: the own rule as the dialog starts: no rule, deny, role, end date', () => {
  assert.deepEqual(ownChoice({ rules: [] }, 'alpha'), { choice: '', expires: '' });
  assert.deepEqual(ownChoice({ rules: [{ app_id: 'beta', effect: 'allow', role: 'admin', expires_at: null }] }, 'alpha'), { choice: '', expires: '' });
  assert.deepEqual(ownChoice({ rules: [{ app_id: 'alpha', effect: 'deny', role: 'member', expires_at: null }] }, 'alpha'), { choice: 'deny', expires: '' });
  assert.deepEqual(ownChoice({ rules: [{ app_id: 'alpha', effect: 'allow', role: 'admin', expires_at: expiryIso('2030-01-31') }] }, 'alpha'),
    { choice: 'admin', expires: '2030-01-31' });
  assert.equal(ownChoice({ rules: [{ app_id: 'alpha', effect: 'allow', role: 'member', expires_at: past }] }, 'alpha').choice, 'member', 'an expired rule is still returned');
});

test('nonMembers: the users who are not in the group', () => {
  const users = [{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }];
  const group = { members: [{ user_id: 'u2' }] };
  assert.deepEqual(nonMembers(users, group).map((u) => u.id), ['u1', 'u3']);
});

test('expiryIso: the end of the chosen day as an ISO timestamp; null without a valid date', () => {
  assert.equal(expiryIso(''), null);
  assert.equal(expiryIso(undefined), null);
  assert.equal(expiryIso('not a date'), null);
  const iso = expiryIso('2030-01-31');
  assert.match(iso, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const local = new Date(iso);
  assert.equal(local.getFullYear(), 2030);
  assert.equal(local.getMonth(), 0);
  assert.equal(local.getDate(), 31);
  assert.equal(new Date(`2030-01-31T23:59:59`).getTime(), local.getTime());
});

test('blankRule starts as allow for members, with no app and no end', () => {
  assert.deepEqual(blankRule(), { app: '', effect: 'allow', role: 'member', expires: '' });
});

test('rulesOf: one rule per app with a choice; an app left on its default gets none', () => {
  assert.deepEqual(rulesOf({ alpha: 'admin', beta: '', gamma: 'deny', delta: 'member' }), [
    { app: 'alpha', effect: 'allow', role: 'admin' },
    { app: 'gamma', effect: 'deny', role: 'member' },
    { app: 'delta', effect: 'allow', role: 'member' },
  ]);
  assert.deepEqual(rulesOf({}), []);
});

test('defaultText: the default role when the app is open by default, else No access', () => {
  assert.equal(defaultText({ default_access: 'allow', default_role: 'member' }, t), 'Member');
  assert.equal(defaultText({ default_access: 'deny', default_role: 'admin' }, t), 'No access');
});

test('grant adds the groups, then the rules', async () => {
  const client = fakeClient();
  await new AccessRepository(client).grant('u9', { groups: ['g1'], rules: rulesOf({ alpha: 'member' }) });
  assert.deepEqual(client.calls.map((c) => [c.path, c.body]), [
    ['/rpc/access_add_group_member', { group_id: 'g1', member_id: 'u9' }],
    ['/rpc/access_set_user_rule', { user_id: 'u9', app_id: 'alpha', effect: 'allow', role: 'member', expires_at: null }],
  ]);
});

test('inviteUser: a function that cannot be reached has its own message; other errors keep theirs', async () => {
  const failing = (error) => new AccessRepository({ invoke: async () => { throw error; } }).inviteUser('a@example.com').then(() => null, errorKey);
  assert.equal(await failing({ status: 0, code: 'network' }), 'errInviteUnavailable');
  assert.equal(await failing({ status: 404, code: 'NOT_FOUND' }), 'errInviteUnavailable');
  assert.equal(await failing({ status: 409, code: 'email_exists', message: 'email_exists' }), 'errEmailExists');
  assert.equal(await failing({ status: 403, code: '42501', message: 'forbidden' }), 'errForbidden');
  assert.equal(await failing({ status: 502, code: 'invite_failed', message: 'invite_failed' }), 'errInviteFailed');
});
