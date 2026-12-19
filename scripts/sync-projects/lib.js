/* Pure helpers for the projects sync (no I/O). Used by sync.js and add-badges.js. */

export const OWNER = 'tdouillard';
export const HUB_REPO = 'hub';
export const HUB_URL = 'https://hub.tdouillard.fr/';
// The badge links to the GitHub Pages address of the Hub, which redirects to HUB_URL (CNAME).
export const HUB_PAGES_URL = 'https://tdouillard.github.io/hub/';
export const BADGE = `[![Hub](https://img.shields.io/badge/listed%20on-Hub-5b6cff)](${HUB_PAGES_URL})`;
export const KINDS = ['tool', 'game'];
export const LANGS = ['en', 'fr', 'de'];

// A markdown link or an href to the Hub (any case): its custom domain or its GitHub Pages address.
const HUB_LINK_RE = /(\]\(|href=["'])https:\/\/(hub\.tdouillard\.fr|tdouillard\.github\.io\/hub)(?=[/?#)"'\s])/i;
const COMMENT_RE = /<!--\s*hub:([\s\S]*?)-->/;
const ATTR_RE = /([a-z]+)=(?:"([^"]*)"|([^\s"]+))/g;
const COMMENT_KEYS = ['id', 'name', 'kind', 'icon', ...LANGS];

// Keyword rules for the icon, first match wins. Word starts only, so "display" is not "play".
const ICON_RULES = [
  [/\bcrossword/, 'crossword'],
  [/\bquiz/, 'quiz'],
  [/\b(tetris|block|brick)/, 'blocks'],
  [/\b(battl|sword|fight)/, 'swords'],
  [/\b(sport|league|tournament|champion|score)/, 'trophy'],
  [/\b(escape|key|treasure)/, 'key'],
  [/\b(gift|present|birthday|wish)/, 'gift'],
  [/\b(heart|love|couple|dating)/, 'heart'],
  [/\b(search|find|seek)/, 'search'],
  [/\b(bracket|sudoku|grid)/, 'grid'],
  [/\b(book|comic|novel|reading)/, 'book'],
  [/\b(food|meal|diet|recipe|nutrition|weight)/, 'apple'],
];
const GAME_RE = /\b(game|quiz|puzzle|battl|play|escape|tetris|crossword|bracket|arcade)/;

const valid = (v) => typeof v === 'string' && v.trim() !== '';
const hasEveryLang = (o) => LANGS.every((lang) => valid(o?.[lang]));
const clean = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
// Fenced code blocks and inline code are examples (like the Hub's own README), not a badge or a comment.
const prose = (readme) => (typeof readme === 'string' ? readme : '').replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');

// True when the README links to the Hub (markdown link or href), outside code.
export function hasHubBadge(readme) {
  return HUB_LINK_RE.test(prose(readme));
}

// The first `<!-- hub: ... -->` comment outside code -> { id?, name?, kind?, icon?, en?, fr?, de? }, else {}.
export function parseHubComment(readme) {
  const block = COMMENT_RE.exec(prose(readme));
  const out = {};
  if (!block) return out;
  for (const [, key, quoted, bare] of block[1].matchAll(ATTR_RE)) {
    const value = quoted ?? bare;
    if (COMMENT_KEYS.includes(key) && value) out[key] = value;
  }
  return out;
}

export function pagesUrl(repo, owner = OWNER) {
  return `https://${owner}.github.io/${repo}/`;
}

