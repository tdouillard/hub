import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/* Local static server for development and the e2e tests. Serves only what GitHub Pages would publish. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = [
  /^\/(index\.html|config\.js|apps\.json)$/,
  /^\/oauth\/consent\/index\.html$/,
  /^\/admin\/index\.html$/,
  /^\/signout\/index\.html$/,
  /^\/account\/index\.html$/,
  /^\/welcome\/index\.html$/,
  /^\/(src|styles|vendor|kit)\//,
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

export function resolvePath(pathname) {
  if (pathname === '/') return '/index.html';
  if (pathname === '/oauth/consent' || pathname === '/oauth/consent/') return '/oauth/consent/index.html';
  if (pathname === '/admin' || pathname === '/admin/') return '/admin/index.html';
  if (pathname === '/signout' || pathname === '/signout/') return '/signout/index.html';
  if (pathname === '/account' || pathname === '/account/') return '/account/index.html';
  if (pathname === '/welcome' || pathname === '/welcome/') return '/welcome/index.html';
  return pathname;
}

export function createStaticServer(root = ROOT) {
  return createServer(async (req, res) => {
    const path = resolvePath(decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    const file = normalize(join(root, path));
    if (!file.startsWith(root) || !PUBLIC.some((re) => re.test(path))) {
      res.writeHead(404).end('Not found');
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3020;
  createStaticServer().listen(port, () => console.log(`http://localhost:${port}`));
}
