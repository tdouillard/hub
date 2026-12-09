import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_TYPES, normalizeSchema, defaultsOf, coerceValue, validateField, mergeDefaults, createDeviceStore, createAccountStore,
  storeFor, loadAppSettings,
} from '../../kit/settings-schema.js';

const memory = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
};

const blocked = () => ({
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
  removeItem() { throw new Error('blocked'); },
});

/* A field as the app writes it (not normalized). */
const field = (over) => ({ key: 'f', type: 'text', ...over });

/* The normalized field of a one-field schema. */
const normalized = (over) => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field(over)] }] }).sections[0].fields[0];

const throwsWith = (fn, pattern) => assert.throws(fn, (e) => e instanceof TypeError && pattern.test(e.message), `expected TypeError ${pattern}`);

/* ---------- normalizeSchema: the shape ---------- */

test('FIELD_TYPES lists the six types', () => {
  assert.deepEqual(FIELD_TYPES, ['toggle', 'select', 'segmented', 'number', 'text', 'color']);
});

test('normalizeSchema fills in the defaults of the config', () => {
  const schema = normalizeSchema({ appId: 'app', sections: [] });
  assert.deepEqual(schema, { appId: 'app', title: null, subtitle: null, account: 'link', preferences: true, store: 'device', sections: [] });
});

test('normalizeSchema keeps the title, subtitle, account, preferences and store given', () => {
  const store = { load: () => ({}), save: () => {} };
  const schema = normalizeSchema({ appId: 'app', title: 'T', subtitle: 'S', account: 'none', preferences: false, store, sections: [] });
  assert.equal(schema.title, 'T');
  assert.equal(schema.subtitle, 'S');
  assert.equal(schema.account, 'none');
  assert.equal(schema.preferences, false);
  assert.equal(schema.store, store);
});

test('normalizeSchema reads account and preferences as they are documented', () => {
  assert.equal(normalizeSchema({ appId: 'app', account: 'link' }).account, 'link');
  assert.equal(normalizeSchema({ appId: 'app', account: 'other' }).account, 'link');
  assert.equal(normalizeSchema({ appId: 'app', preferences: undefined }).preferences, true);
  assert.equal(normalizeSchema({ appId: 'app', preferences: 0 }).preferences, false);
  assert.equal(normalizeSchema({ appId: 'app', preferences: 'after' }).preferences, 'after');
});

test('normalizeSchema accepts the store names "device" and "account"', () => {
  assert.equal(normalizeSchema({ appId: 'app', store: 'device' }).store, 'device');
  assert.equal(normalizeSchema({ appId: 'app', store: 'account' }).store, 'account');
});

test('normalizeSchema returns a frozen object with frozen sections and fields', () => {
  const schema = normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({})] }] });
  assert.ok(Object.isFrozen(schema));
  assert.ok(Object.isFrozen(schema.sections));
  assert.ok(Object.isFrozen(schema.sections[0]));
  assert.ok(Object.isFrozen(schema.sections[0].fields));
  assert.ok(Object.isFrozen(schema.sections[0].fields[0]));
});

test('normalizeSchema does not change the config it is given', () => {
  const config = { appId: 'app', sections: [{ id: 's', fields: [{ key: 'a', type: 'select', options: ['x', 'y'] }] }] };
  const copy = JSON.parse(JSON.stringify(config));
  normalizeSchema(config);
  assert.deepEqual(config, copy);
});

test('normalizeSchema gives a section its defaults', () => {
  const [section] = normalizeSchema({ appId: 'app', sections: [{ id: 'mine', fields: [field({})] }] }).sections;
  assert.equal(section.id, 'mine');
  assert.equal(section.title, '');
  assert.equal(section.icon, '');
  assert.equal(section.hint, '');
  assert.equal(section.danger, false);
  assert.equal(section.render, null);
});

test('normalizeSchema keeps the section title, icon, hint, danger and render', () => {
  const render = () => {};
  const [section] = normalizeSchema({
    appId: 'app',
    sections: [{ id: 'mine', title: { en: 'Mine' }, icon: '⚠️', hint: 'H', danger: 1, render }],
  }).sections;
  assert.deepEqual(section.title, { en: 'Mine' });
  assert.equal(section.icon, '⚠️');
  assert.equal(section.hint, 'H');
  assert.equal(section.danger, true);
  assert.equal(section.render, render);
});

