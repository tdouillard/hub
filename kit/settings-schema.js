/* The settings of an app, described as data: sections and fields (the page is kit/elements/settings.js). This module checks a
   config, gives every field its value (coerced and validated), and loads and saves the values: on the device (localStorage,
   the default) or in the user's account (user_metadata.apps, through the kit client). Pure functions, no DOM, so it imports
   cleanly in Node. Titles, labels, hints and options are labels: a string, or { en, fr, de } (see resolveLabel in i18n.js).
   Error results carry message keys of i18n.js (`settings.*`), translated by the page. */

export const FIELD_TYPES = ['toggle', 'select', 'segmented', 'number', 'text', 'color'];

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/i;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const RESERVED_SECTION_IDS = ['account', 'preferences'];

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/* Options as { value, label }: a string or a number stands for both (the label is its text). */
function normalizeOptions(key, type, list) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new TypeError(`Field "${key}" (${type}) needs at least one option`);
  }
  return list.map((option) => {
    if (typeof option === 'string') return { value: option, label: option };
    if (typeof option === 'number') return { value: option, label: String(option) };
    if (!isPlainObject(option) || option.value === undefined) {
      throw new TypeError(`Field "${key}": each option needs a value`);
    }
    return { value: option.value, label: option.label ?? option.value };
  });
}

/* The default of a field when the config gives none. */
function fallbackDefault(type, options, min) {
  switch (type) {
    case 'toggle': return false;
    case 'select':
    case 'segmented': return options[0].value;
    case 'number': return min ?? 0;
    case 'text': return '';
    default: return '#000000';
  }
}

function normalizeField(field, keys) {
  if (!isPlainObject(field)) throw new TypeError('Each field must be an object');
  const { key, type } = field;
  if (typeof key !== 'string' || key === '') throw new TypeError('A field needs a key');
  if (keys.has(key)) throw new TypeError(`Duplicate field key "${key}": keys are unique across all sections`);
  keys.add(key);
  if (!FIELD_TYPES.includes(type)) throw new TypeError(`Field "${key}" has an unknown type "${type}"`);

  const choice = type === 'select' || type === 'segmented';
  const options = choice ? normalizeOptions(key, type, field.options) : [];
  const min = field.min;
  const defaultValue = field.default !== undefined ? field.default : fallbackDefault(type, options, min);

  return Object.freeze({
    key,
    type,
    label: field.label ?? key,
    hint: field.hint ?? '',
    default: defaultValue,
    options: Object.freeze(options),
    min,
    max: field.max,
    step: field.step,
    maxLength: field.maxLength,
    required: Boolean(field.required),
    validate: typeof field.validate === 'function' ? field.validate : null,
  });
}

function normalizeSection(section, sectionIds, keys) {
  if (!isPlainObject(section)) throw new TypeError('Each section must be an object');
  const { id } = section;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new TypeError(`Invalid section id "${id}": use letters, digits, "-" or "_", starting with a letter or digit`);
  }
  if (RESERVED_SECTION_IDS.includes(id)) throw new TypeError(`The section id "${id}" is reserved: the page uses it`);
  if (sectionIds.has(id)) throw new TypeError(`Duplicate section id "${id}"`);
  sectionIds.add(id);

  const fields = section.fields ?? [];
  if (!Array.isArray(fields)) throw new TypeError(`Section "${id}": fields must be an array`);
  const render = typeof section.render === 'function' ? section.render : null;
  if (fields.length === 0 && !render) throw new TypeError(`Section "${id}" has neither fields nor render`);

  return Object.freeze({
    id,
    title: section.title ?? '',
    icon: section.icon ?? '',
    hint: section.hint ?? '',
    danger: Boolean(section.danger),
    fields: Object.freeze(fields.map((field) => normalizeField(field, keys))),
    render,
  });
}

function checkStore(store) {
  if (store === 'device' || store === 'account') return;
  if (isPlainObject(store) && typeof store.load === 'function' && typeof store.save === 'function') return;
  throw new TypeError('store must be "device", "account", or an object with load() and save() functions');
}

/* Checks and completes an app's settings config. Returns a frozen object { appId, title, subtitle, account, preferences,
   store, sections }. `title` and `subtitle` stay null when the config gives none (the page then uses its own text). */
export function normalizeSchema(config) {
  if (!isPlainObject(config)) throw new TypeError('The settings config must be an object');
  const { appId } = config;
  if (typeof appId !== 'string' || !ID_PATTERN.test(appId)) {
    throw new TypeError(`Invalid appId "${appId}": use letters, digits, "-" or "_", starting with a letter or digit`);
  }
  const store = config.store ?? 'device';
  checkStore(store);
  if (!Array.isArray(config.sections ?? [])) throw new TypeError('sections must be an array');

  const sectionIds = new Set();
  const keys = new Set();
  const sections = (config.sections ?? []).map((section) => normalizeSection(section, sectionIds, keys));

  return Object.freeze({
    appId,
    title: config.title ?? null,
    subtitle: config.subtitle ?? null,
    account: config.account === 'none' ? 'none' : 'link',
    // true: the shared preferences come first (after the account); 'after': after the app's sections, before any danger
    // section; false: not shown.
    preferences: config.preferences === 'after' ? 'after' : Boolean(config.preferences ?? true),
    store,
    sections: Object.freeze(sections),
  });
}

