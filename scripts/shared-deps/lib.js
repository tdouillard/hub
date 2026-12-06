/* Pure helpers for the shared-deps automation (no I/O). Used by update.js, check.js and notify.js. */

export const DEFAULT_PACKAGES = ['hub', 'shared-style-lib'];

// Release tag prefix per package: hub releases are kit-vX.Y.Z, shared-style-lib releases are vX.Y.Z.
export const TAG_PREFIX = { hub: 'kit-v', 'shared-style-lib': 'v' };

const SPEC_RE = /^(?:github:|git\+https:\/\/github\.com\/)([^/#\s]+)\/([^/#\s]+?)(?:\.git)?#semver:(.+)$/;
const TAG_VERSION_RE = /(?<![\d.])(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const RANGE_RE = /^([~^])(\d+\.\d+\.\d+)$/;

// "github:OWNER/REPO#semver:RANGE" (or the git+https form) -> { owner, repo, range }, else null.
export function parseSpec(spec) {
  const m = SPEC_RE.exec(String(spec ?? ''));
  return m ? { owner: m[1], repo: m[2], range: m[3] } : null;
}

// Semver at the end of a tag name: "v1.2.3" -> "1.2.3", "kit-v0.2.0" -> "0.2.0", "refs/tags/kit-v0.2.0" -> "0.2.0".
export function tagVersion(tag) {
  const m = TAG_VERSION_RE.exec(String(tag ?? '').replace(/^refs\/tags\//, ''));
  return m ? m[1] : null;
}

function parse(version) {
  const dash = version.indexOf('-');
  const core = dash < 0 ? version : version.slice(0, dash);
  return { nums: core.split('.').map(Number), pre: dash < 0 ? null : version.slice(dash + 1) };
}

// -1, 0 or 1. A prerelease sorts before its release (1.0.0-rc.1 < 1.0.0).
export function compareVersions(a, b) {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    if (x.nums[i] !== y.nums[i]) return x.nums[i] < y.nums[i] ? -1 : 1;
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  // Prerelease identifiers: numeric ones compare as numbers and sort before alphanumeric ones.
  const xs = x.pre.split('.');
  const ys = y.pre.split('.');
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) {
    if (xs[i] === undefined) return -1;
    if (ys[i] === undefined) return 1;
    const xn = /^\d+$/.test(xs[i]);
    const yn = /^\d+$/.test(ys[i]);
    if (xn && yn) {
      if (+xs[i] !== +ys[i]) return +xs[i] < +ys[i] ? -1 : 1;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (xs[i] !== ys[i]) {
      return xs[i] < ys[i] ? -1 : 1;
    }
  }
  return 0;
}

// Supports exact "X.Y.Z", "^X.Y.Z" (npm caret, including 0.x) and "~X.Y.Z". Anything else throws.
export function satisfies(version, range) {
  if (!VERSION_RE.test(version)) throw new Error(`not a version: ${version}`);
  if (VERSION_RE.test(range)) return compareVersions(version, range) === 0;
  const m = RANGE_RE.exec(range);
  if (!m) throw new Error(`unsupported semver range: ${range}`);
  // Prereleases only match when the range is exact.
  if (parse(version).pre !== null) return false;

  const base = m[2];
  const [x, y, z] = base.split('.').map(Number);
  let upper;
  if (m[1] === '~') upper = `${x}.${y + 1}.0`;
  else if (x > 0) upper = `${x + 1}.0.0`; // ^1.2.3 -> <2.0.0
  else if (y > 0) upper = `0.${y + 1}.0`; // ^0.4.0 -> <0.5.0
  else upper = `0.0.${z + 1}`; // ^0.0.3 -> only 0.0.3
  return compareVersions(version, base) >= 0 && compareVersions(version, upper) < 0;
}

// `git ls-remote --tags` output -> [{ tag, sha }]. Annotated tags use the peeled "^{}" sha (the commit).
export function parseLsRemote(text) {
  const shas = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (!sha || !ref?.startsWith('refs/tags/')) continue;
    let name = ref.slice('refs/tags/'.length);
    const peeled = name.endsWith('^{}');
    if (peeled) name = name.slice(0, -3);
    // The peeled line wins; a plain line only fills in when nothing is set yet.
    if (peeled) shas.set(name, sha);
    else if (!shas.has(name)) shas.set(name, sha);
  }
  return [...shas].map(([tag, sha]) => ({ tag, sha }));
}

// Highest-version tag in range, optionally only tags starting with `prefix`. -> { tag, sha, version } or null.
export function newestInRange(tags, range, { prefix = '' } = {}) {
  let best = null;
  for (const { tag, sha } of tags) {
    const name = tag.replace(/^refs\/tags\//, '');
    if (!name.startsWith(prefix)) continue;
    const version = tagVersion(name);
    if (!version || !satisfies(version, range)) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { tag: name, sha, version };
  }
  return best;
}

// Commit sha a package-lock.json (v2/v3) pins for a git dependency, else null.
export function lockedSha(lock, name) {
  const resolved = lock?.packages?.[`node_modules/${name}`]?.resolved ?? '';
  const m = /#([0-9a-f]{40})$/.exec(resolved);
  return m ? m[1] : null;
}

// Rewrites git+ssh GitHub URLs in a package-lock.json text to git+https (CI runners have no SSH key).
export function httpsLock(text) {
  return text.replaceAll('git+ssh://git@github.com/', 'git+https://github.com/');
}

// Repos to notify: unique apps[].repo plus the extra repos (array or comma list), minus the source repo.
export function consumerRepos(apps, extra, source) {
  const extraList = Array.isArray(extra) ? extra : String(extra ?? '').split(',');
  const names = [
    ...(apps ?? []).map((a) => a?.repo),
    ...extraList.map((r) => String(r ?? '').trim()),
  ];
  return [...new Set(names.filter((r) => r && r !== source))];
}
