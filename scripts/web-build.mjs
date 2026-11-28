#!/usr/bin/env node
/**
 * Builds the web version of the game into dist/ for one environment.
 *
 * The game itself is www/index.html, the same file the iOS and Android apps bundle.
 * This script never changes www/: it copies the game and adds only what differs per environment.
 *
 *   dev         "DEV" badge, (dev) in the tab title, search engines blocked
 *   production  no badge, search engines allowed, canonical link + sitemap when SITE_URL is set
 *
 * Environment variables:
 *   SITE_ENV    local | dev | production   (default: local)
 *   SITE_URL    public address of this environment, e.g. https://games.dino.pegboard.page (optional)
 *   GITHUB_SHA  commit being built (GitHub Actions sets it; BUILD_SHA also works)
 *   OUT_DIR     output folder (default: dist)
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.OUT_DIR || 'dist');
const ENVIRONMENTS = ['local', 'dev', 'production'];
const env = process.env.SITE_ENV || 'local';
const isProd = env === 'production';
const siteUrl = (process.env.SITE_URL || '').trim().replace(/\/+$/, '');
const sha = process.env.GITHUB_SHA || process.env.BUILD_SHA || 'local';
const builtAt = new Date().toISOString();

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

if (!ENVIRONMENTS.includes(env)) fail(`SITE_ENV must be one of ${ENVIRONMENTS.join(', ')}, got "${env}"`);
if (siteUrl && !/^https:\/\/[^/\s]+$/.test(siteUrl)) fail(`SITE_URL must look like https://games.example.com (no path), got "${siteUrl}"`);

const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
let html = await readFile(path.join(ROOT, 'www/index.html'), 'utf8');
for (const marker of ['<title>Dino Run</title>', '</head>', '<body>']) {
  if (!html.includes(marker)) fail(`www/index.html no longer contains ${marker}; update scripts/web-build.mjs to match.`);
}

const description = 'Dino Run: a calm 2D runner for kids and grown-ups. Hop the hurdles, catch the stars. Plays in your browser, no sign-up, nothing collected.';
const head = [
  `<meta name="description" content="${esc(description)}">`,
  `<meta name="dino-build" content="${esc(sha)}" data-env="${env}">`,
  isProd ? '' : '<meta name="robots" content="noindex, nofollow">',
  isProd && siteUrl ? `<link rel="canonical" href="${esc(siteUrl)}/">` : '',
  '<meta property="og:title" content="Dino Run">',
  `<meta property="og:description" content="${esc(description)}">`,
  siteUrl ? `<meta property="og:url" content="${esc(siteUrl)}/">` : '',
].filter(Boolean).join('\n');

const label = { local: 'LOCAL', dev: 'DEV' }[env];
const badge = isProd ? '' : `<div id="env-badge" role="note" aria-label="${label} build, not the live game" style="position:fixed;left:50%;bottom:max(6px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:50;pointer-events:none;padding:3px 10px;border-radius:999px;background:rgba(255,122,92,.92);color:#fff;font:600 11px/1.4 system-ui,sans-serif;letter-spacing:.03em">${label} · ${esc(sha.slice(0, 7))} · not the live game</div>`;

html = html
  .replace('<title>Dino Run</title>', isProd ? '<title>Dino Run</title>' : `<title>Dino Run (${env})</title>`)
  .replace('</head>', `${head}\n</head>`)
  .replace('<body>', `<body>\n${badge}`);

const notFound = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Page not found · Dino Run</title><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#7ec8f7;font:18px/1.5 ui-rounded,system-ui,sans-serif;color:#2b3a55;text-align:center}
main{background:#fffdf6;border-radius:24px;padding:28px 34px;box-shadow:0 9px 0 rgba(43,58,85,.1)}a{color:#e0583b;font-weight:700}</style></head>
<body><main><h1 style="margin:0 0 8px">This page wandered off</h1><p style="margin:0">The game is right here: <a href="/">play Dino Run</a></p></main></body></html>
`;

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'", // the whole game is one inline script
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:", // the Fredoka font is inlined as a data: URI
  "connect-src 'self'",
  "media-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

const headers = `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cache-Control: no-cache
${isProd ? '' : '  X-Robots-Tag: noindex, nofollow\n'}
/build-info.json
  Cache-Control: no-store
`;

const robots = isProd
  ? `User-agent: *\nAllow: /\n${siteUrl ? `\nSitemap: ${siteUrl}/sitemap.xml\n` : ''}`
  : `# ${env} build: keep search engines out\nUser-agent: *\nDisallow: /\n`;

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const out = (name, body) => writeFile(path.join(OUT, name), body);
await out('index.html', html);
await out('404.html', notFound);
await out('_headers', headers);
await out('robots.txt', robots);
if (isProd && siteUrl) {
  await out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${esc(siteUrl)}/</loc><lastmod>${builtAt.slice(0, 10)}</lastmod></url>\n</urlset>\n`);
}
await out('build-info.json', JSON.stringify({ name: 'Dino Run', version: pkg.version, env, sha, builtAt, siteUrl: siteUrl || null }, null, 2) + '\n');

console.log(`✔ Built Dino Run ${pkg.version} for "${env}"${siteUrl ? ` (${siteUrl})` : ''}, build ${sha.slice(0, 7)} → ${path.relative(ROOT, OUT) || OUT}`);
