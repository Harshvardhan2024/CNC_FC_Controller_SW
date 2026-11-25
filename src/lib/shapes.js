import { arcPoints, bbox, signedArea, rotateLoop, resampleByEdges, resampleArc, dist, close } from './geometry.js';
import { parseDat, nacaFour, airfoilStations } from './airfoil.js';
import { parseDXF } from './dxf.js';
import { parseSVG } from './svg.js';

/* ---------- drawn shapes ---------- */
export function drawnLoop(d) {
  const n = (v) => Number(v);
  if (d.type === 'rect') {
    const w = n(d.w), h = n(d.h), r = Math.min(n(d.r) || 0, w / 2 - 1e-6, h / 2 - 1e-6);
    if (!(w > 0 && h > 0)) throw new Error('Width and height must be above 0.');
    if (r > 0) {
      const pts = [];
      const corner = (cx, cy, a0) => pts.push(...arcPoints(cx, cy, r, a0, Math.PI / 2, 6));
      corner(w / 2 - r, h / 2 - r, 0);
      corner(-w / 2 + r, h / 2 - r, Math.PI / 2);
      corner(-w / 2 + r, -h / 2 + r, Math.PI);
      corner(w / 2 - r, -h / 2 + r, 1.5 * Math.PI);
      return pts;
    }
    return [[w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]];
  }
  if (d.type === 'circle') {
    const dia = n(d.d);
    if (!(dia > 0)) throw new Error('Diameter must be above 0.');
    const pts = arcPoints(0, 0, dia / 2, 0, Math.PI * 2, 3); pts.pop(); return pts;
  }
  if (d.type === 'ellipse') {
    const a = n(d.w), b = n(d.h);
    if (!(a > 0 && b > 0)) throw new Error('Both diameters must be above 0.');
    const pts = arcPoints(0, 0, 1, 0, Math.PI * 2, 3).map(([u, v]) => [u * a / 2, v * b / 2]); pts.pop(); return pts;
  }
  if (d.type === 'ngon') {
    const k = Math.round(n(d.n)), dia = n(d.d);
    if (!(k >= 3 && dia > 0)) throw new Error('Needs 3 or more sides and a diameter above 0.');
    const pts = [];
    for (let i = 0; i < k; i++) { const a = 2 * Math.PI * i / k; pts.push([dia / 2 * Math.cos(a), dia / 2 * Math.sin(a)]); }
    return pts;
  }
  if (d.type === 'canvas') {
    let pts = [];
    if (Array.isArray(d.pts) && d.pts.length >= 3) {
      pts = d.pts.map(([x, y]) => [Number(x), Number(y)]).filter((p) => !p.some(Number.isNaN));
    } else if (d.points) {
      pts = String(d.points || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        .map((l) => l.split(/[\s,;]+/).map(Number)).filter((a) => a.length >= 2 && !a.some(Number.isNaN)).map((a) => [a[0], a[1]]);
    }
    if (pts.length < 3) throw new Error('Draw at least 3 points on the canvas to form a closed shape.');
    return pts;
  }
  if (d.type === 'points') {
    const pts = String(d.points || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      .map((l) => l.split(/[\s,;]+/).map(Number)).filter((a) => a.length >= 2 && !a.some(Number.isNaN)).map((a) => [a[0], a[1]]);
    if (pts.length < 3) throw new Error('Enter at least 3 points, one "x, y" pair per line.');
    return pts;
  }
  throw new Error('Unknown shape type.');
}

export function sequenceLoops(loops) {
  if (!loops || loops.length <= 1) return loops || [];
  const sorted = loops.slice().sort((a, b) => (b.area || 0) - (a.area || 0));
  const outer = sorted[0];
  const cavities = sorted.slice(1);
  cavities.sort((a, b) => (a.area || 0) - (b.area || 0));
  return cavities.concat([outer]);
}

/* Turn a shape specification from the UI into a source: { type: 'airfoil', ... } or { type: 'loop', pts } */
export function resolveSource(spec) {
  try {
    if (spec.source === 'naca') return { src: nacaFour(String(spec.naca || '').trim()) };
    if (spec.source === 'dat') {
      if (!spec.datText) return { error: 'Load an airfoil .dat file or paste its coordinates.' };
      return { src: parseDat(spec.datText) };
    }
    if (spec.source === 'dxf' || spec.source === 'svg') {
      if (!spec.loops || !spec.loops.length) return { error: 'Load a ' + spec.source.toUpperCase() + ' file.' };
      if (spec.loopIndex === 'all' || spec.loopIndex === -1) {
        const seq = sequenceLoops(spec.loops);
        return { src: { type: 'multi-loop', name: 'All ' + seq.length + ' shapes sequenced', loops: seq } };
      }
      const l = spec.loops[Math.min(Number(spec.loopIndex) || 0, spec.loops.length - 1)];
      return { src: { type: 'loop', name: l.name, pts: l.pts } };
    }
    if (spec.source === 'drawn') return { src: { type: 'loop', name: 'Drawn ' + spec.drawn.type, pts: drawnLoop(spec.drawn) } };
  } catch (e) {
    return { error: e.message };
  }
  return { error: 'Choose a shape source.' };
}

export function loadShapeFile(kind, text) {
  return kind === 'dxf' ? parseDXF(text) : parseSVG(text);
}

/* ---------- building paired loops ---------- */
function pickStart(p, where) {
  const key = { right: (q) => q[0], left: (q) => -q[0], top: (q) => q[1], bottom: (q) => -q[1] }[where || 'right'];
  const b = bbox(p), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  let best = 0;
  for (let i = 1; i < p.length; i++) {
    const d = key(p[i]) - key(p[best]);
    const scale = Math.max(b.w, b.h) * 1e-6;
    if (d > scale) best = i;
    else if (Math.abs(d) <= scale) {
      const near = (q) => Math.abs((where === 'top' || where === 'bottom') ? q[0] - cx : q[1] - cy);
      if (near(p[i]) < near(p[best]) - scale) best = i;
    }
  }
  return p.slice(best).concat(p.slice(0, best));
}

function prep(src, tf, n) {
  const rot = Number(tf.rotation) || 0, ox = Number(tf.ox) || 0, oy = Number(tf.oy) || 0;
  if (src.type === 'airfoil') {
    const c = Number(tf.size);
    if (!(c > 0)) throw new Error('Chord must be above 0.');
    let p = airfoilStations(src, n).map(([x, y]) => [x * c, y * c]);
    p = rotateLoop(p, rot, 0.25 * c, 0);
    return p.map(([x, y]) => [x + ox, y + oy]);
  }
  let p = src.pts.map((q) => q.slice());
  if (signedArea(p) < 0) p.reverse();
  p = pickStart(p, tf.startAt);
  const b = bbox(p);
  const w = Number(tf.size) > 0 ? Number(tf.size) : b.w;
  const s = w / b.w;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  p = p.map(([x, y]) => [(x - cx) * s, (y - cy) * s]);
  p = rotateLoop(p, rot, 0, 0);
  return p.map(([x, y]) => [x + ox, y + oy]);
}

/* Build the root and tip loops with point-for-point correspondence. Returns closed arrays (first point repeated). */
export function buildPair(rs, rtf, ts, ttf, n) {
  if (rs.type === 'multi-loop' && ts.type === 'multi-loop') {
    const pairs = [];
    const count = Math.min(rs.loops.length, ts.loops.length);
    for (let i = 0; i < count; i++) {
      const isCavity = i < count - 1;
      const subR = { type: 'loop', name: rs.loops[i].name, pts: rs.loops[i].pts };
      const subT = { type: 'loop', name: ts.loops[i].name, pts: ts.loops[i].pts };
      const subPair = buildPair(subR, rtf, subT, ttf, n);
      pairs.push({ R: subPair.R, T: subPair.T, isCavity, name: rs.loops[i].name });
    }
    const last = pairs[pairs.length - 1];
    return { multi: true, pairs, R: last.R, T: last.T, mode: 'sequenced ' + count + ' loops (cavities first)' };
  }

  const A = prep(rs, rtf, n), B = prep(ts, ttf, n);
  if (rs.type === 'airfoil' && ts.type === 'airfoil') return { R: close(A), T: close(B), mode: 'chord stations' };
  const edge = (p) => { const l = p.map((q, i) => dist(q, p[(i + 1) % p.length])); const t = l.reduce((s, v) => s + v, 0); return l.map((v) => v / t); };
  if (A.length === B.length && A.length <= n * 1.5 && rs.type === 'loop' && ts.type === 'loop') {
    const ea = edge(A), eb = edge(B);
    const counts = ea.map((v, i) => Math.max(1, Math.round((v + eb[i]) / 2 * n)));
    return { R: close(resampleByEdges(A, counts)), T: close(resampleByEdges(B, counts)), mode: 'matching corners' };
  }
  return { R: close(resampleArc(A, n)), T: close(resampleArc(B, n)), mode: 'arc length' };
}
