/* Checks whether the locked shared git dependencies are behind the newest release in their semver range. Read-only.
   Run from a consumer repo: node <tool>/scripts/shared-deps/check.js. Exits 1 if any package is behind.
   Env: SHARED_DEPS (comma list, default: hub,shared-style-lib). */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PACKAGES, TAG_PREFIX, parseSpec, parseLsRemote, newestInRange, lockedSha } from './lib.js';

const names = (process.env.SHARED_DEPS || DEFAULT_PACKAGES.join(','))
  .split(',').map((s) => s.trim()).filter(Boolean);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = existsSync('package-lock.json') ? JSON.parse(readFileSync('package-lock.json', 'utf8')) : null;
const short = (sha) => (sha ? sha.slice(0, 7) : 'none');

let checked = 0;
let behind = 0;
for (const name of names) {
  const spec = parseSpec((pkg.dependencies ?? {})[name] ?? (pkg.devDependencies ?? {})[name]);
  if (!spec) continue;
  checked++;

  const url = `https://github.com/${spec.owner}/${spec.repo}.git`;
  const tags = parseLsRemote(execFileSync('git', ['ls-remote', '--tags', url], { encoding: 'utf8' }));
  const newest = newestInRange(tags, spec.range, { prefix: TAG_PREFIX[name] ?? '' });
  if (!newest) {
    console.log(`SKIP   ${name}: no release matches ${spec.range}`);
    continue;
  }

  const locked = lockedSha(lock, name);
  if (locked === newest.sha) {
    console.log(`OK     ${name} ${newest.tag} (${short(locked)})`);
  } else {
    behind++;
    console.log(`BEHIND ${name}: locked ${short(locked)}, newest in ${spec.range} is ${newest.tag} (${short(newest.sha)})`);
  }
}

if (!checked) console.log('No shared git dependencies to check.');
if (behind) {
  const update = join(dirname(fileURLToPath(import.meta.url)), 'update.js');
  console.error(`\n${behind} shared dependenc${behind === 1 ? 'y is' : 'ies are'} behind. Run the "shared deps" workflow or: node ${update}`);
  process.exitCode = 1;
}
