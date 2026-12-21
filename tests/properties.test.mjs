import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = require('../app.js');

const {
  GAMES, PROS, I18N, PAIR_RATIO,
  MIN_SENS, MAX_SENS, MIN_DPI, MAX_DPI, CM_PER_360, MC_MIN_DPC,
  getGame, sanitize, degPerCount, sensFromDegPerCount,
  fmtSens, fmtFixed, fmtInt, classifyTier,
  convert, computeTable, createResult, swapState, initUI, initMatrixGA
} = api;

const LINEAR_GAMES = GAMES.filter(g => !g.isMc).map(g => g.id);
const ALL_GAME_IDS = GAMES.map(g => g.id);

// Zero-dependency deterministic Mulberry32 PRNG
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng, lo, hi) { return lo + rng() * (hi - lo); }
function randLog(rng, lo, hi) { return Math.exp(randRange(rng, Math.log(lo), Math.log(hi))); }
function randPick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

// Deterministic shrinker for minimal counterexamples
function shrinkNum(x) {
  if (!Number.isFinite(x) || x === 0) return [];
  const cands = [0, Math.trunc(x), x / 2, x * 0.9];
  if (Math.abs(x) > 1) cands.push(Math.sign(x));
  return cands.filter(c => Math.abs(c) < Math.abs(x) && c !== x);
}

function forAll(name, seed, trials, gen, shrink, predicate) {
  const rng = mulberry32(seed);
  for (let i = 0; i < trials; i++) {
    const sample = gen(rng);
    let err = null;
    try { predicate(sample); } catch (e) { err = e; }
    if (err) {
      let best = sample, bestErr = err;
      if (shrink) {
        let improved = true;
        for (let step = 0; step < 30 && improved; step++) {
          improved = false;
          for (const cand of shrink(best)) {
            try {
              predicate(cand);
            } catch (e2) {
              best = cand;
              bestErr = e2;
              improved = true;
              break;
            }
          }
        }
      }
      assert.fail(`[PBT:${name}] seed=${seed} trial=${i} minimal counterexample=${JSON.stringify(best)} -> ${bestErr.message}`);
    }
  }
}

