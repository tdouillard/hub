/* Changelog rules shared by every repo (pure, no file access): "## x.y.z - YYYY-MM-DD", newest first, with a
   "### Major|Minor|Patch Changes" list that matches the bump. */
const HEADING = /^(\d+)\.(\d+)\.(\d+) - (\d{4}-\d{2}-\d{2})$/;

export function parseChangelog(text) {
  return String(text).replace(/\r\n/g, '\n').split(/^## /m).slice(1).map((part) => {
    const [heading, ...body] = part.split('\n');
    const match = HEADING.exec(heading.trim());
    return {
      heading: heading.trim(),
      version: match ? match.slice(1, 4).join('.') : null,
      numbers: match ? match.slice(1, 4).map(Number) : null,
      date: match ? match[4] : null,
      body: body.join('\n'),
    };
  });
}

/** > 0 when a is newer than b ([major, minor, patch]). */
export function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** The problems of a changelog, as messages. versions: { "<file>": "x.y.z" }, each must be the version at the top. */
export function checkChangelog(text, versions = {}) {
  const entries = parseChangelog(text);
  if (!entries.length) return ['no version found ("## x.y.z - YYYY-MM-DD")'];
  const problems = [];
  entries.forEach((entry, i) => {
    if (!entry.numbers) {
      problems.push(`"## ${entry.heading}" is not "## x.y.z - YYYY-MM-DD"`);
      return;
    }
    const [, minor, patch] = entry.numbers;
    const kind = patch > 0 ? 'Patch' : minor > 0 ? 'Minor' : 'Major';
    if (!new RegExp(`^### ${kind} Changes\\n+- \\S`, 'm').test(entry.body)) {
      problems.push(`${entry.version}: no "### ${kind} Changes" list`);
    }
    const older = entries[i + 1];
    if (!older?.numbers) return;
    if (compareVersions(entry.numbers, older.numbers) <= 0) problems.push(`${entry.version} is above ${older.version}`);
    if (entry.date < older.date) problems.push(`${entry.version} is dated before ${older.version}`);
  });
  for (const [file, version] of Object.entries(versions)) {
    if (version !== entries[0].version) problems.push(`${file} says ${version}, the changelog says ${entries[0].version}`);
  }
  return problems;
}

/** The problem of a pull request without a new version, or null. Only feat and fix titles need one. */
export function checkPullRequest({ title = '', labels = [], text, baseText }) {
  if (!/^(feat|fix)(\([^)]*\))?!?:/.test(title) || labels.includes('no-version')) return null;
  const now = parseChangelog(text)[0]?.numbers;
  const before = parseChangelog(baseText ?? '')[0]?.numbers;
  if (!now || !before || compareVersions(now, before) > 0) return null;
  return `a feat or fix needs a new version above ${before.join('.')} in the changelog, or the "no-version" label when users notice nothing`;
}
