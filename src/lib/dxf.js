import { arcPoints, bulgeArc, joinPieces, dist, dedupe, signedArea, bbox } from './geometry.js';

export function evaluateNurbs(degree, knots, controlPoints, weights, samplesPerSpan = 12) {
  const p = Math.max(1, Math.min(degree || 3, 5));
  const n = controlPoints.length - 1;
  let U = knots && knots.length ? knots.slice() : [];
  const expectedKnotCount = n + p + 2; // standard open knot vector length for n+1 control points

  if (U.length < expectedKnotCount) {
    U = [];
    for (let i = 0; i <= p; i++) U.push(0);
    const spans = n - p + 1;
    for (let i = 1; i < spans; i++) U.push(i / spans);
    for (let i = 0; i <= p; i++) U.push(1);
  }

  const m = U.length - 1;
  const uMin = U[p];
  const uMax = U[m - p];
  if (uMax <= uMin) return controlPoints.map(([x, y]) => [x, y]);

  // Homogeneous coordinates Pw = [w*x, w*y, w]
  const Pw = controlPoints.map(([x, y], i) => {
    const w = weights && weights[i] !== undefined && weights[i] > 0 ? weights[i] : 1;
    return [x * w, y * w, w];
  });

  const pts = [];
  const totalSamples = Math.max(36, (n - p + 1) * samplesPerSpan);

  for (let s = 0; s <= totalSamples; s++) {
    const u = uMin + (uMax - uMin) * (s / totalSamples);

    let k = p;
    while (k < n && U[k + 1] <= u) k++;

    const d = [];
    for (let j = 0; j <= p; j++) {
      const idx = Math.min(n, Math.max(0, k - p + j));
      d.push([...Pw[idx]]);
    }

    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const knotIdx = k - p + j;
        const denom = U[knotIdx + p - r + 1] - U[knotIdx];
        const alpha = Math.abs(denom) > 1e-12 ? (u - U[knotIdx]) / denom : 0;
        d[j][0] = (1 - alpha) * d[j - 1][0] + alpha * d[j][0];
        d[j][1] = (1 - alpha) * d[j - 1][1] + alpha * d[j][1];
        d[j][2] = (1 - alpha) * d[j - 1][2] + alpha * d[j][2];
      }
    }

    const w = d[p][2] || 1;
    pts.push([d[p][0] / w, d[p][1] / w]);
  }

  return pts;
}