/* Every field of every section of a schema, in order. */
function allFields(schema) {
  return schema.sections.flatMap((section) => section.fields);
}

/* { [key]: default } for every field. */
export function defaultsOf(schema) {
  return Object.fromEntries(allFields(schema).map((field) => [field.key, field.default]));
}

/* The value of `raw` for a field, or undefined when it cannot be one. Strings of numbers and booleans are read too. */
export function coerceValue(field, raw) {
  switch (field.type) {
    case 'toggle':
      if (typeof raw === 'boolean') return raw;
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      return undefined;
    case 'number': {
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
      if (typeof raw === 'string' && raw.trim() !== '') {
        const number = Number(raw);
        return Number.isFinite(number) ? number : undefined;
      }
      return undefined;
    }
    case 'text':
      return typeof raw === 'string' ? raw : undefined;
    case 'color':
      return typeof raw === 'string' && COLOR_PATTERN.test(raw) ? raw.toLowerCase() : undefined;
    case 'select':
    case 'segmented': {
      const exact = field.options.find((option) => option.value === raw);
      if (exact) return exact.value;
      // A form control gives strings: "3" stands for the option 3.
      const loose = typeof raw === 'string' ? field.options.find((option) => String(option.value) === raw) : undefined;
      return loose ? loose.value : undefined;
    }
    default:
      return undefined;
  }
}

const isEmpty = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/* null when `value` is valid for the field, else an error: { key, vars } (a message key of i18n.js), or { label } when the
   field's own validate() returned a message. Checks in order: required, type, min and max, maxLength, then validate(). */
export function validateField(field, value, values = {}) {
  if (field.required && isEmpty(value)) return { key: 'settings.required', vars: {} };

  const coerced = coerceValue(field, value);
  if (coerced === undefined) {
    if (field.type === 'number') return { key: 'settings.notNumber', vars: {} };
    if (field.type === 'color') return { key: 'settings.notColor', vars: {} };
    return { key: 'settings.invalid', vars: {} };
  }

  if (typeof coerced === 'number') {
    if (field.min !== undefined && coerced < field.min) return { key: 'settings.tooSmall', vars: { min: field.min } };
    if (field.max !== undefined && coerced > field.max) return { key: 'settings.tooBig', vars: { max: field.max } };
  }

  if (typeof coerced === 'string' && field.maxLength !== undefined && coerced.length > field.maxLength) {
    return { key: 'settings.tooLong', vars: { max: field.maxLength } };
  }

  if (field.validate) {
    const message = field.validate(coerced, values);
    const hasMessage = typeof message === 'string' ? message !== '' : isPlainObject(message);
    if (hasMessage) return { label: message };
  }
  return null;
}

/* The values to show: for every field the stored value when it is coercible and valid, else the default. Unknown keys are
   dropped, and `stored` may be null or garbage. */
export function mergeDefaults(schema, stored) {
  const source = isPlainObject(stored) ? stored : {};
  const fields = allFields(schema);

  const candidate = {};
  for (const field of fields) {
    const value = Object.prototype.hasOwnProperty.call(source, field.key) ? coerceValue(field, source[field.key]) : undefined;
    candidate[field.key] = value !== undefined ? value : field.default;
  }

  const values = {};
  for (const field of fields) {
    values[field.key] = validateField(field, candidate[field.key], candidate) === null ? candidate[field.key] : field.default;
  }
  return values;
}

/* Device store: the values as JSON under `<appId>.settings` in `storage` (localStorage). load() never throws: {} when the
   storage is blocked or the JSON is bad. save() throws when the storage refuses, so the page can say it did not save. */
export function createDeviceStore(appId, storage = safeLocalStorage()) {
  const key = `${appId}.settings`;
  return {
    load() {
      try {
        const parsed = JSON.parse(storage?.getItem(key));
        return isPlainObject(parsed) ? parsed : {};
      } catch {
        return {};
      }
    },
    save(values) {
      if (!storage) throw new Error('Storage is not available');
      storage.setItem(key, JSON.stringify(values));
    },
  };
}

/* localStorage, or null when the browser blocks it (reading the global can throw). */
function safeLocalStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/* Account store: the values in the user's metadata, under apps.<appId>. `client` is the kit SupabaseClient. */
export function createAccountStore(appId, client) {
  if (!client) throw new TypeError('The account store needs the kit client');
  return {
    load() {
      return client.user?.user_metadata?.apps?.[appId] ?? {};
    },
    async save(values) {
      const current = client.user?.user_metadata?.apps;
      const apps = isPlainObject(current) ? current : {};
      await client.updateUser({ data: { apps: { ...apps, [appId]: values } } });
    },
  };
}

/* The store a schema asks for: 'device' (default), 'account' (needs `client`), or the object given. */
export function storeFor(schema, { client, storage } = {}) {
  if (schema.store === 'device') return createDeviceStore(schema.appId, storage);
  if (schema.store === 'account') {
    if (!client) throw new TypeError(`Settings of "${schema.appId}" are stored in the account: pass the kit client`);
    return createAccountStore(schema.appId, client);
  }
  return schema.store;
}

/* Start-up of an app: checks the config, loads the stored values, and returns the values to use (defaults filled in). */
export async function loadAppSettings(config, { client, storage } = {}) {
  const schema = normalizeSchema(config);
  const store = storeFor(schema, { client, storage });
  const stored = await store.load();
  return mergeDefaults(schema, stored);
}
