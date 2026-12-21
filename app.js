// FPS Mouse Sensitivity, eDPI & cm/360 Converter (9 Games + 5 Languages)
(function (root) {
  'use strict';

  const MIN_SENS = 0.0001, MAX_SENS = 1e6, MIN_DPI = 50, MAX_DPI = 1e5;
  const CM_PER_360 = 360 * 2.54; // 914.4
  const MC_F_SCALE = 0.6 / 200, MC_F_OFFSET = 0.2, MC_COEFF = 1.2;
  const MC_MIN_DPC = MC_COEFF * MC_F_OFFSET * MC_F_OFFSET * MC_F_OFFSET; // 0.0096
  const MC_INV_COEFF = 1 / MC_COEFF, MC_INV_SCALE = 200 / 0.6;
  const INV_YAW_VAL = 1 / 0.07, INV_YAW_CS2 = 1 / 0.022;

  // Precomputed zero-padded digit tables for O(1) allocation-minimal formatting
  const PAD2 = new Array(100);
  for (let i = 0; i < 100; i++) PAD2[i] = i < 10 ? '0' + i : '' + i;
  const PAD3 = new Array(1000);
  for (let i = 0; i < 1000; i++) PAD3[i] = i < 10 ? '00' + i : i < 100 ? '0' + i : '' + i;

  const I18N = {
    en: {
      low: '🎯 Low Sens (Precision / Arm Aim)',
      mid: '⚡ Balanced Pro Range (25–45 cm/360°)',
      high: '🔥 High Sens (Fast Wrist / Flick)',
      copied: 'Converted sensitivity copied!',
      eqSub: (cm, inch) => `Identical ${cm} cm/360° (${inch} in/360°) physical turn distance`,
      padFit: w => `Needs ≥${w} cm mousepad for 180° swipe`,
      presetLoaded: (n, g, s, d) => `Loaded ${n} (${g} · ${s} @ ${d} DPI)`
    },
    zh: {
      low: '🎯 低敏精准流（手臂流 / 爆头稳）',
      mid: '⚡ 职业均衡黄金区（25–45 cm/360°）',
      high: '🔥 高敏拉枪流（手腕流 / 极速转身）',
      copied: '换算后的灵敏度已复制！',
      eqSub: (cm, inch) => `严格保持 ${cm} cm/360°（${inch} 英寸/360°）同等物理转身距离`,
      padFit: w => `单次 180° 转身建议鼠标垫宽度 ≥${w} cm`,
      presetLoaded: (n, g, s, d) => `已载入职业哥 ${n}（${g} · ${s} @ ${d} DPI）`
    },
    ja: {
      low: '🎯 ローセンシ（精密エイム・腕狙い）',
      mid: '⚡ プロ標準バランス帯（振り向き 12.5–22.5 cm）',
      high: '🔥 ハイセンシ（手首エイム・高速フリック）',
      copied: '変換後の感度をコピーしました！',
      eqSub: (cm, _, half) => `360° = ${cm} cm（振り向き180° = ${half} cm）を完全一致`,
      padFit: w => `振り向き180°に最低 ${w} cm のマウスパッド幅が必要`,
      presetLoaded: (n, g, s, d) => `${n} の設定を適用（${g} · ${s} @ ${d} DPI）`
    },
    es: {
      low: '🎯 Sens Baja (Precisión / Brazo)',
      mid: '⚡ Rango Pro Equilibrado (25–45 cm/360°)',
      high: '🔥 Sens Alta (Muñeca / Flicks Rápidos)',
      copied: '¡Sensibilidad convertida copiada!',
      eqSub: (cm, inch) => `Misma distancia física de ${cm} cm/360° (${inch} in/360°)`,
      padFit: w => `Requiere alfombrilla ≥${w} cm para giro de 180°`,
      presetLoaded: (n, g, s, d) => `Preset ${n} cargado (${g} · ${s} @ ${d} DPI)`
    },
    pt: {
      low: '🎯 Sens Baixa (Precisão / Braço)',
      mid: '⚡ Faixa Pro Equilibrada (25–45 cm/360°)',
      high: '🔥 Sens Alta (Pulso / Flicks Rápidos)',
      copied: 'Sensibilidade convertida copiada!',
      eqSub: (cm, inch) => `Mesma distância física de ${cm} cm/360° (${inch} pol/360°)`,
      padFit: w => `Exige mousepad ≥${w} cm para giro de 180°`,
      presetLoaded: (n, g, s, d) => `Preset ${n} carregado (${g} · ${s} @ ${d} DPI)`
    }
  };

  // Exact degrees-per-count yaw constants (pre-indexed for O(1) lookup)
  const GAMES = [
    { id: 'valorant',  name: 'Valorant',                  yaw: 0.07,        dec: 3, note: '0.07°/count' },
    { id: 'cs2',       name: 'CS2 / CS:GO',               yaw: 0.022,       dec: 3, note: '0.022°/count' },
    { id: 'apex',      name: 'Apex Legends',              yaw: 0.022,       dec: 3, note: '0.022°/count (Source)' },
    { id: 'ow2',       name: 'Overwatch 2',               yaw: 0.0066,      dec: 2, note: '0.0066°/count' },
    { id: 'cod',       name: 'Call of Duty / Warzone',    yaw: 0.0066,      dec: 2, note: '0.0066°/count' },
    { id: 'fortnite',  name: 'Fortnite (% Slider)',       yaw: 0.005555,    dec: 2, pct: true, note: '0.005555°/%' },
    { id: 'r6',        name: 'Rainbow Six Siege',         yaw: 0.005729578, dec: 2, note: 'Default 0.02 mult' },
    { id: 'roblox',    name: 'Roblox (FPS / Rivals)',     yaw: 0.144,       dec: 3, note: '0.144°/count' },
    { id: 'minecraft', name: 'Minecraft Java (% Slider)', yaw: 0,           dec: 1, pct: true, isMc: true, note: 'Cubic 1.2×(0.6s+0.2)³' }
  ];

  const GAME_COUNT = GAMES.length;
  const GAME_BY_ID = Object.create(null);
  const PAIR_RATIO = new Float64Array(GAME_COUNT * GAME_COUNT);
  for (let i = 0; i < GAME_COUNT; i++) {
    const g = GAMES[i];
    g.idx = i;
    g.invYaw = g.yaw > 0 ? 1 / g.yaw : 0;
    GAME_BY_ID[g.id] = g;
  }
  for (let i = 0; i < GAME_COUNT; i++) {
    for (let j = 0; j < GAME_COUNT; j++) {
      PAIR_RATIO[i * GAME_COUNT + j] = GAMES[i].yaw && GAMES[j].yaw ? GAMES[i].yaw / GAMES[j].yaw : 0;
    }
  }

  const PROS = {
    tenz:   { name: 'TenZ',        game: 'valorant', sens: 0.30, dpi: 1600 },
    aspas:  { name: 'aspas',       game: 'valorant', sens: 0.40, dpi: 800 },
    demon1: { name: 'Demon1',      game: 'valorant', sens: 0.10, dpi: 1600 },
    donk:   { name: 'donk',        game: 'cs2',      sens: 1.25, dpi: 800 },
    zywoo:  { name: 'ZywOo',       game: 'cs2',      sens: 2.00, dpi: 400 },
    s1mple: { name: 's1mple',      game: 'cs2',      sens: 3.09, dpi: 400 },
    hal:    { name: 'ImperialHal', game: 'apex',     sens: 1.20, dpi: 800 }
  };

  function getGame(id) {
    return (typeof id === 'string' && GAME_BY_ID[id]) || GAMES[0];
  }

  function sanitize(raw, fallback, min, max) {
    const n = typeof raw === 'number' ? raw : parseFloat(raw);
    if (!Number.isFinite(n)) return fallback;
    return n < min ? min : n > max ? max : n;
  }

  function dpcOf(g, sens) {
    const s = Number.isFinite(sens) && sens > 0 ? sens : 0;
    if (g.isMc) {
      const f = s * MC_F_SCALE + MC_F_OFFSET;
      return MC_COEFF * f * f * f;
    }
    return s * g.yaw;
  }

  function sensOf(g, dpc) {
    if (!Number.isFinite(dpc) || dpc <= 0) return 0;
    if (g.isMc) {
      if (dpc <= MC_MIN_DPC) return 0;
      const res = (Math.cbrt(dpc * MC_INV_COEFF) - MC_F_OFFSET) * MC_INV_SCALE;
      return res > 0 ? res : 0;
    }
    return dpc * g.invYaw;
  }

  function fmtFixed(val, dec) {
    const v = Number.isFinite(val) && val > 0 ? val : 0;
    if (v >= 2e6) return v.toFixed(dec);
    if (dec === 3) {
      const sc = Math.round(v * 1000), ip = (sc / 1000) | 0;
      return ip + '.' + PAD3[sc - ip * 1000];
    }
    if (dec === 2) {
      const sc = Math.round(v * 100), ip = (sc / 100) | 0;
      return ip + '.' + PAD2[sc - ip * 100];
    }
    const sc = Math.round(v * 10), ip = (sc / 10) | 0;
    return ip + '.' + (sc - ip * 10);
  }

  function fmtOf(g, val) {
    const s = fmtFixed(val, g.dec);
    return g.pct ? s + '%' : s;
  }

  function fmtInt(val) {
    const n = Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
    if (n < 1000) return '' + n;
    if (n < 1000000) {
      const hi = (n / 1000) | 0;
      return hi + ',' + PAD3[n - hi * 1000];
    }
    const s = '' + n;
    let i = s.length % 3 || 3, out = s.slice(0, i);
    for (; i < s.length; i += 3) out += ',' + s.slice(i, i + 3);
    return out;
  }

  function createResult() {
    return {
      fromGame: 'valorant', toGame: 'cs2', fromSens: 0.35, fromDpi: 800, toDpi: 800,
      degPerInch: 0, targetDpc: 0, targetSens: 0, clamped: false,
      cm360: 0, actualCm360: 0, cm180: 0, in360: 0,
      targetEdpi: 0, valEdpi: 0, csEdpi: 0, padWidth: 0, tier: 'low'
    };
  }

  const degPerCount = (id, sens) => dpcOf(getGame(id), sens);
  const sensFromDegPerCount = (id, dpc) => sensOf(getGame(id), dpc);
  const fmtSens = (id, val) => fmtOf(getGame(id), val);
  const classifyTier = cm360 => (cm360 > 45 ? 'low' : cm360 >= 25 ? 'mid' : 'high');

  function convert(fromId, toId, rawSens, rawFromDpi, rawToDpi, out) {
    const fg = getGame(fromId), tg = getGame(toId);
    const sens = sanitize(rawSens, 0.35, fg.isMc ? 0 : MIN_SENS, MAX_SENS);
    const fromDpi = sanitize(rawFromDpi, 800, MIN_DPI, MAX_DPI);
    const toDpi = sanitize(rawToDpi, fromDpi, MIN_DPI, MAX_DPI);

    const dpcFrom = dpcOf(fg, sens);
    const degPerInch = dpcFrom * fromDpi;
    const invDpiDeg = 1 / degPerInch;
    const in360 = 360 * invDpiDeg;
    const cm360 = CM_PER_360 * invDpiDeg;
    const cm180 = cm360 * 0.5;
    const targetDpc = fromDpi === toDpi ? dpcFrom : degPerInch / toDpi;

    let targetSens;
    if (fg === tg && fromDpi === toDpi) {
      targetSens = sens;
    } else if (!fg.isMc && !tg.isMc) {
      const ratio = PAIR_RATIO[fg.idx * GAME_COUNT + tg.idx];
      targetSens = fromDpi === toDpi ? sens * ratio : sens * ratio * (fromDpi / toDpi);
    } else {
      targetSens = sensOf(tg, targetDpc);
    }

    const clamped = !!(tg.isMc && targetDpc < MC_MIN_DPC);
    const actualCm360 = clamped ? CM_PER_360 / (MC_MIN_DPC * toDpi) : cm360;
    const targetEdpi = tg.isMc ? targetSens * toDpi * 0.01 : targetSens * toDpi;

    const r = out || createResult();
    r.fromGame = fg.id; r.toGame = tg.id; r.fromSens = sens;
    r.fromDpi = fromDpi; r.toDpi = toDpi; r.degPerInch = degPerInch;
    r.targetDpc = targetDpc; r.targetSens = targetSens; r.clamped = clamped;
    r.cm360 = cm360; r.actualCm360 = actualCm360; r.cm180 = cm180; r.in360 = in360;
    r.targetEdpi = targetEdpi; r.valEdpi = degPerInch * INV_YAW_VAL; r.csEdpi = degPerInch * INV_YAW_CS2;
    r.padWidth = Math.ceil(cm180 + 4); r.tier = classifyTier(cm360);
    return r;
  }

  function computeTable(degPerInch, toDpi, targetId, outRows) {
    const targetDpc = degPerInch / toDpi;
    const cm360 = CM_PER_360 / degPerInch;
    const cm360Str = fmtFixed(cm360, 2) + ' cm';
    const rows = outRows || new Array(GAME_COUNT);
    for (let i = 0; i < GAME_COUNT; i++) {
      const g = GAMES[i];
      const sVal = sensOf(g, targetDpc);
      const clamped = !!(g.isMc && targetDpc < MC_MIN_DPC);
      const rowCm = clamped ? CM_PER_360 / (MC_MIN_DPC * toDpi) : cm360;
      const eVal = Math.round(g.isMc ? sVal * toDpi * 0.01 : sVal * toDpi);
      let row = rows[i];
      if (!row) row = rows[i] = { id: g.id, name: g.name, note: g.note, sens: 0, sensText: '', edpi: 0, edpiText: '', cm360: 0, cmText: '', clamped: false, active: false };
      row.sens = sVal;
      row.sensText = fmtOf(g, sVal);
      row.edpi = eVal;
      row.edpiText = eVal < 1000 ? '' + eVal : eVal < 1000000 ? (((eVal / 1000) | 0) + ',' + PAD3[eVal - (((eVal / 1000) | 0) * 1000)]) : fmtInt(eVal);
      row.cm360 = rowCm;
      row.cmText = clamped ? fmtFixed(rowCm, 2) + ' cm' : cm360Str;
      row.clamped = clamped;
      row.active = g.id === targetId;
    }
    return rows;
  }

  function swapState(fromId, toId, rawSens, rawFromDpi, rawToDpi) {
    const r = convert(fromId, toId, rawSens, rawFromDpi, rawToDpi);
    return {
      fromGame: r.toGame,
      toGame: r.fromGame,
      fromSens: r.targetSens > 0 ? Number(r.targetSens.toPrecision(6)) : 0,
      fromDpi: r.toDpi,
      toDpi: r.fromDpi
    };
  }

  function initUI() {
    const $ = id => document.getElementById(id);
    const elFromGame = $('fromGame'), elToGame = $('toGame');
    if (!elFromGame || !elToGame) return;

    const T = I18N[(document.documentElement.lang || 'en').toLowerCase().slice(0, 2)] || I18N.en;
    const mk = (tag, txt, cls) => {
      const n = document.createElement(tag);
      if (txt) n.textContent = txt;
      if (cls) n.className = cls;
      return n;
    };
    const set = (el, txt) => { if (el && el.textContent !== txt) el.textContent = txt; };

    const elFromSens = $('fromSens'), elFromDpi = $('fromDpi'), elToDpi = $('toDpi');
    const elResSens = $('resSens'), elResSub = $('resSub'), elResCm = $('resCm'), elResHalf = $('resHalf');
    const elResEdpi = $('resEdpi'), elResValEdpi = $('resValEdpi'), elResCsEdpi = $('resCsEdpi');
    const elResPad = $('resPad'), elTier = $('resTier'), elAllBody = $('allGamesBody'), elToast = $('toast');

    let toastTimer = 0;
    const showToast = msg => {
      if (!elToast) return;
      elToast.textContent = msg;
      elToast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => elToast.classList.remove('show'), 2200);
    };

    if (elFromGame.options.length === 0) {
      const f1 = document.createDocumentFragment(), f2 = document.createDocumentFragment();
      for (let i = 0; i < GAME_COUNT; i++) {
        const o = mk('option', GAMES[i].name);
        o.value = GAMES[i].id;
        f1.appendChild(o);
        f2.appendChild(o.cloneNode(true));
      }
      elFromGame.appendChild(f1);
      elToGame.appendChild(f2);
      elFromGame.value = 'valorant';
      elToGame.value = 'cs2';
    }

    let tableCells = null;
    if (elAllBody) {
      const frag = document.createDocumentFragment();
      tableCells = new Array(GAME_COUNT);
      for (let i = 0; i < GAME_COUNT; i++) {
        const g = GAMES[i], tr = mk('tr');
        const tdName = mk('td'), tdSens = mk('td'), tdEdpi = mk('td'), tdCm = mk('td');
        const pill = mk('span', '', 'pill');
        tdName.appendChild(mk('strong', g.name));
        tdSens.appendChild(pill);
        tr.append(tdName, tdSens, tdEdpi, tdCm, mk('td', g.note));
        frag.appendChild(tr);
        tableCells[i] = { tr, pill, tdEdpi, tdCm, sensText: '', edpiText: '', cmText: '', active: false };
      }
      elAllBody.textContent = '';
      elAllBody.appendChild(frag);
    }

    const resPool = createResult(), rowsPool = new Array(GAME_COUNT);
    let lastFg = '', lastRawSens = '', lastRawFDpi = '', lastRawTDpi = '', lastTargetIdx = -1;

    function recalc() {
      const fg = elFromGame.value, tg = elToGame.value;
      const rawSens = elFromSens ? elFromSens.value : '0.35';
      const rawFromDpi = elFromDpi ? elFromDpi.value : '800';
      const rawToDpi = elToDpi ? elToDpi.value : '800';
      const tgIdx = getGame(tg).idx;
      const physChanged = fg !== lastFg || rawSens !== lastRawSens || rawFromDpi !== lastRawFDpi || rawToDpi !== lastRawTDpi;
      if (!physChanged && tgIdx === lastTargetIdx) return;

      if (physChanged) {
        lastFg = fg; lastRawSens = rawSens; lastRawFDpi = rawFromDpi; lastRawTDpi = rawToDpi;
        const r = convert(fg, tg, rawSens, rawFromDpi, rawToDpi, resPool);
        const cmStr = fmtFixed(r.cm360, 2), halfStr = fmtFixed(r.cm180, 2);
        set(elResSub, T.eqSub(cmStr, fmtFixed(r.in360, 2), halfStr));
        set(elResCm, cmStr + ' cm');
        set(elResHalf, halfStr + ' cm');
        set(elResValEdpi, fmtInt(r.valEdpi));
        set(elResCsEdpi, fmtInt(r.csEdpi));
        set(elResPad, T.padFit(r.padWidth));
        if (elTier) {
          const cls = 'badge-tier tier-' + r.tier;
          if (elTier.className !== cls) elTier.className = cls;
          set(elTier, T[r.tier]);
        }
        computeTable(r.degPerInch, r.toDpi, tg, rowsPool);
        if (tableCells) {
          for (let i = 0; i < GAME_COUNT; i++) {
            const row = rowsPool[i], c = tableCells[i];
            if (c.sensText !== row.sensText) c.pill.textContent = c.sensText = row.sensText;
            if (c.edpiText !== row.edpiText) c.tdEdpi.textContent = c.edpiText = row.edpiText;
            if (c.cmText !== row.cmText) c.tdCm.textContent = c.cmText = row.cmText;
          }
        }
      }

      if (tableCells && lastTargetIdx !== tgIdx) {
        if (lastTargetIdx >= 0) tableCells[lastTargetIdx].tr.classList.remove('is-active');
        tableCells[tgIdx].tr.classList.add('is-active');
      }
      lastTargetIdx = tgIdx;
      const activeRow = rowsPool[tgIdx];
      resPool.toGame = activeRow.id;
      resPool.targetSens = activeRow.sens;
      resPool.actualCm360 = activeRow.cm360;
      set(elResSens, activeRow.sensText);
      set(elResEdpi, activeRow.edpiText);
    }

    elFromGame.addEventListener('change', recalc);
    elToGame.addEventListener('change', recalc);
    [elFromSens, elFromDpi, elToDpi].forEach(el => {
      if (!el) return;
      el.addEventListener('input', recalc);
      el.addEventListener('change', recalc);
    });

    const btnSwap = $('btnSwap');
    if (btnSwap) {
      btnSwap.addEventListener('click', () => {
        const next = swapState(elFromGame.value, elToGame.value, elFromSens.value, elFromDpi.value, elToDpi.value);
        elFromGame.value = next.fromGame; elToGame.value = next.toGame;
        elFromSens.value = next.fromSens; elFromDpi.value = next.fromDpi; elToDpi.value = next.toDpi;
        recalc();
      });
    }

    const btnCopy = $('btnCopy');
    if (btnCopy) {
      btnCopy.addEventListener('click', () => {
        const activeRow = rowsPool[lastTargetIdx] || rowsPool[0];
        const txt = `${activeRow.name}: ${activeRow.sensText} @ ${resPool.toDpi} DPI (${activeRow.cmText}/360°)`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(() => showToast(T.copied)).catch(() => {});
        }
      });
    }

    document.querySelectorAll('[data-pro]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = PROS[btn.dataset.pro];
        if (!p) return;
        elFromGame.value = p.game; elFromSens.value = p.sens;
        elFromDpi.value = p.dpi; elToDpi.value = p.dpi;
        if (elToGame.value === p.game) elToGame.value = p.game === 'valorant' ? 'cs2' : 'valorant';
        recalc();
        showToast(T.presetLoaded(p.name, getGame(p.game).name, p.sens, p.dpi));
      });
    });

    recalc();
  }

  function initMatrixGA() {
    if (typeof window === 'undefined' || window.__matrixGaBound) return;
    window.__matrixGaBound = true;
    const siteSlug = (location.pathname.split('/').filter(Boolean)[0]) || 'root';
    let lastToolTs = 0;
    const sendEvt = (name, params) => {
      try { if (typeof window.gtag === 'function') window.gtag('event', name, Object.assign({ site_slug: siteSlug }, params)); } catch (_) {}
    };
    const sendTool = label => {
      const now = Date.now();
      if (now - lastToolTs > 4000) { lastToolTs = now; sendEvt('tool_use', { action_label: label }); }
    };
    document.addEventListener('click', e => {
      const t = e.target, a = t && t.closest ? t.closest('a[href]') : null;
      if (a) {
        const href = a.getAttribute('href') || '';
        if (a.hasAttribute('data-matrix-link') || (href.indexOf('acfun233333-boop.github.io/') !== -1 && href.indexOf('/' + siteSlug + '/') === -1)) {
          const m = href.match(/github\.io\/([^\/?#]+)/);
          sendEvt('matrix_cross_click', { target_site: m ? m[1] : href, link_text: (a.textContent || '').trim().slice(0, 60) });
        }
        return;
      }
      const btn = t && t.closest ? t.closest('button, [role="button"]') : null;
      if (!btn) return;
      const raw = (btn.id || btn.textContent || '').trim().slice(0, 60);
      if (/download|share|copy|png|export|certificate|challenge|导出|下载|分享|复制|证书/i.test((btn.id || '') + ' ' + (btn.textContent || ''))) {
        sendEvt('share_or_download', { action_label: raw });
      } else {
        sendTool(raw);
      }
    }, { passive: true });
    document.addEventListener('change', e => {
      const el = e.target;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) sendTool((el.id || el.name || el.tagName).slice(0, 60));
    }, { passive: true });
  }

  const api = {
    GAMES, PROS, I18N, PAIR_RATIO,
    MIN_SENS, MAX_SENS, MIN_DPI, MAX_DPI, CM_PER_360, MC_MIN_DPC,
    getGame, sanitize, degPerCount, sensFromDegPerCount,
    fmtSens, fmtFixed, fmtInt, classifyTier,
    convert, computeTable, createResult, swapState, initUI, initMatrixGA
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (root) root.FPSConverter = api;

  if (typeof document !== 'undefined') { initUI(); initMatrixGA(); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
