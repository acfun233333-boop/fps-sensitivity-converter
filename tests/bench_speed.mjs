import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const opt = require('../app.js');

// Exact faithful reproduction of the ORIGINAL baseline app.js (git HEAD before upgrade)
const BASELINE_GAMES = [
  { id: 'valorant', name: 'Valorant', yaw: 0.07, dec: 3, def: 0.35, note: '0.07°/count' },
  { id: 'cs2', name: 'CS2 / CS:GO', yaw: 0.022, dec: 3, def: 1.114, note: '0.022°/count' },
  { id: 'apex', name: 'Apex Legends', yaw: 0.022, dec: 3, def: 1.114, note: '0.022°/count (Source)' },
  { id: 'ow2', name: 'Overwatch 2', yaw: 0.0066, dec: 2, def: 3.71, note: '0.0066°/count' },
  { id: 'cod', name: 'Call of Duty / Warzone', yaw: 0.0066, dec: 2, def: 3.71, note: '0.0066°/count' },
  { id: 'fortnite', name: 'Fortnite (% Slider)', yaw: 0.005555, dec: 2, def: 4.41, isPct: true, note: '0.005555°/%' },
  { id: 'r6', name: 'Rainbow Six Siege', yaw: 0.005729578, dec: 2, def: 4.28, note: 'Default 0.02 mult' },
  { id: 'roblox', name: 'Roblox (FPS / Rivals)', yaw: 0.144, dec: 3, def: 0.17, note: '0.144°/count' },
  { id: 'minecraft', name: 'Minecraft Java (% Slider)', yaw: null, dec: 1, def: 58, isMc: true, note: 'Cubic 1.2×(0.6s+0.2)³' }
];

function baseGetGame(id) {
  return BASELINE_GAMES.find(g => g.id === id) || BASELINE_GAMES[0];
}
function baseDegPerCount(gameId, sens) {
  const g = baseGetGame(gameId);
  if (g.isMc) {
    const s = Math.max(0, sens) / 200;
    const f = s * 0.6 + 0.2;
    return 1.2 * f * f * f;
  }
  return sens * g.yaw;
}
function baseSensFromDpc(gameId, dpc) {
  const g = baseGetGame(gameId);
  if (g.isMc) {
    const f = Math.cbrt(Math.max(0.00001, dpc) / 1.2);
    const s = (f - 0.2) / 0.6;
    return Math.max(0, s * 200);
  }
  return dpc / g.yaw;
}
function baseFmtSens(gameId, val) {
  const g = baseGetGame(gameId);
  if (!Number.isFinite(val) || val < 0) return '0';
  if (g.isMc) return val.toFixed(1) + '%';
  if (g.isPct) return val.toFixed(2) + '%';
  return val.toFixed(g.dec);
}

// Baseline full recalc (summary stats + formatted strings + 9-game table HTML)
function baselineFullRecalc(fg, tg, rawSens, rawFromDpi, rawToDpi) {
  const sens = Math.max(0.0001, parseFloat(rawSens) || 0.35);
  const fDpi = Math.max(50, parseFloat(rawFromDpi) || 800);
  const tDpi = Math.max(50, parseFloat(rawToDpi) || fDpi);
  const dpcFrom = baseDegPerCount(fg, sens);
  const degPerInch = dpcFrom * fDpi;
  const in360 = 360 / degPerInch;
  const cm360 = in360 * 2.54;
  const cm180 = cm360 / 2;
  const targetDpc = degPerInch / tDpi;
  const targetSens = baseSensFromDpc(tg, targetDpc);
  const targetEdpi = baseGetGame(tg).isMc ? (targetSens * tDpi / 100) : (targetSens * tDpi);
  const valEdpi = baseSensFromDpc('valorant', degPerInch / 800) * 800;
  const csEdpi = baseSensFromDpc('cs2', degPerInch / 800) * 800;
  const resSensText = baseFmtSens(tg, targetSens);
  const resEdpiText = Math.round(targetEdpi).toLocaleString('en-US');
  const resValText = Math.round(valEdpi).toLocaleString('en-US');
  const resCsText = Math.round(csEdpi).toLocaleString('en-US');
  const html = BASELINE_GAMES.map(g => {
    const sVal = baseSensFromDpc(g.id, degPerInch / tDpi);
    const eVal = g.isMc ? Math.round(sVal * tDpi / 100) : Math.round(sVal * tDpi);
    const hl = g.id === tg ? ' style="background:rgba(56,189,248,0.12);font-weight:800;"' : '';
    return `<tr${hl}><td><strong>${g.name}</strong></td><td><span class="pill">${baseFmtSens(g.id, sVal)}</span></td><td>${eVal.toLocaleString('en-US')}</td><td>${cm360.toFixed(2)} cm</td><td>${g.note}</td></tr>`;
  }).join('');
  return { targetSens, cm360, cm180, resSensText, resEdpiText, resValText, resCsText, html };
}

