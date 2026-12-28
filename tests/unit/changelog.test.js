import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkChangelog, checkPullRequest, checkTranslation, compareVersions, parseChangelog } from '../../scripts/changelog/lib.js';

const entry = (version, kind, date = '2026-01-02') => `## ${version} - ${date}\n\n### ${kind} Changes\n\n- Something.\n\n`;
const good = `# Changelog\n\nIntro.\n\n${entry('1.0.0', 'Major')}${entry('0.2.1', 'Patch')}${entry('0.2.0', 'Minor', '2026-01-01')}`;

/* A translation of `good`: the same versions, dates and sections, one item each. */
const translated = `# Changement\n\nIntro.\n\n${'## 1.0.0 - 2026-01-02\n\n### Major Changes\n\n- Chose.\n\n'}`
  + `${'## 0.2.1 - 2026-01-02\n\n### Patch Changes\n\n- Chose.\n\n'}${'## 0.2.0 - 2026-01-01\n\n### Minor Changes\n\n- Chose.\n\n'}`;
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'changelog', 'cli.js');

test('reads the versions, also with Windows line endings', () => {
  assert.deepEqual(parseChangelog(good).map((e) => e.version), ['1.0.0', '0.2.1', '0.2.0']);
  assert.deepEqual(checkChangelog(good.replace(/\n/g, '\r\n')), []);
});

test('compares versions as numbers', () => {
  assert.ok(compareVersions([0, 10, 0], [0, 9, 1]) > 0);
  assert.equal(compareVersions([1, 2, 3], [1, 2, 3]), 0);
});

test('accepts a good changelog whose top version is the one of the package files', () => {
  assert.deepEqual(checkChangelog(good, { 'package.json': '1.0.0' }), []);
  assert.match(checkChangelog(good, { 'package.json': '0.2.1' })[0], /package\.json says 0\.2\.1/);
});

test('reports an empty changelog, a bad heading, a wrong section, a wrong order and wrong dates', () => {
  assert.equal(checkChangelog('# Changelog\n').length, 1);
  assert.match(checkChangelog('## v1.0 - today\n')[0], /is not/);
  assert.match(checkChangelog(entry('0.2.1', 'Minor'))[0], /no "### Patch Changes"/);
  assert.match(checkChangelog(entry('0.2.0', 'Minor') + entry('0.3.0', 'Minor'))[0], /0\.2\.0 is above 0\.3\.0/);
  assert.match(checkChangelog(entry('0.3.0', 'Minor', '2025-01-01') + entry('0.2.0', 'Minor'))[0], /dated before/);
});

test('a feat or fix pull request needs a new version, unless it has the no-version label', () => {
  const same = { text: good, baseText: good };
  assert.match(checkPullRequest({ title: 'feat(ui): x', ...same }), /above 1\.0\.0/);
  assert.match(checkPullRequest({ title: 'fix: x', ...same }), /no-version/);
  assert.equal(checkPullRequest({ title: 'docs: x', ...same }), null);
  assert.equal(checkPullRequest({ title: 'fix: x', labels: ['no-version'], ...same }), null);
  assert.equal(checkPullRequest({ title: 'fix: x', text: entry('1.0.1', 'Patch') + good, baseText: good }), null);
  assert.equal(checkPullRequest({ title: 'feat: x', text: good, baseText: '' }), null, 'the first changelog');
});

test('a translation with the same versions, dates, sections and item counts has no problem', () => {
  assert.deepEqual(checkTranslation(good, translated, 'CHANGELOG.fr.md'), []);
  assert.deepEqual(checkTranslation(good.replace(/\n/g, '\r\n'), translated.replace(/\n/g, '\r\n'), 'CHANGELOG.fr.md'), []);
  const english = readFileSync(join(FIXTURES, 'changelog.md'), 'utf8');
  const french = readFileSync(join(FIXTURES, 'changelog.fr.md'), 'utf8');
  assert.deepEqual(checkTranslation(english, french, 'CHANGELOG.fr.md'), []);
});

test('a translation names its file and the version of each problem', () => {
  const name = 'CHANGELOG.de.md';
  assert.deepEqual(checkTranslation(good, translated.replace('## 0.2.1 - 2026-01-02\n\n### Patch Changes\n\n- Chose.\n\n', ''), name), [
    `${name}: 0.2.1 is missing (CHANGELOG.md has it)`,
  ]);
  assert.deepEqual(checkTranslation(good, `${translated}## 0.1.0 - 2026-01-01\n\n### Minor Changes\n\n- Chose.\n`, name), [
    `${name}: 0.1.0 is not in CHANGELOG.md`,
  ]);
  assert.deepEqual(checkTranslation(good, translated.replace('2026-01-02\n\n### Patch', '2026-01-03\n\n### Patch'), name), [
    `${name}: 0.2.1 is dated 2026-01-03, CHANGELOG.md says 2026-01-02`,
  ]);
});