test('a section with render and no fields is valid, and so is one with fields and no render', () => {
  assert.doesNotThrow(() => normalizeSchema({ appId: 'app', sections: [{ id: 'a', render: () => {} }] }));
  assert.doesNotThrow(() => normalizeSchema({ appId: 'app', sections: [{ id: 'a', fields: [field({})] }] }));
});

test('a field gets its defaults: label is its key, hint empty, not required, no validate', () => {
  const f = normalized({ key: 'volume', type: 'text' });
  assert.equal(f.key, 'volume');
  assert.equal(f.type, 'text');
  assert.equal(f.label, 'volume');
  assert.equal(f.hint, '');
  assert.equal(f.required, false);
  assert.equal(f.validate, null);
  assert.deepEqual(f.options, []);
});

test('a field keeps its label, hint, required, min, max, step, maxLength and validate', () => {
  const validate = () => null;
  const f = normalized({ type: 'number', label: { fr: 'Taille' }, hint: 'In px', required: true, min: 1, max: 9, step: 2, maxLength: 3, validate });
  assert.deepEqual(f.label, { fr: 'Taille' });
  assert.equal(f.hint, 'In px');
  assert.equal(f.required, true);
  assert.equal(f.min, 1);
  assert.equal(f.max, 9);
  assert.equal(f.step, 2);
  assert.equal(f.maxLength, 3);
  assert.equal(f.validate, validate);
});

test('a field that is not a function as validate has no validate', () => {
  assert.equal(normalized({ validate: 'nope' }).validate, null);
});

test('the default of each type when the config gives none', () => {
  assert.equal(normalized({ type: 'toggle' }).default, false);
  assert.equal(normalized({ type: 'text' }).default, '');
  assert.equal(normalized({ type: 'color' }).default, '#000000');
  assert.equal(normalized({ type: 'number' }).default, 0);
  assert.equal(normalized({ type: 'number', min: 5 }).default, 5);
  assert.equal(normalized({ type: 'number', min: -2, max: 3 }).default, -2);
  assert.equal(normalized({ type: 'number', min: 0 }).default, 0);
});

test('a default given is kept as it is', () => {
  assert.equal(normalized({ type: 'text', default: 'hello' }).default, 'hello');
  assert.equal(normalized({ type: 'toggle', default: true }).default, true);
  assert.equal(normalized({ type: 'number', min: 5, default: 7 }).default, 7);
  assert.equal(normalized({ type: 'text', default: null }).default, null);
});

test('select and segmented take the first option as default, when none is given', () => {
  const select = normalized({ type: 'select', options: ['b', 'a'] });
  assert.equal(select.default, 'b');
  assert.equal(normalized({ type: 'segmented', options: [{ value: 3, label: 'Three' }, 4] }).default, 3);
  assert.equal(normalized({ type: 'select', options: ['b'], default: 'a' }).default, 'a');
});

test('options given as strings become { value, label } with the same text', () => {
  const f = normalized({ type: 'select', options: ['small', 'large'] });
  assert.deepEqual(f.options, [{ value: 'small', label: 'small' }, { value: 'large', label: 'large' }]);
});

test('options given as objects keep their label, and their label defaults to the value', () => {
  const f = normalized({ type: 'segmented', options: [{ value: 'a', label: { fr: 'Un' } }, { value: 'b' }] });
  assert.deepEqual(f.options, [{ value: 'a', label: { fr: 'Un' } }, { value: 'b', label: 'b' }]);
});

test('numeric option values are kept as numbers', () => {
  const f = normalized({ type: 'select', options: [{ value: 1, label: 'One' }, 2] });
  assert.deepEqual(f.options, [{ value: 1, label: 'One' }, { value: 2, label: '2' }]);
});

test('a section with several fields and sections keeps the order', () => {
  const schema = normalizeSchema({
    appId: 'app',
    sections: [
      { id: 'one', fields: [field({ key: 'a' }), field({ key: 'b' })] },
      { id: 'two', fields: [field({ key: 'c' })] },
    ],
  });
  assert.deepEqual(schema.sections.map((s) => s.id), ['one', 'two']);
  assert.deepEqual(schema.sections.flatMap((s) => s.fields.map((f) => f.key)), ['a', 'b', 'c']);
});

/* ---------- normalizeSchema: every throw ---------- */

test('normalizeSchema throws when the config is not an object', () => {
  throwsWith(() => normalizeSchema(), /must be an object/);
  throwsWith(() => normalizeSchema(null), /must be an object/);
  throwsWith(() => normalizeSchema(['app']), /must be an object/);
  throwsWith(() => normalizeSchema('app'), /must be an object/);
});