// Baseline numeric conversion (apples-to-apples with opt.convert)
function baselineSingleConvert(fg, tg, rawSens, rawFromDpi, rawToDpi) {
  const sens = Math.max(0.0001, parseFloat(rawSens) || 0.35);
  const fDpi = Math.max(50, parseFloat(rawFromDpi) || 800);
  const tDpi = Math.max(50, parseFloat(rawToDpi) || fDpi);
  const dpcFrom = baseDegPerCount(fg, sens);
  const degPerInch = dpcFrom * fDpi;
  const in360 = 360 / degPerInch;
  const cm360 = in360 * 2.54;
  const cm180 = cm360 / 2;
  const targetDpc = degPerInch / tDpi;
  const targetSens = baseSensFromDpc(tg, targetDpc);
  const targetEdpi = baseGetGame(tg).isMc ? (targetSens * tDpi / 100) : (targetSens * tDpi);
  const valEdpi = baseSensFromDpc('valorant', degPerInch / 800) * 800;
  const csEdpi = baseSensFromDpc('cs2', degPerInch / 800) * 800;
  const padWidth = Math.ceil(cm180 + 4);
  const tier = cm360 > 45 ? 0 : cm360 >= 25 ? 1 : 2;
  return targetSens + cm360 + targetEdpi + valEdpi + csEdpi + padWidth + tier;
}

