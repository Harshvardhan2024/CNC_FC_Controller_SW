import React from 'react';
import { Num, Text, Select } from './Fields.jsx';
import { loadShapeFile } from '../lib/shapes.js';
import DrawingCanvas from './DrawingCanvas.jsx';

const SOURCES = [
  ['naca', 'NACA 4-digit airfoil'],
  ['dat', 'Airfoil file (.dat)'],
  ['dxf', 'DXF drawing'],
  ['svg', 'SVG drawing'],
  ['drawn', 'Drawn shape'],
];
const DRAWN = [
  ['canvas', 'Drawing canvas (interactive)'],
  ['rect', 'Rectangle (numeric)'],
  ['circle', 'Circle'],
  ['ellipse', 'Ellipse'],
  ['ngon', 'Polygon'],
  ['points', 'Point list'],
];

export default function ShapePanel({ title, cls, spec, onPatch, info, locked, lockedNote }) {
  const patch = (p) => onPatch(p);
  const setTf = (k, v) => onPatch({ tf: { ...spec.tf, [k]: v } });
  const setDrawn = (k, v) => onPatch({ drawn: { ...spec.drawn, [k]: v } });
  const patchDrawn = (p) => onPatch({ drawn: { ...spec.drawn, ...p } });
  const isAirfoil = spec.source === 'naca' || spec.source === 'dat';

  const changeSource = (s) => {
    const air = s === 'naca' || s === 'dat';
    const size = air ? (Number(spec.tf.size) > 0 && isAirfoil ? spec.tf.size : 200) : 0;
    onPatch({ source: s, tf: { ...spec.tf, size } });
  };

  const onFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (spec.source === 'dat') onPatch({ datText: text, datName: file.name, fileError: '' });
      else {
        const r = loadShapeFile(spec.source, text);
        let best = 0;
        r.loops.forEach((l, i) => { if (l.area > r.loops[best].area) best = i; });
        onPatch({ loops: r.loops, loopIndex: best, fileName: file.name, fileWarn: r.warnings, fileError: '' });
      }
    } catch (err) {
      onPatch({ fileError: err.message });
    }
    e.target.value = '';
  };

  return (
    <div className={'profile ' + cls}>
      <h3>{title}</h3>
      {locked ? (
        <p className="hint">{lockedNote}</p>
      ) : (
        <>
          <Select label="Shape source" id={'src-' + cls} value={spec.source} onChange={changeSource} options={SOURCES} />

          {spec.source === 'naca' && (
            <Text label="NACA code" id={'naca-' + cls} value={spec.naca} onChange={(v) => patch({ naca: v })} hint="Four digits, for example 2412 or 0012." />
          )}

          {(spec.source === 'dat' || spec.source === 'dxf' || spec.source === 'svg') && (
            <div className="field">
              <label htmlFor={'file-' + cls}>{spec.source === 'dat' ? 'Coordinate file' : spec.source.toUpperCase() + ' file'}</label>
              <input id={'file-' + cls} type="file" accept={spec.source === 'dat' ? '.dat,.txt,.csv' : spec.source === 'dxf' ? '.dxf' : '.svg'} onChange={onFile} />
              {(spec.source === 'dat' ? spec.datName : spec.fileName) && <p className="hint">Loaded: {spec.source === 'dat' ? spec.datName : spec.fileName}</p>}
            </div>
          )}

          {spec.source === 'dat' && (
            <div className="field">
              <label htmlFor={'dat-' + cls}>Or paste coordinates</label>
              <textarea id={'dat-' + cls} rows={4} value={spec.datText} placeholder={'NACA 2412\n1.0 0.0013\n0.95 0.0114\n...'} onChange={(e) => patch({ datText: e.target.value, datName: '' })} />
              <p className="hint">Selig and Lednicer formats both work.</p>
            </div>
          )}

          {(spec.source === 'dxf' || spec.source === 'svg') && spec.loops && spec.loops.length > 1 && (
            <div className="field">
              <label htmlFor={'loop-' + cls}>Shape in the file</label>
              <select id={'loop-' + cls} value={spec.loopIndex} onChange={(e) => patch({ loopIndex: e.target.value === 'all' ? 'all' : Number(e.target.value) })}>
                <option value="all">All shapes sequenced ({spec.loops.length} loops: cavities first, perimeter last)</option>
                {spec.loops.map((l, i) => <option key={i} value={i}>{l.name}: {l.w.toFixed(1)} x {l.h.toFixed(1)}</option>)}
              </select>
            </div>
          )}
          {(spec.source === 'dxf' || spec.source === 'svg') && spec.fileWarn && spec.fileWarn.length > 0 && (
            <p className="hint">{spec.fileWarn.join(' ')}</p>
          )}

          {spec.source === 'drawn' && (
            <>
              <Select label="Shape" id={'drawn-' + cls} value={spec.drawn.type} onChange={(v) => setDrawn('type', v)} options={DRAWN} />
              {spec.drawn.type === 'canvas' && (
                <DrawingCanvas cls={cls} drawn={spec.drawn} onChange={(patch) => patchDrawn(patch)} />
              )}
              {spec.drawn.type === 'rect' && (
                <div className="grid cols2">
                  <Num label="Width" unit="mm" value={spec.drawn.w} onChange={(v) => setDrawn('w', v)} id={'dw-' + cls} />
                  <Num label="Height" unit="mm" value={spec.drawn.h} onChange={(v) => setDrawn('h', v)} id={'dh-' + cls} />
                  <Num label="Corner radius" unit="mm" value={spec.drawn.r} onChange={(v) => setDrawn('r', v)} id={'dr-' + cls} />
                </div>
              )}
              {spec.drawn.type === 'circle' && <Num label="Diameter" unit="mm" value={spec.drawn.d} onChange={(v) => setDrawn('d', v)} id={'dd-' + cls} />}
              {spec.drawn.type === 'ellipse' && (
                <div className="grid cols2">
                  <Num label="Width" unit="mm" value={spec.drawn.w} onChange={(v) => setDrawn('w', v)} id={'dw2-' + cls} />
                  <Num label="Height" unit="mm" value={spec.drawn.h} onChange={(v) => setDrawn('h', v)} id={'dh2-' + cls} />
                </div>
              )}
              {spec.drawn.type === 'ngon' && (
                <div className="grid cols2">
                  <Num label="Across corners" unit="mm" value={spec.drawn.d} onChange={(v) => setDrawn('d', v)} id={'dd2-' + cls} />
                  <Num label="Sides" value={spec.drawn.n} step="1" min="3" onChange={(v) => setDrawn('n', v)} id={'dn-' + cls} />
                </div>
              )}
              {spec.drawn.type === 'points' && (
                <div className="field">
                  <label htmlFor={'pts-' + cls}>Points, x y per line</label>
                  <textarea id={'pts-' + cls} rows={5} value={spec.drawn.points} onChange={(e) => setDrawn('points', e.target.value)} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <p className="hint" style={{ margin: 0 }}>Millimetres. The outline closes by itself.</p>
                    <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => setDrawn('type', 'canvas')}>
                      Edit on drawing canvas
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      <div className="grid cols2">
        <Num label={isAirfoil && !locked ? 'Chord' : 'Width'} unit="mm" value={spec.tf.size} onChange={(v) => setTf('size', v)} id={'size-' + cls}
          hint={isAirfoil && !locked ? null : '0 keeps the size from the shape.'} />
        <Num label="Rotation" unit="deg" value={spec.tf.rotation} onChange={(v) => setTf('rotation', v)} id={'rot-' + cls}
          hint={cls === 'tip' ? 'Washout. Positive turns counter-clockwise.' : null} />
        <Num label="Offset X" unit="mm" value={spec.tf.ox} onChange={(v) => setTf('ox', v)} id={'ox-' + cls} hint={cls === 'tip' ? 'Sweep.' : null} />
        <Num label="Offset Y" unit="mm" value={spec.tf.oy} onChange={(v) => setTf('oy', v)} id={'oy-' + cls} hint={cls === 'tip' ? 'Dihedral or height.' : null} />
      </div>
      {!isAirfoil && !locked && (
        <Select label="Start the cut at" id={'start-' + cls} value={spec.tf.startAt} onChange={(v) => setTf('startAt', v)}
          options={[['right', 'Right side'], ['left', 'Left side'], ['top', 'Top'], ['bottom', 'Bottom']]}
          hint="Use the same side on both profiles so the points match." />
      )}
      {spec.fileError && <div className="status err" role="alert">{spec.fileError}</div>}
      {info && info.error && !spec.fileError && <div className="status err" role="alert">{info.error}</div>}
      {info && info.ok && <div className="status ok">{info.ok}</div>}
    </div>
  );
}
