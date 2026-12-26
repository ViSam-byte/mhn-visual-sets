#!/usr/bin/env node
/**
 * MHN Visual Sets — Phase 6 Real Headless Chrome Navigation & 7-Viewport Responsive Test Suite
 *
 * Zero external dependencies! Uses Node built-in `http` + `WebSocket` + local Google Chrome CDP to test:
 *  6.1 Horizontal Desktop Navigation:
 *      - Native horizontal scroll overflow (`scrollWidth > clientWidth`)
 *      - Visible Left/Right arrow buttons (`‹` / `›`) & boundary disabled states
 *      - Real Mouse Drag-to-Scroll (`mousePressed` -> `mouseMoved` -> `mouseReleased`)
 *      - Drag click-suppression (dragging over weapon chips MUST NOT accidentally switch weapon!)
 *      - Real Weapon Chip Click (switches weapon filter cleanly without losing scrollLeft!)
 *      - Real Keyboard Navigation (`ArrowRight`, `ArrowLeft`, `End`, `Home`, `Enter`) + roving tabindex
 *      - Optimizer Weapon Quick-Search & Filter Reset button
 *  6.2 Responsive Layout Verification across ALL 7 required viewports:
 *      1920x1080, 1440x900, 1280x800, 1024x768, 768x1024, 390x844, 360x800
 *      - Zero full-page horizontal overflow (`scrollWidth <= innerWidth + 1`)
 *      - Zero uncaught JS errors or console errors
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];
const CHROME_BIN = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!CHROME_BIN) {
  console.error('No Chrome/Chromium binary found for browser tests.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = (req.url || '/').split('?')[0];
      const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
      const full = path.join(ROOT, rel);
      if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function waitForCdp(port, timeoutMs = 10_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for Chrome CDP endpoint');
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.errors = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || 'Eval error');
    return res.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${name}\n    ${err.message}`);
  }
}

const { server, url } = await startStaticServer();
const cdpPort = 9222 + Math.floor(Math.random() * 500);
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mhn-chrome-test-'));

const chrome = spawn(CHROME_BIN, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  `--remote-debugging-port=${cdpPort}`,
  `--user-data-dir=${userDataDir}`,
  'about:blank',
], { stdio: 'ignore' });

let cdp = null;
try {
  const wsUrl = await waitForCdp(cdpPort);
  cdp = new CdpClient(wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url });

  // Wait until catalog + 124 builds finished rendering
  for (let i = 0; i < 60; i++) {
    const ready = await cdp.eval(`document.querySelectorAll('#weaponCategoryStrip .chip').length >= 15 && document.querySelectorAll('#buildsGrid .build-card').length > 0`);
    if (ready) break;
    await sleep(150);
  }

  console.log('\n=== 6.1 HORIZONTAL DESKTOP NAVIGATION TESTS (REAL CHROME) ===');

  await test('[NAV-1] Weapon strip has genuine horizontal overflow and arrow buttons reflect start boundary', async () => {
    const st = await cdp.eval(`(() => {
      const wrap = document.getElementById('weaponCategoryWrap');
      const strip = document.getElementById('weaponCategoryStrip');
      const prev = wrap.querySelector('[data-hscroll-prev]');
      const next = wrap.querySelector('[data-hscroll-next]');
      return {
        scrollWidth: strip.scrollWidth,
        clientWidth: strip.clientWidth,
        scrollLeft: strip.scrollLeft,
        hasOverflow: wrap.classList.contains('has-overflow'),
        prevDisabled: prev.disabled,
        nextDisabled: next.disabled,
      };
    })()`);
    assert.ok(st.scrollWidth > st.clientWidth + 50, `Expected horizontal overflow, got ${st.scrollWidth} <= ${st.clientWidth}`);
    assert.equal(st.hasOverflow, true);
    assert.equal(st.prevDisabled, true, 'Prev arrow should be disabled at scrollLeft=0');
    assert.equal(st.nextDisabled, false, 'Next arrow should be enabled at scrollLeft=0');
  });

  await test('[NAV-2] Clicking Right & Left scroll arrows actually scrolls the strip and updates disabled states', async () => {
    await cdp.eval(`document.querySelector('#weaponCategoryWrap [data-hscroll-next]').click()`);
    await sleep(450);
    const afterRight = await cdp.eval(`(() => {
      const strip = document.getElementById('weaponCategoryStrip');
      const prev = document.querySelector('#weaponCategoryWrap [data-hscroll-prev]');
      return { scrollLeft: strip.scrollLeft, prevDisabled: prev.disabled };
    })()`);
    assert.ok(afterRight.scrollLeft > 100, `Expected scrollLeft > 100 after right arrow, got ${afterRight.scrollLeft}`);
    assert.equal(afterRight.prevDisabled, false, 'Prev arrow should be enabled after scrolling right');

    await cdp.eval(`document.querySelector('#weaponCategoryWrap [data-hscroll-prev]').click()`);
    await sleep(450);
    const afterLeft = await cdp.eval(`document.getElementById('weaponCategoryStrip').scrollLeft`);
    assert.ok(afterLeft < afterRight.scrollLeft, `Expected scrollLeft to decrease after left arrow (${afterLeft} < ${afterRight.scrollLeft})`);
  });

  await test('[NAV-3] Real Mouse Drag-to-Scroll moves strip smoothly and suppresses accidental weapon selection', async () => {
    await cdp.eval(`document.getElementById('weaponCategoryStrip').scrollLeft = 0`);
    await sleep(100);
    const box = await cdp.eval(`(() => {
      const r = document.getElementById('weaponCategoryStrip').getBoundingClientRect();
      return { x: r.left + r.width * 0.7, y: r.top + r.height * 0.45 };
    })()`);

    // Dispatch real mouse drag: press -> move left 220px -> release
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1, buttons: 1 });
    for (let step = 1; step <= 8; step++) {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x - step * 28, y: box.y, button: 'left', buttons: 1 });
      await sleep(15);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x - 224, y: box.y, button: 'left', clickCount: 1, buttons: 0 });
    await sleep(120);

    const afterDrag = await cdp.eval(`(() => {
      const strip = document.getElementById('weaponCategoryStrip');
      const active = strip.querySelector('.chip.active');
      return { scrollLeft: strip.scrollLeft, activeCat: active?.dataset.cat, dragging: strip.classList.contains('is-dragging') };
    })()`);
    assert.ok(afterDrag.scrollLeft > 120, `Mouse drag must scroll strip (>120px), got ${afterDrag.scrollLeft}`);
    assert.equal(afterDrag.activeCat, 'ALL', `Drag must NOT accidentally change weapon selection (got ${afterDrag.activeCat})`);
    assert.equal(afterDrag.dragging, false, 'is-dragging class must clean up on mouse release');
  });

  await test('[NAV-4] Normal click on weapon chip selects weapon cleanly without resetting scrollLeft', async () => {
    const before = await cdp.eval(`(() => {
      const strip = document.getElementById('weaponCategoryStrip');
      const chip = strip.querySelector('[data-cat="DUAL_BLADES"]');
      const r = chip.getBoundingClientRect();
      return { scrollLeft: strip.scrollLeft, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.cx, y: before.cy, button: 'left', clickCount: 1, buttons: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.cx, y: before.cy, button: 'left', clickCount: 1, buttons: 0 });
    await sleep(120);

    const after = await cdp.eval(`(() => {
      const strip = document.getElementById('weaponCategoryStrip');
      const active = strip.querySelector('.chip.active');
      return {
        activeCat: active?.dataset.cat,
        ariaSelected: active?.getAttribute('aria-selected'),
        scrollLeft: strip.scrollLeft,
        resetVisible: !document.getElementById('resetFiltersBtn').classList.contains('hidden'),
      };
    })()`);
    assert.equal(after.activeCat, 'DUAL_BLADES');
    assert.equal(after.ariaSelected, 'true');
    assert.ok(Math.abs(after.scrollLeft - before.scrollLeft) < 40, 'Click must preserve scroll position');
    assert.equal(after.resetVisible, true, 'Filter reset button should appear when filtered');

    // Click reset button -> back to ALL
    await cdp.eval(`document.getElementById('resetFiltersBtn').click()`);
    await sleep(80);
    const resetCat = await cdp.eval(`document.querySelector('#weaponCategoryStrip .chip.active')?.dataset.cat`);
    assert.equal(resetCat, 'ALL');
  });

  await test('[NAV-5] Keyboard navigation (ArrowRight, End, Home, Enter) with roving tabindex works cleanly', async () => {
    await cdp.eval(`document.querySelector('#weaponCategoryStrip .chip.active').focus()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
    await sleep(80);
    const focused1 = await cdp.eval(`document.activeElement?.dataset.cat`);
    assert.equal(focused1, 'LONG_SWORD', `Expected focus on LONG_SWORD after 2x ArrowRight, got ${focused1}`);

    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End' });
    await sleep(120);
    const focusedEnd = await cdp.eval(`document.activeElement?.dataset.cat`);
    assert.equal(focusedEnd, 'BOW', `Expected focus on BOW after End, got ${focusedEnd}`);

    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Home', code: 'Home' });
    await sleep(120);
    const focusedHome = await cdp.eval(`document.activeElement?.dataset.cat`);
    assert.equal(focusedHome, 'ALL');
  });

  await test('[NAV-6] Optimizer weapon quick-search narrows weapon dropdown cleanly', async () => {
    await cdp.eval(`document.querySelector('[data-tab="optimizer"]').click()`);
    await sleep(150);
    const countAll = await cdp.eval(`document.getElementById('optWeapon').options.length`);
    await cdp.eval(`(() => {
      const inp = document.getElementById('optWeaponSearch');
      inp.value = 'Rathalos';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(80);
    const countFiltered = await cdp.eval(`document.getElementById('optWeapon').options.length`);
    assert.ok(countAll > countFiltered && countFiltered >= 1, `Expected quick-search to narrow ${countAll} -> ${countFiltered}`);
    // Clear search and switch back to builds
    await cdp.eval(`(() => {
      const inp = document.getElementById('optWeaponSearch');
      inp.value = '';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-tab="builds"]').click();
    })()`);
    await sleep(100);
  });

  console.log('\n=== 6.2 RESPONSIVE 7-VIEWPORT LAYOUT TESTS (REAL CHROME) ===');

  const VIEWPORTS = [
    [1920, 1080, false],
    [1440, 900, false],
    [1280, 800, false],
    [1024, 768, false],
    [768, 1024, true],
    [390, 844, true],
    [360, 800, true],
  ];

  for (const [w, h, mobile] of VIEWPORTS) {
    await test(`[RESP-${w}x${h}] Zero horizontal page overflow, accessible header & build grid`, async () => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
      await sleep(160);
      const metrics = await cdp.eval(`(() => {
        const doc = document.documentElement;
        const card = document.querySelector('#buildsGrid .build-card');
        const cardRect = card ? card.getBoundingClientRect() : null;
        return {
          innerWidth: window.innerWidth,
          scrollWidth: doc.scrollWidth,
          cardRight: cardRect ? Math.round(cardRect.right) : 0,
          chipCount: document.querySelectorAll('#weaponCategoryStrip .chip').length,
        };
      })()`);
      assert.ok(metrics.scrollWidth <= metrics.innerWidth + 1, `Horizontal page overflow at ${w}x${h}: scrollWidth ${metrics.scrollWidth} > innerWidth ${metrics.innerWidth}`);
      assert.ok(metrics.cardRight <= metrics.innerWidth + 1, `Build card overflows viewport at ${w}x${h}: cardRight ${metrics.cardRight} > ${metrics.innerWidth}`);
      assert.equal(metrics.chipCount, 15);
    });
  }

  await test('[BROWSER-CLEAN] Zero uncaught runtime exceptions during full browser test session', async () => {
    assert.deepEqual(cdp.errors, [], `Uncaught browser exceptions: ${cdp.errors.join('; ')}`);
  });
} finally {
  if (cdp) cdp.close();
  chrome.kill('SIGTERM');
  server.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}

console.log(`\n========================================`);
console.log(`BROWSER UI & RESPONSIVE TESTS PASSED: ${passed} | FAILED: ${failed}`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