test('normalizeSchema throws when appId is missing or not an id', () => {
  for (const appId of [undefined, '', ' app', 'my app', '-app', '_app', 'app.x', 'café', 42]) {
    throwsWith(() => normalizeSchema({ appId, sections: [] }), /Invalid appId/);
  }
});

test('normalizeSchema accepts appIds made of letters, digits, dashes and underscores', () => {
  for (const appId of ['app', 'My-App_2', '2fast', 'a']) {
    assert.equal(normalizeSchema({ appId }).appId, appId);
  }
});

test('normalizeSchema throws when a section id is missing or not an id', () => {
  for (const id of [undefined, '', 'has space', '-x', 7]) {
    throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id, fields: [field({})] }] }), /Invalid section id/);
  }
});

test('normalizeSchema throws for the reserved section ids', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 'account', fields: [field({})] }] }), /reserved/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 'preferences', fields: [field({})] }] }), /reserved/);
});

test('normalizeSchema throws for a duplicated section id', () => {
  throwsWith(() => normalizeSchema({
    appId: 'app',
    sections: [{ id: 's', fields: [field({ key: 'a' })] }, { id: 's', fields: [field({ key: 'b' })] }],
  }), /Duplicate section id "s"/);
});

test('normalizeSchema throws for a field without a key, and for an empty one', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [{ type: 'text' }] }] }), /needs a key/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ key: '' })] }] }), /needs a key/);
});

test('normalizeSchema throws for a field key used twice, even in another section', () => {
  throwsWith(() => normalizeSchema({
    appId: 'app',
    sections: [{ id: 'one', fields: [field({ key: 'same' })] }, { id: 'two', fields: [field({ key: 'same' })] }],
  }), /Duplicate field key "same"/);
  throwsWith(() => normalizeSchema({
    appId: 'app',
    sections: [{ id: 's', fields: [field({ key: 'x' }), field({ key: 'x', type: 'toggle' })] }],
  }), /Duplicate field key "x"/);
});

test('normalizeSchema throws for an unknown field type', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type: 'date' })] }] }), /unknown type "date"/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type: undefined })] }] }), /unknown type/);
});

test('normalizeSchema throws for a select or a segmented field with no options', () => {
  for (const type of ['select', 'segmented']) {
    throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type })] }] }), /needs at least one option/);
    throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type, options: [] })] }] }), /needs at least one option/);
    throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type, options: 'a' })] }] }), /needs at least one option/);
  }
});

test('normalizeSchema throws for an option object without a value', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type: 'select', options: [{ label: 'x' }] })] }] }), /needs a value/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [field({ type: 'select', options: [null] })] }] }), /needs a value/);
});

test('normalizeSchema throws for a section with neither fields nor render', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 'empty' }] }), /neither fields nor render/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 'empty', fields: [] }] }), /neither fields nor render/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 'empty', fields: [], render: 'no' }] }), /neither fields nor render/);
});

test('normalizeSchema throws for a section or a field that is not an object, and for fields that are not a list', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [null] }), /Each section must be an object/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: [null] }] }), /Each field must be an object/);
  throwsWith(() => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields: { key: 'a' } }] }), /fields must be an array/);
});

test('normalizeSchema throws when sections is not an array', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', sections: {} }), /sections must be an array/);
});

test('normalizeSchema throws for a store that is neither "device", "account" nor a store object', () => {
  throwsWith(() => normalizeSchema({ appId: 'app', store: 'cloud' }), /store must be/);
  throwsWith(() => normalizeSchema({ appId: 'app', store: true }), /store must be/);
  throwsWith(() => normalizeSchema({ appId: 'app', store: { load: () => ({}) } }), /store must be/);
  throwsWith(() => normalizeSchema({ appId: 'app', store: { save: () => {} } }), /store must be/);
  throwsWith(() => normalizeSchema({ appId: 'app', store: { load: 1, save: () => {} } }), /store must be/);
});

test('normalizeSchema accepts a store object with load() and save()', () => {
  const store = { load: () => ({}), save: () => {} };
  assert.equal(normalizeSchema({ appId: 'app', store }).store, store);
});

/* ---------- defaultsOf ---------- */

test('defaultsOf gives every field of every section its default', () => {
  const schema = normalizeSchema({
    appId: 'app',
    sections: [
      { id: 'one', fields: [field({ key: 'on', type: 'toggle' }), field({ key: 'size', type: 'number', min: 2 })] },
      { id: 'two', render: () => {} },
      { id: 'three', fields: [field({ key: 'mode', type: 'select', options: ['x', 'y'] }), field({ key: 'name' })] },
    ],
  });
  assert.deepEqual(defaultsOf(schema), { on: false, size: 2, mode: 'x', name: '' });
});

