// Unit tests for the web build. Run: npm test   (node --test, no packages needed)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function build(env, extra = {}) {
  const out = mkdtempSync(path.join(tmpdir(), `dino-${env}-`));
  const vars = { ...process.env, SITE_ENV: env, OUT_DIR: out, BUILD_SHA: 'abc1234def5678', GITHUB_SHA: '', ...extra };
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/web-build.mjs')], { env: vars, stdio: 'pipe' });
  const read = (f) => readFileSync(path.join(out, f), 'utf8');
  const check = () => execFileSync(process.execPath, [path.join(ROOT, 'scripts/web-check.mjs')], { env: vars, stdio: 'pipe' }).toString();
  return { out, read, check, done: () => rmSync(out, { recursive: true, force: true }) };
}

test('dev build is marked and hidden from search engines', () => {
  const b = build('dev');
  try {
    const html = b.read('index.html');
    assert.match(html, /<title>Dino Run \(dev\)<\/title>/);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(html, /id="env-badge"[^>]*>DEV · abc1234/);
    assert.match(b.read('robots.txt'), /Disallow: \//);
    assert.match(b.read('_headers'), /X-Robots-Tag: noindex/);
    assert.match(b.check(), /All checks passed/);
  } finally { b.done(); }
});

test('production build is clean and gets a canonical link and sitemap', () => {
  const b = build('production', { SITE_URL: 'https://games.dino.pegboard.page/' });
  try {
    const html = b.read('index.html');
    assert.match(html, /<title>Dino Run<\/title>/);
    assert.doesNotMatch(html, /noindex/);
    assert.doesNotMatch(html, /env-badge/);
    assert.match(html, /<link rel="canonical" href="https:\/\/games\.dino\.pegboard\.page\/">/);
    assert.match(b.read('sitemap.xml'), /<loc>https:\/\/games\.dino\.pegboard\.page\/<\/loc>/);
    assert.match(b.read('robots.txt'), /Allow: \/[\s\S]*Sitemap: https:\/\/games\.dino\.pegboard\.page\/sitemap\.xml/);
    assert.equal(JSON.parse(b.read('build-info.json')).sha, 'abc1234def5678');
    assert.match(b.check(), /All checks passed/);
  } finally { b.done(); }
});

test('the game script is copied unchanged from www/', () => {
  const b = build('production');
  try {
    const src = readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
    const script = (s) => s.slice(s.indexOf('<script>'), s.lastIndexOf('</script>'));
    assert.equal(script(b.read('index.html')), script(src));
  } finally { b.done(); }
});

test('a bad SITE_ENV or SITE_URL stops the build', () => {
  assert.throws(() => build('staging'));
  assert.throws(() => build('production', { SITE_URL: 'games.dino.pegboard.page' }));
});
