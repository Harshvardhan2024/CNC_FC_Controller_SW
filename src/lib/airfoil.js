import { dist } from './geometry.js';

/* Parse an airfoil coordinate file (Selig or Lednicer .dat). Returns surfaces normalised to chord 1,
   both ordered from the leading edge to the trailing edge. */
export function parseDat(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length);
  if (!lines.length) throw new Error('The file is empty.');
  const numRe = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?[\s,;]+[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;
  let name = '';
  const rows = [];
  for (const l of lines) {
    if (numRe.test(l)) rows.push(l.split(/[\s,;]+/).map(Number));
    else if (!rows.length && !name) name = l;
  }
  if (rows.length < 10) throw new Error('Could not find enough coordinate rows (need at least 10).');

  let upper, lower;
  const first = rows[0];
  const lednicer = Number.isInteger(first[0]) || (first[0] > 2 && first[1] > 2 && Math.abs(first[0] - Math.round(first[0])) < 1e-9);
  if (lednicer && first[0] >= 3 && first[1] >= 3) {
    const nu = Math.round(first[0]), nl = Math.round(first[1]);
    const body = rows.slice(1);
    if (body.length < nu + nl) throw new Error('Lednicer header says ' + (nu + nl) + ' points but only ' + body.length + ' rows were found.');
    upper = body.slice(0, nu);
    lower = body.slice(nu, nu + nl);
  } else {
    let iLE = 0;
    for (let i = 1; i < rows.length; i++) if (rows[i][0] < rows[iLE][0]) iLE = i;
    upper = rows.slice(0, iLE + 1).reverse();
    lower = rows.slice(iLE);
  }
  const mean = (a) => a.reduce((s, r) => s + r[1], 0) / a.length;
  if (mean(upper) < mean(lower)) { const t = upper; upper = lower; lower = t; }

  const all = upper.concat(lower);
  const xmin = Math.min(...all.map((r) => r[0])), xmax = Math.max(...all.map((r) => r[0]));
  const c = xmax - xmin;
  if (!(c > 0)) throw new Error('The x range of the coordinates is zero.');
  const norm = (a) => a.map((r) => [(r[0] - xmin) / c, r[1] / c]);
  return { type: 'airfoil', name: name || 'Airfoil', upper: clean(norm(upper)), lower: clean(norm(lower)) };
}

/* sort by x, merge duplicate x values */
function clean(a) {
  const s = a.slice().sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const p of s) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-9) last[1] = (last[1] + p[1]) / 2;
    else out.push(p.slice());
  }
  return out;
}

function yAt(s, x) {
  if (x <= s[0][0]) return s[0][1];
  if (x >= s[s.length - 1][0]) return s[s.length - 1][1];
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m][0] <= x) lo = m; else hi = m; }
  const t = (x - s[lo][0]) / (s[hi][0] - s[lo][0]);
  return s[lo][1] + (s[hi][1] - s[lo][1]) * t;
}

/* Loop (trailing edge on the upper side -> leading edge -> trailing edge on the lower side, counter-clockwise)
   at cosine-spaced chord stations, in chord units. Not closed (first point is not repeated). */
export function airfoilStations(af, n) {
  const m = Math.max(8, Math.floor(n / 2));
  const xs = [];
  for (let k = 0; k <= m; k++) xs.push((1 - Math.cos(Math.PI * k / m)) / 2);
  const loop = [];
  for (let k = m; k >= 0; k--) loop.push([xs[k], yAt(af.upper, xs[k])]);
  for (let k = 1; k <= m; k++) loop.push([xs[k], yAt(af.lower, xs[k])]);
  // a closed trailing edge would repeat the first point at the end
  if (dist(loop[0], loop[loop.length - 1]) < 1e-9) loop.pop();
  return loop;
}

/* NACA 4-digit airfoil, e.g. "2412" */
export function nacaFour(code, pts = 120) {
  if (!/^\d{4}$/.test(code)) throw new Error('Enter four digits, for example 2412 or 0012.');
  const m = Number(code[0]) / 100, p = Number(code[1]) / 10, t = Number(code.slice(2)) / 100;
  if (t <= 0) throw new Error('The last two digits (thickness) must be above 00.');
  const upper = [], lower = [];
  for (let k = 0; k <= pts; k++) {
    const x = (1 - Math.cos(Math.PI * k / pts)) / 2;
    const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    let yc = 0, dyc = 0;
    if (m > 0 && p > 0) {
      if (x < p) { yc = m / (p * p) * (2 * p * x - x * x); dyc = 2 * m / (p * p) * (p - x); }
      else { yc = m / ((1 - p) ** 2) * ((1 - 2 * p) + 2 * p * x - x * x); dyc = 2 * m / ((1 - p) ** 2) * (p - x); }
    }
    const th = Math.atan(dyc);
    upper.push([x - yt * Math.sin(th), yc + yt * Math.cos(th)]);
    lower.push([x + yt * Math.sin(th), yc - yt * Math.cos(th)]);
  }
  return { type: 'airfoil', name: 'NACA ' + code, upper: clean(upper), lower: clean(lower) };
}