test('defaultsOf of a schema without fields is empty', () => {
  assert.deepEqual(defaultsOf(normalizeSchema({ appId: 'app' })), {});
});

/* ---------- coerceValue ---------- */

test('toggle takes a boolean, and the strings "true" and "false"; anything else is undefined', () => {
  const f = normalized({ type: 'toggle' });
  assert.equal(coerceValue(f, true), true);
  assert.equal(coerceValue(f, false), false);
  assert.equal(coerceValue(f, 'true'), true);
  assert.equal(coerceValue(f, 'false'), false);
  assert.equal(coerceValue(f, 'yes'), undefined);
  assert.equal(coerceValue(f, 1), undefined);
  assert.equal(coerceValue(f, 'TRUE'), undefined);
  assert.equal(coerceValue(f, null), undefined);
});

test('number takes finite numbers and numeric strings', () => {
  const f = normalized({ type: 'number' });
  assert.equal(coerceValue(f, 3), 3);
  assert.equal(coerceValue(f, -0.5), -0.5);
  assert.equal(coerceValue(f, '4.25'), 4.25);
  assert.equal(coerceValue(f, ' 7 '), 7);
  assert.equal(coerceValue(f, '1e3'), 1000);
});

test('number refuses NaN, infinities, empty and non-numeric strings, and other types', () => {
  const f = normalized({ type: 'number' });
  assert.equal(coerceValue(f, NaN), undefined);
  assert.equal(coerceValue(f, Infinity), undefined);
  assert.equal(coerceValue(f, -Infinity), undefined);
  assert.equal(coerceValue(f, ''), undefined);
  assert.equal(coerceValue(f, '   '), undefined);
  assert.equal(coerceValue(f, 'abc'), undefined);
  assert.equal(coerceValue(f, '12px'), undefined);
  assert.equal(coerceValue(f, true), undefined);
  assert.equal(coerceValue(f, null), undefined);
  assert.equal(coerceValue(f, undefined), undefined);
  assert.equal(coerceValue(f, [1]), undefined);
});

test('text takes strings only, and keeps them as they are', () => {
  const f = normalized({ type: 'text' });
  assert.equal(coerceValue(f, ''), '');
  assert.equal(coerceValue(f, '  spaced  '), '  spaced  ');
  assert.equal(coerceValue(f, 5), undefined);
  assert.equal(coerceValue(f, null), undefined);
  assert.equal(coerceValue(f, false), undefined);
});

test('color takes #rrggbb in any case and gives it in lower case', () => {
  const f = normalized({ type: 'color' });
  assert.equal(coerceValue(f, '#3366FF'), '#3366ff');
  assert.equal(coerceValue(f, '#3366ff'), '#3366ff');
  assert.equal(coerceValue(f, '#abcDEF'), '#abcdef');
});

test('color refuses short forms, names, missing hashes and other types', () => {
  const f = normalized({ type: 'color' });
  assert.equal(coerceValue(f, '#369'), undefined);
  assert.equal(coerceValue(f, '#3366ff00'), undefined);
  assert.equal(coerceValue(f, '3366ff'), undefined);
  assert.equal(coerceValue(f, 'red'), undefined);
  assert.equal(coerceValue(f, '#gggggg'), undefined);
  assert.equal(coerceValue(f, 0xffffff), undefined);
});

test('select and segmented give one of the option values, and nothing else', () => {
  const select = normalized({ type: 'select', options: ['small', 'large'] });
  assert.equal(coerceValue(select, 'large'), 'large');
  assert.equal(coerceValue(select, 'huge'), undefined);
  assert.equal(coerceValue(select, undefined), undefined);
  assert.equal(coerceValue(select, null), undefined);

  const segmented = normalized({ type: 'segmented', options: [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }] });
  assert.equal(coerceValue(segmented, 2), 2);
  assert.equal(coerceValue(segmented, 3), undefined);
});

test('select reads the string of a numeric option, as a form control gives it', () => {
  const f = normalized({ type: 'select', options: [{ value: 3, label: 'Three' }] });
  assert.equal(coerceValue(f, '3'), 3);
  assert.equal(coerceValue(f, 3), 3);
  assert.equal(coerceValue(f, '4'), undefined);
});

test('coerceValue of an unknown field type is undefined', () => {
  assert.equal(coerceValue({ type: 'mystery', options: [] }, 'x'), undefined);
});

