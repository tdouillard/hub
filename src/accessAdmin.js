/* Access administration (platform administrators only): the platform RPCs (admin.sql), the messages for their errors,
   and the shaping of what the page shows. Pure functions, plus AccessRepository, which only calls the hub's auth client.
   The database refuses every caller without app_access.platform = 'admin': the page only decides what to show. */
import { localized } from './registry.js';

export const blankRule = () => ({ app: '', effect: 'allow', role: 'member', expires: '' });
export const blankDomain = () => ({ host: '', app: '', kind: 'app' });

/* The RPC calls of the page. Each one is a POST to /rest/v1/rpc/<name> in the public schema, with the bearer token of
   the signed-in user (HubAuth.rest adds apikey, Content-Profile and the one retry after a refresh). */
export class AccessRepository {
  constructor(client) {
    this.client = client;
  }

  #rpc(name, body = {}) {
    return this.client.rest(`/rpc/${name}`, { method: 'POST', schema: 'public', body });
  }

  /* The four lists, one call after the other: a token refresh then happens once, not in four calls at the same time
     (a refresh token can only be used once). */
  async overview() {
    const apps = await this.#rpc('access_list_apps');
    const groups = await this.#rpc('access_list_groups');
    const users = await this.#rpc('access_list_users');
    const domains = await this.#rpc('access_list_domains');
    return { apps, groups, users, domains };
  }

  setAppDefault(appId, access, role) { return this.#rpc('access_set_app_default', { app_id: appId, access, role }); }

  createGroup(groupName) { return this.#rpc('access_create_group', { group_name: groupName }); }
  renameGroup(groupId, groupName) { return this.#rpc('access_rename_group', { group_id: groupId, group_name: groupName }); }
  deleteGroup(groupId) { return this.#rpc('access_delete_group', { group_id: groupId }); }
  addGroupMember(groupId, memberId) { return this.#rpc('access_add_group_member', { group_id: groupId, member_id: memberId }); }
  removeGroupMember(groupId, memberId) { return this.#rpc('access_remove_group_member', { group_id: groupId, member_id: memberId }); }
  setGroupRule(groupId, appId, effect, role) { return this.#rpc('access_set_group_rule', { group_id: groupId, app_id: appId, effect, role }); }
  removeGroupRule(groupId, appId) { return this.#rpc('access_remove_group_rule', { group_id: groupId, app_id: appId }); }

  /* expiresAt: an ISO timestamp, or null for a rule without end. */
  setUserRule(userId, appId, effect, role, expiresAt) {
    return this.#rpc('access_set_user_rule', { user_id: userId, app_id: appId, effect, role, expires_at: expiresAt || null });
  }
  removeUserRule(userId, appId) { return this.#rpc('access_remove_user_rule', { user_id: userId, app_id: appId }); }

  /* Returns { hostname, txt_name, txt_value }: the TXT record the owner must create. */
  addDomain(host, app, kind) { return this.#rpc('access_add_domain', { host, app: app || null, domain_kind: kind }); }
  markDomainVerified(host) { return this.#rpc('access_mark_domain_verified', { host }); }
}

/* The error words the database raises (admin.sql: `raise exception 'word: detail'`) and their messages. */
const ERROR_KEYS = {
  forbidden: 'errForbidden',
  invalid_role: 'errInvalidRole',
  invalid_effect: 'errInvalidEffect',
  unknown_app: 'errUnknownApp',
  invalid_name: 'errInvalidName',
  unknown_group: 'errUnknownGroup',
  invalid_hostname: 'errInvalidHostname',
  unknown_domain: 'errUnknownDomain',
};

/* The copy key for a failed call, or null when the error is not one the page names.
   42501 is "insufficient privilege" (the platform admin check); a status of 0 is no connection. */
export function errorKey(error) {
  if (!error) return null;
  if (error.status === 0 || error.code === 'network') return 'accessNetwork';
  if (error.code === '42501') return 'errForbidden';
  const word = String(error.message ?? '').split(/[:\s]/)[0];
  return ERROR_KEYS[word] ?? null;
}

/* The text shown for a failed call: the named message, else "Action failed: <server message>". */
export function errorText(error, t) {
  const key = errorKey(error);
  return key ? t(key) : t('actionFailed', { message: error?.message || '' });
}

/* An app's name: the registry name in the page's language when apps.json lists the app, else the name the RPC gives. */
export function appName(id, rpcApps = [], registryApps = [], lang = 'en') {
  const listed = registryApps.find((app) => app.id === id);
  if (listed) return localized(listed.name, lang, id);
  return rpcApps.find((app) => app.id === id)?.name || id;
}

export const roleLabel = (role, t) => (role === 'admin' ? t('roleAdmin') : t('member'));
export const effectLabel = (effect, t) => (effect === 'allow' ? t('allow') : t('deny'));
export const personLabel = (person) => person.name || person.email;

/* The calendar day of an ISO timestamp, in the reader's time zone (yyyy-mm-dd). The day the admin picked is the day shown:
   23:59:59 local time is already the next day in UTC, so the UTC date would be wrong for a time zone west of UTC. */
export function localDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* A rule as one line: "Alpha: Allow (Administrator) · until 2030-01-31". nameOf(appId) gives the app's name. */
export function ruleText(rule, nameOf, t) {
  const role = rule.effect === 'allow' ? ` (${roleLabel(rule.role, t)})` : '';
  const until = rule.expires_at ? ` · ${t('until', { date: localDate(rule.expires_at) })}` : '';
  return `${nameOf(rule.app_id)}: ${effectLabel(rule.effect, t)}${role}${until}`;
}

/* A user's current access (the role per app, as the next token will say): "Alpha: Member · Beta: Administrator". */
export function accessText(access, appIds, nameOf, t) {
  const parts = appIds.filter((id) => access?.[id]).map((id) => `${nameOf(id)}: ${roleLabel(access[id], t)}`);
  return parts.length ? parts.join(' · ') : t('noAccess');
}

/* The users who are not yet in the group (the "add member" list). */
export const nonMembers = (users, group) => users.filter((u) => !group.members.some((m) => m.user_id === u.id));

/* The end of the chosen day (yyyy-mm-dd) as an ISO timestamp, 23:59:59 local time; null when no date is given. */
export function expiryIso(date) {
  if (!date) return null;
  const end = new Date(`${date}T23:59:59`);
  return Number.isNaN(end.getTime()) ? null : end.toISOString();
}
