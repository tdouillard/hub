/* Changelog rules, pure (no DOM, no file access). Shared by the CI check (scripts/changelog/lib.js) and the kit's "What's new"
   panel (kit/elements/changelog.js), so both read a CHANGELOG.md the same way: "## x.y.z - YYYY-MM-DD", newest first, with
   "### Major|Minor|Patch Changes" lists. */
const HEADING = /^(\d+)\.(\d+)\.(\d+) - (\d{4}-\d{2}-\d{2})$/;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/* The entries of a changelog: { heading, version, numbers, date, body }. version, numbers and date are null when the heading
   is not "x.y.z - YYYY-MM-DD". */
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

/* [major, minor, patch] of "x.y.z", or null. */
export function versionNumbers(text) {
  const match = VERSION.exec(String(text ?? '').trim());
  return match ? match.slice(1, 4).map(Number) : null;
}

/** > 0 when a is newer than b ([major, minor, patch]). */
export function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/* The section kind of each "### ... Changes" heading. */
const KINDS = { 'Major Changes': 'new', 'Minor Changes': 'new', 'Patch Changes': 'fixed' };

/* The commit hashes a changelog item ends with: " (`ba07ed0`)" or " (`1f87304`, `8d78332`)". Only those are removed. */
const HASHES = / \((?:`[0-9a-f]{7,40}`)(?:, `[0-9a-f]{7,40}`)*\)$/;

/* The text of an item for a reader: hashes removed, the other backticks and ** marks dropped, their text kept. */
function plainItem(text) {
  return text.replace(HASHES, '').replace(/\*\*/g, '').replace(/`/g, '').trim();
}

/* The lists of a version, as the panel shows them: [{ kind: 'new' | 'fixed', items: [string] }]. "Major Changes" and "Minor
   Changes" are 'new', "Patch Changes" is 'fixed'; other headings are ignored. An item may go on over the following indented
   lines: they are joined with a space. A kind that appears twice is listed once, at its first place. */
export function changelogSections(entry) {
  const lines = String(entry?.body ?? '').replace(/\r\n/g, '\n').split('\n');
  const found = [];          // { kind, items: [raw text] } in order of the headings
  let section = null;        // the section being read
  let item = null;           // the item being read (its raw lines)
  const endItem = () => {
    if (section && item) section.items.push(item.join(' '));
    item = null;
  };
  for (const line of lines) {
    const heading = /^### (.+?)\s*$/.exec(line);
    if (heading) {
      endItem();
      const kind = KINDS[heading[1]];
      section = kind ? { kind, items: [] } : null;
      if (section) found.push(section);
      continue;
    }
    if (!section) continue;
    if (/^- \S/.test(line)) {
      endItem();
      item = [line.slice(2).trim()];
    } else if (item && /^\s+\S/.test(line)) {
      item.push(line.trim());
    } else if (!line.trim()) {
      endItem();
    }
  }
  endItem();

  const merged = new Map();
  for (const { kind, items } of found) {
    if (!merged.has(kind)) merged.set(kind, []);
    merged.get(kind).push(...items.map(plainItem));
  }
  return [...merged].map(([kind, items]) => ({ kind, items })).filter((section) => section.items.length > 0);
}

/* The lists of a version in the language of its translation: for each section of the English entry, the translated items when
   the translation has the same version and that section with the same number of items; otherwise the English items. The kinds
   and their order come from the English entry. translated says which section got its translated items. */
export function translatedSections(entry, translatedEntry) {
  const english = changelogSections(entry);
  const translated = translatedEntry && translatedEntry.version === entry?.version ? changelogSections(translatedEntry) : [];
  return english.map((section) => {
    const other = translated.find((candidate) => candidate.kind === section.kind);
    const usable = Boolean(other) && other.items.length === section.items.length;
    return { kind: section.kind, items: usable ? other.items : section.items, translated: usable };
  });
}