/* ---------- validateField ---------- */

test('validateField is null when the value is valid', () => {
  assert.equal(validateField(normalized({ type: 'text' }), 'ok'), null);
  assert.equal(validateField(normalized({ type: 'toggle' }), false), null);
  assert.equal(validateField(normalized({ type: 'number', min: 1, max: 5 }), 3), null);
});

test('validateField: required refuses undefined, null and blank strings', () => {
  const f = normalized({ type: 'text', required: true });
  assert.deepEqual(validateField(f, undefined), { key: 'settings.required', vars: {} });
  assert.deepEqual(validateField(f, null), { key: 'settings.required', vars: {} });
  assert.deepEqual(validateField(f, ''), { key: 'settings.required', vars: {} });
  assert.deepEqual(validateField(f, '   '), { key: 'settings.required', vars: {} });
  assert.equal(validateField(f, 'x'), null);
});

test('validateField: a required toggle still accepts false', () => {
  assert.equal(validateField(normalized({ type: 'toggle', required: true }), false), null);
});

test('validateField: an optional text accepts an empty string', () => {
  assert.equal(validateField(normalized({ type: 'text' }), ''), null);
});

test('validateField: a wrong type gives notNumber for numbers, notColor for colors, invalid for the others', () => {
  assert.deepEqual(validateField(normalized({ type: 'number' }), 'abc'), { key: 'settings.notNumber', vars: {} });
  assert.deepEqual(validateField(normalized({ type: 'number' }), ''), { key: 'settings.notNumber', vars: {} });
  assert.deepEqual(validateField(normalized({ type: 'color' }), 'red'), { key: 'settings.notColor', vars: {} });
  assert.deepEqual(validateField(normalized({ type: 'toggle' }), 'maybe'), { key: 'settings.invalid', vars: {} });
  assert.deepEqual(validateField(normalized({ type: 'text' }), 4), { key: 'settings.invalid', vars: {} });
  assert.deepEqual(validateField(normalized({ type: 'select', options: ['a'] }), 'b'), { key: 'settings.invalid', vars: {} });
});

test('validateField: min and max give tooSmall and tooBig, with the bound as vars', () => {
  const f = normalized({ type: 'number', min: 2, max: 9 });
  assert.deepEqual(validateField(f, 1), { key: 'settings.tooSmall', vars: { min: 2 } });
  assert.deepEqual(validateField(f, 10), { key: 'settings.tooBig', vars: { max: 9 } });
  assert.equal(validateField(f, 2), null, 'the bounds themselves are allowed');
  assert.equal(validateField(f, 9), null);
});

test('validateField: min and max compare the coerced number of a numeric string', () => {
  const f = normalized({ type: 'number', min: 2 });
  assert.deepEqual(validateField(f, '1'), { key: 'settings.tooSmall', vars: { min: 2 } });
  assert.equal(validateField(f, '5'), null);
});

test('validateField: min 0 and max 0 are real bounds', () => {
  assert.deepEqual(validateField(normalized({ type: 'number', min: 0 }), -1), { key: 'settings.tooSmall', vars: { min: 0 } });
  assert.deepEqual(validateField(normalized({ type: 'number', max: 0 }), 1), { key: 'settings.tooBig', vars: { max: 0 } });
});

test('validateField: maxLength gives tooLong with the max as vars', () => {
  const f = normalized({ type: 'text', maxLength: 3 });
  assert.deepEqual(validateField(f, 'abcd'), { key: 'settings.tooLong', vars: { max: 3 } });
  assert.equal(validateField(f, 'abc'), null);
});

test('validateField: the type check comes before min, max and maxLength', () => {
  assert.deepEqual(validateField(normalized({ type: 'number', min: 1 }), 'abc'), { key: 'settings.notNumber', vars: {} });
});

test('validateField: required comes before the type check', () => {
  assert.deepEqual(validateField(normalized({ type: 'number', required: true }), undefined), { key: 'settings.required', vars: {} });
  assert.deepEqual(validateField(normalized({ type: 'color', required: true }), ''), { key: 'settings.required', vars: {} });
});

test('validateField: validate() runs last, gets the coerced value and the values, and its message is a label', () => {
  const seen = [];
  const f = normalized({
    type: 'number',
    min: 1,
    validate(value, values) {
      seen.push([value, values]);
      return value % 2 === 0 ? undefined : { fr: 'Pair seulement' };
    },
  });
  assert.deepEqual(validateField(f, '4', { other: 1 }), null);
  assert.deepEqual(validateField(f, 3, { other: 2 }), { label: { fr: 'Pair seulement' } });
  assert.deepEqual(seen, [[4, { other: 1 }], [3, { other: 2 }]]);
});

