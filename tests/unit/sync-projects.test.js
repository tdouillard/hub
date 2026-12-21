import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ICONS } from '../../src/icons.js';
import {
  BADGE, hasHubBadge, parseHubComment, pagesUrl, titleFromRepo, slugId, guessMeta,
  buildEntry, validateEntry, planSync, applySync, serializeCatalog,
} from '../../scripts/sync-projects/lib.js';

/* Unit tests for the projects sync helpers. Repo names are made up. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PAGES = 'https://tdouillard.github.io/';

const project = (id, repo, url = null) => ({
  id, name: id, description: { en: 'x', fr: 'x', de: 'x' }, repo, url, kind: 'tool', icon: 'app',
});
const repo = (name, extra = {}) => ({
  name, fork: false, archived: false, private: false, hasBadge: true, pagesBuilt: false,
  comment: {}, description: '', topics: [], language: null, ...extra,
});
const catalogWith = (...projects) => ({ apps: [{ id: 'notes', kind: 'app', repo: 'notes-app' }], projects });

test('hasHubBadge finds the Hub link as a markdown link or an href', () => {
  assert.equal(hasHubBadge(`# Pixel Farm\n\n${BADGE}\n`), true);
  assert.equal(hasHubBadge('<a href="https://hub.tdouillard.fr/"><img alt="Hub"></a>'), true);
  assert.equal(hasHubBadge("<a href='https://hub.tdouillard.fr'>Hub</a>"), true);
  assert.equal(hasHubBadge('[Hub](HTTPS://HUB.TDOUILLARD.FR/)'), true);
  assert.equal(hasHubBadge('[![Hub](https://img.shields.io/badge/x)](https://hub.tdouillard.fr/)'), true);
  assert.equal(hasHubBadge('[Hub](https://tdouillard.github.io/hub/)'), true);
  assert.equal(hasHubBadge('<a href="https://tdouillard.github.io/hub">Hub</a>'), true);
  assert.equal(BADGE.includes('](https://tdouillard.github.io/hub/)'), true);
});

test('hasHubBadge is false without a Hub link, and for a missing README', () => {
  assert.equal(hasHubBadge('# Pixel Farm\n\nSee https://tdouillard.github.io/pixel-farm/'), false);
  assert.equal(hasHubBadge('[Hub](https://hub.tdouillard.fr.example.com/)'), false);
  assert.equal(hasHubBadge('[Hub](https://tdouillard.github.io/hub-tools/)'), false);
  assert.equal(hasHubBadge('[Pages](https://tdouillard.github.io/pixel-farm/)'), false);
  assert.equal(hasHubBadge(null), false);
  assert.equal(hasHubBadge(undefined), false);
});

test('parseHubComment reads quoted and bare values', () => {
  const readme = '# Star Dash\n<!-- hub: kind=game icon=swords name="Star Dash Deluxe" en="Auto-battler in the browser" fr="Auto-battler dans le navigateur" de="Auto-Battler im Browser" -->';
  assert.deepEqual(parseHubComment(readme), {
    kind: 'game',
    icon: 'swords',
    name: 'Star Dash Deluxe',
    en: 'Auto-battler in the browser',
    fr: 'Auto-battler dans le navigateur',
    de: 'Auto-Battler im Browser',
  });
  assert.deepEqual(parseHubComment('<!--hub: id=pixel kind=tool-->'), { id: 'pixel', kind: 'tool' });
});

test('parseHubComment ignores unknown keys and reads only the first comment', () => {
  assert.deepEqual(parseHubComment('<!-- hub: color=red kind=tool -->\n<!-- hub: kind=game -->'), { kind: 'tool' });
});

test('parseHubComment returns {} when there is no comment', () => {
  assert.deepEqual(parseHubComment('# Pixel Farm'), {});
  assert.deepEqual(parseHubComment(null), {});
});

test('pagesUrl builds the GitHub Pages url of a repo', () => {
  assert.equal(pagesUrl('pixel-farm'), 'https://tdouillard.github.io/pixel-farm/');
  assert.equal(pagesUrl('pixel-farm', 'someone'), 'https://someone.github.io/pixel-farm/');
});

test('titleFromRepo turns a repo name into a title', () => {
  assert.equal(titleFromRepo('pixel-farm'), 'Pixel Farm');
  assert.equal(titleFromRepo('star_dash-2'), 'Star Dash 2');
});

test('slugId takes the first word and skips taken ids', () => {
  assert.equal(slugId('pixel-farm', new Set()), 'pixel');
  assert.equal(slugId('pixel-farm', new Set(['pixel'])), 'pixelfarm');
  assert.equal(slugId('pixel-farm-two', new Set(['pixel', 'pixelfarm'])), 'pixelfarmtwo');
  assert.equal(slugId('pixel-farm', new Set(['pixel', 'pixelfarm'])), 'pixel2');
  assert.equal(slugId('pixel-farm', new Set(['pixel', 'pixelfarm', 'pixel2'])), 'pixel3');
  assert.equal(slugId('Pixel2_Go', new Set()), 'pixel');
});

test('guessMeta tells a game from a tool and picks the icon from the keywords', () => {
  assert.deepEqual(guessMeta({ name: 'space-race', description: 'A quiz about space', topics: [], language: 'TypeScript' }), { kind: 'game', icon: 'quiz' });
  assert.deepEqual(guessMeta({ name: 'find-duplicates', description: 'Find duplicate photos', topics: ['cli'] }), { kind: 'tool', icon: 'search' });
});

test('guessMeta falls back to the app icon, and a display word is not a game', () => {
  assert.deepEqual(guessMeta({ name: 'markdown-notes', description: 'Display notes', topics: [] }), { kind: 'tool', icon: 'app' });
});

test('buildEntry takes the hub comment over the model meta', () => {
  const repoInfo = {
    name: 'pixel-farm', description: 'Farm game', topics: [], language: 'JavaScript', pagesBuilt: true,
    comment: { name: 'Pixel Farm Deluxe', kind: 'tool', icon: 'grid', en: 'Comment EN', fr: 'Commentaire FR' },
  };
  const meta = { name: 'Meta name', kind: 'game', icon: 'quiz', description: { en: 'Meta EN', fr: 'Meta FR', de: 'Meta DE' } };
  const entry = buildEntry(repoInfo, { takenIds: new Set(), icons: ICONS, meta });
  assert.equal(entry.name, 'Pixel Farm Deluxe');
  assert.equal(entry.kind, 'tool');
  assert.equal(entry.icon, 'grid');
  assert.deepEqual(entry.description, { en: 'Comment EN', fr: 'Commentaire FR', de: 'Meta DE' });
});

test('buildEntry uses the model meta where the comment is silent', () => {
  const repoInfo = { name: 'pixel-farm', description: '', topics: [], pagesBuilt: true, comment: { name: 'Pixel Farm Deluxe' } };
  const description = { en: 'Grow pixels', fr: 'Faites pousser des pixels', de: 'Pixel wachsen lassen' };
  const entry = buildEntry(repoInfo, {
    takenIds: new Set(), icons: ICONS, meta: { name: 'Other', kind: 'game', icon: 'quiz', description },
  });
  assert.equal(entry.name, 'Pixel Farm Deluxe');
  assert.equal(entry.kind, 'game');
  assert.equal(entry.icon, 'quiz');
  assert.deepEqual(entry.description, description);
  assert.equal(entry.url, 'https://tdouillard.github.io/pixel-farm/');
});

test('buildEntry without comment or meta uses the repo name, the GitHub description and the guess', () => {
  const entry = buildEntry(
    { name: 'space-race', description: 'A quiz about space', topics: [], pagesBuilt: false },
    { takenIds: new Set(['space']), icons: ICONS },
  );
  assert.deepEqual(Object.keys(entry), ['id', 'name', 'description', 'repo', 'url', 'kind', 'icon']);
  assert.deepEqual(entry, {
    id: 'spacerace',
    name: 'Space Race',
    description: { en: 'A quiz about space', fr: 'A quiz about space', de: 'A quiz about space' },
    repo: 'space-race',
    url: null,
    kind: 'game',
    icon: 'quiz',
  });
});

test('buildEntry drops an invalid kind or icon and falls through to the next source', () => {
  const repoInfo = {
    name: 'space-race', description: 'A quiz about space', topics: [], pagesBuilt: false,
    comment: { icon: 'nope', kind: 'movie' },
  };
  const fromGuess = buildEntry(repoInfo, {
    takenIds: new Set(), icons: ICONS, meta: { kind: 'film', icon: 'not-an-icon' },
  });
  assert.equal(fromGuess.kind, 'game');
  assert.equal(fromGuess.icon, 'quiz');

  const fromMeta = buildEntry({ ...repoInfo, comment: { icon: 'nope' } }, {
    takenIds: new Set(), icons: ICONS, meta: { kind: 'tool', icon: 'trophy' },
  });
  assert.equal(fromMeta.kind, 'tool');
  assert.equal(fromMeta.icon, 'trophy');
});

test('validateEntry accepts a complete entry and reports each broken field', () => {
  const good = {
    id: 'pixel', name: 'Pixel Farm', description: { en: 'a', fr: 'b', de: 'c' },
    repo: 'pixel-farm', url: 'https://tdouillard.github.io/pixel-farm/', kind: 'game', icon: 'quiz',
  };
  assert.deepEqual(validateEntry(good, ICONS), []);
  assert.deepEqual(validateEntry({ ...good, url: null }, ICONS), []);
  assert.ok(validateEntry({ ...good, kind: 'movie' }, ICONS).length > 0);
  assert.ok(validateEntry({ ...good, icon: 'nope' }, ICONS).length > 0);
  assert.ok(validateEntry({ ...good, description: { en: 'a', fr: '', de: 'c' } }, ICONS).length > 0);
  assert.ok(validateEntry({ ...good, url: 'https://elsewhere.example.com/' }, ICONS).length > 0);
  assert.ok(validateEntry({ ...good, name: '' }, ICONS).length > 0);
});

test('planSync adds a listed repo that has no project yet', () => {
  const plan = planSync({ catalog: catalogWith(), repos: [repo('space-race')] });
  assert.deepEqual(plan.add.map((r) => r.name), ['space-race']);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.update, []);
});

test('planSync never adds private, forked, archived, badge-less or app repos', () => {
  const repos = [
    repo('secret-game', { private: true }),
    repo('forked-game', { fork: true }),
    repo('old-game', { archived: true }),
    repo('quiet-game', { hasBadge: false }),
    repo('notes-app'),
  ];
  assert.deepEqual(planSync({ catalog: catalogWith(), repos }).add, []);
});

test('planSync removes entries whose repo is gone, archived, private, forked or lost its badge', () => {
  const catalog = catalogWith(
    project('gone', 'deleted-game'),
    project('arch', 'old-game'),
    project('priv', 'secret-game'),
    project('fork', 'forked-game'),
    project('nobadge', 'quiet-game'),
    project('keep', 'pixel-farm'),
  );
  const repos = [
    repo('old-game', { archived: true }),
    repo('secret-game', { private: true }),
    repo('forked-game', { fork: true }),
    repo('quiet-game', { hasBadge: false }),
    repo('pixel-farm'),
  ];
  const plan = planSync({ catalog, repos });
  assert.deepEqual(plan.remove, ['gone', 'arch', 'priv', 'fork', 'nobadge']);
  assert.deepEqual(plan.add, []);
  assert.deepEqual(plan.update, []);
});

test('planSync updates only the url when Pages appears or disappears', () => {
  const catalog = catalogWith(project('pixel', 'pixel-farm', null), project('space', 'space-race', `${PAGES}space-race/`));
  const repos = [repo('pixel-farm', { pagesBuilt: true }), repo('space-race', { pagesBuilt: false })];
  const plan = planSync({ catalog, repos });
  assert.deepEqual(plan.update, [
    { id: 'pixel', repo: 'pixel-farm', url: `${PAGES}pixel-farm/` },
    { id: 'space', repo: 'space-race', url: null },
  ]);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.add, []);
});

test('planSync does not report an entry that is already right', () => {
  const catalog = catalogWith(project('pixel', 'pixel-farm', `${PAGES}pixel-farm/`));
  const plan = planSync({ catalog, repos: [repo('pixel-farm', { pagesBuilt: true })] });
  assert.deepEqual(plan.update, []);
});

test('planSync follows a renamed repo when the new name is listed', () => {
  const catalog = catalogWith(project('pixel', 'pixel-farm', null));
  const repos = [repo('pixel-garden', { pagesBuilt: true })];
  const plan = planSync({ catalog, repos, renames: { 'pixel-farm': 'pixel-garden' } });
  assert.deepEqual(plan.update, [{ id: 'pixel', repo: 'pixel-garden', url: `${PAGES}pixel-garden/` }]);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.add, []);
});

test('planSync removes a renamed entry whose new name is not listed', () => {
  const catalog = catalogWith(project('pixel', 'pixel-farm'));
  const plan = planSync({
    catalog, repos: [repo('pixel-garden', { private: true })], renames: { 'pixel-farm': 'pixel-garden' },
  });
  assert.deepEqual(plan.remove, ['pixel']);
  assert.deepEqual(plan.update, []);
  assert.deepEqual(plan.add, []);
});

test('applySync removes, updates and appends without touching the input or the apps', () => {
  const catalog = {
    apps: [{ id: 'notes', kind: 'app', repo: 'notes-app' }],
    projects: [project('gone', 'old-game'), project('pixel', 'pixel-farm', null)],
  };
  const before = structuredClone(catalog);
  const plan = { add: [], remove: ['gone'], update: [{ id: 'pixel', repo: 'pixel-farm', url: `${PAGES}pixel-farm/` }] };
  const next = applySync(catalog, plan, [project('space', 'space-race', null)]);

  assert.deepEqual(catalog, before);
  assert.deepEqual(next.apps, before.apps);
  assert.notEqual(next.apps, catalog.apps);
  assert.deepEqual(next.projects.map((p) => p.id), ['pixel', 'space']);
  assert.equal(next.projects[0].url, `${PAGES}pixel-farm/`);
});

test('serializeCatalog round-trips the real apps.json', () => {
  const input = JSON.parse(readFileSync(join(ROOT, 'apps.json'), 'utf8'));
  const text = serializeCatalog(input);
  assert.ok(text.endsWith('\n'));
  assert.deepEqual(JSON.parse(text), input);
});

test('serializeCatalog writes each project on exactly one line', () => {
  const input = JSON.parse(readFileSync(join(ROOT, 'apps.json'), 'utf8'));
  const lines = serializeCatalog(input).split('\n');
  const start = lines.indexOf('  "projects": [');
  const end = lines.indexOf('  ]', start);
  const projectLines = lines.slice(start + 1, end);
  assert.equal(projectLines.length, input.projects.length);
  projectLines.forEach((line, i) => {
    assert.deepEqual(JSON.parse(line.replace(/,$/, '')), input.projects[i]);
  });
});

test('serializeCatalog uses the apps.json layout', () => {
  const catalog = {
    apps: [{ id: 'notes', kind: 'app', name: { en: 'Notes', fr: 'Notes', de: 'Notizen' } }],
    projects: [{
      id: 'pixel', name: 'Pixel', description: { en: 'A game', fr: 'Un jeu', de: 'Ein Spiel' },
      repo: 'pixel-farm', url: null, kind: 'game', icon: 'swords',
    }],
  };
  assert.equal(serializeCatalog(catalog), [
    '{',
    '  "apps": [',
    '    {',
    '      "id": "notes",',
    '      "kind": "app",',
    '      "name": { "en": "Notes", "fr": "Notes", "de": "Notizen" }',
    '    }',
    '  ],',
    '  "projects": [',
    '    { "id": "pixel", "name": "Pixel", "description": { "en": "A game", "fr": "Un jeu", "de": "Ein Spiel" }, "repo": "pixel-farm", "url": null, "kind": "game", "icon": "swords" }',
    '  ]',
    '}',
    '',
  ].join('\n'));
  assert.equal(serializeCatalog({ apps: [], projects: [] }), '{\n  "apps": [],\n  "projects": []\n}\n');
});

test('a badge or a hub comment inside code is an example, not a listing', () => {
  const readme = `# Docs\n\nShow it like this:\n\n\`\`\`md\n${BADGE}\n<!-- hub: kind=game icon=swords -->\n\`\`\`\n\nOr inline: \`${BADGE}\`\n`;
  assert.equal(hasHubBadge(readme), false);
  assert.deepEqual(parseHubComment(readme), {});
  assert.equal(hasHubBadge(`${readme}\n${BADGE}\n`), true);
});

test('the hub repo itself is never added, even with the badge', () => {
  assert.deepEqual(planSync({ catalog: catalogWith(), repos: [repo('hub')] }).add, []);
});
