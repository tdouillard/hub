/* Pure helpers for the test badges (no I/O). Used by cli.js, which the test-badges action runs.
   Output files are shields.io endpoint JSON: https://shields.io/badges/endpoint-badge */

// lcov text -> { found, hit } lines, summed over every file (LF / LH records).
export function parseLcov(text) {
  let found = 0;
  let hit = 0;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line.startsWith('LF:')) found += Number(line.slice(3)) || 0;
    else if (line.startsWith('LH:')) hit += Number(line.slice(3)) || 0;
  }
  return { found, hit };
}

// JUnit XML text -> { total, failed, skipped, passed }, counted per <testcase> (works for vitest and node --test).
export function parseJunit(text) {
  const xml = String(text ?? '');
  const out = { total: 0, failed: 0, skipped: 0, passed: 0 };
  // Attribute values may hold a raw ">" (node --test writes `name="&lt;uid>/x"`), so skip quoted values.
  const CASE_RE = /<testcase\b(?:[^>"']|"[^"]*"|'[^']*')*?(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const [, body = ''] of xml.matchAll(CASE_RE)) {
    out.total++;
    if (/<(failure|error)\b/.test(body)) out.failed++;
    else if (/<skipped\b/.test(body)) out.skipped++;
    else out.passed++;
  }
  return out;
}

export function coverageColor(pct) {
  if (pct >= 90) return 'brightgreen';
  if (pct >= 80) return 'green';
  if (pct >= 70) return 'yellowgreen';
  if (pct >= 60) return 'yellow';
  if (pct >= 50) return 'orange';
  return 'red';
}

// { found, hit } -> endpoint JSON. No lines found -> "unknown", grey.
export function coverageBadge({ found, hit }) {
  if (!found) return { schemaVersion: 1, label: 'coverage', message: 'unknown', color: 'lightgrey' };
  const pct = Math.floor((hit / found) * 1000) / 10;
  return { schemaVersion: 1, label: 'coverage', message: `${pct}%`, color: coverageColor(pct) };
}

// { total, failed, skipped, passed } -> endpoint JSON. Red as soon as one test fails.
export function testsBadge({ total, failed, skipped, passed }) {
  if (!total) return { schemaVersion: 1, label: 'tests', message: 'none', color: 'lightgrey' };
  const parts = [`${passed} passed`];
  if (failed) parts.push(`${failed} failed`);
  if (skipped) parts.push(`${skipped} skipped`);
  return { schemaVersion: 1, label: 'tests', message: parts.join(', '), color: failed ? 'red' : 'brightgreen' };
}

// Markdown for the README, pointing at the badges branch of owner/repo.
export function badgeMarkdown(owner, repo, branch = 'badges') {
  const url = (file) => `https://img.shields.io/endpoint?url=${encodeURIComponent(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`)}`;
  return `![tests](${url('tests.json')}) ![coverage](${url('coverage.json')})`;
}
