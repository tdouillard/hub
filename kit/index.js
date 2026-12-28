/* The Hub kit: the client code every app shares to sign in through the Hub (see kit/README.md).
   Plain ES modules, no build step. Import from the package ("tdouillard/hub/kit") or from a vendored copy of this folder. */
export { base64url, createVerifier, createState, challengeFor } from './pkce.js';
export {
  OAUTH_KEY, CALLBACK_PATH, DEFAULT_HUB_URL, redirectUriFor, safeReturnTo, buildAuthorizeUrl, beginSignIn, hubSignOutUrl,
} from './oauth.js';
export { handleCallback } from './callback.js';
export { decodeJwtPayload, appAccessOf, hasApp, roleOf } from './access.js';
export { SupabaseClient, ApiError, profileHeaders, DEFAULT_STORAGE_KEY } from './client.js';
export { createAuth } from './auth.js';
export {
  LANGS, THEMES, COOKIE_NAME, LANG_KEY, THEME_KEY, validLang, validTheme, languageFromUser, readPrefsCookie,
  prefsCookieString, getLang, getTheme, setLang, setTheme, applyTheme, applyLang, onPrefsChange,
  setPrefsEnvironment, resetPrefsEnvironment,
} from './prefs.js';
export { KIT_STRINGS, kitText, resolveLabel } from './i18n.js';
export {
  FIELD_TYPES, normalizeSchema, defaultsOf, coerceValue, validateField, mergeDefaults, createDeviceStore, createAccountStore,
  storeFor, loadAppSettings,
} from './settings-schema.js';
export { parseChangelog, compareVersions, changelogSections, translatedSections } from './changelog.js';
export {
  HubChangelog, textsFor as changelogTexts, hasUnseen as changelogHasUnseen, markSeen as changelogMarkSeen,
  translationUrl as changelogTranslationUrl,
} from './elements/changelog.js';
export { defineHubElements } from './elements/index.js';
