#!/usr/bin/env node
/**
 * After a deploy: open the live address and make sure it serves the build we just deployed.
 * Usage: node scripts/smoke.mjs https://dev.dino-run-9p9.pages.dev
 * Adapted from the pegboard repo's smoke test.
 *
 * A brand-new Pages project needs a few minutes before dev.<project>.pages.dev gets its
 * HTTPS certificate, so the first check keeps retrying for up to SMOKE_WAIT_SECONDS
 * (default 600 = 10 minutes).
 */
import { readFile } from 'node:fs/promises';

const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!base) {
  console.log('No URL given, skipping smoke test.');
  process.exit(0);
}

const waitSeconds = Number(process.env.SMOKE_WAIT_SECONDS || 600);
const info = JSON.parse(await readFile(new URL(`../${process.env.OUT_DIR || 'dist'}/build-info.json`, import.meta.url), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (sha) => (sha ? String(sha).slice(0, 7) : 'unknown');

async function fetchOnce(url) {
  try {
    return { res: await fetch(url, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } }) };
  } catch (err) {
    const c = err?.cause;
    return { error: c?.code || c?.reason || c?.message || err?.message || String(err) };
  }
}
function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

// 1. wait until the address serves the build we just deployed
console.log(`Smoke testing ${base}, expecting build ${short(info.sha)} (${info.env})`);
const deadline = Date.now() + waitSeconds * 1000;
let attempt = 0;
let last = '';
for (;;) {
  attempt++;
  const { res, error } = await fetchOnce(`${base}/build-info.json`);
  if (res?.ok) {
    const live = await res.json().catch(() => null);
    if (live?.sha === info.sha) break;
    last = `still serving build ${short(live?.sha)}`;
  } else {
    last = error || `HTTP ${res.status}`;
  }
  if (Date.now() >= deadline) {
    const tls = /ssl|tls|cert|handshake|EPROTO/i.test(last);
    fail(tls
      ? `${base} has no working HTTPS certificate yet (${last}). On a brand-new Pages project Cloudflare needs a few minutes to issue it. The files are deployed: wait 10 minutes and click "Re-run failed jobs".`
      : `${base} didn't serve build ${short(info.sha)} within ${Math.round(waitSeconds / 60) || waitSeconds + 's'} minutes (last result: ${last}). Check that SITE_URL, if set, points at this environment.`);
  }
  const delay = Math.min(30, 5 * attempt);
  console.log(`  not ready yet (${last}), trying again in ${delay}s`);
  await sleep(delay * 1000);
}
console.log(`✔ live build is ${short(info.sha)} (${info.env})`);

let failed = 0;
const check = (cond, good, badMsg) => { if (cond) console.log(`✔ ${good}`); else { console.error(`✖ ${badMsg}`); failed++; } };

// 2. the game page itself
const page = await fetchOnce(`${base}/`);
const body = page.res?.ok ? await page.res.text() : '';
check(page.res?.ok && body.includes('<title>Dino Run'), 'the game page loads', `the game page returned ${page.error || page.res?.status}`);
check(body.includes(`name="dino-build" content="${info.sha}"`), 'the page is this exact build', 'the page is not this build (cached?)');
const robotsHeader = page.res?.headers.get('x-robots-tag') || '';
if (info.env === 'production') check(!/noindex/i.test(robotsHeader) && !body.includes('content="noindex'), 'production is open to search engines', 'production is blocking search engines');
else check(/noindex/i.test(robotsHeader) || body.includes('content="noindex'), `${info.env} is hidden from search engines`, `${info.env} is visible to search engines`);

// 3. unknown pages return 404
const missing = await fetchOnce(`${base}/this-page-does-not-exist/`);
check(missing.res?.status === 404, 'unknown pages return 404', `unknown page returned ${missing.error || missing.res?.status}, expected 404`);

if (failed) fail(`${failed} smoke check(s) failed.`);
console.log('\nSmoke test passed.');
