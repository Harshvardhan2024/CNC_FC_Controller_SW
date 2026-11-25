import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  AWGS,
  LENGTHS,
  DEFAULT_MATERIALS,
  FOAMS,
  awgDiameterMm,
  calculateWire,
  suggestCuttingParams,
  formatNum,
  currentAtTemp,
  toSi,
} from '../lib/wire.js';

const STORAGE_CUSTOM = 'hotwire.customWires.v1';
const STORAGE_LAST = 'hotwire.lastResult';

export default function Generator() {
  const [customMats, setCustomMats] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const allMats = useMemo(() => ({ ...DEFAULT_MATERIALS, ...customMats }), [customMats]);

  const [p, setP] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_LAST);
      if (saved) {
        const s = JSON.parse(saved);
        return {
          mat: s.mat || 'nichrome',
          awg: s.awg || 28,
          dia: s.dia ? String(s.dia) : '',
          L: s.L || 600,
          Lt: s.Lt || 1000,
          F: s.F || 14.5,
          ks: s.ks !== undefined ? s.ks : 0.0116,
          V: s.supply || 24,
          foam: s.foam || 'eps',
          Tt: s.targetTemp || 250,
          basis: s.basis || 'uts',
          fosmin: s.fosmin || 1.5,
        };
      }
    } catch {
      // fallback
    }
    return {
      mat: 'nichrome',
      awg: 28,
      dia: '',
      L: 600,
      Lt: 1000,
      F: 14.5,
      ks: 0.0116,
      V: 24,
      foam: 'eps',
      Tt: 250,
      basis: 'uts',
      fosmin: 1.5,
    };
  });

  const [tab, setTab] = useState('d'); // 'd' for diameter/AWG, 'l' for length
  const [scope, setScope] = useState('one'); // 'one' or 'all'
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [newMat, setNewMat] = useState({
    id: '',
    name: '',
    rho: 1.0,
    E: 200,
    alpha: 15.0,
    Y: 350,
    U: 750,
    Tmax: 1100,
    beta: 8e-5,
    eps: 0.8,
  });
  const [notif, setNotif] = useState('');

  const setVal = (key) => (e) => {
    const val = e.target.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value;
    setP((prev) => ({ ...prev, [key]: val }));
  };

  const wireDiaMm = useMemo(() => {
    return Number(p.dia) > 0 ? Number(p.dia) : awgDiameterMm(p.awg);
  }, [p.dia, p.awg]);

  const res = useMemo(() => {
    return calculateWire({
      ...p,
      dia: p.dia ? Number(p.dia) : undefined,
    }, allMats);
  }, [p, allMats]);

  const cuttingSuggestion = useMemo(() => {
    return suggestCuttingParams({
      targetTemp: p.Tt,
      foam: p.foam,
      awg: p.awg,
      wireDia: wireDiaMm,
    });
  }, [p.Tt, p.foam, p.awg, wireDiaMm]);

  // Save to localStorage whenever parameters update
  useEffect(() => {
    try {
      const matName = allMats[p.mat] ? allMats[p.mat].name : p.mat;
      const dataToSave = {
        mat: p.mat,
        wire: matName,
        awg: p.awg,
        dia: wireDiaMm,
        L: p.L,
        Lt: p.Lt,
        F: p.F,
        ks: p.ks,
        supply: p.V,
        targetTemp: p.Tt,
        current: res.I,
        voltageNeeded: res.Vreq,
        duty: res.duty,
        foam: p.foam,
        basis: p.basis,
        fosmin: p.fosmin,
        suggestedCutSpeed: cuttingSuggestion.cutSpeed,
        suggestedKerf: cuttingSuggestion.kerf,
        timestamp: Date.now(),
      };
      localStorage.setItem(STORAGE_LAST, JSON.stringify(dataToSave));
    } catch {
      // localStorage disabled or full
    }
  }, [p, res, cuttingSuggestion, wireDiaMm, allMats]);

  const applyHarshPreset = () => {
    setP((prev) => ({
      ...prev,
      mat: 'nichrome',
      awg: 28,
      dia: '',
      L: 600,
      Lt: 1000,
      F: 14.5,
      ks: 0.0116,
      V: 24,
      foam: 'eps',
      Tt: 250,
      basis: 'uts',
      fosmin: 1.5,
    }));
    setNotif("Loaded Harsh's 4-axis machine preset (Nichrome AWG 28, 600 mm heated, 14.5 N tension, 0.0116 N/mm springs, 24V supply).");
  };

  const handleAddCustomMat = (e) => {
    e.preventDefault();
    if (!newMat.id || !newMat.name) return;
    const cleanId = newMat.id.toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const matObj = {
      name: newMat.name,
      rho: Number(newMat.rho),
      E: Number(newMat.E),
      alpha: Number(newMat.alpha),
      Y: Number(newMat.Y),
      U: Number(newMat.U),
      Tmax: Number(newMat.Tmax),
      beta: Number(newMat.beta),
      eps: Number(newMat.eps),
      eder: 2.2e-4,
      curve: [[20, 1.0], [200, 0.90], [400, 0.75], [600, 0.50], [800, 0.25], [1000, 0.08]],
    };
    const updated = { ...customMats, [cleanId]: matObj };
    setCustomMats(updated);
    try {
      localStorage.setItem(STORAGE_CUSTOM, JSON.stringify(updated));
    } catch {}
    setP((prev) => ({ ...prev, mat: cleanId }));
    setShowCustomModal(false);
    setNotif('Added custom wire material: ' + newMat.name);
  };

  // Table rows generation
  const tableData = useMemo(() => {
    const rows = [];
    const matKeys = scope === 'all' ? Object.keys(allMats) : [p.mat];
    let sweepValues = tab === 'd' ? AWGS : LENGTHS.slice();

    if (tab === 'l' && !sweepValues.includes(p.L)) {
      sweepValues.push(p.L);
      sweepValues.sort((a, b) => a - b);
    }

    matKeys.forEach((mKey) => {
      sweepValues.forEach((val) => {
        const rowParams = {
          ...p,
          mat: mKey,
          dia: '',
          awg: tab === 'd' ? val : p.awg,
          L: tab === 'l' ? val : p.L,
          Lt: tab === 'l' ? val + (p.Lt - p.L) : p.Lt,
        };
        const calcRes = calculateWire(rowParams, allMats);
        const isCurrent = mKey === p.mat && (tab === 'd' ? val === p.awg : val === p.L);
        rows.push({
          matKey: mKey,
          matName: allMats[mKey]?.name || mKey,
          awg: rowParams.awg,
          diaMm: calcRes.d * 1000,
          L: rowParams.L,
          Lt: rowParams.Lt,
          Rc: calcRes.Rc,
          Rh: calcRes.Rh,
          Kc: calcRes.Kc,
          Kh: calcRes.Kh,
          sigma: calcRes.sigma,
          Fh: calcRes.Fh,
          fosC: calcRes.fosC,
          fosH: calcRes.fosH,
          I: calcRes.I,
          P: calcRes.P,
          Vreq: calcRes.Vreq,
          duty: calcRes.duty,
          status: calcRes.status,
          isCurrent,
        });
      });
    });
    return rows;
  }, [tab, scope, p, allMats]);

  const downloadCsv = () => {
    const headers = [
      'Material', 'AWG', 'Diameter (mm)', 'Heated Length (mm)', 'Overall Length (mm)',
      'Resistance Cold (Ohm)', 'Resistance Hot (Ohm)', 'Stiffness Off (N/mm)', 'Stiffness On (N/mm)',
      'Cold Stress (MPa)', 'Tension Hot (N)', 'FOS Cold', 'FOS Hot', 'Current (A)', 'Power (W)', 'Voltage Req (V)', 'Duty (%)', 'Status'
    ];
    const lines = [headers.join(',')];
    tableData.forEach((r) => {
      lines.push([
        `"${r.matName}"`, r.awg, r.diaMm.toFixed(3), r.L, r.Lt,
        r.Rc.toFixed(3), r.Rh.toFixed(3), r.Kc.toFixed(3), r.Kh.toFixed(3),
        r.sigma.toFixed(1), r.Fh.toFixed(2), r.fosC.toFixed(2), r.fosH.toFixed(2),
        r.I.toFixed(2), r.P.toFixed(1), r.Vreq.toFixed(2), (Math.min(100, r.duty * 100)).toFixed(1), r.status
      ].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wire-sweep-${tab === 'd' ? 'diameter' : 'length'}.csv`;
    a.click();
    URL.revokeObjectURL(a);
  };

  // Status verdict
  const statusMeta = useMemo(() => {
    switch (res.status) {
      case 'overtemp':
        return {
          cls: 'err',
          badge: 'OVER-TEMPERATURE',
          msg: `Target temperature ${p.Tt} °C exceeds the material limit (${res.M.Tmax} °C) for ${allMats[p.mat]?.name}. The wire will oxidize rapidly or melt.`,
        };
      case 'fail':
        return {
          cls: 'err',
          badge: 'STRESS FAILURE',
          msg: `The wire will snap! Hot tension or cold stress exceeds the material ${p.basis.toUpperCase()} strength. FOS is ${formatNum(Math.min(res.fosC, res.fosH))}. Increase wire gauge or reduce tension.`,
        };
      case 'slack':
        return {
          cls: 'warn',
          badge: 'WIRE GOES SLACK',
          msg: `Thermal expansion completely overcomes the spring tension (F_hot = 0 N). The wire will sag and produce wavy cuts. Increase cold tension or use a stiffer spring.`,
        };
      case 'supply':
        return {
          cls: 'warn',
          badge: 'POWER SUPPLY LIMITED',
          msg: `Needs ${formatNum(res.Vreq)} V to reach ${p.Tt} °C, but power supply is only ${p.V} V (100% PWM gives ${formatNum(res.Tfull)} °C). Increase voltage, shorten heated length, or use a thinner wire.`,
        };
      case 'marginal':
        return {
          cls: 'warn',
          badge: 'MARGINAL FOS',
          msg: `Operating FOS (${formatNum(res.fosH)}) is below your safety threshold (${p.fosmin}). Wire may stretch plastically over time.`,
        };
      default:
        return {
          cls: 'ok',
          badge: 'SAFE TO OPERATE',
          msg: `Wire tension is stable (${formatNum(res.Fh)} N at ${p.Tt} °C), FOS is ${formatNum(res.fosH)} (target ≥ ${p.fosmin}), and required voltage is ${formatNum(res.Vreq)} V (${formatNum(res.duty * 100)} % PWM).`,
        };
    }
  }, [res, p, allMats]);

  // Ladder segments
  const ladderData = useMemo(() => {
    const M = res.M;
    const Tmax = M.Tmax;
    const Tlo = (FOAMS[p.foam] || FOAMS.eps).lo;
    const Thi = (FOAMS[p.foam] || FOAMS.eps).hi;
    const Tfos = res.Tfos === null ? 25 : res.Tfos;
    const Tfail = res.Tfail === null ? 25 : res.Tfail;
    const Ihi = currentAtTemp(M, Thi, res.d);
    const Imax = currentAtTemp(M, Tmax, res.d);
    const scale = Math.min(Imax, Math.max(Ihi * 2.5, res.I * 1.5, 4.0));

    const segs = [];
    const pts = [25, Math.max(25, Tlo), Math.min(Tmax, Thi), Math.min(Tmax, Tfos), Math.min(Tmax, Tfail), Tmax].sort((a, b) => a - b);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (b - a < 0.1) continue;
      const mid = (a + b) / 2;
      let type = 'caution';
      let label = 'Caution';
      if (mid > Tfail || mid >= Tmax) {
        type = 'fail'; label = 'Wire fails';
      } else if (mid < Tlo) {
        type = 'cool'; label = 'Too cool';
      } else if (mid <= Thi && mid <= Tfos) {
        type = 'safe'; label = 'Cutting band';
      }
      const i0 = currentAtTemp(M, a, res.d);
      const i1 = currentAtTemp(M, b, res.d);
      const leftPct = Math.min(100, Math.max(0, (i0 / scale) * 100));
      const rightPct = Math.min(100, Math.max(0, (i1 / scale) * 100));
      segs.push({ type, label, leftPct, widthPct: Math.max(0, rightPct - leftPct), i0, i1 });
    }

    const targetPos = Math.min(100, Math.max(0, (res.I / scale) * 100));
    const supplyI = Number.isFinite(res.Tfull) ? currentAtTemp(M, Math.min(res.Tfull, Tmax), res.d) : scale;
    const supplyPos = Math.min(100, Math.max(0, (supplyI / scale) * 100));

    return { scale, segs, targetPos, supplyPos, supplyI };
  }, [res, p]);

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="pagehead">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px 20px' }}>
          <div>
            <h1 style={{ fontSize: 'clamp(32px,5vw,48px)' }}>Wire Generator</h1>
            <p>
              Physics-based wire tension, thermal expansion, natural convection, radiation heat balance, and strength at temperature.
              All Section 3 formulas preserved.
            </p>
          </div>
          <div className="btnrow" style={{ marginTop: 6 }}>
            <button type="button" className="btn" onClick={applyHarshPreset}>Load Harsh's machine preset</button>
            <Link to="/cutter" className="btn primary">Open in Cutter</Link>
          </div>
        </div>
        {notif && <p className="status ok" role="status" style={{ marginTop: 12 }}>{notif}</p>}
      </div>

      {/* Verdict / Status Banner */}
      <div className={`status ${statusMeta.cls}`} style={{ marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <span style={{ fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', marginRight: 12, padding: '3px 8px', borderRadius: 4, background: 'rgba(0,0,0,0.1)' }}>
            {statusMeta.badge}
          </span>
          <span>{statusMeta.msg}</span>
        </div>
        <div style={{ font: '500 13px var(--font-mono)' }}>
          Target: {p.Tt} °C ({allMats[p.mat]?.name || p.mat}, AWG {p.awg})
        </div>
      </div>

      {/* 2-Column Workbench */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))', gap: 20, marginBottom: 24 }}>
        
        {/* Left Column: Inputs */}
        <section className="panel" aria-labelledby="h-params" style={{ margin: 0 }}>
          <div className="panel-head">
            <h2 id="h-params" style={{ fontSize: 20 }}>Wire & Machine Setup</h2>
            <button type="button" className="btn" style={{ fontSize: 13, minHeight: 32, padding: '4px 10px' }} onClick={() => setShowCustomModal(true)}>
              + Custom Wire
            </button>
          </div>

          <div className="grid two" style={{ marginBottom: 14 }}>
            <div className="field">
              <label htmlFor="w-mat">Wire material</label>
              <select id="w-mat" value={p.mat} onChange={setVal('mat')}>
                {Object.entries(allMats).map(([k, v]) => (
                  <option key={k} value={k}>{v.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="w-awg">Wire gauge (AWG)</label>
              <select id="w-awg" value={p.awg} onChange={setVal('awg')}>
                {AWGS.map((n) => (
                  <option key={n} value={n}>AWG {n} ({awgDiameterMm(n).toFixed(2)} mm)</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid two" style={{ marginBottom: 14 }}>
            <div className="field">
              <label htmlFor="w-dia">Custom diameter (mm, optional)</label>
              <input id="w-dia" type="number" step="0.01" min="0.05" max="2.0" placeholder={awgDiameterMm(p.awg).toFixed(2)} value={p.dia} onChange={setVal('dia')} />
              <p className="hint">Overrides AWG if entered.</p>
            </div>
            <div className="field">
              <label htmlFor="w-foam">Cutting material (Foam)</label>
              <select id="w-foam" value={p.foam} onChange={setVal('foam')}>
                <option value="eps">EPS (Expanded Polystyrene, ~200-300 °C)</option>
                <option value="xps">XPS (Extruded Polystyrene, ~200-300 °C)</option>
              </select>
            </div>
          </div>

          <div className="grid two" style={{ marginBottom: 14 }}>
            <div className="field">
              <label htmlFor="w-lh">Heated length Lh (mm)</label>
              <input id="w-lh" type="number" step="10" min="50" max="3000" value={p.L} onChange={setVal('L')} />
              <p className="hint">Between + and − electrical terminals.</p>
            </div>
            <div className="field">
              <label htmlFor="w-lt">Overall length Lt (mm)</label>
              <input id="w-lt" type="number" step="10" min={p.L} max="4000" value={p.Lt} onChange={setVal('Lt')} />
              <p className="hint">Between springs / anchors (≥ Lh).</p>
            </div>
          </div>

          <div className="grid two" style={{ marginBottom: 14 }}>
            <div className="field">
              <label htmlFor="w-f0">Cold tension F0 (N)</label>
              <input id="w-f0" type="number" step="0.5" min="1" max="100" value={p.F} onChange={setVal('F')} />
              <p className="hint">Harsh's door springs: ~14.5 N.</p>
            </div>
            <div className="field">
              <label htmlFor="w-ks">Spring rate ks (N/mm)</label>
              <input id="w-ks" type="number" step="0.001" min="0" max="5.0" value={p.ks} onChange={setVal('ks')} />
              <p className="hint">0 = rigid / constant force; 0.0116 = Harsh's measured springs.</p>
            </div>
          </div>

          <div className="grid two" style={{ marginBottom: 14 }}>
            <div className="field">
              <label htmlFor="w-v">Power supply (V)</label>
              <input id="w-v" type="number" step="1" min="5" max="120" value={p.V} onChange={setVal('V')} />
              <p className="hint">BigTreeTech SKR / PSU output voltage.</p>
            </div>
            <div className="field">
              <label htmlFor="w-tt">Target temperature (°C)</label>
              <input id="w-tt" type="number" step="5" min="50" max="1200" value={p.Tt} onChange={setVal('Tt')} />
              <p className="hint">Foam cutting window: ~220 to 280 °C.</p>
            </div>
          </div>

          <details>
            <summary>Safety factors & material limits</summary>
            <div className="grid two" style={{ marginTop: 10 }}>
              <div className="field">
                <label htmlFor="w-basis">FOS calculation basis</label>
                <select id="w-basis" value={p.basis} onChange={setVal('basis')}>
                  <option value="uts">Tensile Strength (UTS) at temp (Recommended)</option>
                  <option value="yield">Yield Strength (0.2% offset) at temp</option>
                </select>
                <p className="hint">Tensile is recommended to avoid premature yield warnings on annealed wire.</p>
              </div>
              <div className="field">
                <label htmlFor="w-fosmin">Minimum required FOS</label>
                <input id="w-fosmin" type="number" step="0.1" min="1.0" max="5.0" value={p.fosmin} onChange={setVal('fosmin')} />
              </div>
            </div>
          </details>
        </section>

        {/* Right Column: Key Metrics & Suggested Tooling */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          
          {/* Suggested Cutting Parameters Box */}
          <section className="panel" style={{ margin: 0, borderLeft: '4px solid var(--hot)' }}>
            <div className="panel-head">
              <h2 style={{ fontSize: 18 }}>Suggested Cutting Parameters</h2>
              <span style={{ fontSize: 13, color: 'var(--muted)', font: '500 13px var(--font-mono)' }}>Auto-Synced to Cutter</span>
            </div>
            <div className="tiles" style={{ marginBottom: 12 }}>
              <div className="tile">
                <h3>Recommended speed</h3>
                <div className="tv" style={{ color: 'var(--hot)' }}>{cuttingSuggestion.cutSpeed}<small>mm/min</small></div>
              </div>
              <div className="tile">
                <h3>Estimated kerf</h3>
                <div className="tv">{cuttingSuggestion.kerf.toFixed(2)}<small>mm</small></div>
              </div>
              <div className="tile">
                <h3>Recommended duty</h3>
                <div className="tv">{formatNum(Math.min(100, res.duty * 100))}<small>%</small></div>
              </div>
            </div>
            <p className="hint" style={{ fontSize: 13 }}>{cuttingSuggestion.rationale}</p>
            <div style={{ marginTop: 10 }}>
              <Link to="/cutter" className="btn" style={{ width: '100%', textAlign: 'center', display: 'block', textDecoration: 'none' }}>
                Use in Cutting & G-code Generator →
              </Link>
            </div>
          </section>

          {/* Metric Tiles */}
          <section className="panel" style={{ margin: 0 }}>
            <h2 style={{ fontSize: 18, marginBottom: 12 }}>Operating Values at {p.Tt} °C</h2>
            <div className="tiles" style={{ marginBottom: 0 }}>
              <div className="tile">
                <h3>Current required</h3>
                <div className="tv">{formatNum(res.I)}<small>A</small></div>
              </div>
              <div className="tile">
                <h3>Total power</h3>
                <div className="tv">{formatNum(res.P)}<small>W</small></div>
              </div>
              <div className="tile">
                <h3>Voltage needed</h3>
                <div className="tv">{formatNum(res.Vreq)}<small>V</small></div>
              </div>
              <div className="tile">
                <h3>Hot tension F_hot</h3>
                <div className="tv">{formatNum(res.Fh)}<small>N</small></div>
              </div>
              <div className="tile">
                <h3>FOS hot</h3>
                <div className="tv" style={{ color: res.fosH < p.fosmin ? 'var(--warn)' : 'var(--ok)' }}>
                  {formatNum(res.fosH)}
                </div>
              </div>
              <div className="tile">
                <h3>Hot stiffness</h3>
                <div className="tv">{formatNum(res.Kh)}<small>N/mm</small></div>
              </div>
            </div>
          </section>

          {/* Current Range Ladder */}
          <section className="panel" style={{ margin: 0 }}>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Safe Current Range Ladder</h2>
            <div style={{ position: 'relative', height: 26, background: 'var(--surface-2)', borderRadius: 4, overflow: 'hidden', border: '1px solid var(--line)', marginBottom: 8 }}>
              {ladderData.segs.map((s, idx) => {
                const bg = s.type === 'safe' ? 'var(--ok)' : s.type === 'caution' ? 'var(--warn)' : s.type === 'fail' ? 'var(--bad)' : 'var(--line-strong)';
                return (
                  <div
                    key={idx}
                    title={`${s.label}: ${formatNum(s.i0)} - ${formatNum(s.i1)} A`}
                    style={{
                      position: 'absolute',
                      left: `${s.leftPct}%`,
                      width: `${s.widthPct}%`,
                      top: 0,
                      bottom: 0,
                      background: bg,
                      opacity: 0.85,
                    }}
                  />
                );
              })}
              {/* Target Marker */}
              <div
                title={`Target Current: ${formatNum(res.I)} A`}
                style={{
                  position: 'absolute',
                  left: `calc(${ladderData.targetPos}% - 2px)`,
                  top: 0,
                  bottom: 0,
                  width: 4,
                  background: 'var(--ink)',
                  zIndex: 2,
                  boxShadow: '0 0 4px rgba(0,0,0,0.5)',
                }}
              />
              {/* Supply Limit Marker */}
              <div
                title={`Full Supply Current: ${formatNum(ladderData.supplyI)} A`}
                style={{
                  position: 'absolute',
                  left: `calc(${ladderData.supplyPos}% - 1px)`,
                  top: 0,
                  bottom: 0,
                  width: 2,
                  background: 'var(--hot)',
                  zIndex: 2,
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)', font: '500 12px var(--font-mono)' }}>
              <span>0 A</span>
              <span>Target: {formatNum(res.I)} A (black marker)</span>
              <span>Max: {formatNum(ladderData.scale)} A</span>
            </div>

            <div className="legend" style={{ marginTop: 8 }}>
              <span><i style={{ background: 'var(--line-strong)' }} />Too cool (&lt; 200 °C)</span>
              <span><i style={{ background: 'var(--ok)' }} />Safe cutting band</span>
              <span><i style={{ background: 'var(--warn)' }} />Caution (overheat / low FOS)</span>
              <span><i style={{ background: 'var(--bad)' }} />Wire failure / limit</span>
            </div>
          </section>

        </div>
      </div>

      {/* 3 Technical Detail Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 18, marginBottom: 24 }}>
        
        {/* Card 1: Stiffness & Series Elasticity */}
        <section className="panel" style={{ margin: 0 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>1. Stiffness & Stretch</h2>
          <dl className="kv">
            <dt>Cold wire stiffness (AE/Lt)</dt>
            <dd>{formatNum(res.Kc)} N/mm</dd>
            <dt>Hot wire true stiffness (Kh)</dt>
            <dd>{formatNum(res.Kh)} N/mm</dd>
            <dt>Cold stretch (F0·Lt / AE)</dt>
            <dd>{formatNum(res.dc)} mm</dd>
            <dt>Thermal expansion (α·Lh·ΔT)</dt>
            <dd>{formatNum(res.dth)} mm</dd>
            <dt>Hot elastic strain</dt>
            <dd>{formatNum(res.dhe)} mm</dd>
            <dt>Spring rate (ks)</dt>
            <dd>{p.ks > 0 ? `${p.ks} N/mm` : 'Rigid (0 N/mm)'}</dd>
          </dl>
          <p className="hint" style={{ marginTop: 10 }}>
            Formula 5: True hot stiffness accounts for thermal softening of the heated section while cold ends retain room-temperature modulus.
          </p>
        </section>

        {/* Card 2: Stress & Safety Factors */}
        <section className="panel" style={{ margin: 0 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>2. Stress & Tension</h2>
          <dl className="kv">
            <dt>Cross-sectional area A</dt>
            <dd>{formatNum(res.A * 1e6)} mm²</dd>
            <dt>Cold wire stress (σ0 = F0/A)</dt>
            <dd>{formatNum(res.sigma)} MPa</dd>
            <dt>Hot tension (F_hot)</dt>
            <dd>{formatNum(res.Fh)} N</dd>
            <dt>Hot wire stress (σ_hot = F_hot/A)</dt>
            <dd>{formatNum(res.sigmaH)} MPa</dd>
            <dt>{p.basis === 'yield' ? 'Yield' : 'UTS'} strength cold</dt>
            <dd>{formatNum(res.Sc)} MPa</dd>
            <dt>{p.basis === 'yield' ? 'Yield' : 'UTS'} strength at {p.Tt} °C</dt>
            <dd>{formatNum(res.Sh)} MPa</dd>
            <dt>Cold factor of safety</dt>
            <dd>{formatNum(res.fosC)}</dd>
            <dt>Hot factor of safety</dt>
            <dd style={{ color: res.fosH < p.fosmin ? 'var(--warn)' : 'var(--ok)' }}>{formatNum(res.fosH)}</dd>
          </dl>
          <p className="hint" style={{ marginTop: 10 }}>
            Formula 1 & 4: Dynamic spring-wire equilibrium determines F_hot. FOS uses tensile strength at temperature by default.
          </p>
        </section>

        {/* Card 3: Electrical & Thermal Balance */}
        <section className="panel" style={{ margin: 0 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>3. Electrical & Thermal</h2>
          <dl className="kv">
            <dt>Cold resistance (20 °C)</dt>
            <dd>{formatNum(res.Rc)} Ω</dd>
            <dt>Hot resistance ({p.Tt} °C)</dt>
            <dd>{formatNum(res.Rh)} Ω</dd>
            <dt>Required current (heat balance)</dt>
            <dd>{formatNum(res.I)} A</dd>
            <dt>Electrical power dissipated</dt>
            <dd>{formatNum(res.P)} W</dd>
            <dt>Voltage needed (V_req = I·Rh)</dt>
            <dd>{formatNum(res.Vreq)} V</dd>
            <dt>Temp at full {p.V} V (no PWM)</dt>
            <dd>{Number.isFinite(res.Tfull) ? `${Math.round(res.Tfull)} °C` : 'Burnout'}</dd>
            <dt>PWM duty ((V_req / V)²)</dt>
            <dd>{res.duty > 1 ? 'Exceeds supply' : `${formatNum(res.duty * 100)} %`}</dd>
          </dl>
          <p className="hint" style={{ marginTop: 10 }}>
            Formula 6: Churchill-Chu natural convection + Stefan-Boltzmann radiation heat balance.
          </p>
        </section>

      </div>

      {/* Sweep Data Table */}
      <section className="panel" aria-labelledby="h-tables">
        <div className="panel-head">
          <h2 id="h-tables" style={{ fontSize: 20 }}>Design Sweeps & Comparisons</h2>
          <div className="btnrow">
            <button type="button" className="btn" onClick={downloadCsv}>Download Table (.csv)</button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div className="seg">
            <button type="button" aria-pressed={tab === 'd'} onClick={() => setTab('d')}>By wire gauge (AWG 20 to 30)</button>
            <button type="button" aria-pressed={tab === 'l'} onClick={() => setTab('l')}>By heated length (200 to 1500 mm)</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
            <label htmlFor="t-scope">Scope:</label>
            <select id="t-scope" value={scope} onChange={(e) => setScope(e.target.value)} style={{ minHeight: 32, padding: '4px 8px' }}>
              <option value="one">Current wire material ({allMats[p.mat]?.name || p.mat})</option>
              <option value="all">Compare all wire materials</option>
            </select>
          </div>
        </div>

        <div className="tablewrap" style={{ maxHeight: 420 }}>
          <table>
            <thead>
              <tr>
                <th>Material</th>
                <th>{tab === 'd' ? 'Gauge' : 'Length'}</th>
                <th>Dia (mm)</th>
                <th>Resist (Ω)</th>
                <th>Off (N/mm)</th>
                <th>On (N/mm)</th>
                <th>Hot Tension (N)</th>
                <th>FOS Hot</th>
                <th>Current (A)</th>
                <th>Power (W)</th>
                <th>Voltage (V)</th>
                <th>Duty (%)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {tableData.map((row, i) => (
                <tr key={i} style={{ background: row.isCurrent ? 'var(--warn-bg)' : undefined, fontWeight: row.isCurrent ? 600 : 400 }}>
                  <td>{row.matName}</td>
                  <td>{tab === 'd' ? `AWG ${row.awg}` : `${row.L} mm`}</td>
                  <td>{row.diaMm.toFixed(2)}</td>
                  <td>{row.Rh.toFixed(2)}</td>
                  <td>{row.Kc.toFixed(2)}</td>
                  <td>{row.Kh.toFixed(2)}</td>
                  <td>{row.Fh.toFixed(1)}</td>
                  <td style={{ color: row.fosH < p.fosmin ? 'var(--warn)' : 'var(--ok)' }}>{row.fosH.toFixed(2)}</td>
                  <td>{row.I.toFixed(2)}</td>
                  <td>{row.P.toFixed(1)}</td>
                  <td>{row.Vreq.toFixed(1)}</td>
                  <td>{row.duty > 1 ? '100+' : `${Math.round(row.duty * 100)} %`}</td>
                  <td>
                    <span style={{
                      fontSize: 12,
                      padding: '2px 6px',
                      borderRadius: 3,
                      background: row.status === 'ok' ? 'var(--ok-bg)' : row.status === 'marginal' || row.status === 'supply' || row.status === 'slack' ? 'var(--warn-bg)' : 'var(--bad-bg)',
                      color: row.status === 'ok' ? 'var(--ok)' : row.status === 'marginal' || row.status === 'supply' || row.status === 'slack' ? 'var(--warn)' : 'var(--bad)',
                    }}>
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Custom Material Modal */}
      {showCustomModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16
        }}>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', borderRadius: 8, padding: 24, maxWidth: 520, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <h2 style={{ fontSize: 20, marginBottom: 12 }}>Add Custom Wire Material</h2>
            <form onSubmit={handleAddCustomMat}>
              <div className="grid two" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>ID / Code</label>
                  <input type="text" required placeholder="e.g. titanium_gr5" value={newMat.id} onChange={(e) => setNewMat({ ...newMat, id: e.target.value })} />
                </div>
                <div className="field">
                  <label>Display Name</label>
                  <input type="text" required placeholder="e.g. Titanium Grade 5" value={newMat.name} onChange={(e) => setNewMat({ ...newMat, name: e.target.value })} />
                </div>
              </div>
              <div className="grid two" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Resistivity (µΩ·m)</label>
                  <input type="number" step="0.01" required value={newMat.rho} onChange={(e) => setNewMat({ ...newMat, rho: e.target.value })} />
                </div>
                <div className="field">
                  <label>Elastic Modulus (GPa)</label>
                  <input type="number" step="1" required value={newMat.E} onChange={(e) => setNewMat({ ...newMat, E: e.target.value })} />
                </div>
              </div>
              <div className="grid two" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Thermal Expansion (µm/m·K)</label>
                  <input type="number" step="0.1" required value={newMat.alpha} onChange={(e) => setNewMat({ ...newMat, alpha: e.target.value })} />
                </div>
                <div className="field">
                  <label>Yield Strength (MPa)</label>
                  <input type="number" step="10" required value={newMat.Y} onChange={(e) => setNewMat({ ...newMat, Y: e.target.value })} />
                </div>
              </div>
              <div className="grid two" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Tensile UTS (MPa)</label>
                  <input type="number" step="10" required value={newMat.U} onChange={(e) => setNewMat({ ...newMat, U: e.target.value })} />
                </div>
                <div className="field">
                  <label>Max Temp (°C)</label>
                  <input type="number" step="50" required value={newMat.Tmax} onChange={(e) => setNewMat({ ...newMat, Tmax: e.target.value })} />
                </div>
              </div>
              <div className="grid two" style={{ marginBottom: 16 }}>
                <div className="field">
                  <label>Temp Coeff (1/K)</label>
                  <input type="number" step="0.00001" required value={newMat.beta} onChange={(e) => setNewMat({ ...newMat, beta: e.target.value })} />
                </div>
                <div className="field">
                  <label>Emissivity (0.0 to 1.0)</label>
                  <input type="number" step="0.05" min="0" max="1" required value={newMat.eps} onChange={(e) => setNewMat({ ...newMat, eps: e.target.value })} />
                </div>
              </div>
              <div className="btnrow" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn" onClick={() => setShowCustomModal(false)}>Cancel</button>
                <button type="submit" className="btn primary">Save Material</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
