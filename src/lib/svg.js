import { bbox, dedupe, signedArea, arcPoints } from './geometry.js';

/* Small SVG reader for path, rect, circle, ellipse, polygon, polyline and line elements.
   Curves are sampled into short segments. The y axis is flipped (SVG points down). Transforms are ignored. */

function attrs(s) {
  const out = {};
  const re = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) out[m[1]] = m[3] !== undefined ? m[3] : m[4];
  return out;
}

function arcToPoints(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2) {
  if (rx === 0 || ry === 0) return [[x2, y2]];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = phiDeg * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = c * dx + s * dy, y1p = -s * dx + c * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let coef = Math.sqrt(Math.max(0, num / den));
  if (fa === fs) coef = -coef;
  const cxp = coef * rx * y1p / ry, cyp = -coef * ry * x1p / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const th1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dth = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dth > 0) dth -= Math.PI * 2;
  if (fs && dth < 0) dth += Math.PI * 2;
  const steps = Math.max(4, Math.ceil(Math.abs(dth) / (4 * Math.PI / 180)));
  const out = [];
  for (let k = 1; k <= steps; k++) {
    const t = th1 + dth * k / steps;
    const x = rx * Math.cos(t), y = ry * Math.sin(t);
    out.push([c * x - s * y + cx, s * x + c * y + cy]);
  }
  out[out.length - 1] = [x2, y2];
  return out;
}

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

export function pathToSubpaths(d) {
  const tokens = [];
  const re = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let m;
  while ((m = re.exec(d))) tokens.push(m[1] ? m[1] : parseFloat(m[2]));
  const subs = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0, lastC = null, lastQ = null, cmd = null;
  let i = 0;
  const startSub = () => { cur = { pts: [[x, y]], closed: false }; subs.push(cur); sx = x; sy = y; };
  const bez = (p0, p1, p2, p3) => {
    const out = [];
    for (let k = 1; k <= 16; k++) {
      const t = k / 16, u = 1 - t;
      out.push([u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
        u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]]);
    }
    return out;
  };
  while (i < tokens.length) {
    if (typeof tokens[i] === 'string') { cmd = tokens[i]; i++; if (cmd === 'Z' || cmd === 'z') { if (cur) { cur.closed = true; x = sx; y = sy; } lastC = lastQ = null; continue; } }
    else if (cmd === null) { i++; continue; }
    const up = cmd.toUpperCase(), rel = cmd !== up;
    const n = ARGS[up];
    if (i + n > tokens.length) break;
    const a = tokens.slice(i, i + n);
    if (a.some((v) => typeof v !== 'number')) { i++; continue; }
    i += n;
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (up === 'M') {
      x = a[0] + ox; y = a[1] + oy; startSub();
      cmd = rel ? 'l' : 'L';
      lastC = lastQ = null;
      continue;
    }
    if (!cur) startSub();
    if (up === 'L') { x = a[0] + ox; y = a[1] + oy; cur.pts.push([x, y]); lastC = lastQ = null; }
    else if (up === 'H') { x = a[0] + ox; cur.pts.push([x, y]); lastC = lastQ = null; }
    else if (up === 'V') { y = a[0] + oy; cur.pts.push([x, y]); lastC = lastQ = null; }
    else if (up === 'C') {
      const p1 = [a[0] + ox, a[1] + oy], p2 = [a[2] + ox, a[3] + oy], p3 = [a[4] + ox, a[5] + oy];
      cur.pts.push(...bez([x, y], p1, p2, p3)); lastC = p2; lastQ = null; x = p3[0]; y = p3[1];
    } else if (up === 'S') {
      const p1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
      const p2 = [a[0] + ox, a[1] + oy], p3 = [a[2] + ox, a[3] + oy];
      cur.pts.push(...bez([x, y], p1, p2, p3)); lastC = p2; lastQ = null; x = p3[0]; y = p3[1];
    } else if (up === 'Q' || up === 'T') {
      let q1, p3;
      if (up === 'Q') { q1 = [a[0] + ox, a[1] + oy]; p3 = [a[2] + ox, a[3] + oy]; }
      else { q1 = lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y]; p3 = [a[0] + ox, a[1] + oy]; }
      const p0 = [x, y];
      const c1 = [p0[0] + 2 / 3 * (q1[0] - p0[0]), p0[1] + 2 / 3 * (q1[1] - p0[1])];
      const c2 = [p3[0] + 2 / 3 * (q1[0] - p3[0]), p3[1] + 2 / 3 * (q1[1] - p3[1])];
      cur.pts.push(...bez(p0, c1, c2, p3)); lastQ = q1; lastC = null; x = p3[0]; y = p3[1];
    } else if (up === 'A') {
      const ex = a[5] + ox, ey = a[6] + oy;
      cur.pts.push(...arcToPoints(x, y, a[0], a[1], a[2], a[3] ? 1 : 0, a[4] ? 1 : 0, ex, ey));
      x = ex; y = ey; lastC = lastQ = null;
    }
  }
  return subs;
}

export function identityMatrix() {
  return [1, 0, 0, 1, 0, 0];
}