function relClose(a, b, tol = 1e-11) {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

test('P1: Linear game conversion group law (identity, bijectivity, transitivity)', () => {
  forAll(
    'linear-group-law', 0x1001, 1000,
    rng => ({
      a: randPick(rng, LINEAR_GAMES),
      b: randPick(rng, LINEAR_GAMES),
      c: randPick(rng, LINEAR_GAMES),
      s: randLog(rng, 0.001, 500),
      d1: Math.round(randRange(rng, MIN_DPI, 25600)),
      d2: Math.round(randRange(rng, MIN_DPI, 25600)),
      d3: Math.round(randRange(rng, MIN_DPI, 25600))
    }),
    x => shrinkNum(x.s).map(s => ({ ...x, s: Math.max(MIN_SENS, Math.abs(s)) })),
    ({ a, b, c, s, d1, d2, d3 }) => {
      // Identity is bit-exact
      const id = convert(a, a, s, d1, d1);
      assert.equal(id.targetSens, s);

      // Round-trip A -> B -> A
      const ab = convert(a, b, s, d1, d2);
      if (ab.targetSens >= MIN_SENS && ab.targetSens <= MAX_SENS) {
        const aba = convert(b, a, ab.targetSens, d2, d1);
        assert.ok(relClose(aba.targetSens, s, 1e-11), `round-trip ${a}->${b}->${a}: ${aba.targetSens} vs ${s}`);
      }

      // Transitivity (A -> B -> C) === (A -> C)
      if (ab.targetSens >= MIN_SENS && ab.targetSens <= MAX_SENS) {
        const bc = convert(b, c, ab.targetSens, d2, d3);
        const ac = convert(a, c, s, d1, d3);
        assert.ok(relClose(bc.targetSens, ac.targetSens, 1e-11), `transitivity ${a}->${b}->${c}: ${bc.targetSens} vs ${ac.targetSens}`);
      }
    }
  );
});

test('P2: Physical turn distance conservation law across all 9 games & 9-game table (incl. clamped Minecraft)', () => {
  forAll(
    'cm360-conservation', 0x2002, 1000,
    rng => {
      const fg = randPick(rng, ALL_GAME_IDS);
      return {
        fg,
        tg: randPick(rng, ALL_GAME_IDS),
        s: fg === 'minecraft' ? randRange(rng, 0, 250) : randLog(rng, 0.005, 50),
        fd: Math.round(randRange(rng, MIN_DPI, 16000)),
        td: Math.round(randRange(rng, MIN_DPI, 16000))
      };
    },
    null,
    ({ fg, tg, s, fd, td }) => {
      const r = convert(fg, tg, s, fd, td);
      assert.ok(relClose(r.cm180 * 2, r.cm360, 1e-13));
      assert.ok(relClose(r.in360 * 2.54, r.cm360, 1e-13));

      const targetActualDpiDeg = degPerCount(tg, r.targetSens) * td;
      const recomputedCm = CM_PER_360 / targetActualDpiDeg;
      assert.ok(relClose(recomputedCm, r.actualCm360, 1e-11), `actualCm360 mismatch: ${recomputedCm} vs ${r.actualCm360}`);
      if (!r.clamped) {
        assert.ok(relClose(r.actualCm360, r.cm360, 1e-11));
      } else {
        assert.equal(tg, 'minecraft');
        assert.equal(r.targetSens, 0);
        assert.ok(r.actualCm360 < r.cm360);
      }

      // Every row in computeTable must obey exact physical conservation
      const rows = computeTable(r.degPerInch, td, tg);
      assert.equal(rows.length, 9);
      for (const row of rows) {
        const rowActualCm = CM_PER_360 / (degPerCount(row.id, row.sens) * td);
        assert.ok(relClose(rowActualCm, row.cm360, 1e-11), `table row ${row.id}: ${rowActualCm} vs ${row.cm360}`);
      }
    }
  );

  // Explicit regression: Demon1 (Valorant 0.10 @ 1600 DPI) clamped Minecraft row
  const demon1 = convert('valorant', 'minecraft', 0.10, 1600, 1600);
  assert.equal(demon1.clamped, true);
  assert.equal(demon1.targetSens, 0);
  assert.equal(fmtFixed(demon1.cm360, 2), '81.64');
  assert.equal(fmtFixed(demon1.actualCm360, 2), '59.53');
  const rows = computeTable(demon1.degPerInch, 1600, 'minecraft');
  const mcRow = rows.find(r => r.id === 'minecraft');
  assert.equal(mcRow.clamped, true);
  assert.equal(mcRow.sensText, '0.0%');
  assert.equal(mcRow.cmText, '59.53 cm');
});

test('P3: Minecraft cubic bijectivity on [0, inf) & exact 0% floor (regression for falsy-zero & 0.2**3 ULP)', () => {
  // Exact 0% floor across DPIs
  for (const dpi of [50, 400, 490, 800, 801, 1600, 3200, 25600]) {
    const r = convert('minecraft', 'minecraft', '0', dpi, dpi);
    assert.equal(r.fromSens, 0);
    assert.equal(r.targetSens, 0);
    assert.equal(r.clamped, false);
    assert.ok(Object.is(r.targetSens, 0));
    assert.ok(relClose(r.cm360, 95250 / dpi, 1e-12));
  }

  forAll(
    'mc-cubic-bijection', 0x3003, 1000,
    rng => randRange(rng, 0, 500),
    shrinkNum,
    s => {
      const dpc = degPerCount('minecraft', s);
      assert.ok(dpc >= MC_MIN_DPC);
      const back = sensFromDegPerCount('minecraft', dpc);
      assert.ok(relClose(back, s, 1e-10), `MC round-trip failed: ${s} -> ${dpc} -> ${back}`);
    }
  );

  // Sub-floor dpc values all clamp to exact +0
  for (const dpc of [-10, -0, 0, 1e-12, 0.005, 0.009599999, MC_MIN_DPC]) {
    const res = sensFromDegPerCount('minecraft', dpc);
    assert.ok(Object.is(res, 0), `expected +0 for dpc=${dpc}, got ${res}`);
  }
});

test('P4: Monotonicity & continuity across zero (regression for parseFloat("0") || default bug)', () => {
  // Explicit falsy-zero continuity check across all games
  for (const g of GAMES) {
    const rNeg = convert(g.id, 'cs2', '-5', 800, 800);
    const rZero = convert(g.id, 'cs2', '0', 800, 800);
    const rTiny = convert(g.id, 'cs2', '0.0001', 800, 800);
    assert.ok(rNeg.fromSens <= rZero.fromSens && rZero.fromSens <= rTiny.fromSens, `${g.id} sens monotonicity broken at 0`);
    assert.ok(rNeg.cm360 >= rZero.cm360 && rZero.cm360 >= rTiny.cm360, `${g.id} cm360 monotonicity broken at 0`);
  }

  // DPI falsy-zero continuity
  const dNeg = convert('valorant', 'cs2', 0.35, '-10', 800);
  const dZero = convert('valorant', 'cs2', 0.35, '0', 800);
  const dMin = convert('valorant', 'cs2', 0.35, '50', 800);
  assert.equal(dNeg.fromDpi, MIN_DPI);
  assert.equal(dZero.fromDpi, MIN_DPI);
  assert.equal(dMin.fromDpi, MIN_DPI);

  const tdZero = convert('valorant', 'cs2', 0.35, 800, '0');
  assert.equal(tdZero.toDpi, MIN_DPI);

  // Random monotonicity property for sens and fromDpi
  forAll(
    'monotonicity', 0x4004, 800,
    rng => {
      const a = randRange(rng, -5, 500), b = randRange(rng, -5, 500);
      const d1 = randRange(rng, -100, 20000), d2 = randRange(rng, -100, 20000);
      return {
        fg: randPick(rng, ALL_GAME_IDS),
        tg: randPick(rng, ALL_GAME_IDS),
        s1: Math.min(a, b), s2: Math.max(a, b),
        fd1: Math.min(d1, d2), fd2: Math.max(d1, d2),
        td: Math.round(randRange(rng, MIN_DPI, 6400))
      };
    },
    null,
    ({ fg, tg, s1, s2, fd1, fd2, td }) => {
      const r1 = convert(fg, tg, s1, fd1, td);
      const r2 = convert(fg, tg, s2, fd1, td);
      assert.ok(r1.fromSens <= r2.fromSens);
      assert.ok(r1.cm360 >= r2.cm360 - 1e-12);
      assert.ok(r1.valEdpi <= r2.valEdpi + 1e-12);

      const rd1 = convert(fg, tg, s2, fd1, td);
      const rd2 = convert(fg, tg, s2, fd2, td);
      assert.ok(rd1.fromDpi <= rd2.fromDpi);
      assert.ok(rd1.cm360 >= rd2.cm360 - 1e-12);
    }
  );
});

test('P5: DPI scaling invariance & universal cm360 * eDPI conservation constants', () => {
  const CONST_VAL = CM_PER_360 / 0.07;  // 13062.857142857143
  const CONST_CS2 = CM_PER_360 / 0.022; // 41563.63636363636
  const RATIO_CS_VAL = 0.07 / 0.022;    // 3.1818181818...

  forAll(
    'dpi-scaling-and-constants', 0x5005, 800,
    rng => ({
      fg: randPick(rng, LINEAR_GAMES),
      tg: randPick(rng, ALL_GAME_IDS),
      s: randLog(rng, 0.05, 50),
      d: Math.round(randRange(rng, 200, 4000)),
      k: randRange(rng, 0.5, 4)
    }),
    null,
    ({ fg, tg, s, d, k }) => {
      const r1 = convert(fg, tg, s, d, d);
      const r2 = convert(fg, tg, s / k, d * k, d);
      assert.ok(relClose(r1.cm360, r2.cm360, 1e-11));
      assert.ok(relClose(r1.valEdpi, r2.valEdpi, 1e-11));
      assert.ok(relClose(r1.csEdpi, r2.csEdpi, 1e-11));
      assert.ok(relClose(r1.targetSens, r2.targetSens, 1e-10));
      assert.ok(relClose(r1.cm360 * r1.valEdpi, CONST_VAL, 1e-11));
      assert.ok(relClose(r1.cm360 * r1.csEdpi, CONST_CS2, 1e-11));
      assert.ok(relClose(r1.csEdpi / r1.valEdpi, RATIO_CS_VAL, 1e-11));
    }
  );
});

test('P6: Adversarial / NaN / Infinity / overflow / prototype pollution / XSS input safety', () => {
  const nastyIds = [null, undefined, '', 123, {}, '__proto__', 'constructor', 'toString', 'hasOwnProperty', '<img src=x onerror=alert(1)>', '🎮'];
  const nastyNums = [NaN, Infinity, -Infinity, '', '   ', 'abc', '1e309', '-1e309', '1e308', '-1e308', 1e308, -1e308, Number.MAX_VALUE, Number.MIN_VALUE, -0, 0, null, undefined, {}, '<script>alert(1)</script>', '🔥🔥'];

  for (const id of nastyIds) {
    assert.equal(getGame(id).id, 'valorant');
  }
  for (const fg of [...ALL_GAME_IDS, ...nastyIds]) {
    for (const rawS of nastyNums) {
      const r = convert(fg, 'cs2', rawS, rawS, rawS);
      for (const k of ['fromSens', 'fromDpi', 'toDpi', 'degPerInch', 'targetDpc', 'targetSens', 'cm360', 'actualCm360', 'cm180', 'in360', 'targetEdpi', 'valEdpi', 'csEdpi', 'padWidth']) {
        assert.ok(Number.isFinite(r[k]), `${k} not finite for fg=${String(fg)} rawS=${String(rawS)}: ${r[k]}`);
        assert.ok(r[k] >= 0, `${k} negative: ${r[k]}`);
      }
      assert.ok(r.cm360 > 0 && r.actualCm360 > 0 && r.padWidth >= 4);
      const sTxt = fmtSens(r.toGame, r.targetSens);
      const eTxt = fmtInt(r.targetEdpi);
      for (const txt of [sTxt, eTxt]) {
        assert.doesNotMatch(txt, /NaN|Infinity|∞|-|<|>|&|"|'/);
      }
    }
  }
  // Direct core helper guards on negative/NaN/Infinity
  for (const id of ALL_GAME_IDS) {
    for (const bad of [-10, -0.001, NaN, Infinity, -Infinity]) {
      assert.ok(degPerCount(id, bad) >= 0 && Number.isFinite(degPerCount(id, bad)));
      assert.ok(sensFromDegPerCount(id, bad) >= 0 && Number.isFinite(sensFromDegPerCount(id, bad)));
    }
  }
});

test('P7: Swap state-machine involution & low-sens / clamped-Minecraft regression', () => {
  // Regression 4a: Valorant 0.001 -> Roblox (displayed as "0.000", must NOT skip updating fromSens!)
  const s1 = swapState('valorant', 'roblox', 0.001, 800, 800);
  assert.equal(s1.fromGame, 'roblox');
  assert.equal(s1.toGame, 'valorant');
  assert.ok(relClose(s1.fromSens, 0.001 * 0.07 / 0.144, 1e-5));
  const s2 = swapState(s1.fromGame, s1.toGame, s1.fromSens, s1.fromDpi, s1.toDpi);
  assert.equal(s2.fromGame, 'valorant');
  assert.ok(relClose(s2.fromSens, 0.001, 1e-5));

  // Regression 4b: Demon1 Valorant 0.10 @ 1600 -> Minecraft (clamped 0.0%, must set fromSens=0!)
  const m1 = swapState('valorant', 'minecraft', 0.10, 1600, 1600);
  assert.equal(m1.fromGame, 'minecraft');
  assert.equal(m1.fromSens, 0);

  // Property test: double swap preserves sensitivity for achievable states
  forAll(
    'swap-involution', 0x7007, 600,
    rng => ({
      fg: randPick(rng, LINEAR_GAMES),
      tg: randPick(rng, LINEAR_GAMES),
      s: randLog(rng, 0.01, 100),
      fd: Math.round(randRange(rng, 200, 6400)),
      td: Math.round(randRange(rng, 200, 6400))
    }),
    null,
    ({ fg, tg, s, fd, td }) => {
      const a = swapState(fg, tg, s, fd, td);
      if (a.fromSens < MIN_SENS || a.fromSens > MAX_SENS) return;
      const b = swapState(a.fromGame, a.toGame, a.fromSens, a.fromDpi, a.toDpi);
      assert.equal(b.fromGame, fg);
      assert.equal(b.toGame, tg);
      assert.equal(b.fromDpi, fd);
      assert.equal(b.toDpi, td);
      assert.ok(relClose(b.fromSens, s, 1e-4), `double-swap drift: ${s} -> ${a.fromSens} -> ${b.fromSens}`);
    }
  );
});

test('P8: Speed tier partition, monotonicity & mousepad width bound', () => {
  const rank = t => (t === 'high' ? 0 : t === 'mid' ? 1 : 2);
  assert.equal(classifyTier(24.9999), 'high');
  assert.equal(classifyTier(25), 'mid');
  assert.equal(classifyTier(45), 'mid');
  assert.equal(classifyTier(45.0001), 'low');

  forAll(
    'tier-and-pad', 0x8008, 600,
    rng => {
      const x = randRange(rng, 1, 120), y = randRange(rng, 1, 120);
      return [Math.min(x, y), Math.max(x, y)];
    },
    null,
    ([cm1, cm2]) => {
      assert.ok(rank(classifyTier(cm1)) <= rank(classifyTier(cm2)));
      const dpc = CM_PER_360 / (cm1 * 800);
      const r = convert('valorant', 'cs2', dpc / 0.07, 800, 800);
      assert.ok(Number.isInteger(r.padWidth));
      assert.ok(r.padWidth >= r.cm180 + 4 && r.padWidth < r.cm180 + 5);
    }
  );
});

test('P9: fmtInt exact equivalence with Intl.NumberFormat(en-US) & fmtSens contract', () => {
  const nf = new Intl.NumberFormat('en-US');
  const edges = [0, 1, 9, 10, 99, 100, 999, 1000, 1001, 9999, 10000, 99999, 100000, 999999, 1000000, 1000001, 999999999, 1000000000, 123456789012];
  for (const n of edges) {
    assert.equal(fmtInt(n), nf.format(n));
  }
  forAll(
    'fmtInt-parity', 0x9009, 1000,
    rng => Math.floor(randLog(rng, 1, 1e11)),
    shrinkNum,
    n => assert.equal(fmtInt(n), nf.format(n))
  );
  for (const g of GAMES) {
    for (const v of [-5, 0, 0.0001, 0.35, 1.114, 58.2, 200, 1e6, 3e6, NaN, Infinity]) {
      const s = fmtSens(g.id, v);
      const pat = new RegExp(`^\\d+\\.\\d{${g.dec}}${g.pct ? '%' : ''}$`);
      assert.match(s, pat, `fmtSens(${g.id}, ${v}) = ${s}`);
    }
  }
});

test('P10: End-to-end DOM initUI (all 5 langs, 7 pros, swap, copy rejection, XSS) & initMatrixGA', async () => {
  function buildDom(lang) {
    const nodes = Object.create(null);
    const docListeners = {};
    const mkEl = (tag, id = '') => {
      const listeners = {};
      const classes = new Set();
      const attrs = Object.create(null);
      let _text = '';
      const el = {
        tagName: tag.toUpperCase(),
        id,
        value: '',
        options: [],
        children: [],
        dataset: {},
        className: '',
        classList: {
          add: c => classes.add(c),
          remove: c => classes.delete(c),
          toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
          contains: c => classes.has(c)
        },
        get textContent() { return _text; },
        set textContent(v) { _text = String(v); },
        set innerHTML(_) { throw new Error('Production UI must never assign innerHTML'); },
        appendChild(c) {
          if (c.isFragment) { c.children.forEach(x => this.appendChild(x)); c.children = []; return c; }
          this.children.push(c);
          if (this.tagName === 'SELECT' && c.tagName === 'OPTION') this.options.push(c);
          return c;
        },
        append(...kids) { kids.forEach(k => this.appendChild(k)); },
        cloneNode() { const c = mkEl(this.tagName); c.value = this.value; c.textContent = _text; return c; },
        addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
        dispatch(ev) { (listeners[ev] || []).forEach(fn => fn({ target: this })); },
        getAttribute: k => attrs[k] || null,
        hasAttribute: k => Object.prototype.hasOwnProperty.call(attrs, k),
        setAttribute: (k, v) => { attrs[k] = v; },
        closest(sel) {
          if (sel === 'a[href]' && this.tagName === 'A' && this.hasAttribute('href')) return this;
          if (sel === 'button, [role="button"]' && this.tagName === 'BUTTON') return this;
          return null;
        }
      };
      return el;
    };
    for (const id of ['fromGame','toGame','fromSens','fromDpi','toDpi','resSens','resSub','resCm','resHalf','resEdpi','resValEdpi','resCsEdpi','resPad','resTier','allGamesBody','toast','btnSwap','btnCopy']) {
      nodes[id] = mkEl(id.includes('Game') ? 'select' : id.includes('Sens') || id.includes('Dpi') ? 'input' : id.startsWith('btn') ? 'button' : 'div', id);
    }
    nodes.fromSens.value = '0.35';
    nodes.fromDpi.value = '800';
    nodes.toDpi.value = '800';
    const proBtns = Object.keys(PROS).map(k => {
      const b = mkEl('button');
      b.dataset.pro = k;
      return b;
    });
    return {
      documentElement: { lang },
      getElementById: id => nodes[id] || null,
      createElement: tag => mkEl(tag),
      createDocumentFragment: () => ({ isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
      querySelectorAll: sel => (sel === '[data-pro]' ? proBtns : []),
      addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
      dispatchDoc: (ev, e) => { (docListeners[ev] || []).forEach(fn => fn(e)); },
      nodes, proBtns, mkEl
    };
  }

  for (const lang of ['en', 'zh-CN', 'ja', 'es', 'pt-BR']) {
    const dom = buildDom(lang);
    let copied = '';
    const origDoc = globalThis.document;
    const origNav = globalThis.navigator;
    globalThis.document = dom;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: txt => { copied = txt; return Promise.resolve(); } } }
    });
    try {
      initUI();
      assert.equal(dom.nodes.fromGame.options.length, 9);
      assert.equal(dom.nodes.allGamesBody.children.length, 9);
      assert.equal(dom.nodes.resSens.textContent, '1.114');
      assert.equal(dom.nodes.resCm.textContent, '46.65 cm');
      assert.equal(dom.nodes.resHalf.textContent, '23.33 cm');
      assert.equal(dom.nodes.resEdpi.textContent, '891');
      assert.equal(dom.nodes.resValEdpi.textContent, '280');
      assert.equal(dom.nodes.resCsEdpi.textContent, '891');
      if (lang === 'ja') assert.match(dom.nodes.resSub.textContent, /23\.33/);

      // Test every pro preset button
      for (const btn of dom.proBtns) {
        btn.dispatch('click');
        const p = PROS[btn.dataset.pro];
        assert.equal(dom.nodes.fromGame.value, p.game);
        assert.equal(Number(dom.nodes.fromSens.value), p.sens);
      }

      // Test copy button uses sanitized DPI
      dom.nodes.toDpi.value = '-999';
      dom.nodes.toDpi.dispatch('input');
      dom.nodes.btnCopy.dispatch('click');
      assert.match(copied, /@ 50 DPI/);

      // Test swap button
      dom.nodes.fromGame.value = 'valorant';
      dom.nodes.toGame.value = 'roblox';
      dom.nodes.fromSens.value = '0.001';
      dom.nodes.fromDpi.value = '800';
      dom.nodes.toDpi.value = '800';
      dom.nodes.fromSens.dispatch('input');
      dom.nodes.btnSwap.dispatch('click');
      assert.equal(dom.nodes.fromGame.value, 'roblox');
      assert.ok(relClose(Number(dom.nodes.fromSens.value), 0.000486111, 1e-4));

      // Test XSS input never triggers innerHTML or leaves script text in numeric outputs
      dom.nodes.fromSens.value = '<script>alert(1)</script>';
      dom.nodes.fromSens.dispatch('input');
      assert.equal(dom.nodes.resSens.textContent, '0.720');
    } finally {
      globalThis.document = origDoc;
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  }

  // Test clipboard rejection does not throw unhandled rejection + initMatrixGA
  const dom = buildDom('en');
  const events = [];
  const origDoc = globalThis.document, origWin = globalThis.window, origLoc = globalThis.location, origNav = globalThis.navigator;
  globalThis.document = dom;
  globalThis.window = { gtag: (cmd, name, params) => events.push({ cmd, name, params }) };
  globalThis.location = { pathname: '/fps-sensitivity-converter/zh/' };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }
  });
  try {
    initUI();
    initMatrixGA();
    dom.nodes.btnCopy.dispatch('click');
    await new Promise(r => setTimeout(r, 10));

    const crossLink = dom.mkEl('a');
    crossLink.setAttribute('href', 'https://acfun233333-boop.github.io/robux-tax-calculator/');
    crossLink.textContent = 'Robux Calc';
    dom.dispatchDoc('click', { target: crossLink });

    const copyBtn = dom.mkEl('button', 'btnCopy');
    copyBtn.textContent = 'Copy Result';
    dom.dispatchDoc('click', { target: copyBtn });

    const swapBtn = dom.mkEl('button', 'btnSwap');
    swapBtn.textContent = 'Swap Games';
    dom.dispatchDoc('click', { target: swapBtn });

    assert.equal(events[0].name, 'matrix_cross_click');
    assert.equal(events[0].params.target_site, 'robux-tax-calculator');
    assert.equal(events[1].name, 'share_or_download');
    assert.equal(events[2].name, 'tool_use');
  } finally {
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.location = origLoc;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
  }
});