test('validateField: validate() is not called when an earlier check fails', () => {
  let called = false;
  const f = normalized({ type: 'number', min: 5, validate() { called = true; return 'no'; } });
  assert.deepEqual(validateField(f, 1), { key: 'settings.tooSmall', vars: { min: 5 } });
  assert.equal(called, false);
});

test('validateField: a validate() that returns nothing, an empty string or false means OK', () => {
  for (const result of [undefined, null, '', false, true]) {
    assert.equal(validateField(normalized({ type: 'text', validate: () => result }), 'x'), null, String(result));
  }
});

test('validateField: a validate() message as a string is a label too', () => {
  assert.deepEqual(validateField(normalized({ type: 'text', validate: () => 'Nope' }), 'x'), { label: 'Nope' });
});

test('validateField: values defaults to an empty object for validate()', () => {
  let received;
  validateField(normalized({ type: 'text', validate: (v, values) => { received = values; return null; } }), 'x');
  assert.deepEqual(received, {});
});

/* ---------- mergeDefaults ---------- */

const schemaOf = (fields) => normalizeSchema({ appId: 'app', sections: [{ id: 's', fields }] });

test('mergeDefaults with nothing stored gives the defaults', () => {
  const schema = schemaOf([field({ key: 'on', type: 'toggle' }), field({ key: 'n', type: 'number', min: 3 })]);
  assert.deepEqual(mergeDefaults(schema, null), { on: false, n: 3 });
  assert.deepEqual(mergeDefaults(schema, undefined), { on: false, n: 3 });
  assert.deepEqual(mergeDefaults(schema, {}), { on: false, n: 3 });
});

test('mergeDefaults keeps the stored values that are valid', () => {
  const schema = schemaOf([
    field({ key: 'on', type: 'toggle' }),
    field({ key: 'mode', type: 'select', options: ['a', 'b'] }),
    field({ key: 'n', type: 'number', min: 1, max: 10 }),
    field({ key: 'name', type: 'text', maxLength: 5 }),
    field({ key: 'tint', type: 'color' }),
  ]);
  assert.deepEqual(mergeDefaults(schema, { on: true, mode: 'b', n: 7, name: 'hey', tint: '#ABCDEF' }), {
    on: true, mode: 'b', n: 7, name: 'hey', tint: '#abcdef',
  });
});

test('mergeDefaults replaces a stored value that is not coercible or not valid by the default', () => {
  const schema = schemaOf([
    field({ key: 'on', type: 'toggle', default: true }),
    field({ key: 'mode', type: 'select', options: ['a', 'b'] }),
    field({ key: 'n', type: 'number', min: 1, max: 10, default: 2 }),
    field({ key: 'name', type: 'text', maxLength: 3, default: 'ok' }),
    field({ key: 'tint', type: 'color', default: '#111111' }),
  ]);
  assert.deepEqual(mergeDefaults(schema, {
    on: 'maybe', mode: 'zzz', n: 99, name: 'toolong', tint: 'blue',
  }), { on: true, mode: 'a', n: 2, name: 'ok', tint: '#111111' });
});

test('mergeDefaults with garbage stored gives the defaults', () => {
  const schema = schemaOf([field({ key: 'n', type: 'number', default: 4 }), field({ key: 't', type: 'text', default: 'd' })]);
  for (const stored of ['hello', 42, true, [1, 2], () => {}, Symbol('x')]) {
    assert.deepEqual(mergeDefaults(schema, stored), { n: 4, t: 'd' }, String(typeof stored));
  }
});

test('mergeDefaults drops the unknown keys', () => {
  const schema = schemaOf([field({ key: 'known', type: 'text', default: '' })]);
  assert.deepEqual(mergeDefaults(schema, { known: 'x', extra: 1, __proto__x: 2 }), { known: 'x' });
});

test('mergeDefaults ignores inherited properties of the stored object', () => {
  const schema = schemaOf([field({ key: 'toString', type: 'text', default: 'd' })]);
  const stored = Object.create({ toString: 'inherited' });
  assert.deepEqual(mergeDefaults(schema, stored), { toString: 'd' });
});

