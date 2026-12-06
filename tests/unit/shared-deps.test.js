import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  httpsLock,
  DEFAULT_PACKAGES, TAG_PREFIX, parseSpec, tagVersion, compareVersions, satisfies,
  parseLsRemote, newestInRange, lockedSha, consumerRepos,
} from '../../scripts/shared-deps/lib.js';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SHA_C = 'c'.repeat(40);

test('default packages and tag prefixes', () => {
  assert.deepEqual(DEFAULT_PACKAGES, ['hub', 'shared-style-lib']);
  assert.deepEqual(TAG_PREFIX, { hub: 'kit-v', 'shared-style-lib': 'v' });
});

test('parseSpec reads github: and git+https specs, and rejects others', () => {
  assert.deepEqual(parseSpec('github:tdouillard/hub#semver:^0.2.0'), { owner: 'tdouillard', repo: 'hub', range: '^0.2.0' });
  assert.deepEqual(parseSpec('git+https://github.com/tdouillard/shared-style-lib.git#semver:~0.4.1'), {
    owner: 'tdouillard', repo: 'shared-style-lib', range: '~0.4.1',
  });
  assert.deepEqual(parseSpec('github:o/r.git#semver:1.2.3'), { owner: 'o', repo: 'r', range: '1.2.3' });
  assert.equal(parseSpec('github:tdouillard/hub#main'), null);
  assert.equal(parseSpec('^1.0.0'), null);
  assert.equal(parseSpec('file:../hub'), null);
  assert.equal(parseSpec(undefined), null);
});

test('tagVersion takes the semver at the end of the tag', () => {
  assert.equal(tagVersion('v1.2.3'), '1.2.3');
  assert.equal(tagVersion('kit-v0.2.0'), '0.2.0');
  assert.equal(tagVersion('refs/tags/kit-v0.2.0'), '0.2.0');
  assert.equal(tagVersion('v1.2.3-rc.1'), '1.2.3-rc.1');
  assert.equal(tagVersion('latest'), null);
  assert.equal(tagVersion('v1.2'), null);
  assert.equal(tagVersion(''), null);
});

test('compareVersions orders numbers and sorts prereleases before their release', () => {
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('0.2.0', '0.10.0'), -1);
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1);
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0'), -1);
  assert.equal(compareVersions('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-beta'), -1);
  assert.equal(compareVersions('1.0.0-rc.2', '1.0.0-rc.10'), -1);
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(compareVersions('1.0.0-1', '1.0.0-alpha'), -1);
});

test('satisfies: caret on 1.x and up', () => {
  assert.equal(satisfies('1.2.3', '^1.2.3'), true);
  assert.equal(satisfies('1.9.0', '^1.2.3'), true);
  assert.equal(satisfies('2.0.0', '^1.2.3'), false);
  assert.equal(satisfies('1.2.2', '^1.2.3'), false);
});

test('satisfies: caret on 0.x follows npm (minor is the breaking step)', () => {
  assert.equal(satisfies('0.4.0', '^0.4.0'), true);
  assert.equal(satisfies('0.4.9', '^0.4.0'), true);
  assert.equal(satisfies('0.5.0', '^0.4.0'), false);
  assert.equal(satisfies('0.3.9', '^0.4.0'), false);
  assert.equal(satisfies('0.2.5', '^0.2.0'), true);
  assert.equal(satisfies('0.3.0', '^0.2.0'), false);
});

test('satisfies: caret on 0.0.x matches only that exact patch', () => {
  assert.equal(satisfies('0.0.3', '^0.0.3'), true);
  assert.equal(satisfies('0.0.4', '^0.0.3'), false);
  assert.equal(satisfies('0.0.2', '^0.0.3'), false);
});

test('satisfies: tilde and exact', () => {
  assert.equal(satisfies('1.2.9', '~1.2.3'), true);
  assert.equal(satisfies('1.3.0', '~1.2.3'), false);
  assert.equal(satisfies('1.2.3', '1.2.3'), true);
  assert.equal(satisfies('1.2.4', '1.2.3'), false);
});

test('satisfies: prereleases never match a range, but match an exact prerelease', () => {
  assert.equal(satisfies('0.5.0-rc.1', '^0.4.0'), false);
  assert.equal(satisfies('0.4.1-rc.1', '^0.4.0'), false);
  assert.equal(satisfies('0.4.0-rc.1', '~0.4.0'), false);
  assert.equal(satisfies('0.4.0-rc.1', '0.4.0-rc.1'), true);
  assert.equal(satisfies('0.4.0', '0.4.0-rc.1'), false);
});

test('satisfies throws on unsupported range syntax and bad versions', () => {
  assert.throws(() => satisfies('1.0.0', '>=1.0.0'), /unsupported semver range/);
  assert.throws(() => satisfies('1.0.0', '1.x'), /unsupported semver range/);
  assert.throws(() => satisfies('1.0.0', '^1.0.0 || ^2.0.0'), /unsupported semver range/);
  assert.throws(() => satisfies('1.0', '^1.0.0'), /not a version/);
});

test('parseLsRemote returns tags with shas and uses the peeled sha for annotated tags', () => {
  const text = [
    `${SHA_A}\trefs/tags/kit-v0.1.0`,
    `${SHA_B}\trefs/tags/kit-v0.2.0`, // annotated: tag object sha...
    `${SHA_C}\trefs/tags/kit-v0.2.0^{}`, // ...then the commit it points to
    '',
  ].join('\n');
  assert.deepEqual(parseLsRemote(text), [
    { tag: 'kit-v0.1.0', sha: SHA_A },
    { tag: 'kit-v0.2.0', sha: SHA_C },
  ]);
});

