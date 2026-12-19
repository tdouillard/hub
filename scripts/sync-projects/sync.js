/* Keeps apps.json projects[] in sync with the public GitHub repos of OWNER that carry the Hub badge in their README.
   Run from the repo root: node scripts/sync-projects/sync.js [--dry-run]
   Env: GITHUB_TOKEN or GH_TOKEN (required), GITHUB_OUTPUT and GITHUB_STEP_SUMMARY (Actions, optional). */
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { ICONS } from '../../src/icons.js';
import { OWNER, KINDS, hasHubBadge, parseHubComment, buildEntry, validateEntry, planSync, applySync, serializeCatalog } from './lib.js';

const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const DRY_RUN = process.argv.includes('--dry-run');
// UI icons are never a project icon.
const UI_ICONS = new Set('hub check alert minus external code sun moon logout chevron lock shield trash refresh'.split(' '));

// GitHub REST request. Returns { status, body }: parsed JSON, or the text when raw.
async function gh(path, { raw = false } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'hub-projects-sync',
    },
  });
  const body = raw ? await res.text() : await res.json().catch(() => null);
  return { status: res.status, body };
}

// One-line listing texts from GitHub Models. Returns meta for buildEntry (it validates kind and icon).
async function describe(repoInfo, readme) {
  const icons = Object.keys(ICONS).filter((k) => !UI_ICONS.has(k));
  const system = `You write listings for a web hub of small apps and games. Reply with JSON only: {"name", "kind", "icon", "en", "fr", "de"}. "name": a short display name. "kind": one of ${KINDS.join(', ')}. "icon": one of ${icons.join(', ')}. "en", "fr", "de": one-line descriptions, max 60 characters, in English, French (use the typographic apostrophe ’) and German.`;
  const user = JSON.stringify({
    repo: repoInfo.name,
    description: repoInfo.description,
    topics: repoInfo.topics,
    language: repoInfo.language,
    readme: (readme ?? '').slice(0, 1500),
  });
  const res = await fetch('https://models.github.ai/inference/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'hub-projects-sync' },
    body: JSON.stringify({
      model: 'openai/gpt-4.1-mini',
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error(`GitHub Models HTTP ${res.status}`);
  const out = JSON.parse((await res.json()).choices[0].message.content);
  return { name: out.name, kind: out.kind, icon: out.icon, description: { en: out.en, fr: out.fr, de: out.de } };
}

async function listRepos() {
  const repos = [];
  for (let page = 1; ; page++) {
    const { status, body } = await gh(`/users/${OWNER}/repos?type=owner&per_page=100&page=${page}`);
    if (status !== 200) throw new Error(`list repos page ${page}: HTTP ${status}`);
    repos.push(...body);
    if (body.length < 100) return repos;
  }
}

// README text, or null when the repo has none.
async function readReadme(name) {
  const { status, body } = await gh(`/repos/${OWNER}/${name}/readme`, { raw: true });
  if (status === 404) return null;
  if (status !== 200) throw new Error(`README of ${name}: HTTP ${status}`);
  return body;
}

async function pagesBuilt(name) {
  const { status, body } = await gh(`/repos/${OWNER}/${name}/pages`);
  if (status === 404) return false;
  if (status !== 200) throw new Error(`Pages of ${name}: HTTP ${status}`);
  return body.status !== 'errored';
}

async function main() {
  if (!TOKEN) throw new Error('GITHUB_TOKEN (or GH_TOKEN) is required');
  const catalog = JSON.parse(readFileSync('apps.json', 'utf8'));
  const appRepos = new Set(catalog.apps.map((a) => a.repo).filter(Boolean));

  // 1. List the owner's repos.
  const listing = await listRepos();
  const names = new Set(listing.map((r) => r.name));

  // 2. Inspect each public, non-fork, non-archived, non-app repo: README badge, comment, Pages.
  const repos = [];
  const readmes = new Map();
  for (const r of listing) {
    const info = {
      name: r.name, fork: r.fork, archived: r.archived, private: r.private,
      description: r.description, topics: r.topics ?? [], language: r.language,
      hasBadge: false, pagesBuilt: false, comment: {},
    };
    if (!r.private && !r.fork && !r.archived && !appRepos.has(r.name)) {
      const readme = await readReadme(r.name);
      if (readme !== null) {
        readmes.set(r.name, readme);
        info.hasBadge = hasHubBadge(readme);
        info.comment = parseHubComment(readme);
      }
      if (info.hasBadge && r.has_pages) info.pagesBuilt = await pagesBuilt(r.name);
    }
    repos.push(info);
  }

  // 3. Find renamed repos: a project whose repo is gone from the listing may have moved to a new name.
  const renames = {};
  for (const p of catalog.projects) {
    if (names.has(p.repo)) continue;
    const { status, body } = await gh(`/repos/${OWNER}/${p.repo}`);
    if (status === 200 && body.name !== p.repo) renames[p.repo] = body.name;
    else if (status !== 200 && status !== 404) throw new Error(`repo ${p.repo}: HTTP ${status}`);
  }

  // 4. Plan, then build the new entries.
  const plan = planSync({ catalog, repos, renames });
  const takenIds = new Set([...catalog.apps, ...catalog.projects].map((e) => e.id));
  const newEntries = [];
  for (const info of plan.add) {
    let meta = {};
    const c = info.comment;
    if (!(c.en && c.fr && c.de && c.kind && c.icon)) {
      try {
        meta = await describe(info, readmes.get(info.name));
      } catch (err) {
        console.warn(`warning: no GitHub Models meta for ${info.name}: ${err.message}`);
      }
    }
    const entry = buildEntry(info, { takenIds, icons: ICONS, meta });
    takenIds.add(entry.id);
    const errors = validateEntry(entry, ICONS);
    if (errors.length) throw new Error(`invalid entry ${entry.id}: ${errors.join('; ')}`);
    newEntries.push(entry);
  }

  // 5. Write apps.json (not on dry run), then report.
  // Guard: a run never empties the list (a README/API glitch, or badges not added yet), so it aborts instead.
  if (catalog.projects.length > 0 && plan.remove.length === catalog.projects.length && newEntries.length === 0) {
    throw new Error(`refusing to remove all ${catalog.projects.length} projects: no listed repo has the Hub badge`);
  }
  const changed = newEntries.length > 0 || plan.remove.length > 0 || plan.update.length > 0;
  if (changed && !DRY_RUN) {
    writeFileSync('apps.json', serializeCatalog(applySync(catalog, plan, newEntries)));
  }

  const lines = [
    ...newEntries.map((e) => `- Added \`${e.id}\` (${e.repo})`),
    ...plan.remove.map((id) => `- Removed \`${id}\``),
    ...plan.update.map((u) => `- Updated \`${u.id}\`: repo ${u.repo}, url ${u.url ?? 'null'}`),
  ];
  const summary = changed
    ? `Projects synced${DRY_RUN ? ' (dry run, apps.json not written)' : ''}:\n${lines.join('\n')}`
    : 'Projects synced: no changes.';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Projects sync\n\n${changed ? lines.join('\n') : 'No changes.'}\n`);
  }
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
