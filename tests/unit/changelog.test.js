import test from 'node:test';
import assert from 'node:assert/strict';
import { checkChangelog, checkPullRequest, compareVersions, parseChangelog } from '../../scripts/changelog/lib.js';

const entry = (version, kind, date = '2026-01-02') => `## ${version} - ${date}\n\n### ${kind} Changes\n\n- Something.\n\n`;
const good = `# Changelog\n\nIntro.\n\n${entry('1.0.0', 'Major')}${entry('0.2.1', 'Patch')}${entry('0.2.0', 'Minor', '2026-01-01')}`;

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
