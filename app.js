// FPS Mouse Sensitivity, eDPI & cm/360 Converter (9 Games + 5 Languages)
(function () {
  const LANG = (document.documentElement.lang || 'en').toLowerCase();
  const LKEY = LANG.startsWith('zh') ? 'zh' : LANG.startsWith('ja') ? 'ja' : LANG.startsWith('es') ? 'es' : LANG.startsWith('pt') ? 'pt' : 'en';

  const I18N = {
    en: {
      low: '🎯 Low Sens (Precision / Arm Aim)',
      mid: '⚡ Balanced Pro Range (25–45 cm/360°)',
      high: '🔥 High Sens (Fast Wrist / Flick)',
      copied: 'Converted sensitivity copied!',
      eqSub: 'Identical {cm} cm/360° ({inch} in/360°) physical turn distance',
      mcUnit: '% (MC Slider)',
      fnUnit: '% (Fortnite)',
      padFit: 'Needs ≥{w} cm mousepad for 180° swipe',
      presetLoaded: 'Loaded {name} ({game} · {sens} @ {dpi} DPI)'
    },
    zh: {
      low: '🎯 低敏精准流（手臂流 / 爆头稳）',
      mid: '⚡ 职业均衡黄金区（25–45 cm/360°）',
      high: '🔥 高敏拉枪流（手腕流 / 极速转身）',
      copied: '换算后的灵敏度已复制！',
      eqSub: '严格保持 {cm} cm/360°（{inch} 英寸/360°）同等物理转身距离',
      mcUnit: '%（MC 滑块）',
      fnUnit: '%（堡垒之夜）',
      padFit: '单次 180° 转身建议鼠标垫宽度 ≥{w} cm',
      presetLoaded: '已载入职业哥 {name}（{game} · {sens} @ {dpi} DPI）'
    },
    ja: {
      low: '🎯 ローセンシ（精密エイム・腕狙い）',
      mid: '⚡ プロ標準バランス帯（振り向き 12.5–22.5 cm）',
      high: '🔥 ハイセンシ（手首エイム・高速フリック）',
      copied: '変換後の感度をコピーしました！',
      eqSub: '360° = {cm} cm（振り向き180° = {half} cm）を完全一致',
      mcUnit: '%（マイクラ設定）',
      fnUnit: '%（フォートナイト）',
      padFit: '振り向き180°に最低 {w} cm のマウスパッド幅が必要',
      presetLoaded: '{name} の設定を適用（{game} · {sens} @ {dpi} DPI）'
    },
    es: {
      low: '🎯 Sens Baja (Precisión / Brazo)',
      mid: '⚡ Rango Pro Equilibrado (25–45 cm/360°)',
      high: '🔥 Sens Alta (Muñeca / Flicks Rápidos)',
      copied: '¡Sensibilidad convertida copiada!',
      eqSub: 'Misma distancia física de {cm} cm/360° ({inch} in/360°)',
      mcUnit: '% (Minecraft)',
      fnUnit: '% (Fortnite)',
      padFit: 'Requiere alfombrilla ≥{w} cm para giro de 180°',
      presetLoaded: 'Preset {name} cargado ({game} · {sens} @ {dpi} DPI)'
    },
    pt: {
      low: '🎯 Sens Baixa (Precisão / Braço)',
      mid: '⚡ Faixa Pro Equilibrada (25–45 cm/360°)',
      high: '🔥 Sens Alta (Pulso / Flicks Rápidos)',
      copied: 'Sensibilidade convertida copiada!',
      eqSub: 'Mesma distância física de {cm} cm/360° ({inch} pol/360°)',
      mcUnit: '% (Minecraft)',
      fnUnit: '% (Fortnite)',
      padFit: 'Exige mousepad ≥{w} cm para giro de 180°',
      presetLoaded: 'Preset {name} carregado ({game} · {sens} @ {dpi} DPI)'
    }
  };
  const T = I18N[LKEY] || I18N.en;

  // Exact degrees-per-count yaw constants
  const GAMES = [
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

  const PROS = {
    tenz: { name: 'TenZ', game: 'valorant', sens: 0.30, dpi: 1600 },
    aspas: { name: 'aspas', game: 'valorant', sens: 0.40, dpi: 800 },
    demon1: { name: 'Demon1', game: 'valorant', sens: 0.10, dpi: 1600 },
    donk: { name: 'donk', game: 'cs2', sens: 1.25, dpi: 800 },
    zywoo: { name: 'ZywOo', game: 'cs2', sens: 2.00, dpi: 400 },
    s1mple: { name: 's1mple', game: 'cs2', sens: 3.09, dpi: 400 },
    hal: { name: 'ImperialHal', game: 'apex', sens: 1.20, dpi: 800 }
  };

  function getGame(id) {
    return GAMES.find(g => g.id === id) || GAMES[0];
  }

  // Convert (game, sens, dpi) -> degrees per mouse count
  function degPerCount(gameId, sens) {
    const g = getGame(gameId);
    if (g.isMc) {
      // slider pct (0..200) -> internal s = pct/200
      const s = Math.max(0, sens) / 200;
      const f = s * 0.6 + 0.2;
      return 1.2 * f * f * f;
    }
    return sens * g.yaw;
  }

  // Convert target degPerCount -> sensitivity in target game
  function sensFromDegPerCount(gameId, dpc) {
    const g = getGame(gameId);
    if (g.isMc) {
      const f = Math.cbrt(Math.max(0.00001, dpc) / 1.2);
      const s = (f - 0.2) / 0.6;
      return Math.max(0, s * 200);
    }
    return dpc / g.yaw;
  }

  function fmtSens(gameId, val) {
    const g = getGame(gameId);
    if (!Number.isFinite(val) || val < 0) return '0';
    if (g.isMc) return val.toFixed(1) + '%';
    if (g.isPct) return val.toFixed(2) + '%';
    return val.toFixed(g.dec);
  }

  const elFromGame = document.getElementById('fromGame');
  const elToGame = document.getElementById('toGame');
  const elFromSens = document.getElementById('fromSens');
  const elFromDpi = document.getElementById('fromDpi');
  const elToDpi = document.getElementById('toDpi');
  const elResSens = document.getElementById('resSens');
  const elResSub = document.getElementById('resSub');
  const elResCm = document.getElementById('resCm');
  const elResHalf = document.getElementById('resHalf');
  const elResEdpi = document.getElementById('resEdpi');
  const elResValEdpi = document.getElementById('resValEdpi');
  const elResCsEdpi = document.getElementById('resCsEdpi');
  const elResPad = document.getElementById('resPad');
  const elTier = document.getElementById('resTier');
  const elAllBody = document.getElementById('allGamesBody');
  const elToast = document.getElementById('toast');

  if (!elFromGame || !elToGame) return;

  function showToast(msg) {
    if (!elToast) return;
    elToast.textContent = msg;
    elToast.classList.add('show');
    clearTimeout(window.__fpsToast);
    window.__fpsToast = setTimeout(() => elToast.classList.remove('show'), 2200);
  }

  function populateSelects() {
    if (elFromGame.options.length > 0) return;
    GAMES.forEach(g => {
      const o1 = document.createElement('option');
      o1.value = g.id; o1.textContent = g.name;
      elFromGame.appendChild(o1);
      const o2 = document.createElement('option');
      o2.value = g.id; o2.textContent = g.name;
      elToGame.appendChild(o2);
    });
    elFromGame.value = 'valorant';
    elToGame.value = 'cs2';
  }

  function recalc() {
    const fg = elFromGame.value;
    const tg = elToGame.value;
    const sens = Math.max(0.0001, parseFloat(elFromSens.value) || 0.35);
    const fDpi = Math.max(50, parseFloat(elFromDpi.value) || 800);
    const tDpi = Math.max(50, parseFloat(elToDpi.value) || fDpi);

    const dpcFrom = degPerCount(fg, sens);
    const degPerInch = dpcFrom * fDpi;
    const in360 = 360 / degPerInch;
    const cm360 = in360 * 2.54;
    const cm180 = cm360 / 2;

    const targetDpc = degPerInch / tDpi;
    const targetSens = sensFromDegPerCount(tg, targetDpc);

    // Equivalent eDPIs
    const targetEdpi = getGame(tg).isMc ? (targetSens * tDpi / 100) : (targetSens * tDpi);
    const valSensAt800 = sensFromDegPerCount('valorant', degPerInch / 800);
    const csSensAt800 = sensFromDegPerCount('cs2', degPerInch / 800);
    const valEdpi = valSensAt800 * 800;
    const csEdpi = csSensAt800 * 800;

    if (elResSens) elResSens.textContent = fmtSens(tg, targetSens);
    if (elResSub) {
      elResSub.textContent = T.eqSub
        .replace('{cm}', cm360.toFixed(2))
        .replace('{inch}', in360.toFixed(2))
        .replace('{half}', cm180.toFixed(2));
    }
    if (elResCm) elResCm.textContent = cm360.toFixed(2) + ' cm';
    if (elResHalf) elResHalf.textContent = cm180.toFixed(2) + ' cm';
    if (elResEdpi) elResEdpi.textContent = Math.round(targetEdpi).toLocaleString();
    if (elResValEdpi) elResValEdpi.textContent = Math.round(valEdpi).toLocaleString();
    if (elResCsEdpi) elResCsEdpi.textContent = Math.round(csEdpi).toLocaleString();
    if (elResPad) elResPad.textContent = T.padFit.replace('{w}', Math.ceil(cm180 + 4));

    if (elTier) {
      elTier.className = 'badge-tier ' + (cm360 > 45 ? 'tier-low' : cm360 >= 25 ? 'tier-mid' : 'tier-high');
      elTier.textContent = cm360 > 45 ? T.low : cm360 >= 25 ? T.mid : T.high;
    }

    if (elAllBody) {
      elAllBody.innerHTML = GAMES.map(g => {
        const sVal = sensFromDegPerCount(g.id, degPerInch / tDpi);
        const eVal = g.isMc ? Math.round(sVal * tDpi / 100) : Math.round(sVal * tDpi);
        const hl = g.id === tg ? ' style="background:rgba(56,189,248,0.12);font-weight:800;"' : '';
        return `<tr${hl}><td><strong>${g.name}</strong></td><td><span class="pill">${fmtSens(g.id, sVal)}</span></td><td>${eVal.toLocaleString()}</td><td>${cm360.toFixed(2)} cm</td><td>${g.note}</td></tr>`;
      }).join('');
    }
  }

  populateSelects();

  [elFromGame, elToGame, elFromSens, elFromDpi, elToDpi].forEach(el => {
    if (el) el.addEventListener('input', recalc);
    if (el) el.addEventListener('change', recalc);
  });

  const btnSwap = document.getElementById('btnSwap');
  if (btnSwap) {
    btnSwap.addEventListener('click', () => {
      const oldFg = elFromGame.value;
      const oldTg = elToGame.value;
      const curText = (elResSens ? elResSens.textContent : '').replace('%', '');
      const parsed = parseFloat(curText);
      elFromGame.value = oldTg;
      elToGame.value = oldFg;
      if (Number.isFinite(parsed) && parsed > 0) elFromSens.value = parsed;
      const oldD = elFromDpi.value;
      elFromDpi.value = elToDpi.value;
      elToDpi.value = oldD;
      recalc();
    });
  }

  const btnCopy = document.getElementById('btnCopy');
  if (btnCopy) {
    btnCopy.addEventListener('click', () => {
      const txt = `${getGame(elToGame.value).name}: ${elResSens.textContent} @ ${elToDpi.value} DPI (${elResCm.textContent}/360°)`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => showToast(T.copied));
      }
    });
  }

  document.querySelectorAll('[data-pro]').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = PROS[btn.dataset.pro];
      if (!p) return;
      elFromGame.value = p.game;
      elFromSens.value = p.sens;
      elFromDpi.value = p.dpi;
      elToDpi.value = p.dpi;
      if (elToGame.value === p.game) elToGame.value = p.game === 'valorant' ? 'cs2' : 'valorant';
      recalc();
      showToast(T.presetLoaded.replace('{name}', p.name).replace('{game}', getGame(p.game).name).replace('{sens}', p.sens).replace('{dpi}', p.dpi));
    });
  });

  recalc();
})();
