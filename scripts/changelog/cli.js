/* Checks CHANGELOG.md in the current folder, and each translation of it (CHANGELOG.<lang>.md, e.g. CHANGELOG.fr.md) against it;
   exits 1 with the problems.
   node scripts/changelog/cli.js [--files "package.json frontend/package.json"] [--base <file: changelog of the base branch>]
   Files that do not exist are skipped, so a repo without package.json has its version in the changelog only.
   With --base, PR_TITLE and PR_LABELS (JSON array) say whether the pull request needs a new version. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { checkChangelog, checkPullRequest, checkTranslation, parseChangelog } from './lib.js';

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const TRANSLATION = /^CHANGELOG\.[a-z]{2}\.md$/;

const problems = [];   // { file, message }: the file is the one GitHub annotates
const add = (file, messages) => problems.push(...messages.map((message) => ({ file, message })));
let text = '';
const languages = [];
if (existsSync('CHANGELOG.md')) {
  text = readFileSync('CHANGELOG.md', 'utf8');
  const files = (arg('files') ?? 'package.json package-lock.json').split(/\s+/).filter((file) => file && existsSync(file));
  add('CHANGELOG.md', checkChangelog(text, Object.fromEntries(files.map((file) => [file, JSON.parse(readFileSync(file, 'utf8')).version]))));
  const base = arg('base');
  if (base && existsSync(base)) {
    const problem = checkPullRequest({
      title: process.env.PR_TITLE, labels: JSON.parse(process.env.PR_LABELS || '[]') ?? [], text, baseText: readFileSync(base, 'utf8'),
    });
    if (problem) add('CHANGELOG.md', [problem]);
  }
  for (const file of readdirSync('.').filter((name) => TRANSLATION.test(name)).sort()) {
    languages.push(file.slice('CHANGELOG.'.length, -'.md'.length));
    add(file, checkTranslation(text, readFileSync(file, 'utf8'), file));
  }
} else {
  add('CHANGELOG.md', ['CHANGELOG.md is missing']);
}

for (const { file, message } of problems) {
  console.error(process.env.GITHUB_ACTIONS ? `::error file=${file}::${message}` : `changelog: ${message}`);
}
if (problems.length) process.exitCode = 1;
else console.log(`changelog: ${parseChangelog(text).length} versions, now ${parseChangelog(text)[0].version}${languages.length ? ` (${languages.join(', ')})` : ''}`);
