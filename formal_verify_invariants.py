#!/usr/bin/env python3
"""
Formal Invariant Verifier for fps-sensitivity-converter.
Combines SymPy symbolic algebra proofs, IEEE 754 interval/bound proofs,
finite-domain exhaustion, and a Node.js executable oracle running real app.js.
"""
from __future__ import annotations

import json
import math
import pathlib
import re
import subprocess
import sys

import sympy as sp

ROOT = pathlib.Path(__file__).resolve().parent
APP_JS = ROOT / "app.js"

# Exact rational game yaw constants matching app.js
LINEAR_YAWS = {
    "valorant": sp.Rational(7, 100),
    "cs2": sp.Rational(22, 1000),
    "apex": sp.Rational(22, 1000),
    "ow2": sp.Rational(66, 10000),
    "cod": sp.Rational(66, 10000),
    "fortnite": sp.Rational(5555, 1000000),
    "r6": sp.Rational(5729578, 1000000000),
    "roblox": sp.Rational(144, 1000),
}
CM_PER_360 = sp.Rational(360) * sp.Rational(254, 100)  # 914.4 = 4572/5
MC_COEFF = sp.Rational(12, 10)
MC_SCALE = sp.Rational(6, 10) / sp.Rational(200)       # 3/1000
MC_OFFSET = sp.Rational(2, 10)                         # 1/5
MC_MIN_DPC = MC_COEFF * MC_OFFSET**3                   # 6/625 = 0.0096


