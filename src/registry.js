/* The app registry (apps.json): the one list of apps and projects. Pure helpers, no DOM, no globals.
   The list is data: nothing here names an app. */

const FALLBACK_LANG = 'en';

/* A per-language field ({ en, fr, de }) in `lang`, else in English, else `fallback` (the item id).
   A plain string (a project name) is returned as it is. */
export function localized(value, lang, fallback = '') {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return value[lang] || value[FALLBACK_LANG] || fallback;
  return fallback;
}

export const appById = (apps = [], id) => apps.find((app) => app.id === id) ?? null;

/* The app whose OAuth client has this id, or null. Placeholders (a value starting with REPLACE_) never match. */
export function appByClientId(apps = [], clientId) {
  if (!clientId || typeof clientId !== 'string') return null;
  return apps.find((app) => {
    const configured = app.oauthClientId;
    return typeof configured === 'string' && !configured.startsWith('REPLACE_') && configured === clientId;
  }) ?? null;
}

/* The registry file, loaded by each page. Null when it cannot be fetched or is malformed. */
export async function fetchRegistry(url = new URL('../apps.json', import.meta.url)) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data?.apps) && Array.isArray(data?.projects) ? data : null;
  } catch {
    return null;
  }
}