test('a translation reports a bad heading, a repeated version and a different order', () => {
  assert.deepEqual(checkTranslation(good, translated.replace('## 0.2.1 - 2026-01-02', '## 0.2.1 – 2026-01-02'), 'CHANGELOG.fr.md'), [
    'CHANGELOG.fr.md: "## 0.2.1 – 2026-01-02" is not "## x.y.z - YYYY-MM-DD"',
    'CHANGELOG.fr.md: 0.2.1 is missing (CHANGELOG.md has it)',
  ]);
  const twice = `${translated}## 0.2.0 - 2026-01-01\n\n### Minor Changes\n\n- Again.\n`;
  assert.deepEqual(checkTranslation(good, twice, 'CHANGELOG.fr.md'), ['CHANGELOG.fr.md: 0.2.0 is there twice']);
  const reordered = `# Changement\n\n## 0.2.0 - 2026-01-01\n\n### Minor Changes\n\n- Chose.\n\n## 1.0.0 - 2026-01-02\n\n### Major Changes\n\n- Chose.\n\n`
    + '## 0.2.1 - 2026-01-02\n\n### Patch Changes\n\n- Chose.\n';
  assert.deepEqual(checkTranslation(good, reordered, 'CHANGELOG.fr.md'), [
    'CHANGELOG.fr.md: the versions are not in the order of CHANGELOG.md',
  ]);
});

test('a translation names the version and the section of a different section kind or item count', () => {
  const name = 'CHANGELOG.nl.md';
  assert.deepEqual(checkTranslation(good, translated.replace('### Patch Changes', '### Minor Changes'), name), [
    `${name}: 0.2.1 has ### Major or Minor Changes, CHANGELOG.md has ### Patch Changes`,
  ]);
  assert.deepEqual(checkTranslation(good, translated.replace('### Patch Changes\n\n- Chose.\n', '### Notes\n\n- Chose.\n'), name), [
    `${name}: 0.2.1 has no list, CHANGELOG.md has ### Patch Changes`,
  ]);
  const twoItems = translated.replace('- Chose.\n\n## 0.2.1', '- Chose.\n- Two.\n\n## 0.2.1');
  assert.deepEqual(checkTranslation(good, twoItems, name), [
    `${name}: 1.0.0, ### Major or Minor Changes: 2 items, CHANGELOG.md has 1`,
  ]);
  const twoEnglishItems = good.replace('- Something.\n\n## 0.2.1', '- Something.\n- Else.\n\n## 0.2.1');
  assert.deepEqual(checkTranslation(twoEnglishItems, translated, name), [
    `${name}: 1.0.0, ### Major or Minor Changes: 1 item, CHANGELOG.md has 2`,
  ]);
});

test('the command line checks each translation of CHANGELOG.md and names it in the success line and the annotations', () => {
  const folder = mkdtempSync(join(tmpdir(), 'changelog-cli-'));
  try {
    writeFileSync(join(folder, 'CHANGELOG.md'), good);
    writeFileSync(join(folder, 'CHANGELOG.fr.md'), translated);
    writeFileSync(join(folder, 'CHANGELOG.de.md'), translated);
    const run = (env = {}) => spawnSync(process.execPath, [CLI], { cwd: folder, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', ...env } });
    const ok = run();
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, 'changelog: 3 versions, now 1.0.0 (de, fr)\n');

    writeFileSync(join(folder, 'CHANGELOG.de.md'), translated.replace('- Chose.\n\n## 0.2.0', '- Chose.\n- Two.\n\n## 0.2.0'));
    const bad = run({ GITHUB_ACTIONS: '1' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /::error file=CHANGELOG\.de\.md::CHANGELOG\.de\.md: 0\.2\.1, ### Patch Changes: 2 items, CHANGELOG\.md has 1/);
    assert.doesNotMatch(bad.stderr, /file=CHANGELOG\.md::/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the command line without translations says what it said before', () => {
  const folder = mkdtempSync(join(tmpdir(), 'changelog-cli-'));
  try {
    writeFileSync(join(folder, 'CHANGELOG.md'), good);
    const result = spawnSync(process.execPath, [CLI], { cwd: folder, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'changelog: 3 versions, now 1.0.0\n');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