test('parseLsRemote handles CRLF output and empty input', () => {
  assert.deepEqual(parseLsRemote(`${SHA_A}\trefs/tags/v1.0.0\r\n`), [{ tag: 'v1.0.0', sha: SHA_A }]);
  assert.deepEqual(parseLsRemote(''), []);
});

test('newestInRange picks the highest tag in range', () => {
  const tags = [
    { tag: 'kit-v0.2.0', sha: SHA_A },
    { tag: 'kit-v0.2.3', sha: SHA_B },
    { tag: 'kit-v0.3.0', sha: SHA_C },
    { tag: 'kit-v0.10.0', sha: SHA_A },
  ];
  assert.deepEqual(newestInRange(tags, '^0.2.0', { prefix: 'kit-v' }), { tag: 'kit-v0.2.3', sha: SHA_B, version: '0.2.3' });
  assert.deepEqual(newestInRange(tags, '^0.2.0'), { tag: 'kit-v0.2.3', sha: SHA_B, version: '0.2.3' });
  assert.equal(newestInRange(tags, '^1.0.0', { prefix: 'kit-v' }), null);
});

test('newestInRange ignores tags without the prefix', () => {
  const tags = [
    { tag: 'v0.4.9', sha: SHA_A },
    { tag: 'kit-v0.4.1', sha: SHA_B },
  ];
  assert.deepEqual(newestInRange(tags, '^0.4.0', { prefix: 'kit-v' }), { tag: 'kit-v0.4.1', sha: SHA_B, version: '0.4.1' });
  assert.deepEqual(newestInRange(tags, '^0.4.0', { prefix: 'v' }), { tag: 'v0.4.9', sha: SHA_A, version: '0.4.9' });
});

test('newestInRange skips prereleases and non-version tags', () => {
  const tags = [
    { tag: 'v0.5.0-rc.1', sha: SHA_A },
    { tag: 'v0.4.0', sha: SHA_B },
    { tag: 'latest', sha: SHA_C },
  ];
  assert.deepEqual(newestInRange(tags, '^0.4.0', { prefix: 'v' }), { tag: 'v0.4.0', sha: SHA_B, version: '0.4.0' });
});

test('newestInRange accepts refs/tags/ names and returns null for no tags', () => {
  assert.deepEqual(newestInRange([{ tag: 'refs/tags/kit-v0.2.0', sha: SHA_A }], '^0.2.0', { prefix: 'kit-v' }), {
    tag: 'kit-v0.2.0', sha: SHA_A, version: '0.2.0',
  });
  assert.equal(newestInRange([], '^0.2.0'), null);
});

test('lockedSha reads the commit from a v3 lockfile entry', () => {
  const lock = {
    lockfileVersion: 3,
    packages: {
      '': {},
      'node_modules/hub': { version: '0.2.0', resolved: `git+ssh://git@github.com/tdouillard/hub.git#${SHA_A}` },
      'node_modules/left-pad': { version: '1.0.0', resolved: 'https://registry.npmjs.org/left-pad/-/left-pad-1.0.0.tgz' },
    },
  };
  assert.equal(lockedSha(lock, 'hub'), SHA_A);
  assert.equal(lockedSha(lock, 'left-pad'), null);
  assert.equal(lockedSha(lock, 'missing'), null);
  assert.equal(lockedSha(null, 'hub'), null);
});

test('lockedSha reads the commit from a v2 lockfile entry', () => {
  const lock = { lockfileVersion: 2, packages: { 'node_modules/shared-style-lib': { resolved: `git+ssh://git@github.com/o/r.git#${SHA_B}` } } };
  assert.equal(lockedSha(lock, 'shared-style-lib'), SHA_B);
});

test('consumerRepos: unique app repos plus extras, minus the source repo', () => {
  const apps = [{ repo: 'repo-a' }, { repo: 'repo-b' }, { repo: 'repo-a' }, { id: 'no-repo' }];
  assert.deepEqual(consumerRepos(apps, 'hub', ''), ['repo-a', 'repo-b', 'hub']);
  assert.deepEqual(consumerRepos(apps, 'hub', 'repo-b'), ['repo-a', 'hub']);
  assert.deepEqual(consumerRepos(apps, 'hub', 'hub'), ['repo-a', 'repo-b']);
});

test('consumerRepos: extra repos may be an array, and blanks are dropped', () => {
  assert.deepEqual(consumerRepos([{ repo: 'a' }], ['hub', ' ', 'b', 'a'], null), ['a', 'hub', 'b']);
  assert.deepEqual(consumerRepos([{ repo: 'a' }], ' hub , ,b ', 'a'), ['hub', 'b']);
  assert.deepEqual(consumerRepos([], undefined, undefined), []);
});

test('httpsLock: rewrites git+ssh GitHub URLs to git+https', () => {
  const lock = '"resolved": "git+ssh://git@github.com/tdouillard/hub.git#abc"';
  assert.equal(httpsLock(lock), '"resolved": "git+https://github.com/tdouillard/hub.git#abc"');
  assert.equal(httpsLock('"resolved": "https://registry.npmjs.org/x.tgz"'), '"resolved": "https://registry.npmjs.org/x.tgz"');
});
