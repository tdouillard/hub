/* Checks CHANGELOG.md in the current folder; exits 1 with the problems.
   node scripts/changelog/cli.js [--files "package.json frontend/package.json"] [--base <file: changelog of the base branch>]
   Files that do not exist are skipped, so a repo without package.json has its version in the changelog only.
   With --base, PR_TITLE and PR_LABELS (JSON array) say whether the pull request needs a new version. */
import { existsSync, readFileSync } from 'node:fs';
import { checkChangelog, checkPullRequest, parseChangelog } from './lib.js';

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const problems = [];
let text = '';
if (existsSync('CHANGELOG.md')) {
  text = readFileSync('CHANGELOG.md', 'utf8');
  const files = (arg('files') ?? 'package.json package-lock.json').split(/\s+/).filter((file) => file && existsSync(file));
  problems.push(...checkChangelog(text, Object.fromEntries(files.map((file) => [file, JSON.parse(readFileSync(file, 'utf8')).version]))));
  const base = arg('base');
  if (base && existsSync(base)) {
    const problem = checkPullRequest({
      title: process.env.PR_TITLE, labels: JSON.parse(process.env.PR_LABELS || '[]') ?? [], text, baseText: readFileSync(base, 'utf8'),
    });
    if (problem) problems.push(problem);
  }
} else {
  problems.push('CHANGELOG.md is missing');
}

for (const problem of problems) console.error(process.env.GITHUB_ACTIONS ? `::error file=CHANGELOG.md::${problem}` : `changelog: ${problem}`);
if (problems.length) process.exitCode = 1;
else console.log(`changelog: ${parseChangelog(text).length} versions, now ${parseChangelog(text)[0].version}`);