/* Minimal ASCII DXF reader: LINE, ARC, CIRCLE, ELLIPSE, LWPOLYLINE, POLYLINE/VERTEX (with bulges) and SPLINE (NURBS). */
export function parseDXF(text) {
  const raw = String(text).split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const code = parseInt(raw[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push([code, raw[i + 1].trim()]);
  }
  // entities section
  let start = -1, end = pairs.length;
  for (let i = 0; i < pairs.length - 1; i++) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION' && pairs[i + 1][0] === 2 && pairs[i + 1][1] === 'ENTITIES') start = i + 2;
    if (start >= 0 && i >= start && pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC') { end = i; break; }
  }
  if (start < 0) throw new Error('No ENTITIES section found. Is this an ASCII DXF file?');

  const ents = [];
  for (let i = start; i < end; i++) {
    if (pairs[i][0] === 0) ents.push({ type: pairs[i][1], d: [] });
    else if (ents.length) ents[ents.length - 1].d.push(pairs[i]);
  }

  const warnings = [];
  const loops = [];
  const pieces = [];
  const ignored = {};
  const num = (e, c, def = 0) => { const f = e.d.find((p) => p[0] === c); return f ? parseFloat(f[1]) : def; };
  const all = (e, c) => e.d.filter((p) => p[0] === c).map((p) => parseFloat(p[1]));

  const polyPts = (verts, closed) => {
    const out = [];
    const n = verts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const seg = bulgeArc([a.x, a.y], [b.x, b.y], a.b);
      for (let k = 0; k < seg.length - 1; k++) out.push(seg[k]);
    }
    if (!closed) out.push([verts[n - 1].x, verts[n - 1].y]);
    return out;
  };

  let poly = null;
  for (const e of ents) {
    switch (e.type) {
      case 'LINE':
        pieces.push([[num(e, 10), num(e, 20)], [num(e, 11), num(e, 21)]]);
        break;
      case 'LWPOLYLINE': {
        const verts = [];
        for (const [c, v] of e.d) {
          if (c === 10) verts.push({ x: parseFloat(v), y: 0, b: 0 });
          else if (c === 20 && verts.length) verts[verts.length - 1].y = parseFloat(v);
          else if (c === 42 && verts.length) verts[verts.length - 1].b = parseFloat(v);
        }
        if (verts.length < 2) break;
        const closed = (num(e, 70, 0) & 1) === 1;
        const pts = polyPts(verts, closed);
        if (closed) loops.push({ pts: dedupe(pts), closed: true }); else pieces.push(pts);
        break;
      }
      case 'POLYLINE':
        poly = { verts: [], closed: (num(e, 70, 0) & 1) === 1 };
        break;
      case 'VERTEX':
        if (poly) poly.verts.push({ x: num(e, 10), y: num(e, 20), b: num(e, 42, 0) });
        break;
      case 'SEQEND':
        if (poly && poly.verts.length > 1) {
          const pts = polyPts(poly.verts, poly.closed);
          if (poly.closed) loops.push({ pts: dedupe(pts), closed: true }); else pieces.push(pts);
        }
        poly = null;
        break;
      case 'ARC': {
        const cx = num(e, 10), cy = num(e, 20), r = num(e, 40);
        const a0 = num(e, 50) * Math.PI / 180;
        let a1 = num(e, 51) * Math.PI / 180;
        if (a1 <= a0) a1 += Math.PI * 2;
        pieces.push(arcPoints(cx, cy, r, a0, a1 - a0));
        break;
      }
      case 'CIRCLE': {
        const pts = arcPoints(num(e, 10), num(e, 20), num(e, 40), 0, Math.PI * 2);
        pts.pop();
        loops.push({ pts, closed: true });
        break;
      }
      case 'ELLIPSE': {
        const cx = num(e, 10), cy = num(e, 20), mx = num(e, 11), my = num(e, 21), ratio = num(e, 40, 1);
        const t0 = num(e, 41, 0), t1 = num(e, 42, Math.PI * 2);
        const a = Math.hypot(mx, my), rot = Math.atan2(my, mx), b = a * ratio;
        const full = Math.abs(t1 - t0 - Math.PI * 2) < 1e-6;
        const steps = Math.max(24, Math.ceil(Math.abs(t1 - t0) / (4 * Math.PI / 180)));
        const pts = [];
        for (let k = 0; k <= steps; k++) {
          const t = t0 + (t1 - t0) * k / steps;
          const x = a * Math.cos(t), y = b * Math.sin(t);
          pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
        }
        if (full) { pts.pop(); loops.push({ pts, closed: true }); } else pieces.push(pts);
        break;
      }
      case 'SPLINE': {
        const degree = num(e, 71, 3);
        const knots = all(e, 40);
        const cxs = all(e, 10), cys = all(e, 20);
        const weights = all(e, 41);
        const fx = all(e, 11), fy = all(e, 21);
        const closedFlag = (num(e, 70, 0) & 1) === 1;

        let pts;
        if (cxs.length >= degree + 1) {
          const ctrl = cxs.map((x, i) => [x, cys[i]]);
          pts = evaluateNurbs(degree, knots, ctrl, weights);
        } else if (fx.length >= 2) {
          pts = fx.map((x, i) => [x, fy[i]]);
        } else if (cxs.length >= 2) {
          pts = cxs.map((x, i) => [x, cys[i]]);
        }

        if (pts && pts.length >= 2) {
          if (closedFlag) {
            loops.push({ pts: dedupe(pts), closed: true });
          } else {
            pieces.push(pts);
          }
        }
        break;
      }
      default:
        ignored[e.type] = (ignored[e.type] || 0) + 1;
    }
  }
  const skipped = Object.keys(ignored).filter((k) => !['POINT'].includes(k));
  if (skipped.length) warnings.push('Ignored: ' + skipped.map((k) => k + ' x' + ignored[k]).join(', ') + '.');

  const allPts = loops.flatMap((l) => l.pts).concat(pieces.flat());
  if (!allPts.length) throw new Error('No usable line, arc, circle or polyline geometry found.');
  const b = bbox(allPts);
  const tol = Math.max(1e-3, Math.max(b.w, b.h) * 1e-5);
  const joined = joinPieces(pieces, tol);
  const open = joined.filter((l) => !l.closed);
  if (open.length) warnings.push(open.length + ' open path(s) were closed with a straight line.');
  const result = loops.concat(joined).filter((l) => l.pts.length >= 3);
  return { loops: result.map((l, i) => describe(l, i)), warnings };
}

function describe(l, i) {
  const b = bbox(l.pts);
  return { pts: l.pts, closed: l.closed, area: Math.abs(signedArea(l.pts)), w: b.w, h: b.h, name: 'Shape ' + (i + 1) };
}
