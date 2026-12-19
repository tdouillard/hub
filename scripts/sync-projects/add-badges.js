/* One-off: adds the Hub badge to the README of each project in apps.json, so the daily sync lists it.
   Dry run by default. --apply branches, commits, opens a PR and squash-merges it, per repo.
   Run from the repo root: node scripts/sync-projects/add-badges.js [--apply]
   Env: GH_TOKEN or GITHUB_TOKEN. */
import { readFileSync } from 'node:fs';
import { hasHubBadge, BADGE, OWNER } from './lib.js';

const APPLY = process.argv.includes('--apply');
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const BRANCH = 'chore/hub-badge';
const API = 'https://api.github.com';

if (!TOKEN) throw new Error('GH_TOKEN or GITHUB_TOKEN is required');

// -> { status, data } (data parsed as JSON when there is a body).
async function gh(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'hub-projects-sync',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

const decode = (b64) => Buffer.from(String(b64).replace(/\s/g, ''), 'base64').toString('utf8');
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

// Badge after the first H1 (blank line before and after), else at the top. Keeps the README's line endings.
function withBadge(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const h1 = lines.findIndex((l) => l.startsWith('# '));
  if (h1 < 0) return `${BADGE}${eol}${eol}${text}`;
  const rest = lines.slice(h1 + 1);
  while (rest.length && rest[0].trim() === '') rest.shift();
  return [...lines.slice(0, h1 + 1), '', BADGE, '', ...rest].join(eol);
}

// Creates the branch from the default branch head, or reuses it when it already exists (422).
async function ensureBranch(repo, base) {
  const head = await gh('GET', `/repos/${OWNER}/${repo}/git/ref/heads/${encodeURIComponent(base)}`);
  if (head.status !== 200) throw new Error(`GET default branch: ${head.status}`);
  const created = await gh('POST', `/repos/${OWNER}/${repo}/git/refs`, {
    ref: `refs/heads/${BRANCH}`,
    sha: head.data.object.sha,
  });
  if (created.status !== 201 && created.status !== 422) throw new Error(`create branch: ${created.status}`);
}

// Commits the badge on the branch, then opens (or reuses) the PR and squash-merges it.
async function applyTo(repo, info, path, text, readmeSha) {
  await ensureBranch(repo, info.default_branch);

  // Read the file from the branch: a reused branch may already differ from the default branch.
  const onBranch = await gh('GET', `/repos/${OWNER}/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(BRANCH)}`);
  if (onBranch.status !== 200) throw new Error(`read ${path} on ${BRANCH}: ${onBranch.status}`);
  const current = decode(onBranch.data.content);
  if (!hasHubBadge(current)) {
    const put = await gh('PUT', `/repos/${OWNER}/${repo}/contents/${encodePath(path)}`, {
      message: 'docs: add the Hub badge',
      content: Buffer.from(withBadge(current), 'utf8').toString('base64'),
      sha: onBranch.data.sha || readmeSha,
      branch: BRANCH,
    });
    if (put.status !== 200 && put.status !== 201) throw new Error(`commit ${path}: ${put.status}`);
  }

  const pr = await gh('POST', `/repos/${OWNER}/${repo}/pulls`, {
    title: 'docs: add the Hub badge',
    head: BRANCH,
    base: info.default_branch,
    body: 'Adds the Hub badge to the README. The badge lists this project on the Hub (https://hub.tdouillard.fr), '
      + 'which is where the projects of the Hub come from.',
  });
  let number = pr.data?.number;
  if (pr.status === 422) {
    // Already open (or no commits to merge): reuse the open PR from this branch, if any.
    const open = await gh('GET', `/repos/${OWNER}/${repo}/pulls?state=open&head=${encodeURIComponent(`${OWNER}:${BRANCH}`)}`);
    number = open.data?.[0]?.number;
  } else if (pr.status !== 201) {
    throw new Error(`open PR: ${pr.status}`);
  }
  if (!number) throw new Error('no PR to merge');

  const merge = await gh('PUT', `/repos/${OWNER}/${repo}/pulls/${number}/merge`, { merge_method: 'squash' });
  if (merge.status !== 200) throw new Error(`merge PR #${number}: ${merge.status}`);
  const del = await gh('DELETE', `/repos/${OWNER}/${repo}/git/refs/heads/${BRANCH}`);
  if (del.status !== 204 && del.status !== 404) throw new Error(`delete branch: ${del.status}`);
  console.log(`${repo}: merged PR #${number}`);
}

async function main() {
  const apps = JSON.parse(readFileSync('apps.json', 'utf8'));
  const repos = [...new Set(apps.projects.map((p) => p.repo))];
  let failed = 0;

  for (const repo of repos) {
    try {
      const info = await gh('GET', `/repos/${OWNER}/${repo}`);
      if (info.status === 404) { console.log(`${repo}: not found (deleted), skipped`); continue; }
      if (info.status !== 200) throw new Error(`GET repo: ${info.status}`);

      const readme = await gh('GET', `/repos/${OWNER}/${repo}/readme`);
      if (readme.status === 404) { console.log(`${repo}: no README, skipped`); continue; }
      if (readme.status !== 200) throw new Error(`GET readme: ${readme.status}`);

      const path = readme.data.path;
      const text = decode(readme.data.content);
      if (hasHubBadge(text)) { console.log(`${repo}: badge already present`); continue; }

      if (!APPLY) {
        console.log(`${repo}: would add the badge to ${path}:`);
        console.log(`  + ${BADGE}`);
        continue;
      }
      await applyTo(repo, info.data, path, text, readme.data.sha);
    } catch (err) {
      failed++;
      console.error(`${repo}: failed: ${err.message}`);
    }
  }
  if (!APPLY) console.log('\nDry run: nothing changed. Run with --apply to open and merge the PRs.');
  if (failed) process.exitCode = 1;
}

main();
