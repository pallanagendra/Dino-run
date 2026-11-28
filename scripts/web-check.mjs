#!/usr/bin/env node
/**
 * Checks dist/ after scripts/web-build.mjs, before anything is deployed.
 * Fails the pipeline on a broken game script, a leaked debug hook, missing files,
 * or the wrong search-engine settings for the environment.
 *
 *   OUT_DIR  folder to check (default: dist)
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.OUT_DIR || 'dist');
const problems = [];
const ok = (msg) => console.log(`✔ ${msg}`);
const bad = (msg) => { problems.push(msg); console.error(`✖ ${msg}`); };
const read = async (name) => {
  try { return await readFile(path.join(OUT, name), 'utf8'); } catch { bad(`${name} is missing (run scripts/web-build.mjs first)`); return ''; }
};

const info = JSON.parse((await read('build-info.json')) || '{}');
const html = await read('index.html');
const isProd = info.env === 'production';
console.log(`Checking ${path.relative(ROOT, OUT) || OUT}: ${info.env || '?'} build ${String(info.sha || '?').slice(0, 7)}`);

// The game page
if (html.includes('<title>Dino Run')) ok('index.html has the Dino Run title'); else bad('index.html has no <title>Dino Run');
const size = html ? (await stat(path.join(OUT, 'index.html'))).size : 0;
if (size > 0 && size < 1_500_000) ok(`index.html is ${(size / 1024).toFixed(0)} KB`); else bad(`index.html is ${size} bytes (expected 1 B – 1.5 MB)`);
if (html.includes('window.__dino')) bad('the #debug test hook is in the game; ship the clean build from www/'); else ok('no debug hook');
if (html.includes(`name="dino-build" content="${info.sha}"`)) ok('build stamp matches build-info.json'); else bad('build stamp in index.html does not match build-info.json');

// Every inline script must at least parse
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
if (!scripts.length) bad('no inline game script found');
scripts.forEach((code, i) => {
  try { new vm.Script(code, { filename: `index.html <script #${i + 1}>` }); ok(`script #${i + 1} parses (${(code.length / 1024).toFixed(0)} KB)`); }
  catch (err) { bad(`script #${i + 1} has a syntax error: ${err.message}`); }
});

// Environment rules
const noindex = html.includes('<meta name="robots" content="noindex');
const robots = await read('robots.txt');
const headers = await read('_headers');
if (isProd) {
  if (noindex) bad('production must not carry a noindex meta tag'); else ok('production is open to search engines');
  if (/Disallow:\s*\/\s*$/m.test(robots)) bad('production robots.txt blocks everything'); else ok('production robots.txt allows crawling');
  if (html.includes('id="env-badge"')) bad('production must not show the environment badge'); else ok('no environment badge');
} else {
  if (noindex) ok(`${info.env} carries noindex`); else bad(`${info.env} must carry a noindex meta tag`);
  if (/Disallow:\s*\/\s*$/m.test(robots)) ok(`${info.env} robots.txt blocks crawling`); else bad(`${info.env} robots.txt must block crawling`);
  if (headers.includes('X-Robots-Tag: noindex')) ok(`${info.env} sends X-Robots-Tag`); else bad(`${info.env} _headers must send X-Robots-Tag: noindex`);
  if (html.includes('id="env-badge"')) ok('environment badge present'); else bad(`${info.env} must show the environment badge`);
}
if (headers.includes('Content-Security-Policy:')) ok('_headers sets a Content-Security-Policy'); else bad('_headers has no Content-Security-Policy');
if ((await read('404.html')).includes('<title>')) ok('404.html present');

if (problems.length) {
  console.error(`::error::${problems.length} check(s) failed: ${problems.join(' | ')}`);
  process.exit(1);
}
console.log('\nAll checks passed.');
