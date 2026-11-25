/* Basic 2D geometry helpers. A "loop" is an array of [x, y] points that is implicitly closed
   (the last point is NOT repeated) unless a function says otherwise. */

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function signedArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function bbox(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function loopLength(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += dist(p[i], p[(i + 1) % p.length]);
  return s;
}

export function close(p) { return p.concat([p[0].slice()]); }

/* remove consecutive duplicate points, and a repeated last point */
export function dedupe(p, tol = 1e-9) {
  const out = [];
  for (const q of p) if (!out.length || dist(out[out.length - 1], q) > tol) out.push(q);
  while (out.length > 1 && dist(out[0], out[out.length - 1]) <= tol) out.pop();
  return out;
}

export function arcPoints(cx, cy, r, a0, sweep, stepDeg = 4) {
  const steps = Math.max(2, Math.ceil(Math.abs(sweep) / (stepDeg * Math.PI / 180)));
  const out = [];
  for (let k = 0; k <= steps; k++) {
    const a = a0 + sweep * k / steps;
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

/* DXF-style bulge arc between p1 and p2 (bulge > 0 is counter-clockwise). Returns points including both ends. */
export function bulgeArc(p1, p2, b, stepDeg = 4) {
  if (!b || Math.abs(b) < 1e-12) return [p1, p2];
  const c = dist(p1, p2);
  if (c < 1e-12) return [p1];
  const theta = 4 * Math.atan(b);
  const h = (c / 2) / Math.tan(theta / 2);
  const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
  const nx = -(p2[1] - p1[1]) / c, ny = (p2[0] - p1[0]) / c;
  const cx = mx + nx * h, cy = my + ny * h;
  const r = Math.hypot(p1[0] - cx, p1[1] - cy);
  const a0 = Math.atan2(p1[1] - cy, p1[0] - cx);
  const pts = arcPoints(cx, cy, r, a0, theta, stepDeg);
  pts[0] = p1; pts[pts.length - 1] = p2;
  return pts;
}

export function rotateLoop(p, deg, cx = 0, cy = 0) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return p.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

/* Offset a counter-clockwise loop by d (positive = outward). Mitre joins, limited. */
/* Segment-segment intersection between p1-p2 and p3-p4. Returns [x, y] or null. */
export function lineSegmentIntersection(p1, p2, p3, p4) {
  const d1x = p2[0] - p1[0], d1y = p2[1] - p1[1];
  const d2x = p4[0] - p3[0], d2y = p4[1] - p3[1];
  const det = d1x * d2y - d1y * d2x;
  if (Math.abs(det) < 1e-11) return null;
  const dx = p3[0] - p1[0], dy = p3[1] - p1[1];
  const t = (dx * d2y - dy * d2x) / det;
  const u = (dx * d1y - dy * d1x) / det;
  if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) {
    return [p1[0] + t * d1x, p1[1] + t * d1y];
  }
  return null;
}

/* Detects and trims self-intersecting loops on offset polygons */
export function removeSelfIntersections(pts) {
  let poly = pts.slice();
  let changed = true;
  let iterations = 0;
  while (changed && iterations < 30) {
    changed = false;
    iterations++;
    const n = poly.length;
    if (n < 4) break;
    outer: for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = poly[j], d = poly[(j + 1) % n];
        const inter = lineSegmentIntersection(a, b, c, d);
        if (inter) {
          poly = poly.slice(0, i + 1).concat([inter], poly.slice(j + 1));
          changed = true;
          break outer;
        }
      }
    }
  }
  return poly;
}

