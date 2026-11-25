import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import Plot from '../components/Plot.jsx';
import ThreeDView from '../components/ThreeDView.jsx';
import ShapePanel from '../components/ShapePanel.jsx';
import { Num, Text, Select, Check } from '../components/Fields.jsx';
import { DEFAULT_SETTINGS, generate, generateFeedCalibration } from '../lib/engine.js';
import { MACHINE_PRESETS, applyPreset, exportMachineJson, parseMachineJson } from '../lib/presets.js';
import { exportProjectJson, parseProjectJson } from '../lib/project.js';
import { resolveSource, buildPair } from '../lib/shapes.js';
import { bbox } from '../lib/geometry.js';
import { suggestCuttingParams } from '../lib/wire.js';

const KEY = 'hotwire.cutter.v1';
const newSpec = (size, ox) => ({
  source: 'naca', naca: '2412', datText: '', datName: '', loops: [], loopIndex: 0, fileName: '', fileWarn: [], fileError: '',
  drawn: { type: 'rect', w: 100, h: 50, r: 0, d: 50, n: 6, points: '0 0\n50 0\n50 30\n0 30' },
  tf: { size, rotation: 0, ox, oy: 0, startAt: 'right' },
});
const DEFAULT_ROOT = newSpec(200, 0);
const DEFAULT_TIP = newSpec(120, 40);

const strip = (s) => ({ ...s, datText: '', datName: '', loops: [], fileName: '', fileWarn: [], fileError: '' });

function loadSaved() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const o = JSON.parse(raw);
    return {
      S: { ...DEFAULT_SETTINGS, ...(o.S || {}) },
      root: { ...DEFAULT_ROOT, ...(o.root || {}), tf: { ...DEFAULT_ROOT.tf, ...((o.root || {}).tf || {}) }, drawn: { ...DEFAULT_ROOT.drawn, ...((o.root || {}).drawn || {}) } },
      tip: { ...DEFAULT_TIP, ...(o.tip || {}), tf: { ...DEFAULT_TIP.tf, ...((o.tip || {}).tf || {}) }, drawn: { ...DEFAULT_TIP.drawn, ...((o.tip || {}).drawn || {}) } },
      same: o.same !== false,
    };
  } catch (e) { return null; }
}

function numeric(S) {
  const o = { ...S };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (typeof DEFAULT_SETTINGS[k] === 'number') o[k] = Number(S[k]);
  return o;
}

const fmtTime = (min) => {
  const s = Math.round(min * 60);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ' h ' : '') + m + ' min ' + String(r).padStart(2, '0') + ' s';
};

