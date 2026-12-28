/* Changelog rules shared by every repo (pure, no file access): "## x.y.z - YYYY-MM-DD", newest first, with a
   "### Major|Minor|Patch Changes" list that matches the bump. A translation (CHANGELOG.<lang>.md) follows the English one.
   The parser lives in kit/changelog.js, shared with the kit's "What's new" panel; it is re-exported here so the CI scripts keep
   their import. */
import { changelogSections, compareVersions, parseChangelog } from '../../kit/changelog.js';

export { changelogSections, compareVersions, parseChangelog };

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

/* The name of a section kind in the messages: "new" is the Major and Minor lists, "fixed" the Patch list. */
const SECTION_NAME = { new: '### Major or Minor Changes', fixed: '### Patch Changes' };

/** The problems of a translation (CHANGELOG.<lang>.md) against the English changelog, as messages: the same versions, dates,
    order and section kinds, and the same number of items in each section. name: the translation's file name, for the messages. */
export function checkTranslation(text, translatedText, name) {
  const english = parseChangelog(text).filter((entry) => entry.numbers);
  const problems = [];
  const translated = new Map();   // version -> entry, in the order of the file
  for (const entry of parseChangelog(translatedText)) {
    if (!entry.numbers) problems.push(`${name}: "## ${entry.heading}" is not "## x.y.z - YYYY-MM-DD"`);
    else if (translated.has(entry.version)) problems.push(`${name}: ${entry.version} is there twice`);
    else translated.set(entry.version, entry);
  }
  const names = (sections) => sections.map((section) => SECTION_NAME[section.kind]).join(', ') || 'no list';
  const kinds = (sections) => sections.map((section) => section.kind).join(' ');
  const items = (count) => `${count} ${count === 1 ? 'item' : 'items'}`;
  const versions = new Set(english.map((entry) => entry.version));
  for (const entry of english) {
    const other = translated.get(entry.version);
    if (!other) {
      problems.push(`${name}: ${entry.version} is missing (CHANGELOG.md has it)`);
      continue;
    }
    if (other.date !== entry.date) problems.push(`${name}: ${entry.version} is dated ${other.date}, CHANGELOG.md says ${entry.date}`);
    const mine = changelogSections(entry);
    const theirs = changelogSections(other);
    if (kinds(mine) !== kinds(theirs)) {
      problems.push(`${name}: ${entry.version} has ${names(theirs)}, CHANGELOG.md has ${names(mine)}`);
      continue;
    }
    mine.forEach((section, i) => {
      const count = theirs[i].items.length;
      if (count !== section.items.length) {
        problems.push(`${name}: ${entry.version}, ${SECTION_NAME[section.kind]}: ${items(count)}, CHANGELOG.md has ${section.items.length}`);
      }
    });
  }
  for (const version of translated.keys()) {
    if (!versions.has(version)) problems.push(`${name}: ${version} is not in CHANGELOG.md`);
  }
  const shared = english.map((entry) => entry.version).filter((version) => translated.has(version));
  const sharedInFile = [...translated.keys()].filter((version) => versions.has(version));
  if (shared.join(' ') !== sharedInFile.join(' ')) problems.push(`${name}: the versions are not in the order of CHANGELOG.md`);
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
