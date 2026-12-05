/* Test registry: fake apps and projects. Served in place of apps.json by the e2e fake, and passed to the pure
   functions by the unit tests. Nothing here is a real app: the ids, hosts and client ids are invented. */

export const ALPHA = {
  id: 'alpha',
  kind: 'app',
  name: { en: 'Alpha', fr: 'Alpha', de: 'Alpha' },
  description: { en: 'First test app', fr: 'Première appli de test', de: 'Erste Test-App' },
  icon: 'receipt',
  url: 'https://alpha.example.test/',
  repo: 'alpha-app',
  oauthClientId: 'client-alpha',
  hostsAccessAdmin: true,
};

export const BETA = {
  id: 'beta',
  kind: 'app',
  name: { en: 'Beta', fr: 'Bêta', de: 'Beta' },
  description: { en: 'Second test app', fr: 'Deuxième appli de test', de: 'Zweite Test-App' },
  icon: 'book',
  url: 'https://beta.example.test/',
  repo: 'beta-app',
  oauthClientId: 'client-beta',
};

/* A third app: used by the tests that add an app to the registry and check that nothing else changes. */
export const GAMMA = {
  id: 'gamma',
  kind: 'app',
  name: { en: 'Gamma', fr: 'Gamma', de: 'Gamma' },
  description: { en: 'Third test app', fr: 'Troisième appli de test', de: 'Dritte Test-App' },
  icon: 'key',
  url: 'https://gamma.example.test/',
  repo: 'gamma-app',
  oauthClientId: 'client-gamma',
};

export const TEST_PROJECTS = [
  {
    id: 'pages-tool', name: 'Pages tool', repo: 'pages-tool', url: 'https://pages-tool.example.test/', kind: 'tool', icon: 'apple',
    description: { en: 'A tool with a Pages site', fr: 'Un outil avec un site Pages', de: 'Ein Tool mit Pages-Seite' },
  },
  {
    id: 'bare-tool', name: 'Bare tool', repo: 'bare-tool', url: null, kind: 'tool', icon: 'grid',
    description: { en: 'A tool without a site', fr: 'Un outil sans site', de: 'Ein Tool ohne Seite' },
  },
  {
    id: 'bare-game', name: 'Bare game', repo: 'bare-game', url: null, kind: 'game', icon: 'quiz',
    description: { en: 'A game without a site', fr: 'Un jeu sans site', de: 'Ein Spiel ohne Seite' },
  },
  {
    id: 'pages-game', name: 'Pages game', repo: 'pages-game', url: 'https://pages-game.example.test/', kind: 'game', icon: 'heart',
    description: { en: 'A game with a Pages site', fr: 'Un jeu avec un site Pages', de: 'Ein Spiel mit Pages-Seite' },
  },
];

export const TEST_REGISTRY = { apps: [ALPHA, BETA], projects: TEST_PROJECTS };

/* The test registry with `apps` in place of the two test apps (projects unchanged). */
export const registryWithApps = (apps) => ({ apps, projects: TEST_PROJECTS });

/* The consent config (what src/oauthConsent.js reads): the registry's apps and the dev hosts. */
export const TEST_CFG = { apps: TEST_REGISTRY.apps, devRedirectHosts: ['localhost', '127.0.0.1'] };