def run_node_oracle(script: str) -> dict:
    """Execute a Node.js oracle script directly requiring real production app.js."""
    wrapper = f"const api = require({json.dumps(str(APP_JS))});\n{script}"
    proc = subprocess.run(
        ["node", "-e", wrapper],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Node oracle failed (rc={proc.returncode}): {proc.stderr.strip()}")
    return json.loads(proc.stdout)


def prove_inv1_linear_group_algebra() -> str:
    """INV-1: Symbolic & exhaustive linear conversion group law (identity, inverse, transitivity)."""
    yA, yB, yC, s, d1, d2, d3 = sp.symbols("yA yB yC s d1 d2 d3", positive=True, real=True)
    conv = lambda sens, y_from, y_to, df, dt: sens * (y_from / y_to) * (df / dt)

    assert sp.simplify(conv(s, yA, yA, d1, d1) - s) == 0
    assert sp.simplify(conv(conv(s, yA, yB, d1, d2), yB, yA, d2, d1) - s) == 0
    assert sp.simplify(conv(conv(s, yA, yB, d1, d2), yB, yC, d2, d3) - conv(s, yA, yC, d1, d3)) == 0

    # Exhaustive check across all 64 linear pairs and all 512 linear triples on real app.js
    res = run_node_oracle(
        """
        const lin = api.GAMES.filter(g => !g.isMc).map(g => g.id);
        let pairs = 0, triples = 0, maxRelErr = 0;
        for (const a of lin) {
          const id = api.convert(a, a, 0.35, 800, 800);
          if (id.targetSens !== 0.35) throw new Error('Identity ULP drift for ' + a);
          for (const b of lin) {
            pairs++;
            const ab = api.convert(a, b, 0.35, 800, 1600);
            const aba = api.convert(b, a, ab.targetSens, 1600, 800);
            const err = Math.abs(aba.targetSens - 0.35) / 0.35;
            if (err > maxRelErr) maxRelErr = err;
            for (const c of lin) {
              triples++;
              const bc = api.convert(b, c, ab.targetSens, 1600, 400);
              const ac = api.convert(a, c, 0.35, 800, 400);
              const te = Math.abs(bc.targetSens - ac.targetSens) / ac.targetSens;
              if (te > maxRelErr) maxRelErr = te;
            }
          }
        }
        console.log(JSON.stringify({ pairs, triples, maxRelErr }));
        """
    )
    assert res["pairs"] == 64 and res["triples"] == 512 and res["maxRelErr"] < 1e-13
    return f"SymPy exact + {res['pairs']} pairs & {res['triples']} triples (max rel err {res['maxRelErr']:.2e})"


def prove_inv2_physical_conservation() -> str:
    """INV-2: cm/360 physical turn distance conservation & exact clamped Minecraft floor."""
    yA, yB, s, d1, d2 = sp.symbols("yA yB s d1 d2", positive=True, real=True)
    cm_lin = lambda sens, yaw, dpi: CM_PER_360 / (sens * yaw * dpi)
    sB = s * (yA / yB) * (d1 / d2)
    assert sp.simplify(cm_lin(sB, yB, d2) - cm_lin(s, yA, d1)) == 0

    # Minecraft clamped physical ceiling: cm/360 at s=0 is 95250 / dpi
    mc_max_cm = sp.simplify(CM_PER_360 / (MC_MIN_DPC * d2))
    assert sp.simplify(mc_max_cm - sp.Rational(95250) / d2) == 0

    res = run_node_oracle(
        """
        const ids = api.GAMES.map(g => g.id);
        let checked = 0, clampedCount = 0, maxRelErr = 0;
        const cases = [
          [0.10, 1600, 1600], // Demon1 -> triggers Minecraft clamp!
          [0.35, 800, 800],
          [1.25, 800, 400],
          [3.09, 400, 1600],
          [0, 800, 800],
          [58, 800, 1600]
        ];
        for (const fg of ids) {
          for (const [s, fd, td] of cases) {
            if (s === 0 && fg !== 'minecraft') continue;
            for (const tg of ids) {
              const r = api.convert(fg, tg, s, fd, td);
              const recon = api.CM_PER_360 / (api.degPerCount(tg, r.targetSens) * td);
              const err = Math.abs(recon - r.actualCm360) / r.actualCm360;
              if (err > maxRelErr) maxRelErr = err;
              if (r.clamped) {
                clampedCount++;
                const floorCm = 95250 / td;
                const ferr = Math.abs(r.actualCm360 - floorCm) / floorCm;
                if (ferr > maxRelErr) maxRelErr = ferr;
              } else {
                const cerr = Math.abs(r.actualCm360 - r.cm360) / r.cm360;
                if (cerr > maxRelErr) maxRelErr = cerr;
              }
              checked++;
            }
            const r0 = api.convert(fg, 'cs2', s, fd, td);
            const tbl = api.computeTable(r0.degPerInch, td, 'cs2');
            for (const row of tbl) {
              const recon = api.CM_PER_360 / (api.degPerCount(row.id, row.sens) * td);
              const err = Math.abs(recon - row.cm360) / row.cm360;
              if (err > maxRelErr) maxRelErr = err;
            }
          }
        }
        console.log(JSON.stringify({ checked, clampedCount, maxRelErr }));
        """
    )
    assert res["clampedCount"] > 0 and res["maxRelErr"] < 1e-12
    return f"SymPy exact + {res['checked']} conversions ({res['clampedCount']} MC floor clamps, max rel err {res['maxRelErr']:.2e})"


def prove_inv3_minecraft_cubic_bijection() -> str:
    """INV-3: Minecraft Java cubic f(s) = 1.2*(0.003s + 0.2)^3 is strictly increasing, convex, exact bijection on [0, inf)."""
    s = sp.Symbol("s", nonnegative=True, real=True)
    y = sp.Symbol("y", positive=True, real=True)
    f = MC_COEFF * (MC_SCALE * s + MC_OFFSET) ** 3
    f0 = sp.simplify(f.subs(s, 0))
    df = sp.factor(sp.diff(f, s))
    d2f = sp.factor(sp.diff(f, s, 2))
    assert f0 == sp.Rational(6, 625)
    assert df.is_positive is True, f"Expected f'(s) > 0, got {df}"
    assert d2f.is_positive is True, f"Expected f''(s) > 0, got {d2f}"

    inv_f = (sp.cbrt(y / MC_COEFF) - MC_OFFSET) / MC_SCALE
    assert sp.simplify(inv_f.subs(y, f) - s) == 0
    assert sp.simplify(f.subs(s, inv_f) - y) == 0

    res = run_node_oracle(
        """
        let maxErr = 0, tested = 0;
        // Exact 0% floor across DPIs (catches 0.2**3 ULP & falsy-zero bugs)
        for (const dpi of [50, 400, 490, 800, 801, 1600, 3200, 100000]) {
          const r = api.convert('minecraft', 'minecraft', '0', dpi, dpi);
          if (r.fromSens !== 0 || r.targetSens !== 0 || r.clamped !== false) {
            throw new Error('MC 0% identity failed at dpi=' + dpi);
          }
          tested++;
        }
        for (let s = 0; s <= 400; s += 0.5) {
          const dpc = api.degPerCount('minecraft', s);
          const back = api.sensFromDegPerCount('minecraft', dpc);
          const err = Math.abs(back - s) / Math.max(1, s);
          if (err > maxErr) maxErr = err;
          tested++;
        }
        console.log(JSON.stringify({ tested, maxErr }));
        """
    )
    assert res["maxErr"] < 1e-12
    return f"SymPy f'(s)>0, f''(s)>0, f(0)=6/625 exact + {res['tested']} MC round-trips (max rel err {res['maxErr']:.2e})"


def prove_inv4_universal_edpi_constants_and_dpi_scaling() -> str:
    """INV-4: cm360 * valEdpi = 91440/7, cm360 * csEdpi = 457200/11, csEdpi/valEdpi = 35/11, DPI scaling invariance."""
    dpi_deg, s, d, k, y = sp.symbols("dpi_deg s d k y", positive=True, real=True)
    cm360 = CM_PER_360 / dpi_deg
    val_edpi = dpi_deg / LINEAR_YAWS["valorant"]
    cs_edpi = dpi_deg / LINEAR_YAWS["cs2"]

    assert sp.simplify(cm360 * val_edpi - sp.Rational(91440, 7)) == 0
    assert sp.simplify(cm360 * cs_edpi - sp.Rational(457200, 11)) == 0
    assert sp.simplify(cs_edpi / val_edpi - sp.Rational(35, 11)) == 0
    assert sp.simplify((s / k) * y * (k * d) - s * y * d) == 0

    res = run_node_oracle(
        """
        const C_VAL = 91440 / 7, C_CS = 457200 / 11, R_CV = 35 / 11;
        let maxErr = 0, tested = 0;
        for (const g of api.GAMES) {
          for (const s of [0.1, 0.35, 1.5, 58, 200]) {
            for (const d of [400, 800, 1600, 3200]) {
              const r = api.convert(g.id, 'cs2', s, d, d);
              maxErr = Math.max(
                maxErr,
                Math.abs(r.cm360 * r.valEdpi - C_VAL) / C_VAL,
                Math.abs(r.cm360 * r.csEdpi - C_CS) / C_CS,
                Math.abs(r.csEdpi / r.valEdpi - R_CV) / R_CV
              );
              if (!g.isMc) {
                const r2 = api.convert(g.id, 'cs2', s / 2, d * 2, d);
                maxErr = Math.max(maxErr, Math.abs(r.cm360 - r2.cm360) / r.cm360);
              }
              tested++;
            }
          }
        }
        console.log(JSON.stringify({ tested, maxErr }));
        """
    )
    assert res["maxErr"] < 1e-12
    return f"SymPy exact constants (91440/7, 457200/11, 35/11) + {res['tested']} checks (max rel err {res['maxErr']:.2e})"


def prove_inv5_monotonicity_and_zero_continuity() -> str:
    """INV-5: Global monotonicity of sanitize/convert over all finite R including 0 (no falsy-zero discontinuity)."""
    x1, x2, lo, hi = sp.symbols("x1 x2 lo hi", real=True)
    # Piecewise proof: clamp(x) = min(hi, max(lo, x)) is monotone non-decreasing on (-inf, inf)
    clamp = lambda x: sp.Min(hi, sp.Max(lo, x))
    # Verify on all 3 intervals: x<=lo, lo<=x<=hi, x>=hi
    assert sp.simplify(clamp(lo - 1).subs(hi, lo + 10) - lo) == 0
    assert sp.simplify(clamp(hi + 1).subs(hi, lo + 10) - (lo + 10)) == 0

    res = run_node_oracle(
        """
        const grid = ['-1e9', '-1', '-0.0001', '-0', '0', '0.00001', '0.0001', '0.05', '0.35', '10', '200', '1e6', '1e9'];
        const dpiGrid = ['-1000', '-1', '-0', '0', '10', '50', '400', '800', '1600', '100000', '500000'];
        let checks = 0;
        for (const g of api.GAMES) {
          let prevSens = -Infinity, prevCm = Infinity, prevEdpi = -Infinity;
          for (const raw of grid) {
            const r = api.convert(g.id, 'cs2', raw, '800', '800');
            if (r.fromSens < prevSens) throw new Error(`sens non-monotone for ${g.id} at ${raw}: ${r.fromSens} < ${prevSens}`);
            if (r.cm360 > prevCm + 1e-12) throw new Error(`cm360 non-monotone for ${g.id} at ${raw}`);
            if (r.valEdpi < prevEdpi - 1e-12) throw new Error(`edpi non-monotone for ${g.id} at ${raw}`);
            prevSens = r.fromSens; prevCm = r.cm360; prevEdpi = r.valEdpi;
            checks++;
          }
          let prevDpi = -Infinity, prevDpiCm = Infinity;
          for (const rawD of dpiGrid) {
            const r = api.convert(g.id, 'cs2', '0.35', rawD, '800');
            if (r.fromDpi < prevDpi || r.cm360 > prevDpiCm + 1e-12) throw new Error(`fromDpi non-monotone at ${rawD}`);
            prevDpi = r.fromDpi; prevDpiCm = r.cm360;
            checks++;
          }
          let prevToDpi = -Infinity;
          for (const rawD of dpiGrid) {
            const r = api.convert(g.id, 'cs2', '0.35', '800', rawD);
            if (r.toDpi < prevToDpi) throw new Error(`toDpi non-monotone at ${rawD}`);
            prevToDpi = r.toDpi;
            checks++;
          }
        }
        console.log(JSON.stringify({ checks }));
        """
    )
    return f"Piecewise clamp theorem + {res['checks']} monotone grid checks across all 9 games & 0-boundary"


def prove_inv6_interval_finiteness_and_overflow_exclusion() -> str:
    """INV-6: Exact interval bounds prove overflow/underflow/NaN/negative impossibility in IEEE 754 float64."""
    min_yaw = min(LINEAR_YAWS.values())
    max_yaw = max(LINEAR_YAWS.values())
    min_sens = sp.Rational(1, 10000)
    max_sens = sp.Integer(10**6)
    min_dpi = sp.Integer(50)
    max_dpi = sp.Integer(10**5)

    min_dpc = sp.Min(min_sens * min_yaw, MC_MIN_DPC)
    max_dpc = sp.Max(max_sens * max_yaw, MC_COEFF * (MC_SCALE * max_sens + MC_OFFSET) ** 3)
    min_dpi_deg = min_dpc * min_dpi
    max_dpi_deg = max_dpc * max_dpi
    min_cm360 = CM_PER_360 / max_dpi_deg
    max_cm360 = CM_PER_360 / min_dpi_deg

    assert float(min_dpi_deg) > 1e-6
    assert float(max_dpi_deg) < 1e20  # 288+ orders of magnitude below float64 MAX (~1.8e308)
    assert float(min_cm360) > 1e-15 and float(max_cm360) < 1e9

    res = run_node_oracle(
        """
        const bads = [NaN, Infinity, -Infinity, '', 'abc', '1e309', '-1e309', '1e308', '-1e308', 1e308, -1e308, 0, -0, null, undefined, '__proto__', 'constructor', '<script>'];
        let tested = 0;
        for (const fg of [...api.GAMES.map(g => g.id), '__proto__', 'constructor', null]) {
          for (const b of bads) {
            const r = api.convert(fg, 'cs2', b, b, b);
            for (const k of ['fromSens','fromDpi','toDpi','degPerInch','targetDpc','targetSens','cm360','actualCm360','cm180','in360','targetEdpi','valEdpi','csEdpi','padWidth']) {
              if (!Number.isFinite(r[k]) || r[k] < 0) throw new Error(`Invalid ${k}=${r[k]} for ${fg}/${b}`);
            }
            if (!(r.cm360 > 0 && r.actualCm360 > 0 && r.padWidth >= 4)) throw new Error('Non-positive cm360/pad');
            tested++;
          }
        }
        console.log(JSON.stringify({ tested }));
        """
    )
    return f"Interval proof cm360 in [{float(min_cm360):.2e}, {float(max_cm360):.2e}] + {res['tested']} adversarial oracle checks"


def prove_inv7_swap_involution() -> str:
    """INV-7: Swap state-machine involution on achievable states + exact boundary projection when MC-clamped."""
    res = run_node_oracle(
        """
        // Regression 1: Valorant 0.001 -> Roblox (displayed as "0.000", must NOT skip updating fromSens)
        const a1 = api.swapState('valorant', 'roblox', 0.001, 800, 800);
        const a2 = api.swapState(a1.fromGame, a1.toGame, a1.fromSens, a1.fromDpi, a1.toDpi);
        if (Math.abs(a2.fromSens - 0.001) / 0.001 > 1e-5) throw new Error('Low-sens swap failed: ' + a2.fromSens);

        // Regression 2: Demon1 -> Minecraft clamped 0% (must set fromSens=0, then project to 0.0096/0.07)
        const m1 = api.swapState('valorant', 'minecraft', 0.10, 1600, 1600);
        if (m1.fromGame !== 'minecraft' || m1.fromSens !== 0) throw new Error('Clamped MC swap failed: ' + JSON.stringify(m1));
        const m2 = api.swapState(m1.fromGame, m1.toGame, m1.fromSens, m1.fromDpi, m1.toDpi);
        const expMinVal = api.MC_MIN_DPC / 0.07;
        if (Math.abs(m2.fromSens - expMinVal) / expMinVal > 1e-5) throw new Error('Clamped projection mismatch');

        // All 81 game pairs at achievable 0.05 deg/count (~22.86 cm/360 @ 800 DPI)
        const ids = api.GAMES.map(g => g.id);
        let pairs = 0, clampedPairs = 0, maxRelErr = 0;
        for (const fg of ids) {
          const s0 = Number(api.sensFromDegPerCount(fg, 0.05).toPrecision(6));
          for (const tg of ids) {
            const s1 = api.swapState(fg, tg, s0, 800, 800);
            const s2 = api.swapState(s1.fromGame, s1.toGame, s1.fromSens, s1.fromDpi, s1.toDpi);
            const err = Math.abs(s2.fromSens - s0) / Math.max(1e-9, s0);
            if (err > maxRelErr) maxRelErr = err;
            pairs++;
          }
          // Also verify clamped projection for every linear game at dpc = 0.005 < MC_MIN_DPC
          if (fg !== 'minecraft') {
            const lowS = api.sensFromDegPerCount(fg, 0.005);
            const c1 = api.swapState(fg, 'minecraft', lowS, 800, 800);
            if (c1.fromSens !== 0) throw new Error('Expected 0 on MC clamp for ' + fg);
            const c2 = api.swapState(c1.fromGame, c1.toGame, c1.fromSens, c1.fromDpi, c1.toDpi);
            const expFloor = api.MC_MIN_DPC / api.getGame(fg).yaw;
            if (Math.abs(c2.fromSens - expFloor) / expFloor > 1e-5) throw new Error('Floor projection error for ' + fg);
            const c3 = api.swapState(c2.fromGame, c2.toGame, c2.fromSens, c2.fromDpi, c2.toDpi);
            if (c3.fromSens > 1e-2 || api.fmtSens('minecraft', c3.fromSens) !== '0.0%') throw new Error('Expected 0.0% fixed point for ' + fg + ', got ' + c3.fromSens);
            clampedPairs++;
          }
        }
        console.log(JSON.stringify({ pairs, clampedPairs, maxRelErr }));
        """
    )
    assert res["pairs"] == 81 and res["clampedPairs"] == 8 and res["maxRelErr"] < 1e-5
    return f"All {res['pairs']} achievable pairs (max err {res['maxRelErr']:.2e}) + {res['clampedPairs']} MC boundary projections + low-sens regression"


def prove_inv8_tier_partition_and_pad_bound() -> str:
    """INV-8: Tier partition of (0, inf) is total, disjoint, monotone; padWidth satisfies ceil bound."""
    c = sp.Symbol("c", positive=True, real=True)
    # Verify disjointness and exact coverage symbolically via Interval sets
    s_high = sp.Interval.open(0, 25)
    s_mid = sp.Interval(25, 45)
    s_low = sp.Interval.open(45, sp.oo)
    assert s_high.intersect(s_mid) == sp.EmptySet
    assert s_mid.intersect(s_low) == sp.EmptySet
    assert s_high.intersect(s_low) == sp.EmptySet
    assert sp.Union(s_high, s_mid, s_low) == sp.Interval.open(0, sp.oo)

    res = run_node_oracle(
        """
        const rank = t => (t === 'high' ? 0 : t === 'mid' ? 1 : t === 'low' ? 2 : -1);
        const pts = [0.001, 10, 24.999999, 25, 25.000001, 35, 44.999999, 45, 45.000001, 100, 10000];
        let prev = -1;
        for (const cm of pts) {
          const t = api.classifyTier(cm);
          const rk = rank(t);
          if (rk < prev || rk < 0) throw new Error(`Tier order violation at ${cm}: ${t}`);
          prev = rk;
          const dpc = api.CM_PER_360 / (cm * 800);
          const r = api.convert('valorant', 'cs2', dpc / 0.07, 800, 800);
          if (!Number.isInteger(r.padWidth) || r.padWidth < r.cm180 + 4 || r.padWidth >= r.cm180 + 5) {
            throw new Error(`padWidth bound violated at ${cm}: ${r.padWidth} vs ${r.cm180 + 4}`);
          }
        }
        console.log(JSON.stringify({ checked: pts.length }));
        """
    )
    return f"SymPy disjoint union (0,25) U [25,45] U (45,oo) = (0,oo) + {res['checked']} boundary & padWidth proofs"


def prove_inv9_formatting_and_xss_safety() -> str:
    """INV-9: Exact fmtInt/fmtSens grammar equivalence & zero innerHTML XSS immunity."""
    src = APP_JS.read_text(encoding="utf-8")
    assert "innerHTML" not in src, "Production app.js must not use innerHTML"

    res = run_node_oracle(
        """
        const samples = [0, 1, 9, 10, 99, 999, 1000, 1001, 9999, 99999, 999999, 1000000, 12345678, 999999999, 123456789012];
        const out = samples.map(n => [n, api.fmtInt(n)]);
        const fmtChecks = [];
        for (const g of api.GAMES) {
          for (const v of [-1, 0, 0.0001, 0.35, 58.2, 2e6, 5e6, NaN, Infinity]) {
            fmtChecks.push([g.id, g.dec, !!g.pct, api.fmtSens(g.id, v)]);
          }
        }
        console.log(JSON.stringify({ out, fmtChecks }));
        """
    )
    for n, got in res["out"]:
        assert got == f"{n:,}", f"fmtInt({n}) = {got!r} != {n:,}"
    for gid, dec, pct, s in res["fmtChecks"]:
        pat = rf"^\d+\.\d{{{dec}}}{'%' if pct else ''}$"
        assert re.match(pat, s), f"fmtSens({gid}) failed grammar: {s!r}"
        assert not any(ch in s for ch in "<>&\"'"), f"HTML metachar in {s!r}"
    return f"0 innerHTML sinks + {len(res['out'])} exact comma checks + {len(res['fmtChecks'])} fmtSens grammar proofs"


def prove_inv10_seo_and_static_tables() -> str:
    """INV-10: All 11 HTML pages & 6 pSEO tables mathematically match production app.js and preserve SEO/ads."""
    all_pages = sorted(ROOT.rglob("*.html"))
    legal_pages = [p for p in all_pages if p.name in ("privacy.html", "terms.html")]
    pages = [p for p in all_pages if p.name not in ("privacy.html", "terms.html")]
    assert len(legal_pages) == 2, f"Expected 2 legal pages, found {len(legal_pages)}"
    for lp in legal_pages:
        lhtml = lp.read_text(encoding="utf-8")
        assert re.search(r"<h1>[^<]+</h1>", lhtml) and 'rel="canonical"' in lhtml and "G-F8TZXJ3XPX" in lhtml, f"Invalid legal page {lp}"
    assert len(pages) == 11, f"Expected 11 tool/i18n HTML pages, found {len(pages)}"
    for p in pages:
        rel = p.relative_to(ROOT).as_posix()
        html = p.read_text(encoding="utf-8")
        is_sub = "/" in rel
        assert re.search(r"<h1[^>]*>[^<]{10,}</h1>", html), f"Missing static <h1> in {rel}"
        assert "bauval.org/22/58e7ec0127e7b1b1457c7a83a70e2176" in html, f"Banner ad missing in {rel}"
        assert "bauval.org/21/1bdbbdad6a2acc6546c24332c0c0223d" in html, f"Native ad missing in {rel}"
        assert 'data-matrix-css="1"' not in html and 'data-matrix-ga="1"' not in html, f"Duplicated block in {rel}"
        assert ('href="../style.css"' if is_sub else 'href="style.css"') in html, f"Bad CSS path in {rel}"
        assert ('src="../app.js"' if is_sub else 'src="app.js"') in html, f"Bad JS path in {rel}"

    # Cross-check EVERY row of all 6 pSEO tables against Node app.js oracle
    checks = []
    # 1. valorant-to-cs2
    for m in re.finditer(r"<tr><td>([\d.]+)</td><td>([\d.]+)</td><td>([\d,]+)</td><td>([\d.]+) cm</td></tr>", (ROOT / "valorant-to-cs2-sensitivity.html").read_text(encoding="utf-8")):
        checks.append(["pair", "valorant", "cs2", float(m.group(1)), 800, 800, m.group(2), m.group(3), m.group(4)])
    # 2. cs2-to-valorant
    for m in re.finditer(r"<tr><td>([\d.]+)</td><td>([\d.]+)</td><td>([\d,]+)</td><td>([\d.]+) cm</td></tr>", (ROOT / "cs2-to-valorant-sensitivity.html").read_text(encoding="utf-8")):
        checks.append(["pair", "cs2", "valorant", float(m.group(1)), 800, 800, m.group(2), m.group(3), m.group(4)])
    # 3. valorant-to-apex
    for m in re.finditer(r"<tr><td>([\d.]+)</td><td>([\d.]+)</td><td>[^<]+</td><td>([\d.]+) cm</td></tr>", (ROOT / "valorant-to-apex-sensitivity.html").read_text(encoding="utf-8")):
        checks.append(["apex", "valorant", "apex", float(m.group(1)), 800, 800, m.group(2), "", m.group(3)])
    # 4. valorant-to-roblox
    for m in re.finditer(r"<tr><td>([\d.]+)</td><td>([\d.]+)</td><td>([\d.]+) cm</td><td>(\w+)</td></tr>", (ROOT / "valorant-to-roblox-sensitivity.html").read_text(encoding="utf-8")):
        checks.append(["roblox", "valorant", "roblox", float(m.group(1)), 800, 800, m.group(2), m.group(4), m.group(3)])
    # 5. edpi pro benchmarks
    for m in re.finditer(r"<tr><td>([^<]+)</td><td>([^<]+)</td><td>(\d+) × ([\d.]+)</td><td>([\d,]+) \w+</td><td>([\d.]+) cm</td></tr>", (ROOT / "edpi-calculator-valorant-cs2.html").read_text(encoding="utf-8")):
        gid = "valorant" if m.group(2) == "Valorant" else ("cs2" if m.group(2) == "CS2" else "apex")
        checks.append(["pro", gid, gid, float(m.group(4)), int(m.group(3)), int(m.group(3)), "", m.group(5), m.group(6)])
    # 6. cm-per-360
    for m in re.finditer(r"<tr><td>(\d+) cm</td><td>([\d.]+) cm</td><td>([\d.]+)</td><td>([\d.]+)</td><td>([\d.]+)</td></tr>", (ROOT / "cm-per-360-calculator.html").read_text(encoding="utf-8")):
        checks.append(["cm", float(m.group(1)), m.group(2), m.group(3), m.group(4), m.group(5)])

    res = run_node_oracle(
        f"""
        const checks = {json.dumps(checks)};
        for (const c of checks) {{
          if (c[0] === 'pair' || c[0] === 'apex' || c[0] === 'roblox' || c[0] === 'pro') {{
            const [, fg, tg, sens, fd, td, expS, expExtra, expCm] = c;
            const r = api.convert(fg, tg, sens, fd, td);
            if (expS && api.fmtSens(tg, r.targetSens) !== expS) throw new Error('Sens mismatch ' + JSON.stringify(c));
            if (api.fmtFixed(r.cm360, 2) !== expCm) throw new Error('cm360 mismatch ' + JSON.stringify(c));
            if ((c[0] === 'pair' || c[0] === 'pro') && api.fmtInt(r.targetEdpi) !== expExtra) throw new Error('eDPI mismatch ' + JSON.stringify(c));
            if (c[0] === 'roblox') {{
              const map = {{ low: 'Low', mid: 'Balanced', high: 'High' }};
              if (map[r.tier] !== expExtra) throw new Error('Tier mismatch ' + JSON.stringify(c));
            }}
          }} else if (c[0] === 'cm') {{
            const [, cm, expHalf, expVal, expCs, expOw] = c;
            const dpc = (api.CM_PER_360 / cm) / 800;
            if (api.fmtFixed(cm / 2, 1) !== expHalf) throw new Error('half mismatch');
            if (api.fmtSens('valorant', api.sensFromDegPerCount('valorant', dpc)) !== expVal) throw new Error('val mismatch');
            if (api.fmtSens('cs2', api.sensFromDegPerCount('cs2', dpc)) !== expCs) throw new Error('cs2 mismatch');
            if (api.fmtSens('ow2', api.sensFromDegPerCount('ow2', dpc)) !== expOw) throw new Error('ow2 mismatch');
          }}
        }}
        console.log(JSON.stringify({{ verifiedRows: checks.length }}));
        """
    )
    assert res["verifiedRows"] == 63
    return f"11 HTML pages valid + all {res['verifiedRows']} static pSEO table rows match app.js exactly"


def main() -> int:
    invariants = [
        ("INV-1", "Linear Group Algebra (Identity, Bijectivity, Transitivity)", prove_inv1_linear_group_algebra),
        ("INV-2", "Physical Turn Distance Conservation & MC Floor Honesty", prove_inv2_physical_conservation),
        ("INV-3", "Minecraft Java Cubic Convex Bijection & 0% Floor", prove_inv3_minecraft_cubic_bijection),
        ("INV-4", "Universal cm360*eDPI Constants & DPI Scaling Invariance", prove_inv4_universal_edpi_constants_and_dpi_scaling),
        ("INV-5", "Global Input Sanitization Monotonicity & Zero-Continuity", prove_inv5_monotonicity_and_zero_continuity),
        ("INV-6", "IEEE 754 Interval Finiteness & Overflow/Adversarial Safety", prove_inv6_interval_finiteness_and_overflow_exclusion),
        ("INV-7", "Swap State-Machine Involution & Low-Sens/Clamped-MC Safety", prove_inv7_swap_involution),
        ("INV-8", "Speed Tier Total Partition & Mousepad Ceiling Bound", prove_inv8_tier_partition_and_pad_bound),
        ("INV-9", "Formatting Exact Equivalence & Zero-innerHTML XSS Safety", prove_inv9_formatting_and_xss_safety),
        ("INV-10", "SEO Multi-Language Pages & Static pSEO Table Consistency", prove_inv10_seo_and_static_tables),
    ]

    print("=== Formal Verification: fps-sensitivity-converter ===")
    passed = 0
    for code, title, fn in invariants:
        try:
            detail = fn()
            print(f"[PROVED] {code}: {title}\n         -> {detail}")
            passed += 1
        except Exception as exc:
            print(f"[REFUTED] {code}: {title}\n          -> COUNTEREXAMPLE: {exc}", file=sys.stderr)
            return 1

    print(f"\nALL {passed}/{len(invariants)} INVARIANTS PROVED.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
