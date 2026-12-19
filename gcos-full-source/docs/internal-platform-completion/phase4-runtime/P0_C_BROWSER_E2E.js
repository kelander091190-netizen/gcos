#!/usr/bin/env node
/* Phase 4 P0-C browser E2E: Edge + real Web/API/PG16, no static substitute. */
'use strict';

const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:3010';
const SLUG = 'phase3-runtime-store';
const IDS = {
  allowed: '01M95R30000000000000000001',
  restricted: '01M95R30000000000000000002',
  prohibited: '01M95R30000000000000000003',
  review: '01M95R30000000000000000004',
  unknown: '01M95R30000000000000000005',
  missing: '01M95R30000000000000000006',
};

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail, at: new Date().toISOString() });
  console.log(status, name, JSON.stringify(detail));
}

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const apiCalls = [];
  page.on('response', (res) => {
    if (res.url().includes('/api/')) {
      apiCalls.push({ url: res.url(), status: res.status() });
    }
  });

  let failure = null;
  try {
    await page.goto(`${BASE}/s/${SLUG}`, { waitUntil: 'networkidle', timeout: 30000 });
    const listCall = apiCalls.find((c) => c.url.includes(`/api/v1/public/stores/${SLUG}/products`));
    if (!listCall || listCall.status !== 200) throw new Error(`public list API status=${listCall && listCall.status}`);
    const body = await page.locator('body').innerText();
    const hidden = ['prohibited', 'review', 'unknown', 'missing'];
    const leaks = hidden.filter((name) => body.toLowerCase().includes(name));
    if (leaks.length > 0) throw new Error(`hidden categories leaked in browser: ${leaks.join(',')}`);
    if (!body.toLowerCase().includes('restricted')) throw new Error('restricted product not rendered');
    record('P0C-B01 public store renders allowed/restricted and hides abnormal categories', 'PASS', {
      url: page.url(),
      apiStatus: listCall.status,
      containsRestricted: body.toLowerCase().includes('restricted'),
      hiddenLeaks: leaks,
      bodyExcerpt: body.slice(0, 400),
    });

    await page.goto(`${BASE}/s/${SLUG}/products/${IDS.restricted}`, { waitUntil: 'networkidle', timeout: 30000 });
    const restrictedCall = apiCalls.find((c) => c.url.endsWith(`/products/${IDS.restricted}`));
    if (!restrictedCall || restrictedCall.status !== 200) {
      throw new Error(`restricted detail API status=${restrictedCall && restrictedCall.status}`);
    }
    record('P0C-B02 restricted detail remains visible in browser', 'PASS', {
      url: page.url(), apiStatus: restrictedCall.status,
    });

    for (const name of ['prohibited', 'review', 'unknown', 'missing']) {
      await page.goto(`${BASE}/s/${SLUG}/products/${IDS[name]}`, { waitUntil: 'networkidle', timeout: 30000 });
      const call = apiCalls.find((c) => c.url.endsWith(`/products/${IDS[name]}`));
      if (!call || call.status !== 404) throw new Error(`${name} detail API status=${call && call.status}`);
      record(`P0C-B03 ${name} detail hidden in browser`, 'PASS', {
        url: page.url(), apiStatus: call.status,
      });
    }
  } catch (error) {
    failure = String(error && error.message ? error.message : error);
    record('P0C-BROWSER-E2E', 'FAIL', { error: failure });
  } finally {
    await browser.close();
  }

  const out = path.join(__dirname, 'P0_C_BROWSER_E2E_RESULTS.json');
  fs.writeFileSync(out, JSON.stringify({
    task: 'GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001',
    workstream: 'P0-C',
    status: failure ? 'FAIL' : 'PASS',
    base: BASE,
    browser: 'Microsoft Edge / playwright-core',
    apiCalls,
    results,
  }, null, 2) + '\n', 'utf8');
  if (failure) process.exitCode = 1;
})();