// Minimal realistic DOM simulator for measuring innerHTML teardown/reparse vs dirty-cell patching
function createMockDOM() {
  let nodeCreations = 0, domWrites = 0, innerHtmlParses = 0;
  function makeNode(tag) {
    nodeCreations++;
    const listeners = {};
    const classes = new Set();
    let _text = '';
    const node = {
      tagName: tag.toUpperCase(),
      value: '',
      options: [],
      children: [],
      dataset: {},
      className: '',
      classList: {
        add(c) { classes.add(c); domWrites++; },
        remove(c) { classes.delete(c); domWrites++; },
        toggle(c, force) {
          if (force) classes.add(c); else classes.delete(c);
          domWrites++;
        },
        contains(c) { return classes.has(c); }
      },
      get textContent() { return _text; },
      set textContent(v) { _text = String(v); domWrites++; },
      set innerHTML(html) {
        // Simulate real HTML parsing cost proportional to elements created (9 tr * 8 tags = 72 nodes)
        innerHtmlParses++;
        this.children.length = 0;
        const trMatches = html.match(/<tr[\s\S]*?<\/tr>/g) || [];
        for (let i = 0; i < trMatches.length; i++) {
          const tr = makeNode('tr');
          const tdMatches = trMatches[i].match(/<td[^>]*>[\s\S]*?<\/td>/g) || [];
          for (let j = 0; j < tdMatches.length; j++) {
            const td = makeNode('td');
            td.textContent = tdMatches[j].replace(/<[^>]+>/g, '');
            tr.children.push(td);
          }
          this.children.push(tr);
        }
      },
      appendChild(child) {
        if (child.isFragment) {
          for (let i = 0; i < child.children.length; i++) this.appendChild(child.children[i]);
          child.children.length = 0;
          return child;
        }
        this.children.push(child);
        if (this.tagName === 'SELECT' && child.tagName === 'OPTION') this.options.push(child);
        domWrites++;
        return child;
      },
      append(...kids) { for (const k of kids) this.appendChild(k); },
      cloneNode() {
        const c = makeNode(this.tagName);
        c.value = this.value;
        c.textContent = _text;
        return c;
      },
      addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
      dispatch(ev) { for (const fn of (listeners[ev] || [])) fn({ target: this }); }
    };
    return node;
  }
  const ids = ['fromGame','toGame','fromSens','fromDpi','toDpi','resSens','resSub','resCm','resHalf','resEdpi','resValEdpi','resCsEdpi','resPad','resTier','allGamesBody','toast','btnSwap','btnCopy'];
  const map = Object.create(null);
  for (const id of ids) map[id] = makeNode(id.includes('Game') ? 'select' : id.includes('Sens') || id.includes('Dpi') ? 'input' : 'div');
  map.fromSens.value = '0.35';
  map.fromDpi.value = '800';
  map.toDpi.value = '800';
  return {
    documentElement: { lang: 'en' },
    getElementById: id => map[id] || null,
    createElement: tag => makeNode(tag),
    createDocumentFragment: () => ({ isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    querySelectorAll: () => [],
    addEventListener: () => {},
    map,
    stats: () => ({ nodeCreations, domWrites, innerHtmlParses }),
    resetStats: () => { nodeCreations = 0; domWrites = 0; innerHtmlParses = 0; }
  };
}

// Verify exact equivalence on non-clamped valid inputs before timing
const testCases = [
  ['valorant', 'cs2', 0.35, 800, 800],
  ['cs2', 'ow2', 1.25, 800, 1600],
  ['apex', 'fortnite', 1.20, 800, 800],
  ['roblox', 'r6', 0.25, 1600, 400],
  ['valorant', 'minecraft', 0.65, 800, 800],
  ['minecraft', 'valorant', 58, 800, 800]
];
for (const [fg, tg, s, fd, td] of testCases) {
  const b = baselineFullRecalc(fg, tg, s, fd, td);
  const o = opt.convert(fg, tg, s, fd, td);
  assert.ok(Math.abs(b.targetSens - o.targetSens) <= 1e-11 * Math.max(1, Math.abs(b.targetSens)), `targetSens mismatch for ${fg}->${tg}`);
  assert.ok(Math.abs(b.cm360 - o.cm360) <= 1e-11 * Math.max(1, Math.abs(b.cm360)), `cm360 mismatch for ${fg}->${tg}`);
  assert.equal(b.resSensText, opt.fmtSens(tg, o.targetSens), `fmtSens mismatch for ${fg}->${tg}`);
  assert.equal(b.resEdpiText, opt.fmtInt(o.targetEdpi), `fmtInt mismatch for ${fg}->${tg}`);
}

const gameIds = opt.GAMES.map(g => g.id);
const workload = [];
for (let i = 0; i < 256; i++) {
  workload.push([
    gameIds[i % 9],
    gameIds[(i * 5 + 3) % 9],
    i % 9 === 8 ? 20 + (i % 150) : 0.15 + ((i % 40) * 0.05),
    400 * (1 + (i % 4)),
    400 * (1 + ((i + 1) % 4))
  ]);
}

function bench(fn, iters) {
  for (let w = 0; w < 200; w++) fn(w);
  const t0 = performance.now();
  let sink = 0;
  for (let i = 0; i < iters; i++) sink += fn(i);
  const ms = performance.now() - t0;
  if (!Number.isFinite(sink)) throw new Error('Non-finite sink');
  return ms;
}

// Benchmark A: Full recalc + 9-game table + formatting (50,000 iterations)
const A_ITERS = 50_000;
const resPool = opt.createResult();
const rowsPool = new Array(9);
const aBaseMs = bench(i => {
  const [fg, tg, s, fd, td] = workload[i & 255];
  const r = baselineFullRecalc(fg, tg, s, fd, td);
  return r.html.length;
}, A_ITERS);
const aOptMs = bench(i => {
  const [fg, tg, s, fd, td] = workload[i & 255];
  const r = opt.convert(fg, tg, s, fd, td, resPool);
  opt.computeTable(r.degPerInch, r.toDpi, tg, rowsPool);
  return rowsPool[8].sensText.length + opt.fmtInt(r.targetEdpi).length + opt.fmtInt(r.valEdpi).length + opt.fmtInt(r.csEdpi).length;
}, A_ITERS);

// Benchmark B: Single-pair conversion core (500,000 iterations)
const B_ITERS = 500_000;
const bBaseMs = bench(i => {
  const [fg, tg, s, fd, td] = workload[i & 255];
  return baselineSingleConvert(fg, tg, s, fd, td);
}, B_ITERS);
const bOptMs = bench(i => {
  const [fg, tg, s, fd, td] = workload[i & 255];
  const r = opt.convert(fg, tg, s, fd, td, resPool);
  return r.targetSens + r.cm360 + r.targetEdpi + r.valEdpi + r.csEdpi + r.padWidth;
}, B_ITERS);

// Benchmark C: Interactive UI DOM updates (10,000 events: target switches, sens tweaks, no-ops)
const C_ITERS = 10_000;
const cEvents = Array.from({ length: C_ITERS }, (_, i) => ({
  fg: 'valorant',
  tg: gameIds[i % 9],
  sensStr: (0.35 + (Math.floor(i / 8) % 20) * 0.01).toFixed(2)
}));
const domBase = createMockDOM();
domBase.resetStats();
const cBaseT0 = performance.now();
for (let i = 0; i < C_ITERS; i++) {
  const ev = cEvents[i];
  const r = baselineFullRecalc(ev.fg, ev.tg, ev.sensStr, '800', '800');
  domBase.map.resSens.textContent = r.resSensText;
  domBase.map.resCm.textContent = r.cm360.toFixed(2) + ' cm';
  domBase.map.resEdpi.textContent = r.resEdpiText;
  domBase.map.allGamesBody.innerHTML = r.html;
}
const cBaseMs = performance.now() - cBaseT0;
const cBaseStats = domBase.stats();

const domOpt = createMockDOM();
globalThis.document = domOpt;
opt.initUI();
domOpt.resetStats();
const cOptT0 = performance.now();
for (let i = 0; i < C_ITERS; i++) {
  const ev = cEvents[i];
  domOpt.map.fromGame.value = ev.fg;
  domOpt.map.toGame.value = ev.tg;
  domOpt.map.fromSens.value = ev.sensStr;
  domOpt.map.fromSens.dispatch('input');
}
const cOptMs = performance.now() - cOptT0;
const cOptStats = domOpt.stats();
delete globalThis.document;

const aSpeedup = aBaseMs / aOptMs;
const bSpeedup = bBaseMs / bOptMs;
const cSpeedup = cBaseMs / cOptMs;

console.log('=== FPS Sensitivity Converter Benchmark (BEFORE vs AFTER) ===');
console.log(`A. Full Recalc + 9-Game Table + Formatting (${A_ITERS.toLocaleString()} runs):`);
console.log(`   Baseline : ${aBaseMs.toFixed(2)} ms (${(A_ITERS / (aBaseMs / 1000)).toFixed(0)} ops/s)`);
console.log(`   Optimized: ${aOptMs.toFixed(2)} ms (${(A_ITERS / (aOptMs / 1000)).toFixed(0)} ops/s)`);
console.log(`   Speedup  : ${aSpeedup.toFixed(1)}x`);
console.log(`B. Core Conversion Engine (${B_ITERS.toLocaleString()} runs):`);
console.log(`   Baseline : ${bBaseMs.toFixed(2)} ms`);
console.log(`   Optimized: ${bOptMs.toFixed(2)} ms`);
console.log(`   Speedup  : ${bSpeedup.toFixed(1)}x`);
console.log(`C. Interactive DOM Updates (${C_ITERS.toLocaleString()} events):`);
console.log(`   Baseline : ${cBaseMs.toFixed(2)} ms | nodes created=${cBaseStats.nodeCreations.toLocaleString()} | innerHTML parses=${cBaseStats.innerHtmlParses.toLocaleString()}`);
console.log(`   Optimized: ${cOptMs.toFixed(2)} ms | nodes created=${cOptStats.nodeCreations.toLocaleString()} | innerHTML parses=${cOptStats.innerHtmlParses.toLocaleString()}`);
console.log(`   Speedup  : ${cSpeedup.toFixed(1)}x`);