export function multiplyMatrix(m1, m2) {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export function parseSvgTransform(str) {
  if (!str || typeof str !== 'string') return identityMatrix();
  let matrix = identityMatrix();
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let m;
  while ((m = re.exec(str))) {
    const fn = m[1].toLowerCase();
    const args = m[2].trim().split(/[\s,]+/).map(parseFloat).filter((v) => !Number.isNaN(v));
    let t = identityMatrix();
    if (fn === 'matrix' && args.length >= 6) {
      t = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (fn === 'translate') {
      const tx = args[0] || 0, ty = args[1] || 0;
      t = [1, 0, 0, 1, tx, ty];
    } else if (fn === 'scale') {
      const sx = args[0] !== undefined ? args[0] : 1;
      const sy = args[1] !== undefined ? args[1] : sx;
      t = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate') {
      const a = (args[0] || 0) * Math.PI / 180;
      const cos = Math.cos(a), sin = Math.sin(a);
      if (args.length >= 3) {
        const cx = args[1], cy = args[2];
        const t1 = [1, 0, 0, 1, cx, cy];
        const rot = [cos, sin, -sin, cos, 0, 0];
        const t2 = [1, 0, 0, 1, -cx, -cy];
        t = multiplyMatrix(multiplyMatrix(t1, rot), t2);
      } else {
        t = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx') {
      const a = (args[0] || 0) * Math.PI / 180;
      t = [1, 0, Math.tan(a), 1, 0, 0];
    } else if (fn === 'skewy') {
      const a = (args[0] || 0) * Math.PI / 180;
      t = [1, Math.tan(a), 0, 1, 0, 0];
    }
    matrix = multiplyMatrix(matrix, t);
  }
  return matrix;
}

export function applyMatrix(pt, matrix) {
  const [a, b, c, d, e, f] = matrix;
  return [a * pt[0] + c * pt[1] + e, b * pt[0] + d * pt[1] + f];
}

export function parseSVG(text) {
  const src = String(text);
  if (!/<svg[\s>]/i.test(src)) throw new Error('This does not look like an SVG file.');
  const warnings = [];
  const subs = [];
  const tagRe = /<(\/?)(g|path|rect|circle|ellipse|polygon|polyline|line)\b([^>]*?)(\/?)>/gi;
  let m;
  const f = (v, d = 0) => (v === undefined ? d : parseFloat(v));
  const stack = [identityMatrix()];

  while ((m = tagRe.exec(src))) {
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrStr = m[3];
    const isSelfClose = m[4] === '/';

    if (tag === 'g') {
      if (isClose) {
        if (stack.length > 1) stack.pop();
      } else {
        const a = attrs(attrStr);
        const parentM = stack[stack.length - 1];
        const gMatrix = a.transform ? multiplyMatrix(parentM, parseSvgTransform(a.transform)) : parentM;
        if (!isSelfClose) stack.push(gMatrix);
      }
      continue;
    }

    if (isClose) continue;

    const a = attrs(attrStr);
    const parentM = stack[stack.length - 1];
    const elemMatrix = a.transform ? multiplyMatrix(parentM, parseSvgTransform(a.transform)) : parentM;

    let elemSubs = [];
    if (tag === 'path' && a.d) {
      elemSubs = pathToSubpaths(a.d);
    } else if (tag === 'rect') {
      const x = f(a.x), y = f(a.y), w = f(a.width), h = f(a.height);
      if (w > 0 && h > 0) elemSubs.push({ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true });
    } else if (tag === 'circle' || tag === 'ellipse') {
      const rx = tag === 'circle' ? f(a.r) : f(a.rx), ry = tag === 'circle' ? f(a.r) : f(a.ry);
      if (rx > 0 && ry > 0) {
        const pts = arcPoints(0, 0, 1, 0, Math.PI * 2).map(([u, v]) => [f(a.cx) + u * rx, f(a.cy) + v * ry]);
        pts.pop();
        elemSubs.push({ pts, closed: true });
      }
    } else if (tag === 'polygon' || tag === 'polyline') {
      const nums = (a.points || '').trim().split(/[\s,]+/).map(Number).filter((v) => !Number.isNaN(v));
      const pts = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
      if (pts.length >= 2) elemSubs.push({ pts, closed: tag === 'polygon' });
    } else if (tag === 'line') {
      elemSubs.push({ pts: [[f(a.x1), f(a.y1)], [f(a.x2), f(a.y2)]], closed: false });
    }

    // Apply accumulated transformation matrix to all extracted points
    for (const sub of elemSubs) {
      sub.pts = sub.pts.map((p) => applyMatrix(p, elemMatrix));
      subs.push(sub);
    }
  }

  let openCount = 0;
  const loops = [];
  for (const s of subs) {
    const pts = dedupe(s.pts.map(([x, y]) => [x, -y]), 1e-9);
    if (pts.length < 3) continue;
    if (!s.closed) {
      const d = Math.hypot(s.pts[0][0] - s.pts[s.pts.length - 1][0], s.pts[0][1] - s.pts[s.pts.length - 1][1]);
      if (d > 1e-6) openCount++;
    }
    const b = bbox(pts);
    loops.push({ pts, closed: true, area: Math.abs(signedArea(pts)), w: b.w, h: b.h, name: 'Shape ' + (loops.length + 1) });
  }
  if (openCount) warnings.push(openCount + ' open path(s) were closed with a straight line.');
  if (!loops.length) throw new Error('No usable shapes found in this SVG.');
  return { loops, warnings };
}
