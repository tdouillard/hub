import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changelogSections, compareVersions, parseChangelog, translatedSections, versionNumbers } from '../../kit/changelog.js';
import * as lib from '../../scripts/changelog/lib.js';
import * as kit from '../../kit/index.js';

const entry = (body, heading = '1.2.0 - 2026-01-02') => parseChangelog(`## ${heading}\n\n${body}`)[0];

test('the CI check and the kit share one parser, one comparison and one reading of the lists', () => {
  assert.equal(lib.parseChangelog, parseChangelog);
  assert.equal(lib.compareVersions, compareVersions);
  assert.equal(lib.changelogSections, changelogSections);
  assert.equal(kit.parseChangelog, parseChangelog);
  assert.equal(kit.changelogSections, changelogSections);
  assert.equal(kit.translatedSections, translatedSections);
});

test('translatedSections takes the translated items of a section with the same number of items', () => {
  const english = entry('### Minor Changes\n\n- One.\n- Two.\n');
  const french = entry('### Minor Changes\n\n- Un.\n- Deux.\n');
  assert.deepEqual(translatedSections(english, french), [{ kind: 'new', items: ['Un.', 'Deux.'], translated: true }]);
});

test('a section with another number of items keeps its English items; the other sections are translated', () => {
  const english = entry('### Minor Changes\n\n- One.\n- Two.\n\n### Patch Changes\n\n- Fix.\n');
  const french = entry('### Minor Changes\n\n- Un.\n\n### Patch Changes\n\n- Correction.\n');
  assert.deepEqual(translatedSections(english, french), [
    { kind: 'new', items: ['One.', 'Two.'], translated: false },
    { kind: 'fixed', items: ['Correction.'], translated: true },
  ]);
});

test('a translation without the version, or without the section, gives the English items', () => {
  const english = entry('### Minor Changes\n\n- One.\n\n### Patch Changes\n\n- Fix.\n');
  const otherVersion = entry('### Minor Changes\n\n- Un.\n\n### Patch Changes\n\n- Correction.\n', '1.1.0 - 2026-01-01');
  assert.deepEqual(translatedSections(english, null), [
    { kind: 'new', items: ['One.'], translated: false },
    { kind: 'fixed', items: ['Fix.'], translated: false },
  ]);
  assert.deepEqual(translatedSections(english, otherVersion).map((section) => section.translated), [false, false]);
  const onlyNew = entry('### Minor Changes\n\n- Un.\n');
  assert.deepEqual(translatedSections(english, onlyNew), [
    { kind: 'new', items: ['Un.'], translated: true },
    { kind: 'fixed', items: ['Fix.'], translated: false },
  ]);
});

test('the kinds and their order come from the English entry; a translated section it does not have is ignored', () => {
  const english = entry('### Patch Changes\n\n- Fix.\n');
  const french = entry('### Minor Changes\n\n- Nouveau.\n\n### Patch Changes\n\n- Correction.\n');
  assert.deepEqual(translatedSections(english, french), [{ kind: 'fixed', items: ['Correction.'], translated: true }]);
  assert.deepEqual(translatedSections(entry('Only a sentence.\n'), french), []);
  assert.deepEqual(translatedSections(undefined, undefined), []);
});

test('parseChangelog reads the heading, and gives null numbers to a heading that is not x.y.z - date', () => {
  const [good, bad] = parseChangelog('# Changelog\n\n## 0.3.1 - 2026-02-03\n\n### Patch Changes\n\n- A.\n\n## v0.3 - soon\n\nText.\n');
  assert.equal(good.version, '0.3.1');
  assert.deepEqual(good.numbers, [0, 3, 1]);
  assert.equal(good.date, '2026-02-03');
  assert.equal(bad.version, null);
  assert.equal(bad.numbers, null);
});

test('parseChangelog accepts Windows line endings', () => {
  const [first] = parseChangelog('## 1.0.0 - 2026-01-01\r\n\r\n### Major Changes\r\n\r\n- Start.\r\n');
  assert.equal(first.version, '1.0.0');
  assert.match(first.body, /- Start\.\n$/);
});

test('versionNumbers reads x.y.z and gives null for anything else', () => {
  assert.deepEqual(versionNumbers('0.20.0'), [0, 20, 0]);
  assert.deepEqual(versionNumbers(' 1.2.3 '), [1, 2, 3]);
  assert.equal(versionNumbers('1.2'), null);
  assert.equal(versionNumbers('1.2.3-beta'), null);
  assert.equal(versionNumbers(null), null);
});

test('compareVersions compares numbers, not text', () => {
  assert.ok(compareVersions([0, 10, 0], [0, 9, 1]) > 0);
  assert.ok(compareVersions([0, 9, 0], [0, 10, 0]) < 0);
  assert.equal(compareVersions([2, 0, 0], [2, 0, 0]), 0);
});

test('Major and Minor changes are new, Patch changes are fixed', () => {
  const sections = changelogSections(entry('### Minor Changes\n\n- A feature.\n\n### Patch Changes\n\n- A fix.\n'));
  assert.deepEqual(sections, [
    { kind: 'new', items: ['A feature.'] },
    { kind: 'fixed', items: ['A fix.'] },
  ]);
});

test('Major and Minor lists of one version are merged into one new section', () => {
  const sections = changelogSections(entry('### Major Changes\n\n- One.\n\n### Minor Changes\n\n- Two.\n'));
  assert.deepEqual(sections, [{ kind: 'new', items: ['One.', 'Two.'] }]);
});

test('an item goes on over its indented lines, joined with a space', () => {
  const sections = changelogSections(entry(
    '### Minor Changes\n\n- Search: a title typed with mistakes is found\n  ("chanson douse"), even with two words wrong.\n- Next.\n',
  ));
  assert.deepEqual(sections[0].items, [
    'Search: a title typed with mistakes is found ("chanson douse"), even with two words wrong.',
    'Next.',
  ]);
});

test('the commit hashes at the end of an item are removed, one or several', () => {
  const sections = changelogSections(entry(
    '### Minor Changes\n\n- Books (`ba07ed0`)\n- Shelf photos (`1f87304`, `8d78332`)\n',
  ));
  assert.deepEqual(sections[0].items, ['Books', 'Shelf photos']);
});

test('a hash that is not at the end, or not in backticks, stays', () => {
  const sections = changelogSections(entry(
    '### Patch Changes\n\n- The hash `ba07ed0` names the commit.\n- Kept (ba07ed0).\n',
  ));
  assert.deepEqual(sections[0].items, ['The hash ba07ed0 names the commit.', 'Kept (ba07ed0).']);
});

test('other backticks and ** marks are dropped and their text kept', () => {
  const sections = changelogSections(entry('### Minor Changes\n\n- **Settings**: the `hub.lang` key, *kept* as text.\n'));
  assert.deepEqual(sections[0].items, ['Settings: the hub.lang key, *kept* as text.']);
});

test('other headings are ignored, and an empty section is left out', () => {
  const sections = changelogSections(entry('### Notes\n\n- Not shown.\n\n### Patch Changes\n\n### Minor Changes\n\n- Shown.\n'));
  assert.deepEqual(sections, [{ kind: 'new', items: ['Shown.'] }]);
});

test('a version without lists gives no sections, and a missing body gives none', () => {
  assert.deepEqual(changelogSections(entry('Only a sentence.\n')), []);
  assert.deepEqual(changelogSections(undefined), []);
  assert.deepEqual(changelogSections({}), []);
});