test('mergeDefaults validates each value with the other values in view', () => {
  const schema = schemaOf([
    field({ key: 'min', type: 'number', default: 1 }),
    field({ key: 'max', type: 'number', default: 5, validate: (value, values) => (value >= values.min ? null : 'Below min') }),
  ]);
  assert.deepEqual(mergeDefaults(schema, { min: 2, max: 3 }), { min: 2, max: 3 }, 'max 3 is at least min 2: kept');
  assert.deepEqual(mergeDefaults(schema, { min: 4, max: 3 }), { min: 4, max: 5 }, 'max 3 is below min 4: the default');
});

test('mergeDefaults uses the default of a field whose validate() refuses the stored value', () => {
  const schema = schemaOf([field({ key: 'code', type: 'text', default: 'ABC', validate: (v) => (v.startsWith('X') ? null : 'Not X') })]);
  assert.deepEqual(mergeDefaults(schema, { code: 'nope' }), { code: 'ABC' });
  assert.deepEqual(mergeDefaults(schema, { code: 'Xray' }), { code: 'Xray' });
});

test('mergeDefaults of a schema without fields is empty', () => {
  assert.deepEqual(mergeDefaults(normalizeSchema({ appId: 'app' }), { anything: 1 }), {});
});

/* ---------- createDeviceStore ---------- */

test('the device store reads what was saved, under <appId>.settings', () => {
  const storage = memory({ 'app.settings': '{"a":1}' });
  assert.deepEqual(createDeviceStore('app', storage).load(), { a: 1 });
  assert.deepEqual(createDeviceStore('other', storage).load(), {});
});

test('the device store saves the values as JSON, and loads them back', () => {
  const storage = memory();
  const store = createDeviceStore('app', storage);
  store.save({ on: true, n: 2 });
  assert.equal(storage.getItem('app.settings'), '{"on":true,"n":2}');
  assert.deepEqual(store.load(), { on: true, n: 2 });
});

test('the device store loads {} when nothing is saved, when the JSON is bad, or when it is not an object', () => {
  assert.deepEqual(createDeviceStore('app', memory()).load(), {});
  assert.deepEqual(createDeviceStore('app', memory({ 'app.settings': '{not json' })).load(), {});
  assert.deepEqual(createDeviceStore('app', memory({ 'app.settings': '[1,2]' })).load(), {});
  assert.deepEqual(createDeviceStore('app', memory({ 'app.settings': '"text"' })).load(), {});
  assert.deepEqual(createDeviceStore('app', memory({ 'app.settings': 'null' })).load(), {});
});

test('the device store loads {} when the storage is blocked, and never throws on load', () => {
  assert.deepEqual(createDeviceStore('app', blocked()).load(), {});
  assert.deepEqual(createDeviceStore('app', null).load(), {});
  assert.deepEqual(createDeviceStore('app', undefined).load(), {});
  assert.doesNotThrow(() => createDeviceStore('app', null).load());
});

test('the device store lets a save fail when the storage refuses, so the page can say so', () => {
  assert.throws(() => createDeviceStore('app', blocked()).save({ a: 1 }), /blocked/);
  assert.throws(() => createDeviceStore('app', null).save({ a: 1 }), /Storage is not available/);
});

test('the device store with no storage argument uses localStorage when there is one', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const fake = memory({ 'app.settings': '{"x":true}' });
  Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true, writable: true });
  try {
    assert.deepEqual(createDeviceStore('app').load(), { x: true });
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

test('the device store with no storage argument is empty when localStorage throws on access', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('SecurityError'); }, configurable: true });
  try {
    assert.deepEqual(createDeviceStore('app').load(), {});
    assert.throws(() => createDeviceStore('app').save({}), /Storage is not available/);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});

/* ---------- createAccountStore ---------- */

/* A fake kit client: `user` is read and `updateUser` records what it is given, then keeps the user it returns. */
function fakeClient(user) {
  const calls = [];
  const client = {
    user,
    calls,
    async updateUser(attributes) {
      calls.push(attributes);
      client.user = { ...client.user, user_metadata: attributes.data ? { ...client.user.user_metadata, ...attributes.data } : client.user.user_metadata };
      return client.user;
    },
  };
  return client;
}

test('the account store loads the values of its app from user_metadata.apps', () => {
  const client = fakeClient({ id: 'u', user_metadata: { apps: { app: { on: true }, other: { on: false } } } });
  assert.deepEqual(createAccountStore('app', client).load(), { on: true });
});