test('P11: SEO, i18n, Adsterra, relative paths & all 6 static pSEO HTML tables integrity', () => {
  const expectedPages = [
    'index.html', 'zh/index.html', 'ja/index.html', 'es/index.html', 'pt/index.html',
    'valorant-to-cs2-sensitivity.html', 'cs2-to-valorant-sensitivity.html',
    'valorant-to-apex-sensitivity.html', 'valorant-to-roblox-sensitivity.html',
    'edpi-calculator-valorant-cs2.html', 'cm-per-360-calculator.html'
  ];

  for (const rel of expectedPages) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const isSub = rel.includes('/');
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    assert.ok(h1 && h1[1].trim().length > 10 && !/loading/i.test(h1[1]), `Missing static <h1> in ${rel}`);
    assert.match(html, /bauval\.org\/22\/58e7ec0127e7b1b1457c7a83a70e2176/, `Ad banner missing in ${rel}`);
    assert.match(html, /bauval\.org\/21\/1bdbbdad6a2acc6546c24332c0c0223d/, `Native ad missing in ${rel}`);
    assert.match(html, /G-F8TZXJ3XPX/, `GA4 tag missing in ${rel}`);
    assert.ok(!html.includes('data-matrix-css="1"'), `Duplicated inline CSS still in ${rel}`);
    assert.ok(!html.includes('data-matrix-ga="1"'), `Duplicated inline GA still in ${rel}`);
    assert.ok(html.includes(isSub ? 'href="../style.css"' : 'href="style.css"'), `Bad CSS path in ${rel}`);
    assert.ok(html.includes(isSub ? 'src="../app.js"' : 'src="app.js"'), `Bad JS path in ${rel}`);
    assert.ok(html.includes(isSub ? '../index.html' : 'zh/index.html'), `Language switcher missing in ${rel}`);
  }

  // Verify static pSEO chart math matches production engine exactly
  const valCs = fs.readFileSync(path.join(ROOT, 'valorant-to-cs2-sensitivity.html'), 'utf8');
  for (const m of valCs.matchAll(/<tr><td>([\d.]+)<\/td><td>([\d.]+)<\/td><td>([\d,]+)<\/td><td>([\d.]+) cm<\/td><\/tr>/g)) {
    const r = convert('valorant', 'cs2', Number(m[1]), 800, 800);
    assert.equal(fmtSens('cs2', r.targetSens), m[2]);
    assert.equal(fmtInt(r.targetEdpi), m[3]);
    assert.equal(fmtFixed(r.cm360, 2), m[4]);
  }

  const csVal = fs.readFileSync(path.join(ROOT, 'cs2-to-valorant-sensitivity.html'), 'utf8');
  for (const m of csVal.matchAll(/<tr><td>([\d.]+)<\/td><td>([\d.]+)<\/td><td>([\d,]+)<\/td><td>([\d.]+) cm<\/td><\/tr>/g)) {
    const r = convert('cs2', 'valorant', Number(m[1]), 800, 800);
    assert.equal(fmtSens('valorant', r.targetSens), m[2]);
    assert.equal(fmtInt(r.targetEdpi), m[3]);
    assert.equal(fmtFixed(r.cm360, 2), m[4]);
  }
});
