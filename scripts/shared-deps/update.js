/* Re-resolves the shared git dependencies to the newest release in their semver range, then runs `npm run vendor` if the
   project has that script. Run from a consumer repo: node <tool>/scripts/shared-deps/update.js
   Env: SHARED_DEPS (comma list, default: hub,shared-style-lib), GITHUB_OUTPUT (Actions: receives changed=true|false). */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { DEFAULT_PACKAGES, parseSpec, httpsLock } from './lib.js';

const WIN = process.platform === 'win32';
const names = (process.env.SHARED_DEPS || DEFAULT_PACKAGES.join(','))
  .split(',').map((s) => s.trim()).filter(Boolean);
const readPkg = () => JSON.parse(readFileSync('package.json', 'utf8'));

// On Windows npm is npm.cmd, so a shell is needed. Quote the args so cmd.exe keeps "^" (semver caret) and "#" literal.
function run(args) {
  console.log(`$ npm ${args.join(' ')}`);
  execFileSync('npm', WIN ? args.map((a) => `"${a}"`) : args, { stdio: 'inherit', shell: WIN });
}

let pkg = readPkg();
const updated = [];
for (const name of names) {
  const inDeps = name in (pkg.dependencies ?? {});
  const inDev = name in (pkg.devDependencies ?? {});
  if (!inDeps && !inDev) {
    console.log(`skip ${name}: not a dependency of this repo`);
    continue;
  }
  const spec = (inDeps ? pkg.dependencies : pkg.devDependencies)[name];
  if (!parseSpec(spec)) {
    console.log(`skip ${name}: spec is not github:OWNER/REPO#semver:RANGE (${spec})`);
    continue;
  }
  // `npm install <name>@<spec>` re-resolves the semver range; plain `npm install` would keep the locked commit.
  run(['install', `${name}@${spec}`, ...(inDeps ? [] : ['--save-dev'])]);
  updated.push(name);
}

// npm writes git+ssh URLs for github: specs; CI runners have no SSH key, so keep the lockfile on https (the repos are public).
if (updated.length && existsSync('package-lock.json')) {
  const lock = readFileSync('package-lock.json', 'utf8');
  const fixed = httpsLock(lock);
  if (fixed !== lock) writeFileSync('package-lock.json', fixed);
}

pkg = readPkg();
if (pkg.scripts?.vendor) run(['run', 'vendor']);

const status = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
const changed = status.length > 0;
console.log(`\nShared deps checked: ${updated.join(', ') || 'none'}`);
console.log(changed ? `Changed files:\n${status}` : 'No changes: shared deps are already up to date.');
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
