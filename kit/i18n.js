/* Text of the kit: the settings page (kit/elements/settings.js) and the profile menu. Generic only, no app names.
   Every key must exist in en, fr and de (tests/unit/kit-i18n.test.js). Placeholders look like {max}.
   kitText() reads the overrides first (the `labels` an app passes to an element), then the language, then English. */
import { getLang } from './prefs.js';

export const KIT_STRINGS = {
  en: {
    'settings.title': 'Settings',
    'settings.subtitle': 'Your preferences for this app.',
    'settings.sections': 'Settings sections',
    'settings.account': 'Account',
    'settings.accountHint': 'Your name, photo, email and password are managed on the Hub.',
    'settings.manageOnHub': 'Manage account on Hub',
    'settings.notSignedIn': 'Not signed in',
    'settings.signIn': 'Sign in',
    'settings.signOut': 'Sign out',
    'settings.preferences': 'Preferences',
    'settings.preferencesHint': 'Shared by all your apps.',
    'settings.language': 'Language',
    'settings.theme': 'Theme',
    'settings.light': 'Light',
    'settings.dark': 'Dark',
    'settings.saved': 'Saved',
    'settings.saveFailed': 'Could not save. Try again.',
    'settings.invalid': 'Invalid value.',
    'settings.required': 'Required.',
    'settings.tooLong': 'At most {max} characters.',
    'settings.tooSmall': 'At least {min}.',
    'settings.tooBig': 'At most {max}.',
    'settings.notNumber': 'Enter a number.',
    'settings.notColor': 'Enter a color like #3366ff.',
    'menu.theme': 'Theme',
    'menu.settings': 'Settings',
  },
  fr: {
    'settings.title': 'Paramètres',
    'settings.subtitle': 'Vos préférences pour cette application.',
    'settings.sections': 'Sections des paramètres',
    'settings.account': 'Compte',
    'settings.accountHint': 'Votre nom, votre photo, votre e-mail et votre mot de passe se gèrent sur le Hub.',
    'settings.manageOnHub': 'Gérer le compte sur le Hub',
    'settings.notSignedIn': 'Non connecté',
    'settings.signIn': 'Se connecter',
    'settings.signOut': 'Se déconnecter',
    'settings.preferences': 'Préférences',
    'settings.preferencesHint': 'Partagées par toutes vos applications.',
    'settings.language': 'Langue',
    'settings.theme': 'Thème',
    'settings.light': 'Clair',
    'settings.dark': 'Sombre',
    'settings.saved': 'Enregistré',
    'settings.saveFailed': 'L\'enregistrement a échoué. Réessayez.',
    'settings.invalid': 'Valeur non valide.',
    'settings.required': 'Obligatoire.',
    'settings.tooLong': 'Au maximum {max} caractères.',
    'settings.tooSmall': 'Au moins {min}.',
    'settings.tooBig': 'Au maximum {max}.',
    'settings.notNumber': 'Saisissez un nombre.',
    'settings.notColor': 'Saisissez une couleur comme #3366ff.',
    'menu.theme': 'Thème',
    'menu.settings': 'Paramètres',
  },
  de: {
    'settings.title': 'Einstellungen',
    'settings.subtitle': 'Ihre Einstellungen für diese App.',
    'settings.sections': 'Einstellungsbereiche',
    'settings.account': 'Konto',
    'settings.accountHint': 'Name, Foto, E-Mail und Passwort verwalten Sie im Hub.',
    'settings.manageOnHub': 'Konto im Hub verwalten',
    'settings.notSignedIn': 'Nicht angemeldet',
    'settings.signIn': 'Anmelden',
    'settings.signOut': 'Abmelden',
    'settings.preferences': 'Voreinstellungen',
    'settings.preferencesHint': 'Für alle Ihre Apps gemeinsam.',
    'settings.language': 'Sprache',
    'settings.theme': 'Design',
    'settings.light': 'Hell',
    'settings.dark': 'Dunkel',
    'settings.saved': 'Gespeichert',
    'settings.saveFailed': 'Speichern fehlgeschlagen. Versuchen Sie es erneut.',
    'settings.invalid': 'Ungültiger Wert.',
    'settings.required': 'Pflichtfeld.',
    'settings.tooLong': 'Höchstens {max} Zeichen.',
    'settings.tooSmall': 'Mindestens {min}.',
    'settings.tooBig': 'Höchstens {max}.',
    'settings.notNumber': 'Bitte eine Zahl eingeben.',
    'settings.notColor': 'Bitte eine Farbe wie #3366ff eingeben.',
    'menu.theme': 'Design',
    'menu.settings': 'Einstellungen',
  },
};

/* A label is a plain string, or an object with one string per language ({ en, fr, de }). Returns the text for `lang`. */
export function resolveLabel(label, lang) {
  if (label === null || label === undefined) return '';
  if (typeof label === 'string') return label;
  if (typeof label === 'object') {
    const text = label[lang] ?? label.en ?? Object.values(label).find((value) => typeof value === 'string');
    return typeof text === 'string' ? text : '';
  }
  return String(label);
}

/* The text of `key` in `lang` (the current language by default). An override wins, then the language, then English, then the
   key itself. `{name}` placeholders are replaced from `vars`; unknown placeholders stay as they are. */
export function kitText(key, lang = getLang(), vars = {}, overrides = {}) {
  const override = overrides?.[key];
  const base = override !== undefined && override !== null
    ? resolveLabel(override, lang)
    : KIT_STRINGS[lang]?.[key] ?? KIT_STRINGS.en[key] ?? key;
  return base.replace(/\{(\w+)\}/g, (match, name) => (Object.prototype.hasOwnProperty.call(vars ?? {}, name) ? String(vars[name]) : match));
}