export default function Cutter() {
  const saved = useMemo(loadSaved, []);
  const [S, setS] = useState(saved ? saved.S : DEFAULT_SETTINGS);
  const [root, setRoot] = useState(saved ? saved.root : DEFAULT_ROOT);
  const [tip, setTip] = useState(saved ? saved.tip : DEFAULT_TIP);
  const [same, setSame] = useState(saved ? saved.same : true);
  const [idx, setIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1);
  const [foamChoice, setFoamChoice] = useState('eps');
  const [suggestNote, setSuggestNote] = useState('');
  const [savedWire, setSavedWire] = useState(null);
  const [note, setNote] = useState('');
  const [genInfo, setGenInfo] = useState('');
  const [machineNote, setMachineNote] = useState('');
  const [calDist, setCalDist] = useState(100);
  const [calFeed, setCalFeed] = useState(300);
  const [calTimeL, setCalTimeL] = useState('');
  const [calTimeRX, setCalTimeRX] = useState('');
  const [calTimeRY, setCalTimeRY] = useState('');
  const [calNote, setCalNote] = useState('');
  const [projectNote, setProjectNote] = useState('');
  const machineFileRef = useRef(null);
  const projectFileRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify({ S, root: strip(root), tip: strip(tip), same })); } catch (e) { /* storage unavailable */ }
  }, [S, root, tip, same]);

  const set = (k) => (v) => setS((p) => ({ ...p, [k]: v }));
  const patchRoot = (p) => setRoot((r) => ({ ...r, ...p }));
  const patchTip = (p) => setTip((r) => ({ ...r, ...p }));

  const result = useMemo(() => {
    const rr = resolveSource(root);
    const tipSpec = same ? { ...root, tf: { ...tip.tf, startAt: root.tf.startAt } } : tip;
    const tr = same ? rr : resolveSource(tip);
    const info = { root: null, tip: null, errors: [] };
    if (rr.error) info.root = { error: rr.error };
    else info.root = { ok: rr.src.name + (rr.src.type === 'airfoil' ? '' : ', ' + rr.src.pts.length + ' points') };
    if (tr.error) info.tip = { error: tr.error };
    else info.tip = { ok: tr.src.name + (tr.src.type === 'airfoil' ? '' : ', ' + tr.src.pts.length + ' points') };
    if (rr.error || tr.error) return { info };
    const N = Math.min(2000, Math.max(40, Math.round(Number(S.points) || 0)));
    let pair;
    try {
      pair = buildPair(rr.src, root.tf, tr.src, tipSpec.tf, N);
    } catch (e) {
      const m = { error: e.message };
      if (/hord|idth|pass/.test(e.message)) { info.root = info.root; }
      info.errors.push(e.message);
      return { info, errors: [e.message] };
    }
    const g = generate(numeric(S), pair.R, pair.T);
    return { info, pair, g };
  }, [S, root, tip, same]);

  const g = result.g;
  const ok = g && !g.errors.length;
  const preview = ok ? g.preview : null;
  const last = preview ? preview.seq.length - 1 : 0;
  const i = Math.min(idx, last);

  const dl = () => {
    if (!ok) return;
    const blob = new Blob([g.gcode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'hotwire-cut.gcode'; a.style.display = 'none';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setNote('Saved hotwire-cut.gcode to your downloads folder.');
  };
  const copy = async () => {
    if (!ok) return;
    try { await navigator.clipboard.writeText(g.gcode); setNote('Copied the G-code to the clipboard.'); }
    catch (e) { setNote('Could not copy. Select the text and copy it by hand.'); }
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem('hotwire.lastResult');
      if (raw) setSavedWire(JSON.parse(raw));
    } catch {}
  }, []);

  useEffect(() => {
    if (!isPlaying || !ok || last <= 0) return;
    const interval = setInterval(() => {
      setIdx((prev) => {
        const next = prev + playSpeed;
        return next > last ? 0 : next;
      });
    }, 45);
    return () => clearInterval(interval);
  }, [isPlaying, playSpeed, ok, last]);

  const applyCuttingSuggestion = (useSaved) => {
    try {
      let params;
      if (useSaved && savedWire) {
        params = {
          targetTemp: savedWire.targetTemp,
          foam: savedWire.foam || foamChoice,
          awg: savedWire.awg,
          wireDia: savedWire.dia,
        };
        const sug = suggestCuttingParams(params);
        const dutyPct = Math.min(100, Math.round(savedWire.duty * 1000) / 10);
        setS((p) => ({
          ...p,
          cutSpeed: sug.cutSpeed,
          kerf: sug.kerf,
          duty: dutyPct,
        }));
        setSuggestNote(`Applied from Wire Generator: Cut speed ${sug.cutSpeed} mm/min, Kerf ${sug.kerf.toFixed(2)} mm, Wire duty ${dutyPct}% (${sug.rationale})`);
      } else {
        params = {
          targetTemp: 250,
          foam: foamChoice,
          awg: 28,
        };
        const sug = suggestCuttingParams(params);
        setS((p) => ({
          ...p,
          cutSpeed: sug.cutSpeed,
          kerf: sug.kerf,
        }));
        setSuggestNote(`Applied quick suggestion for ${foamChoice.toUpperCase()}: Cut speed ${sug.cutSpeed} mm/min, Kerf ${sug.kerf.toFixed(2)} mm (${sug.rationale})`);
      }
    } catch (err) {
      setSuggestNote('Could not calculate suggestion: ' + err.message);
    }
  };

  const fromGenerator = () => {
    try {
      const raw = localStorage.getItem('hotwire.lastResult');
      if (!raw) { setGenInfo('No result yet. Open the wire generator, choose your wire and come back.'); return; }
      const r = JSON.parse(raw);
      setSavedWire(r);
      const duty = r.duty * 100;
      setS((p) => ({ ...p, duty: Math.min(100, Math.round(duty * 10) / 10) }));
      setGenInfo(r.wire + ', AWG ' + r.awg + ', ' + r.targetTemp + ' C, ' + r.current.toFixed(2) + ' A, ' + r.voltageNeeded.toFixed(1) + ' V needed from a ' + r.supply + ' V supply.' +
        (duty > 100 ? ' The supply is too low for this temperature, so the duty was set to 100 %.' : ' Duty set to ' + Math.min(100, Math.round(duty * 10) / 10) + ' %.'));
    } catch (e) { setGenInfo('Could not read the saved generator result.'); }
  };
  const reset = () => { setS(DEFAULT_SETTINGS); setRoot(DEFAULT_ROOT); setTip(DEFAULT_TIP); setSame(true); setIdx(0); setNote(''); setGenInfo(''); setMachineNote(''); setCalNote(''); setProjectNote(''); };

  const exportProject = () => {
    const text = exportProjectJson({ S, root, tip, same });
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'hotwire-project.json'; a.style.display = 'none';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setProjectNote('Saved hotwire-project.json to your downloads folder.');
  };

  const importProject = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const proj = parseProjectJson(text);
      setS(proj.S);
      setRoot(proj.root);
      setTip(proj.tip);
      setSame(proj.same);
      setIdx(0);
      setProjectNote('Loaded project from ' + file.name + '.');
    } catch (err) {
      setProjectNote('Could not load project: ' + err.message);
    }
    e.target.value = '';
  };

  const changeFirmware = (id) => {
    setS((p) => applyPreset(p, id));
    const preset = MACHINE_PRESETS[id];
    setMachineNote(preset ? 'Loaded ' + preset.name + ' (' + preset.status + '). Axis letters and wire commands remain editable.' : '');
  };

  const exportMachine = () => {
    const blob = new Blob([exportMachineJson(S)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'hotwire-machine.json'; a.style.display = 'none';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setMachineNote('Saved hotwire-machine.json to your downloads folder.');
  };

  const importMachine = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const patch = parseMachineJson(text);
      setS((p) => ({ ...p, ...patch }));
      setMachineNote('Loaded machine settings from ' + file.name + '.');
    } catch (err) {
      setMachineNote('Could not load machine file: ' + err.message);
    }
    e.target.value = '';
  };

  const dlFeedCal = () => {
    const res = generateFeedCalibration(numeric(S), { distance: calDist, feed: calFeed });
    const blob = new Blob([res.gcode], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'feed-calibration.gcode'; a.style.display = 'none';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setCalNote('Saved feed-calibration.gcode (' + res.expectedSec.toFixed(1) + ' s expected per move). Run with wire off.');
  };

  const calExpected = useMemo(() => {
    const d = Number(calDist) || 0, f = Number(calFeed) || 0;
    return d > 0 && f > 0 ? (d / f) * 60 : 0;
  }, [calDist, calFeed]);

  const calAnalysis = useMemo(() => {
    const exp = calExpected;
    if (!exp) return null;
    const tL = parseFloat(calTimeL);
    const tRX = parseFloat(calTimeRX);
    const tRY = parseFloat(calTimeRY);
    if (!Number.isFinite(tL) && !Number.isFinite(tRX) && !Number.isFinite(tRY)) return null;

    const issues = [];
    let recFwRef = 'max';
    let recG93 = false;

    const checkMove = (name, val) => {
      if (!Number.isFinite(val)) return null;
      const ratio = val / exp;
      const pct = Math.round((ratio - 1) * 100);
      if (Math.abs(pct) > 15) {
        issues.push(name + ' ran in ' + val.toFixed(1) + ' s (' + (pct > 0 ? '+' : '') + pct + ' % vs expected ' + exp.toFixed(1) + ' s).');
      }
      return ratio;
    };

    const rL = checkMove('Left tower (' + S.axisLX + ')', tL);
    const rRX = checkMove('Right horizontal (' + S.axisRX + ')', tRX);
    const rRY = checkMove('Right vertical / 4th axis (' + S.axisRY + ')', tRY);

    if (issues.length === 0) {
      return {
        recFwRef: 'max',
        recG93: false,
        summary: 'All measured moves finished within 15 % of ' + exp.toFixed(1) + ' s. Your firmware motion planner accounts for both towers symmetrically. Keep "The longer of the two towers" (max).',
      };
    }

    if (Number.isFinite(rRY) && (rRY < 0.6 || rRY > 1.4)) {
      recFwRef = 'left';
      recG93 = true;
      return {
        recFwRef,
        recG93,
        summary: 'Right vertical axis ' + S.axisRY + ' timing differs significantly (' + issues.join(' ') + '). Marlin likely calculates duration from Cartesian axes (XYZ) only, excluding extra axes. Recommend: enable G93 (Inverse time feed) in firmware, or set feed reference to "The left tower only".',
      };
    }

    return {
      recFwRef: 'left',
      recG93: false,
      summary: issues.join(' ') + ' Timing discrepancies detected. If using standard Marlin, set feed reference to "The left tower only" or consider G93.',
    };
  }, [calExpected, calTimeL, calTimeRX, calTimeRY, S.axisLX, S.axisRX, S.axisRY]);

  const applyCalRecommendation = () => {
    if (!calAnalysis) return;
    setS((p) => ({ ...p, fwRef: calAnalysis.recFwRef, ...(calAnalysis.recG93 ? { inverseTime: true } : {}) }));
    setCalNote('Applied recommendation: feed reference set to "' + (calAnalysis.recFwRef === 'max' ? 'The longer of the two towers' : 'The left tower only') + '"' + (calAnalysis.recG93 ? ' and enabled G93.' : '.'));
  };

  // preview series
  let plots = null;
  if (preview) {
    const seq = preview.seq;
    const fp = seq[i];
    const foamSeries = [
      { pts: preview.root, color: 'var(--cold)', closed: true },
      { pts: preview.tip, color: 'var(--hot)', closed: true },
    ];
    if (preview.leadCount) {
      foamSeries.push({ pts: [seq[0][0], seq[1][0]], color: 'var(--cold)', dash: '4 3', width: 1.5 });
      foamSeries.push({ pts: [seq[0][1], seq[1][1]], color: 'var(--hot)', dash: '4 3', width: 1.5 });
    }
    const towerSeries = [
      { pts: preview.left, color: 'var(--cold)' },
      { pts: preview.right, color: 'var(--hot)' },
    ];
    const D = Number(S.towerDistance), a = Number(S.blockStart), t = Number(S.blockThickness);
    const allFoam = preview.root.concat(preview.tip);
    const bb = bbox(allFoam);
    const lp = preview.left[i], rp = preview.right[i];
    const ext = bbox(preview.left.concat(preview.right).concat(allFoam));
    const side = (axis) => {
      const lo = axis === 0 ? ext.x0 : ext.y0, hi = axis === 0 ? ext.x1 : ext.y1;
      const flo = axis === 0 ? bb.x0 : bb.y0, fhi = axis === 0 ? bb.x1 : bb.y1;
      return [
        { pts: [[a, flo], [a + t, flo], [a + t, fhi], [a, fhi]], color: 'var(--ink-2)', closed: true, fill: 'color-mix(in srgb, var(--ink-2) 14%, transparent)', width: 1.5 },
        { pts: [[0, lo], [0, hi]], color: 'var(--cold)', width: 3 },
        { pts: [[D, lo], [D, hi]], color: 'var(--hot)', width: 3 },
        { pts: [[0, axis === 0 ? lp[0] : lp[1]], [D, axis === 0 ? rp[0] : rp[1]]], color: 'var(--ink)', width: 2 },
      ];
    };
    plots = (
      <>
        <div className="plots">
          <Plot title="Foam profiles" series={foamSeries} marks={[{ p: fp[0], color: 'var(--cold)' }, { p: fp[1], color: 'var(--hot)' }]}
            legend={[{ label: 'Root (left face)', color: 'var(--cold)' }, { label: 'Tip (right face)', color: 'var(--hot)' }]}
            caption={'Wire path after kerf offset. Root ' + bb.w.toFixed(1) + ' mm wide at most.'} />
          <Plot title="Tower paths" series={towerSeries} marks={[{ p: lp, color: 'var(--cold)' }, { p: rp, color: 'var(--hot)' }]}
            legend={[{ label: 'Left tower ' + S.axisLX + S.axisLY, color: 'var(--cold)' }, { label: 'Right tower ' + S.axisRX + S.axisRY, color: 'var(--hot)' }]}
            caption="Where each wire end goes, before the origin offset." />
          <Plot title="Wire from the side" series={side(1)} caption={'Left tower at 0, right tower at ' + D + ' mm. Foam block shaded.'} />
          <Plot title="Wire from above" series={side(0)} caption="Same wire seen from above." />
        </div>
        
        {/* Animated scrub bar with play/pause/reset/speed */}
        <div className="scrub" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
          <button type="button" className="btn" style={{ minWidth: 84 }} onClick={() => setIsPlaying(!isPlaying)}>
            {isPlaying ? '⏸ Pause' : '▶ Play'}
          </button>
          <button type="button" className="btn" style={{ minWidth: 64 }} onClick={() => { setIsPlaying(false); setIdx(0); }}>
            ⏮ Start
          </button>
          <div className="seg">
            {[1, 2, 4].map((spd) => (
              <button key={spd} type="button" aria-pressed={playSpeed === spd} onClick={() => setPlaySpeed(spd)}>
                {spd}x
              </button>
            ))}
          </div>
          <div style={{ flex: '1 1 200px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <label htmlFor="scrub" className="hint" style={{ whiteSpace: 'nowrap' }}>Position</label>
            <input id="scrub" type="range" min="0" max={last} value={i} onChange={(e) => { setIsPlaying(false); setIdx(Number(e.target.value)); }} style={{ flex: 1 }} />
            <span className="hint" style={{ fontVariantNumeric: 'tabular-nums', minWidth: 65 }}>{i} / {last}</span>
          </div>
        </div>

        {/* 3D Isometric View */}
        <ThreeDView settings={numeric(S)} preview={preview} currentIndex={i} />
      </>
    );
  }

  const tipDisplay = same ? { ...root, tf: tip.tf } : tip;

  return (
    <div className="wrap">
      <div className="pagehead">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px 20px' }}>
          <div>
            <h1 style={{ fontSize: 'clamp(32px,5vw,48px)' }}>Cutting and G-code</h1>
            <p>Choose a root and a tip profile, describe the machine, check the preview and download the G-code. Read <Link to="/about">how it works</Link> before the first cut.</p>
          </div>
          <div className="btnrow" style={{ marginTop: 6 }}>
            <button type="button" className="btn primary" onClick={exportProject}>Save project JSON</button>
            <button type="button" className="btn" onClick={() => projectFileRef.current && projectFileRef.current.click()}>Open project JSON</button>
            <input ref={projectFileRef} type="file" accept=".json,application/json" onChange={importProject} style={{ display: 'none' }} aria-label="Open project JSON file" />
          </div>
        </div>
        {projectNote && <p className="status ok" role="status" style={{ marginTop: 12 }}>{projectNote}</p>}
      </div>

      <section className="panel" aria-labelledby="h-shapes">
        <div className="panel-head">
          <h2 id="h-shapes">1. Shapes</h2>
          <button type="button" className="btn" onClick={reset}>Reset everything</button>
        </div>
        <div className="profiles">
          <ShapePanel title="Root profile" cls="root" spec={root} onPatch={patchRoot} info={result.info && result.info.root} />
          <ShapePanel title="Tip profile" cls="tip" spec={tipDisplay} onPatch={(p) => (same ? patchTip({ tf: p.tf || tip.tf }) : patchTip(p))}
            info={result.info && result.info.tip} locked={same} lockedNote="Uses the same shape as the root. Set its own size, rotation and offset below for a taper, sweep or washout." />
        </div>
        <div style={{ marginTop: 12 }}>
          <Check label="Tip uses the same shape as the root" checked={same} onChange={setSame}
            hint="Untick to load a different shape for the tip, for example a thinner airfoil." />
        </div>
        {ok && result.pair && <p className="hint" style={{ marginTop: 8 }}>Profiles are matched by {result.pair.mode}.</p>}
      </section>

      <section className="panel" aria-labelledby="h-machine">
        <div className="panel-head">
          <h2 id="h-machine">2. Machine</h2>
          <div className="btnrow">
            <button type="button" className="btn" onClick={exportMachine}>Export machine JSON</button>
            <button type="button" className="btn" onClick={() => machineFileRef.current && machineFileRef.current.click()}>Load machine JSON</button>
            <input ref={machineFileRef} type="file" accept=".json,application/json" onChange={importMachine} style={{ display: 'none' }} aria-label="Load machine settings JSON file" />
          </div>
        </div>
        <div className="grid" style={{ marginBottom: 14 }}>
          <Select label="Firmware preset" value={S.firmware || 'marlin'} onChange={changeFirmware}
            options={Object.values(MACHINE_PRESETS).map((p) => [p.id, p.name + ' (' + p.status + ')'])}
            hint={(MACHINE_PRESETS[S.firmware] || MACHINE_PRESETS.marlin).note} />
        </div>
        <p className="status warn" style={{ marginBottom: 14 }}>
          Note: All axis letters (currently <code>{S.axisLX}</code>, <code>{S.axisLY}</code>, <code>{S.axisRX}</code>, <code>{S.axisRY}</code>, <code>{S.axisRot}</code>) and wire commands (<code>{S.wireOn}</code> / <code>{S.wireOff}</code>) are unverified placeholders. They must match your <code>Configuration.h</code> and your physical wiring.
        </p>
        {S.firmware === 'marlin' && (
          <div className="callout" style={{ marginBottom: 14 }}>
            <h3 style={{ marginBottom: 6, color: 'var(--ink)' }}>Marlin check (SKR 1.4 Turbo)</h3>
            <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
              <li>Run <code>M503</code> in your terminal and verify steps per mm (<code>M92</code>) for every axis.</li>
              <li>Check the axis letters configured in your Marlin <code>Configuration.h</code> (left/right towers and rotary).</li>
              <li>Check which board output (e.g. <code>FAN0</code> / <code>P0</code> or another PWM pin) switches the wire.</li>
            </ul>
          </div>
        )}
        {machineNote && <p className="hint" role="status" style={{ marginBottom: 12 }}>{machineNote}</p>}
        <div className="grid">
          <Num label="Distance between towers" unit="mm" value={S.towerDistance} onChange={set('towerDistance')} hint="Between the two wire planes." />
          <Num label="Block start" unit="mm" value={S.blockStart} onChange={set('blockStart')} hint="Left tower to the root face." />
          <Num label="Block thickness" unit="mm" value={S.blockThickness} onChange={set('blockThickness')} hint="Root face to tip face." />
          <Num label="Origin X" unit="mm" value={S.originX} onChange={set('originX')} hint="Machine position of profile 0, 0." />
          <Num label="Origin Y" unit="mm" value={S.originY} onChange={set('originY')} />
          <Num label="Max wire tilt" unit="deg" value={S.maxTilt} onChange={set('maxTilt')} hint="Warning limit." />
        </div>
        <details>
          <summary>Axes, travel and direction</summary>
          <div className="grid">
            <Text label="Left tower, horizontal axis" value={S.axisLX} onChange={set('axisLX')} />
            <Text label="Left tower, vertical axis" value={S.axisLY} onChange={set('axisLY')} />
            <Text label="Right tower, horizontal axis" value={S.axisRX} onChange={set('axisRX')} />
            <Text label="Right tower, vertical axis" value={S.axisRY} onChange={set('axisRY')} />
            <Text label="Rotary axis" value={S.axisRot} onChange={set('axisRot')} />
            <Num label="Travel, left horizontal" unit="mm" value={S.travelLX} onChange={set('travelLX')} />
            <Num label="Travel, left vertical" unit="mm" value={S.travelLY} onChange={set('travelLY')} />
            <Num label="Travel, right horizontal" unit="mm" value={S.travelRX} onChange={set('travelRX')} />
            <Num label="Travel, right vertical" unit="mm" value={S.travelRY} onChange={set('travelRY')} />
          </div>
          <div className="grid" style={{ marginTop: 14 }}>
            <Check label="Invert left horizontal" checked={S.invLX} onChange={set('invLX')} />
            <Check label="Invert left vertical" checked={S.invLY} onChange={set('invLY')} />
            <Check label="Invert right horizontal" checked={S.invRX} onChange={set('invRX')} />
            <Check label="Invert right vertical" checked={S.invRY} onChange={set('invRY')} />
          </div>
        </details>
      </section>

      <section className="panel" aria-labelledby="h-cut">
        <h2 id="h-cut">3. Cutting</h2>
        <div className={'dryrun-box' + (S.dryRun ? ' active' : '')}>
          <Check label="Dry run (wire off)" checked={S.dryRun} onChange={set('dryRun')}
            hint="Writes the whole program with the wire off and skips the heat-up wait. Use this for your first test on the machine." />
        </div>
        <div className="grid">
          <Num label="Cut speed" unit="mm/min" value={S.cutSpeed} onChange={set('cutSpeed')} hint="Wire speed through the foam." />
          <Num label="Kerf" unit="mm" value={S.kerf} onChange={set('kerf')} hint="Width of the melted gap." />
          <Select label="Kerf compensation" value={S.kerfMode} onChange={set('kerfMode')}
            options={[['outside', 'Outside the shape (part inside)'], ['inside', 'Inside the shape (cavity)'], ['none', 'None']]} />
          {S.kerfMode !== 'inside' ? (
            <Num label="Lead-in" unit="mm" value={S.leadIn} onChange={set('leadIn')} hint="Straight run from outside the block." />
          ) : (
            <Select label="Pierce hole position" value={S.pierceMode || 'auto'} onChange={set('pierceMode')}
              options={[['auto', 'Automatic (cavity centroid)'], ['custom', 'Custom coordinates']]}
              hint="Where the cold wire is passed through before cutting the cavity." />
          )}
          {S.kerfMode === 'inside' && S.pierceMode === 'custom' && (
            <>
              <Num label="Pierce X" unit="mm" value={S.pierceX} onChange={set('pierceX')} />
              <Num label="Pierce Y" unit="mm" value={S.pierceY} onChange={set('pierceY')} />
            </>
          )}
          {S.kerfMode === 'inside' && (
            <Num label="Pierce heat dwell" unit="ms" value={S.pierceDwell} onChange={set('pierceDwell')} hint="Wait at pierce hole before moving to cavity edge." />
          )}
          <Num label="Points per profile" value={S.points} step="10" onChange={set('points')} hint="More points give smoother curves." />
          <Num label="Travel feed" unit="mm/min" value={S.travelFeed} onChange={set('travelFeed')} hint="Moves with the wire off." />
          <Num label="Maximum feed" unit="mm/min" value={S.maxFeed} onChange={set('maxFeed')} hint="Limit for any single move." />
        </div>

        {/* Suggest cut speed & kerf from wire generator */}
        <div className="callout" style={{ margin: '18px 0 14px' }}>
          <h3 style={{ margin: '0 0 6px', color: 'var(--ink)' }}>Wire & Foam Parameter Linking</h3>
          <p style={{ fontSize: 14, margin: '0 0 10px' }}>
            Automatically calculate cutting speed and kerf width based on foam type (EPS / XPS), target temperature, and wire gauge from Section 3 physics.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <label htmlFor="cut-foam-choice" style={{ fontSize: 13, fontWeight: 600, textTransform: 'uppercase' }}>Foam:</label>
            <select id="cut-foam-choice" value={foamChoice} onChange={(e) => setFoamChoice(e.target.value)} style={{ width: 'auto', minHeight: 34, padding: '4px 8px' }}>
              <option value="eps">EPS (Expanded Polystyrene)</option>
              <option value="xps">XPS (Extruded Polystyrene)</option>
            </select>
            {savedWire && (
              <button type="button" className="btn primary" onClick={() => applyCuttingSuggestion(true)}>
                Apply saved from Wire Generator ({savedWire.wire || 'Wire'}, AWG {savedWire.awg}, {savedWire.targetTemp} °C)
              </button>
            )}
            <button type="button" className="btn" onClick={() => applyCuttingSuggestion(false)}>
              Quick suggest for {foamChoice.toUpperCase()} (250 °C, AWG 28)
            </button>
            <Link to="/generator" className="btn" style={{ textDecoration: 'none' }}>
              Open Wire Generator →
            </Link>
          </div>
          {suggestNote && <p className="hint" role="status" style={{ margin: 0, color: 'var(--ink)' }}>{suggestNote}</p>}
        </div>

        <h3 style={{ margin: '22px 0 10px' }}>Wire power</h3>
        <div className="grid">
          <Num label="Wire power" unit="%" value={S.duty} onChange={set('duty')} min="0" hint="PWM duty while cutting." />
          <Num label="Heat-up wait" unit="ms" value={S.preheat} onChange={set('preheat')} hint="Pause before the first move." />
          <Text label="Wire on command" value={S.wireOn} onChange={set('wireOn')} hint="{pwm} is replaced by the value 0 to the maximum." />
          <Text label="Wire off command" value={S.wireOff} onChange={set('wireOff')} />
          <Num label="PWM maximum value" value={S.pwmMax} onChange={set('pwmMax')} hint="255 for M106." />
        </div>
        <div className="btnrow" style={{ marginTop: 12 }}>
          <button type="button" className="btn" onClick={fromGenerator}>Use wire power from the generator</button>
          {genInfo && <span className="hint">{genInfo}</span>}
        </div>

        <details>
          <summary>Feed rate method and calibration</summary>
          <div className="grid">
            <Select label="Controller measures a move by" value={S.fwRef} onChange={set('fwRef')}
              options={[['max', 'The longer of the two towers'], ['left', 'The left tower only'], ['right', 'The right tower only']]}
              hint="Used to set the F value so the wire speed stays at your cut speed." />
            <Check label="Inverse time feed (G93)" checked={S.inverseTime} onChange={set('inverseTime')}
              hint="Gives each move a time instead of a speed. Only if your firmware supports it." />
          </div>

          <div className="callout" style={{ marginTop: 14 }}>
            <h3 style={{ marginBottom: 6, color: 'var(--ink)' }}>Wire-off feed calibration helper</h3>
            <p style={{ fontSize: 14, margin: '0 0 10px' }}>
              Marlin typically calculates move duration from primary Cartesian axes (X, Y, Z). If right tower vertical (<code>{S.axisRY}</code>) is an extra axis, moves dominated by that axis may execute faster or slower than expected. Download this test file, time each move with a stopwatch (wire off), and enter the measured seconds below to determine the best feed setting.
            </p>
            <div className="grid cols2" style={{ marginBottom: 10 }}>
              <Num label="Test distance" unit="mm" value={calDist} onChange={setCalDist} id="cal-dist" />
              <Num label="Test feed" unit="mm/min" value={calFeed} onChange={setCalFeed} id="cal-feed" />
            </div>
            <div className="btnrow" style={{ marginBottom: 12 }}>
              <button type="button" className="btn" onClick={dlFeedCal}>Download feed calibration .gcode</button>
              <span className="hint">Expected duration: {calExpected.toFixed(1)} s per move.</span>
            </div>
            {calNote && <p className="hint" role="status" style={{ marginBottom: 10 }}>{calNote}</p>}

            <h4 style={{ margin: '10px 0 6px', fontSize: 13, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--ink-2)' }}>Measured stopwatch times (seconds)</h4>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', marginBottom: 10 }}>
              <Text label={'Left (' + S.axisLX + ')'} value={calTimeL} placeholder="e.g. 20.1" onChange={setCalTimeL} id="cal-tl" />
              <Text label={'Right X (' + S.axisRX + ')'} value={calTimeRX} placeholder="e.g. 20.0" onChange={setCalTimeRX} id="cal-trx" />
              <Text label={'Right Y (' + S.axisRY + ')'} value={calTimeRY} placeholder="e.g. 20.2" onChange={setCalTimeRY} id="cal-try" />
            </div>

            {calAnalysis && (
              <div style={{ marginTop: 10, padding: '10px 12px', background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 4 }}>
                <p style={{ fontSize: 14, margin: '0 0 8px' }}>{calAnalysis.summary}</p>
                <button type="button" className="btn primary" onClick={applyCalRecommendation}>Apply recommended feed method</button>
              </div>
            )}
          </div>
        </details>

        <details>
          <summary>Rotary table</summary>
          <div className="grid">
            <Select label="Mode" value={S.rotary} onChange={set('rotary')}
              options={[['none', 'Not used'], ['indexed', 'Indexed passes'], ['continuous', 'Continuous (lathe-style)']]}
              hint={S.rotary === 'continuous' ? 'Rotates the block continuously while the wire cuts the surface of revolution.' : 'Repeats the cut at several table angles.'} />
            {S.rotary === 'indexed' && (
              <>
                <Num label="Passes" value={S.passes} step="1" onChange={set('passes')} />
                <Num label="Angle step" unit="deg" value={S.step} onChange={set('step')} />
                <Num label="Start angle" unit="deg" value={S.rotStart} onChange={set('rotStart')} />
                <Num label="Rotary feed" unit="deg/min" value={S.rotFeed} onChange={set('rotFeed')} />
              </>
            )}
            {S.rotary === 'continuous' && (
              <>
                <Num label="Turns" value={S.rotTurns} step="0.25" min="0.5" onChange={set('rotTurns')} hint="Rotations (1 = 360 deg)." />
                <Num label="Overlap" unit="deg" value={S.rotOverlap} onChange={set('rotOverlap')} hint="Extra angle at end for a clean peel." />
                <Select label="Direction" value={S.rotDirection} onChange={set('rotDirection')}
                  options={[['cw', 'Clockwise'], ['ccw', 'Counter-clockwise']]} />
                <Num label="Start angle" unit="deg" value={S.rotStart} onChange={set('rotStart')} />
                <Num label="Rotary center X" unit="mm" value={S.rotCenterX} onChange={set('rotCenterX')} hint="Axis center in profile coords." />
                <Num label="Rotary center Y" unit="mm" value={S.rotCenterY} onChange={set('rotCenterY')} />
              </>
            )}
          </div>
        </details>

        <details>
          <summary>File start and end</summary>
          <div className="grid two">
            <div className="field"><label htmlFor="hdr">Start of file</label><textarea id="hdr" rows={4} value={S.header} onChange={(e) => set('header')(e.target.value)} /><p className="hint">For example G28 to home first.</p></div>
            <div className="field"><label htmlFor="ftr">End of file</label><textarea id="ftr" rows={4} value={S.footer} onChange={(e) => set('footer')(e.target.value)} /></div>
          </div>
        </details>
      </section>

      <section className="panel" aria-labelledby="h-res" aria-live="polite">
        <h2 id="h-res">4. Preview and G-code</h2>
        {!ok && (
          <ul className="warnlist">
            {(g && g.errors.length ? g.errors : result.errors || []).map((e) => <li key={e} className="err">{e}</li>)}
            {!g && !(result.errors && result.errors.length) && <li className="err">Fix the shape settings above to see the preview.</li>}
          </ul>
        )}
        {ok && S.dryRun && <div className="status warn" style={{ marginBottom: 14 }}>Dry run is on: the G-code below keeps the wire off and skips the heat-up wait.</div>}
        {ok && g.warnings.length > 0 && <ul className="warnlist">{g.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        {ok && (
          <>
            <div className="tiles">
              <div className="tile"><h3>Cut time</h3><div className="tv">{fmtTime(g.stats.timeMin)}</div></div>
              <div className="tile"><h3>Cut length</h3><div className="tv">{(Math.max(g.stats.cutRoot, g.stats.cutTip) * g.stats.passes / 1000).toFixed(2)}<small>m</small></div></div>
              <div className="tile"><h3>Moves</h3><div className="tv">{g.stats.segments}</div></div>
              <div className="tile"><h3>Feed range</h3><div className="tv">{Math.round(g.stats.feedMin)}<small>to {Math.round(g.stats.feedMax)}</small></div></div>
              <div className="tile"><h3>Max wire tilt</h3><div className="tv">{g.stats.maxTilt.toFixed(1)}<small>deg</small></div></div>
            </div>
            {plots}
            <details open>
              <summary>G-code ({g.stats.lines} lines)</summary>
              <textarea className="code" readOnly value={g.gcode} aria-label="Generated G-code" spellCheck="false" />
              <div className="btnrow" style={{ marginTop: 10 }}>
                <button type="button" className="btn primary" onClick={dl}>Download .gcode</button>
                <button type="button" className="btn" onClick={copy}>Copy</button>
                <span className="hint" role="status">{note}</span>
              </div>
            </details>
            <details>
              <summary>Axis ranges used</summary>
              <dl className="kv">
                {[['LX', S.axisLX], ['LY', S.axisLY], ['RX', S.axisRX], ['RY', S.axisRY]].map(([k, n]) => (
                  <React.Fragment key={k}><dt>{'Axis ' + n}</dt><dd>{g.stats.ranges[k][0].toFixed(1)} to {g.stats.ranges[k][1].toFixed(1)} mm</dd></React.Fragment>
                ))}
              </dl>
            </details>
          </>
        )}
      </section>
    </div>
  );
}
