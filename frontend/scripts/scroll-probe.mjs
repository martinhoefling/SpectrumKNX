#!/usr/bin/env node
/**
 * Scroll probe for the telegram list: measures, frame by frame, how the list
 * moves while the pause backlog is merged in during a scroll toward the live
 * edge. No backend needed — every /api call and the telegram WebSocket are
 * stubbed at the browser boundary.
 *
 * Playwright is not a repo dependency. Install it in a scratch directory and
 * point the probe at it:
 *
 *   mkdir /tmp/probe && cd /tmp/probe && npm init -y && npm i playwright-core
 *   cd <repo>/frontend && npm run dev            # or any running dev server
 *   PROBE_PLAYWRIGHT=/tmp/probe node scripts/scroll-probe.mjs
 *
 * Options:
 *   PROBE_URL=http://localhost:5173   dev server to drive (default)
 *   PROBE_CHANNEL=chrome              installed browser channel (default);
 *                                     set to "" to use Playwright's chromium
 *   --headed                          show the browser
 *   --out <file.json>                 write the raw metrics
 *   --frames                          include every frame in the --out file
 *   --shots <dir>                     screenshot before and after each scenario
 *   <scenario> ...                    run only these (default: all)
 *
 * What a frame records (requestAnimationFrame, main thread):
 *   shift   how far the rows that were on screen in the previous frame moved
 *           (median over all of them) — the motion the user sees
 *   pill    number in the newer pill
 *   thumb   overlay scrollbar thumb top / height
 *   blank   empty px at the fill edge of the viewport
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const headed = args.includes('--headed');
const dumpFrames = args.includes('--frames');
const optionValue = flag => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};
const outFile = optionValue('--out');
const shotDir = optionValue('--shots');
const wanted = args.filter((a, i) => !a.startsWith('--') && !['--out', '--shots'].includes(args[i - 1]));

const BASE_URL = process.env.PROBE_URL || 'http://localhost:5173';
const CHANNEL = process.env.PROBE_CHANNEL ?? 'chrome';

function loadPlaywright() {
  const dir = process.env.PROBE_PLAYWRIGHT;
  const roots = [dir, process.cwd()].filter(Boolean);
  for (const root of roots) {
    const require = createRequire(path.join(path.resolve(root), 'noop.js'));
    for (const name of ['playwright-core', 'playwright']) {
      try {
        return require(name);
      } catch {
        // try the next candidate
      }
    }
  }
  console.error(
    'Playwright not found. Install playwright-core in a scratch directory and ' +
    'set PROBE_PLAYWRIGHT to it (see the header of this file).',
  );
  process.exit(2);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Telegram factory ─────────────────────────────────────────────────────────

const SOURCES = 7;
let seq = 0;
let clock = Date.now() - 120_000;

function makeTelegram() {
  const i = seq++;
  clock += 40;
  const value = 18 + (i % 60) / 10;
  return {
    timestamp: new Date(clock).toISOString(),
    source_address: `1.1.${(i % SOURCES) + 1}`,
    source_name: `Probe device ${(i % SOURCES) + 1}`,
    target_address: `1/2/${i % 11}`,
    target_name: `Probe GA ${i % 11}`,
    direction: 'Incoming',
    telegram_type: 'GroupValueWrite',
    simplified_type: 'Write',
    dpt: '9.001',
    dpt_main: 9,
    dpt_sub: 1,
    dpt_name: 'temperature',
    unit: '°C',
    value_numeric: value,
    value_json: null,
    value_formatted: `${value.toFixed(1)} °C`,
    raw_data: i.toString(16).padStart(6, '0'),
    raw_hex: i.toString(16).padStart(6, '0'),
  };
}

// ── Scenarios ────────────────────────────────────────────────────────────────
// `toward` is the wheel sign that moves toward the live edge: -1 for the
// default newest-on-top list, +1 for oldest-on-top.

const wheel = (px, count, intervalMs) => ({ kind: 'wheel', px, count, intervalMs });
const keys = (key, count, intervalMs) => ({ kind: 'keys', key, count, intervalMs });
const thumb = (stepPx, count, intervalMs) => ({ kind: 'thumb', stepPx, count, intervalMs });

const SCENARIOS = {
  // One notch at a time, each allowed to settle: travel per notch must equal the delta.
  'wheel-notch': { input: wheel(100, 30, 420), settled: true },
  // Same, but starting at rest 40 px off the frozen edge: the first notch runs into the stop.
  'wheel-notch-edge': { input: wheel(100, 30, 420), settled: true, start: 'edge' },
  // Notches faster than the browser's scroll animation.
  'wheel-fast': { input: wheel(100, 60, 45) },
  // Small deltas every frame (free-spinning wheel / trackpad-like).
  'wheel-pixel': { input: wheel(9, 400, 16) },
  'keys-arrow': { input: keys('Arrow', 60, 130), settled: true, start: 'away-click' },
  'keys-page': { input: keys('Page', 8, 500), settled: true, start: 'away-click' },
  'thumb-drag': { input: thumb(2, 160, 16) },
  'asc-wheel-notch': { sort: 'asc', input: wheel(100, 30, 420), settled: true },
  'asc-wheel-fast': { sort: 'asc', input: wheel(100, 60, 45) },
  // Barely more rows than fit the viewport.
  'short-list': { initial: 14, input: wheel(100, 30, 420), settled: true },
  // Main filter active: 6 of 7 backlog telegrams never show up in the list.
  filtered: { initial: 500, backlog: 1400, filter: true, input: wheel(100, 30, 420), settled: true },
  // Buffer at capacity: revealing drops the oldest rows at the other end.
  'buffer-full': { loadLimit: 300, initial: 300, backlog: 150, input: wheel(100, 30, 420), settled: true },
};

// ── Page-side sampler ────────────────────────────────────────────────────────

function installSampler() {
  const port = document.querySelector('[data-telegram-scroll]');
  const probe = { frames: [], inputs: [], heights: [], on: false, prev: null };
  window.__probe = probe;
  const median = xs => {
    if (xs.length === 0) return null;
    const s = xs.slice().sort((a, b) => a - b);
    return s[s.length >> 1];
  };
  const sample = t => {
    if (!probe.on) return;
    const pr = port.getBoundingClientRect();
    const rows = new Map();
    let minTop = Infinity;
    let maxBottom = -Infinity;
    let firstIdx = Infinity;
    let lastIdx = -Infinity;
    for (const row of port.querySelectorAll('.log-row')) {
      const rr = row.getBoundingClientRect();
      const top = rr.top - pr.top;
      rows.set(row.dataset.akey, top);
      if (rr.bottom > pr.top && rr.top < pr.bottom) {
        minTop = Math.min(minTop, top);
        maxBottom = Math.max(maxBottom, rr.bottom - pr.top);
      }
      const idx = Number(row.dataset.index);
      firstIdx = Math.min(firstIdx, idx);
      lastIdx = Math.max(lastIdx, idx);
      if (probe.heights.length < 400) probe.heights.push(rr.height);
    }
    let shift = null;
    let common = 0;
    if (probe.prev) {
      const deltas = [];
      for (const [key, top] of rows) {
        const before = probe.prev.get(key);
        if (before !== undefined) deltas.push(top - before);
      }
      common = deltas.length;
      shift = median(deltas);
    }
    probe.prev = rows;
    const pill = document.querySelector('[data-jump-to-live-pill]');
    const thumbEl = document.querySelector('[data-testid="list-scrollbar-thumb"]');
    const track = document.querySelector('[data-testid="list-scrollbar-track"]');
    const thumbOn = !!thumbEl && !!track && track.style.display !== 'none';
    probe.frames.push({
      t,
      st: port.scrollTop,
      sh: port.scrollHeight,
      ch: port.clientHeight,
      n: rows.size,
      shift,
      common,
      pill: pill ? Number(pill.textContent.replace(/\D/g, '')) : 0,
      tt: thumbOn ? thumbEl.offsetTop : null,
      th: thumbOn ? thumbEl.offsetHeight : null,
      blankTop: rows.size > 0 && minTop !== Infinity ? Math.max(0, minTop) : pr.height,
      blankBottom: rows.size > 0 && maxBottom !== -Infinity ? Math.max(0, pr.height - maxBottom) : pr.height,
      firstIdx: firstIdx === Infinity ? null : firstIdx,
      lastIdx: lastIdx === -Infinity ? null : lastIdx,
    });
    requestAnimationFrame(sample);
  };
  probe.start = () => {
    probe.frames = [];
    probe.inputs = [];
    probe.prev = null;
    probe.on = true;
    requestAnimationFrame(sample);
  };
  probe.stop = () => { probe.on = false; };
  // `fi` is the frame that first shows the input's effect: events are handled
  // before the frame's rAF callbacks, so it is the frame about to be sampled.
  const note = entry => {
    if (probe.on) probe.inputs.push({ t: performance.now(), fi: probe.frames.length, ...entry });
  };
  window.addEventListener('wheel', e => note({ kind: 'wheel', d: e.deltaY }), { capture: true, passive: true });
  window.addEventListener('keydown', e => note({ kind: 'key', key: e.key }), { capture: true });
  window.addEventListener('pointermove', e => {
    if (e.buttons === 1) note({ kind: 'drag', y: e.clientY });
  }, { capture: true, passive: true });
}

// ── Analysis ─────────────────────────────────────────────────────────────────

const round = (x, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

function analyse(name, cfg, raw) {
  const { frames, inputs, heights } = raw;
  const toward = cfg.sort === 'asc' ? 1 : -1;
  // Scrolling toward the live edge moves the rows the other way on screen.
  const gestureSign = -toward;
  const sortedH = heights.slice().sort((a, b) => a - b);
  const rowHeight = sortedH.length ? sortedH[sortedH.length >> 1] : null;

  const firstInput = inputs.length ? inputs[0].fi : Infinity;
  const lastInput = inputs.length ? inputs[inputs.length - 1].t : -Infinity;

  let travel = 0;
  let reversePx = 0;
  let reverseFrames = 0;
  let maxFrameShift = 0;
  let teleports = 0;
  let idlePx = 0;
  let idleFrames = 0;
  let longFrames = 0;
  let maxDt = 0;
  let pillUps = 0;
  let pillMaxUp = 0;
  let thumbBack = 0;
  let thumbMaxBackPx = 0;
  let thumbMaxResize = 0;
  let blankFrames = 0;
  let blankMaxPx = 0;
  let oppositeBlankFrames = 0;

  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const p = frames[i - 1];
    const dt = f.t - p.t;
    maxDt = Math.max(maxDt, dt);
    if (dt > 34) longFrames++;
    if (i < firstInput) continue;
    if (f.n > 0 && p.n > 0 && f.common === 0) teleports++;
    const s = f.shift ?? 0;
    travel += s;
    maxFrameShift = Math.max(maxFrameShift, Math.abs(s));
    if (s * gestureSign < -0.5) {
      reversePx += Math.abs(s);
      reverseFrames++;
    }
    if (f.t > lastInput + 600 && Math.abs(s) > 0.5) {
      idlePx += Math.abs(s);
      idleFrames++;
    }
    if (f.pill > p.pill) {
      pillUps++;
      pillMaxUp = Math.max(pillMaxUp, f.pill - p.pill);
    }
    if (f.tt != null && p.tt != null) {
      // Toward the live edge the thumb travels toward that end of the track.
      const moved = (f.tt - p.tt) * toward;
      if (moved < -0.5) {
        thumbBack++;
        thumbMaxBackPx = Math.max(thumbMaxBackPx, -moved);
      }
      thumbMaxResize = Math.max(thumbMaxResize, Math.abs(f.th - p.th));
    }
    const fillBlank = toward < 0 ? f.blankTop : f.blankBottom;
    const otherBlank = toward < 0 ? f.blankBottom : f.blankTop;
    if (fillBlank > 0.5 && f.pill > 0) {
      blankFrames++;
      blankMaxPx = Math.max(blankMaxPx, fillBlank);
    }
    if (otherBlank > 0.5) oppositeBlankFrames++;
  }

  // Travel attributed to each input: everything up to the next input.
  const perInput = [];
  for (let k = 0; k < inputs.length; k++) {
    const from = Math.max(1, inputs[k].fi);
    const to = k + 1 < inputs.length ? inputs[k + 1].fi : frames.length;
    let sum = 0;
    for (let i = from; i < to; i++) sum += frames[i].shift ?? 0;
    perInput.push(sum * gestureSign);
  }
  const expectedPer = cfg.input.kind === 'wheel' ? cfg.input.px : null;
  const sortedPer = perInput.slice().sort((a, b) => a - b);
  const offNotch = expectedPer != null && cfg.settled
    ? perInput.filter(x => Math.abs(x - expectedPer) > 2).length
    : null;
  const expectedTotal = expectedPer != null ? expectedPer * inputs.length : null;

  return {
    scenario: name,
    frames: frames.length,
    inputs: inputs.length,
    rowHeight: round(rowHeight),
    viewportPx: frames.length ? frames[0].ch : null,
    travelPx: round(travel * gestureSign),
    expectedPx: expectedTotal,
    perInputMin: round(sortedPer[0]),
    perInputMedian: round(sortedPer[sortedPer.length >> 1]),
    perInputMax: round(sortedPer[sortedPer.length - 1]),
    inputsOffByMoreThan2px: offNotch,
    reverseFrames,
    reversePx: round(reversePx),
    maxFrameShiftPx: round(maxFrameShift),
    teleportFrames: teleports,
    idleMoveFrames: idleFrames,
    idleMovePx: round(idlePx),
    pillStart: frames.length ? frames[0].pill : null,
    pillEnd: frames.length ? frames[frames.length - 1].pill : null,
    pillIncreases: pillUps,
    pillMaxIncrease: pillMaxUp,
    thumbBackFrames: thumbBack,
    thumbMaxBackPx: round(thumbMaxBackPx),
    thumbMaxResizePx: round(thumbMaxResize),
    blankFillFrames: blankFrames,
    blankFillMaxPx: round(blankMaxPx),
    oppositeBlankFrames,
    longFrames,
    maxFrameMs: round(maxDt),
    perInput: perInput.map(x => round(x)),
  };
}

// ── Driver ───────────────────────────────────────────────────────────────────

async function stubBackend(context, state) {
  const json = body => route => route.fulfill({ json: body });
  await context.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace(/^.*\/api\//, '/api/');
    if (p === '/api/project/status') {
      return json({ upload_feature_active: true, upload_writable: false, project_loaded: false, upload_required: false })(route);
    }
    if (p === '/api/server/config') return json({ mode: 'standalone', status: { connected: true, write_enabled: false } })(route);
    if (p === '/api/filter-options') return json({ sources: [], targets: [], types: ['Write', 'Read', 'Response'], dpts: [] })(route);
    if (p === '/api/version') return json({ version: 'probe' })(route);
    if (p === '/api/knxkeys/status') return json({ upload_feature_active: false, knxkeys_found: false })(route);
    if (p === '/api/auth/status') {
      return json({
        ui_auth_enabled: false, ui_auth_forced_off: false, configured: false, authenticated: false,
        user: null, mcp_token_required: false, mcp_token_env: false, api_token_required: false, api_token_env: false,
      })(route);
    }
    if (p === '/api/update') return json({ update_available: false })(route);
    if (p === '/api/database/info') return json({ retention_days: null })(route);
    if (p.startsWith('/api/telegrams')) return json({ telegrams: [], metadata: { total_count: 0, limit_reached: false } })(route);
    return json({})(route);
  });
  await context.routeWebSocket(/\/ws\/telegrams/, ws => { state.ws = ws; });
}

async function sendTelegrams(page, state, count) {
  for (let i = 0; i < count; i += 50) {
    const n = Math.min(50, count - i);
    for (let k = 0; k < n; k++) state.ws.send(JSON.stringify(makeTelegram()));
    await sleep(30);
  }
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const pillCount = page => page.evaluate(() => {
  const pill = document.querySelector('[data-jump-to-live-pill]');
  return pill ? Number(pill.textContent.replace(/\D/g, '')) : 0;
});

async function runScenario(browser, name, cfg) {
  const toward = cfg.sort === 'asc' ? 1 : -1;
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const state = { ws: null };
  await stubBackend(context, state);
  await context.addInitScript(({ sort, loadLimit }) => {
    localStorage.setItem('spectrum-knx.sortConfig', JSON.stringify([{ key: 'timestamp', direction: sort }]));
    localStorage.setItem('spectrum-knx.restoreOnStartup', 'false');
    if (loadLimit) localStorage.setItem('spectrum-knx.loadLimit', String(loadLimit));
  }, { sort: cfg.sort ?? 'desc', loadLimit: cfg.loadLimit ?? null });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-telegram-scroll]', { timeout: 20_000 });
    for (let i = 0; i < 100 && !state.ws; i++) await sleep(100);
    if (!state.ws) throw new Error('telegram WebSocket was not opened');
    await sleep(300);

    await sendTelegrams(page, state, cfg.initial ?? 120);
    await page.waitForSelector('[data-telegram-scroll] .log-row', { timeout: 10_000 });
    await sleep(300);

    const box = await page.locator('[data-telegram-scroll]').boundingBox();
    // Away from the centred pills and the scrollbar track.
    const mx = box.x + box.width * 0.25;
    const my = box.y + box.height * 0.5;
    await page.mouse.move(mx, my);

    if (cfg.filter) {
      await page.locator('[data-telegram-scroll] .log-row .quick-filter-btn[title="Toggle source filter"]')
        .first().click({ force: true });
      await sleep(400);
    }

    // The list must sit on the live edge, following, before the run starts.
    const strayed = await pillCount(page);
    if (strayed > 0) {
      await page.locator('[data-jump-to-live-pill]').click();
      await sleep(500);
      await page.mouse.move(mx, my);
    }

    // Leave the live edge so the buffer auto-pauses.
    const start = cfg.start ?? 'away';
    await page.mouse.wheel(0, -toward * (start === 'edge' ? 40 : 600));
    await sleep(700);
    // Keyboard scrolling needs a click into the list; the right end of a row
    // is free of buttons (the click marks the row, nothing else).
    if (start === 'away-click') {
      await page.mouse.click(box.x + box.width * 0.92, my);
      await page.mouse.move(mx, my);
    }
    await sleep(300);

    const backlog = cfg.backlog ?? 400;
    await sendTelegrams(page, state, backlog);
    await sleep(400);
    const pillBefore = await pillCount(page);
    if (pillBefore === 0) throw new Error('no newer pill after the backlog arrived — auto-pause did not engage');

    if (shotDir) await page.screenshot({ path: path.join(shotDir, `${name}-before.png`) });

    await page.evaluate(installSampler);
    await page.evaluate(() => window.__probe.start());
    await sleep(250);

    const input = cfg.input;
    if (input.kind === 'wheel') {
      for (let i = 0; i < input.count; i++) {
        await page.mouse.wheel(0, toward * input.px);
        await sleep(input.intervalMs);
      }
    } else if (input.kind === 'keys') {
      const key = input.key === 'Arrow'
        ? (toward < 0 ? 'ArrowUp' : 'ArrowDown')
        : (toward < 0 ? 'PageUp' : 'PageDown');
      for (let i = 0; i < input.count; i++) {
        await page.keyboard.press(key);
        await sleep(input.intervalMs);
      }
    } else if (input.kind === 'thumb') {
      const tb = await page.locator('[data-testid="list-scrollbar-thumb"]').boundingBox();
      if (!tb) throw new Error('overlay scrollbar thumb not visible');
      const x = tb.x + tb.width / 2;
      let y = tb.y + tb.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 0; i < input.count; i++) {
        y += toward * input.stepPx;
        await page.mouse.move(x, y);
        await sleep(input.intervalMs);
      }
      await page.mouse.up();
    }
    await sleep(1200);
    await page.evaluate(() => window.__probe.stop());
    if (shotDir) await page.screenshot({ path: path.join(shotDir, `${name}-after.png`) });
    const raw = await page.evaluate(() => ({
      frames: window.__probe.frames,
      inputs: window.__probe.inputs,
      heights: window.__probe.heights,
    }));
    const result = analyse(name, cfg, raw);
    result.pillBeforeInput = pillBefore;
    // Rows the list had fallen behind the live edge while the initial telegrams streamed in.
    result.strayedOnLoad = strayed;
    if (dumpFrames) {
      result.rawFrames = raw.frames.map(f => ({ ...f, t: round(f.t), shift: round(f.shift) }));
      result.rawInputs = raw.inputs.map(i => ({ ...i, t: round(i.t) }));
    }
    if (errors.length) result.pageErrors = errors;
    return result;
  } finally {
    await context.close();
  }
}

function printSummary(results) {
  const cols = [
    ['scenario', 'scenario'],
    ['rowH', 'rowHeight'],
    ['travel', 'travelPx'],
    ['expect', 'expectedPx'],
    ['perIn min/med/max', r => `${r.perInputMin}/${r.perInputMedian}/${r.perInputMax}`],
    ['off>2px', 'inputsOffByMoreThan2px'],
    ['revFr', 'reverseFrames'],
    ['revPx', 'reversePx'],
    ['maxFr', 'maxFrameShiftPx'],
    ['telep', 'teleportFrames'],
    ['idlePx', 'idleMovePx'],
    ['pill', r => `${r.pillStart}>${r.pillEnd}`],
    ['pill+', r => `${r.pillIncreases}(${r.pillMaxIncrease})`],
    ['thumbBack', r => `${r.thumbBackFrames}(${r.thumbMaxBackPx})`],
    ['blank', r => `${r.blankFillFrames}(${r.blankFillMaxPx})`],
    ['long', r => `${r.longFrames}(${r.maxFrameMs})`],
    ['stray', 'strayedOnLoad'],
  ];
  const cell = (r, c) => String(typeof c === 'function' ? c(r) : r[c] ?? '-');
  const widths = cols.map(([h, c]) => Math.max(h.length, ...results.map(r => cell(r, c).length)));
  const line = cells => cells.map((s, i) => s.padEnd(widths[i])).join('  ');
  console.log(line(cols.map(([h]) => h)));
  for (const r of results) {
    console.log(r.error ? `${r.scenario}  ERROR: ${r.error}` : line(cols.map(([, c]) => cell(r, c))));
  }
  console.log(`
travel/expect   px the rows moved on screen vs. the sum of the wheel deltas
perIn           px moved per input (min/median/max); off>2px counts settled notches that missed their delta
revFr/revPx     frames / px the rows moved against the gesture
maxFr           largest single-frame move
telep           frames sharing no row with the previous frame
idlePx          movement later than 600 ms after the last input
pill            newer-pill number at start > end; pill+ = frames it went up (largest step)
thumbBack       frames the scrollbar thumb moved away from the live edge (largest step, px)
blank           frames with empty space at the fill edge while a backlog waited (max px)
long            frames longer than 34 ms (longest, ms)
stray           rows the list was behind the live edge after the initial telegrams (reset by a pill click)`);
}

async function main() {
  const { chromium } = loadPlaywright();
  const names = wanted.length ? wanted : Object.keys(SCENARIOS);
  for (const n of names) {
    if (!SCENARIOS[n]) {
      console.error(`Unknown scenario "${n}". Available: ${Object.keys(SCENARIOS).join(', ')}`);
      process.exit(2);
    }
  }
  const browser = await chromium.launch({
    headless: !headed,
    ...(CHANNEL ? { channel: CHANNEL } : {}),
  });
  const results = [];
  try {
    for (const name of names) {
      process.stderr.write(`running ${name} ...\n`);
      try {
        results.push(await runScenario(browser, name, SCENARIOS[name]));
      } catch (err) {
        results.push({ scenario: name, error: err instanceof Error ? err.message : String(err) });
      }
    }
  } finally {
    await browser.close();
  }
  printSummary(results);
  if (outFile) {
    writeFileSync(outFile, JSON.stringify({ url: BASE_URL, date: new Date().toISOString(), results }, null, 2));
    console.log(`\nraw metrics written to ${outFile}`);
  }
  if (results.some(r => r.error)) process.exitCode = 1;
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