export function offsetLoop(p, d) {
  const n = p.length;
  const normals = [];
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n];
    const len = dist(a, b) || 1;
    normals.push([(b[1] - a[1]) / len, -(b[0] - a[0]) / len]);
  }
  let clamped = 0;
  const out = p.map((q, i) => {
    const n1 = normals[(i - 1 + n) % n], n2 = normals[i];
    let bx = n1[0] + n2[0], by = n1[1] + n2[1];
    const bl = Math.hypot(bx, by);
    if (bl < 1e-9) return [q[0] + n1[0] * d, q[1] + n1[1] * d];
    bx /= bl; by /= bl;
    const cosHalf = bx * n1[0] + by * n1[1];
    let f = 1 / Math.max(cosHalf, 0.5);
    if (cosHalf < 0.5) clamped++;
    return [q[0] + bx * d * f, q[1] + by * d * f];
  });
  const cleaned = removeSelfIntersections(out);
  return { pts: cleaned, clamped };
}

/* outward unit normal at the first vertex of a counter-clockwise loop */
export function startNormal(p) {
  const n = p.length;
  const a = p[(n - 1) % n], b = p[0], c = p[1 % n];
  const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
  const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
  let nx = e1[1] / l1 + e2[1] / l2, ny = -(e1[0] / l1 + e2[0] / l2);
  const l = Math.hypot(nx, ny);
  if (l < 1e-9) return [e2[1] / l2, -e2[0] / l2];
  return [nx / l, ny / l];
}

/* resample a loop so that edge i receives counts[i] points (starting at its first vertex) */
export function resampleByEdges(p, counts) {
  const out = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], k = counts[i];
    for (let j = 0; j < k; j++) {
      const t = j / k;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/* resample by uniform arc length; returns m points (loop, not repeated) */
export function resampleArc(p, m) {
  const n = p.length;
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + dist(p[i], p[(i + 1) % n]));
  const total = cum[n];
  const out = [];
  let e = 0;
  for (let k = 0; k < m; k++) {
    const s = total * k / m;
    while (e < n - 1 && cum[e + 1] < s) e++;
    const seg = cum[e + 1] - cum[e] || 1;
    const t = (s - cum[e]) / seg;
    const a = p[e], b = p[(e + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/* Intersection distance of a ray from (cx, cy) at angle theta with a closed polygon.
   Returns the outermost positive distance (radius), or null if no intersection is found. */
export function rayPolygonIntersection(cx, cy, theta, loop) {
  const dx = Math.cos(theta), dy = Math.sin(theta);
  let maxR = 0;
  let found = false;
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const p1 = loop[i];
    const p2 = loop[(i + 1) % n];
    const x1 = p1[0] - cx, y1 = p1[1] - cy;
    const x2 = p2[0] - cx, y2 = p2[1] - cy;
    const ex = x2 - x1, ey = y2 - y1;
    const det = -dx * ey + ex * dy;
    if (Math.abs(det) < 1e-11) continue;
    const t = (-x1 * ey + y1 * ex) / det;
    const u = (dx * y1 - dy * x1) / det;
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
      if (t > maxR) {
        maxR = t;
        found = true;
      }
    }
  }
  return found ? maxR : null;
}

/* chain loose line pieces (arrays of points) into loops */
export function joinPieces(pieces, tol) {
  const used = new Array(pieces.length).fill(false);
  const loops = [];
  const near = (a, b) => dist(a, b) <= tol;
  for (let i = 0; i < pieces.length; i++) {
    if (used[i] || pieces[i].length < 2) continue;
    used[i] = true;
    let chain = pieces[i].slice();
    let grown = true;
    while (grown && !near(chain[0], chain[chain.length - 1])) {
      grown = false;
      for (let j = 0; j < pieces.length; j++) {
        if (used[j] || pieces[j].length < 2) continue;
        const pj = pieces[j], end = chain[chain.length - 1];
        if (near(pj[0], end)) { chain = chain.concat(pj.slice(1)); used[j] = true; grown = true; break; }
        if (near(pj[pj.length - 1], end)) { chain = chain.concat(pj.slice().reverse().slice(1)); used[j] = true; grown = true; break; }
      }
    }
    const closed = near(chain[0], chain[chain.length - 1]);
    loops.push({ pts: dedupe(chain, tol / 10), closed });
  }
  return loops;
}