// 'abyssal-pantheon' -> 'Abyssal Pantheon'
export function titleFromRepo(repo) {
  return String(repo ?? '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

// Lowercase letters of the first segment, else of the first 2, 3... segments, else the stem plus 2, 3...
export function slugId(repo, takenIds = new Set()) {
  const parts = String(repo).split(/[-_]/);
  let stem = '';
  for (let n = 1; n <= parts.length; n++) {
    const candidate = clean(parts.slice(0, n).join(''));
    if (!candidate) continue;
    if (!takenIds.has(candidate)) return candidate;
    if (!stem) stem = candidate;
  }
  if (!stem) stem = 'project';
  for (let i = 2; ; i++) {
    const candidate = `${stem}${i}`;
    if (!takenIds.has(candidate)) return candidate;
  }
}

// Kind and icon guessed from the keywords of name, description and topics. The language is not used.
export function guessMeta({ name, description, topics }) {
  const text = [name, description, ...(topics ?? [])].join(' ').toLowerCase();
  const kind = GAME_RE.test(text) ? 'game' : 'tool';
  const icon = ICON_RULES.find(([re]) => re.test(text))?.[1] ?? 'app';
  return { kind, icon };
}

// Per field: hub comment > model meta > fallback. Invalid kind or icon falls through to the next source.
export function buildEntry(repoInfo, { takenIds = new Set(), icons, meta = {} }) {
  const comment = repoInfo.comment ?? {};
  const guess = guessMeta(repoInfo);
  const isKind = (k) => KINDS.includes(k);
  const isIcon = (i) => typeof i === 'string' && Object.hasOwn(icons, i);

  const name = [comment.name, meta.name].find(valid)?.trim() ?? titleFromRepo(repoInfo.name);
  const kind = [comment.kind, meta.kind, guess.kind].find(isKind);
  const icon = [comment.icon, meta.icon, guess.icon].find(isIcon) ?? 'app';
  const id = valid(comment.id) && /^[a-z0-9]+$/.test(comment.id) && !takenIds.has(comment.id)
    ? comment.id
    : slugId(repoInfo.name, takenIds);

  const fallback = valid(repoInfo.description) ? repoInfo.description.trim() : name;
  const description = Object.fromEntries(
    LANGS.map((lang) => [lang, [comment[lang], meta.description?.[lang], fallback].find(valid).trim()]),
  );
  const url = repoInfo.pagesBuilt ? pagesUrl(repoInfo.name) : null;

  return { id, name, description, repo: repoInfo.name, url, kind, icon };
}

// Same rules as the projects checks in tests/unit/apps.test.js. -> error strings, [] when valid.
export function validateEntry(entry, icons) {
  const e = entry ?? {};
  const errors = [];
  if (!valid(e.id)) errors.push('id missing');
  if (!valid(e.repo)) errors.push('repo missing');
  if (!(valid(e.name) || hasEveryLang(e.name))) errors.push('name must be a string or en/fr/de');
  if (!hasEveryLang(e.description)) errors.push('description must have en/fr/de');
  if (!KINDS.includes(e.kind)) errors.push(`kind ${e.kind} is not one of ${KINDS.join(', ')}`);
  if (!(typeof e.icon === 'string' && Object.hasOwn(icons, e.icon))) errors.push(`icon ${e.icon} is not in ICONS`);
  if (e.url !== null && e.url !== pagesUrl(e.repo)) errors.push(`url must be null or ${pagesUrl(e.repo)}`);
  return errors;
}

// Compares the catalog projects with the full repo listing. -> { add, remove, update }.
export function planSync({ catalog, repos, renames = {}, owner = OWNER }) {
  // The Hub repo itself is never a project.
  const appRepos = new Set([HUB_REPO, ...(catalog.apps ?? []).map((a) => a.repo)]);
  const listed = new Map();
  for (const r of repos) {
    if (!r.private && !r.fork && !r.archived && r.hasBadge && !appRepos.has(r.name)) listed.set(r.name, r);
  }
  const urlFor = (r) => (r.pagesBuilt ? pagesUrl(r.name, owner) : null);

  const referenced = new Set(catalog.projects.map((p) => p.repo));
  const remove = [];
  const update = [];
  for (const p of catalog.projects) {
    let target = listed.get(p.repo);
    if (!target && Object.hasOwn(renames, p.repo) && renames[p.repo] !== p.repo) {
      target = listed.get(renames[p.repo]);
      if (target) referenced.add(target.name);
    }
    if (!target) {
      remove.push(p.id);
      continue;
    }
    const url = urlFor(target);
    if (target.name !== p.repo || url !== p.url) update.push({ id: p.id, repo: target.name, url });
  }

  const add = [...listed.values()].filter((r) => !referenced.has(r.name));
  return { add, remove, update };
}

// New catalog: removed projects dropped, updates applied, new entries appended. The input is not mutated.
export function applySync(catalog, plan, newEntries = []) {
  const next = structuredClone(catalog);
  const removed = new Set(plan.remove);
  const updates = new Map(plan.update.map((u) => [u.id, u]));
  const kept = next.projects
    .filter((p) => !removed.has(p.id))
    .map((p) => {
      const u = updates.get(p.id);
      return u ? { ...p, repo: u.repo, url: u.url } : p;
    });
  next.projects = [...kept, ...structuredClone(newEntries)];
  return next;
}

// Inline JSON: `{ "k": v }`, `[a, b]`, `{}`.
function inline(v) {
  if (Array.isArray(v)) return `[${v.map((x) => inline(x)).join(', ')}]`;
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v);
    if (entries.length === 0) return '{}';
    return `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }`;
  }
  return JSON.stringify(v);
}

// One app as multi-line lines: each key on its own line.
function appLines(app) {
  const entries = Object.entries(app);
  return [
    '    {',
    ...entries.map(([k, v], i) => `      ${JSON.stringify(k)}: ${inline(v)}${i < entries.length - 1 ? ',' : ''}`),
    '    }',
  ];
}

// `  "key": [` + items (a comma after each but the last) + `  ]`. Items are arrays of lines.
function blockLines(key, items, render) {
  if (items.length === 0) return [`  ${JSON.stringify(key)}: []`];
  const body = items.flatMap((item, i) => {
    const lines = render(item);
    return i < items.length - 1 ? [...lines.slice(0, -1), `${lines.at(-1)},`] : lines;
  });
  return [`  ${JSON.stringify(key)}: [`, ...body, '  ]'];
}

// The catalog as apps.json text: apps multi-line, every project on one line.
export function serializeCatalog(catalog) {
  const keys = Object.keys(catalog);
  const blocks = keys.map((key) => {
    const value = catalog[key];
    if (Array.isArray(value) && key === 'apps') return blockLines(key, value, appLines);
    if (Array.isArray(value) && key === 'projects') return blockLines(key, value, (p) => [`    ${inline(p)}`]);
    return [`  ${JSON.stringify(key)}: ${inline(value)}`];
  });
  const lines = ['{'];
  blocks.forEach((block, i) => {
    if (i < blocks.length - 1) lines.push(...block.slice(0, -1), `${block.at(-1)},`);
    else lines.push(...block);
  });
  lines.push('}');
  return `${lines.join('\n')}\n`;
}
