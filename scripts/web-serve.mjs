#!/usr/bin/env node
// Serves dist/ at http://localhost:8080 so you can try a build before it's deployed.
// Usage: npm run web:dev   (builds for "local", then serves)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.OUT_DIR || 'dist');
const port = Number(process.env.PORT || 8080);
const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let file = decodeURIComponent(url.pathname);
  if (file.endsWith('/')) file += 'index.html';
  const full = path.join(OUT, path.normalize(file));
  if (!full.startsWith(OUT)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(full);
    res.writeHead(200, { 'content-type': types[path.extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404, { 'content-type': types['.html'] }).end(await readFile(path.join(OUT, '404.html')).catch(() => 'Not found'));
  }
}).listen(port, () => console.log(`Serving ${path.relative(ROOT, OUT) || OUT} at http://localhost:${port}  (Ctrl+C to stop)`));