test('the account store loads {} when the user has no apps, or no values for the app', () => {
  assert.deepEqual(createAccountStore('app', fakeClient({ id: 'u' })).load(), {});
  assert.deepEqual(createAccountStore('app', fakeClient({ id: 'u', user_metadata: {} })).load(), {});
  assert.deepEqual(createAccountStore('app', fakeClient({ id: 'u', user_metadata: { apps: { other: {} } } })).load(), {});
  assert.deepEqual(createAccountStore('app', fakeClient(null)).load(), {});
});

test('the account store saves the values under apps.<appId> and keeps the other apps', async () => {
  const client = fakeClient({ id: 'u', user_metadata: { username: 'ada', apps: { other: { x: 1 } } } });
  const store = createAccountStore('app', client);
  await store.save({ on: true });
  assert.deepEqual(client.calls, [{ data: { apps: { other: { x: 1 }, app: { on: true } } } }]);
  assert.deepEqual(store.load(), { on: true });
  assert.equal(client.user.user_metadata.username, 'ada');
});

test('the account store replaces the values of its app on a second save', async () => {
  const client = fakeClient({ id: 'u', user_metadata: {} });
  const store = createAccountStore('app', client);
  await store.save({ on: true, n: 1 });
  await store.save({ on: false });
  assert.deepEqual(store.load(), { on: false });
});

test('the account store ignores apps that is not an object when it saves', async () => {
  const client = fakeClient({ id: 'u', user_metadata: { apps: 'broken' } });
  await createAccountStore('app', client).save({ a: 1 });
  assert.deepEqual(client.calls, [{ data: { apps: { app: { a: 1 } } } }]);
});

test('the account store lets a failed save reject', async () => {
  const client = { user: { id: 'u' }, updateUser: async () => { throw new Error('offline'); } };
  await assert.rejects(createAccountStore('app', client).save({}), /offline/);
});

test('the account store needs a client', () => {
  throwsWith(() => createAccountStore('app'), /needs the kit client/);
});

/* ---------- storeFor ---------- */

test('storeFor gives a device store by default, on the storage given', () => {
  const storage = memory();
  const schema = normalizeSchema({ appId: 'app' });
  storeFor(schema, { storage }).save({ a: 1 });
  assert.equal(storage.getItem('app.settings'), '{"a":1}');
});

test('storeFor gives an account store for "account", and refuses without a client', async () => {
  const client = fakeClient({ id: 'u', user_metadata: {} });
  const store = storeFor(normalizeSchema({ appId: 'app', store: 'account' }), { client });
  await store.save({ a: 2 });
  assert.deepEqual(client.calls, [{ data: { apps: { app: { a: 2 } } } }]);
  throwsWith(() => storeFor(normalizeSchema({ appId: 'app', store: 'account' })), /pass the kit client/);
});

test('storeFor gives the store object of the config as it is', () => {
  const store = { load: () => ({ from: 'app' }), save: () => {} };
  assert.equal(storeFor(normalizeSchema({ appId: 'app', store })), store);
});

/* ---------- loadAppSettings ---------- */

test('loadAppSettings gives the values of a device store, with the defaults filled in', async () => {
  const storage = memory({ 'app.settings': '{"dark":true,"size":"12","gone":1}' });
  const values = await loadAppSettings({
    appId: 'app',
    sections: [{ id: 's', fields: [field({ key: 'dark', type: 'toggle' }), field({ key: 'size', type: 'number', min: 1 }), field({ key: 'color', type: 'color' })] }],
  }, { storage });
  assert.deepEqual(values, { dark: true, size: 12, color: '#000000' });
});

test('loadAppSettings reads an account store through the client', async () => {
  const client = fakeClient({ id: 'u', user_metadata: { apps: { app: { mode: 'b' } } } });
  const values = await loadAppSettings({
    appId: 'app',
    store: 'account',
    sections: [{ id: 's', fields: [field({ key: 'mode', type: 'select', options: ['a', 'b'] })] }],
  }, { client });
  assert.deepEqual(values, { mode: 'b' });
});

test('loadAppSettings checks the config first', async () => {
  await assert.rejects(loadAppSettings({ sections: [] }), (e) => e instanceof TypeError && /Invalid appId/.test(e.message));
  await assert.rejects(loadAppSettings({ appId: 'app', store: 'account', sections: [] }), (e) => e instanceof TypeError);
});

test('loadAppSettings works with a store object whose load() is async', async () => {
  const store = { load: async () => ({ n: '3' }), save: () => {} };
  const values = await loadAppSettings({ appId: 'app', store, sections: [{ id: 's', fields: [field({ key: 'n', type: 'number' })] }] });
  assert.deepEqual(values, { n: 3 });
});
