/* Tells the consumer repos that a shared package has a new release, via repository_dispatch (event shared-deps-release).
   Env: GH_TOKEN (required), PACKAGE and TAG (required), OWNER (default tdouillard), EXTRA_REPOS (comma list, default hub),
   SOURCE_REPO (the releasing repo, never notified), APPS_JSON (local apps.json instead of the one on hub's main branch). */
import { readFileSync } from 'node:fs';
import { consumerRepos } from './lib.js';

const APPS_URL = 'https://raw.githubusercontent.com/tdouillard/hub/main/apps.json';
const { GH_TOKEN, PACKAGE, TAG, SOURCE_REPO, APPS_JSON } = process.env;
const OWNER = process.env.OWNER || 'tdouillard';

if (!GH_TOKEN) throw new Error('GH_TOKEN is required');
if (!PACKAGE || !TAG) throw new Error('PACKAGE and TAG are required');

async function loadApps() {
  if (APPS_JSON) return JSON.parse(readFileSync(APPS_JSON, 'utf8'));
  const res = await fetch(APPS_URL);
  if (!res.ok) throw new Error(`could not load apps.json: HTTP ${res.status}`);
  return res.json();
}

const apps = await loadApps();
const repos = consumerRepos(apps.apps ?? [], process.env.EXTRA_REPOS || 'hub', SOURCE_REPO);
if (!repos.length) {
  console.log('No consumer repos to notify.');
  process.exit(0);
}

let ok = 0;
for (const repo of repos) {
  try {
    const res = await fetch(`https://api.github.com/repos/${OWNER}/${repo}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'shared-deps-notify',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ event_type: 'shared-deps-release', client_payload: { package: PACKAGE, tag: TAG } }),
    });
    if (res.status === 204) {
      ok++;
      console.log(`ok       ${OWNER}/${repo}`);
    } else {
      const text = await res.text().catch(() => '');
      console.warn(`warning  ${OWNER}/${repo}: HTTP ${res.status} ${text.slice(0, 200)}`);
    }
  } catch (err) {
    console.warn(`warning  ${OWNER}/${repo}: ${err.message}`);
  }
}

console.log(`Notified ${ok} of ${repos.length} repos.`);
// Fail only when nothing was notified; a single bad repo should not fail the whole release.
if (ok === 0) process.exitCode = 1;
