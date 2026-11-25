/* Wire physics engine: dynamic spring-wire series elasticity, thermal expansion,
   Churchill-Chu natural convection + radiation heat balance, and strength at temperature.
   Maintains all formulas from Section 3 without regressions. */

export const SIG = 5.670374419e-8; // Stefan-Boltzmann constant (W/(m^2*K^4))
export const TA = 25; // Ambient temperature in deg C

export const AWGS = [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
export const LENGTHS = [200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1500];

export const DEFAULT_MATERIALS = {
  nichrome: {
    name: 'Nichrome 80/20',
    rho: 1.08, E: 200, alpha: 14.0, Y: 400, U: 800, Tmax: 1200,
    beta: 6e-5, eps: 0.85, eder: 2.2e-4,
    curve: [[20, 1.0], [200, 0.92], [400, 0.82], [600, 0.65], [800, 0.30], [1000, 0.10]],
  },
  kanthal: {
    name: 'Kanthal A1',
    rho: 1.45, E: 220, alpha: 12.0, Y: 480, U: 700, Tmax: 1400,
    beta: 3e-5, eps: 0.70, eder: 2.5e-4,
    curve: [[20, 1.0], [200, 0.90], [400, 0.70], [600, 0.40], [800, 0.15], [1000, 0.05]],
  },
  ss304: {
    name: 'Stainless steel 304',
    rho: 0.72, E: 193, alpha: 17.5, Y: 300, U: 600, Tmax: 870,
    beta: 1.0e-3, eps: 0.60, eder: 3.0e-4,
    curve: [[20, 1.0], [200, 0.78], [400, 0.65], [600, 0.55], [800, 0.35], [1000, 0.15]],
  },
};

export const FOAMS = {
  eps: { name: 'EPS (Expanded Polystyrene)', lo: 200, t: 250, hi: 300, optTemp: 240, optSpeed: 220, kerfBase: 1.2 },
  xps: { name: 'XPS (Extruded Polystyrene)', lo: 200, t: 250, hi: 300, optTemp: 260, optSpeed: 180, kerfBase: 1.5 },
};

export function awgDiameterMm(n) {
  return 0.127 * Math.pow(92, (36 - n) / 39);
}

export function toSi(m) {
  return {
    rho: m.rho * 1e-6,
    E: m.E * 1e9,
    alpha: m.alpha * 1e-6,
    Y: m.Y * 1e6,
    U: m.U * 1e6,
    Tmax: m.Tmax,
    beta: m.beta,
    eps: m.eps,
    eder: m.eder,
    curve: m.curve,
  };
}

export function strengthFraction(M, T) {
  const c = M.curve;
  if (!c || !c.length) return 1.0;
  if (T <= c[0][0]) return c[0][1];
  for (let i = 0; i < c.length - 1; i++) {
    if (T <= c[i + 1][0]) {
      return c[i][1] + (c[i + 1][1] - c[i][1]) * (T - c[i][0]) / (c[i + 1][0] - c[i][0]);
    }
  }
  return c[c.length - 1][1];
}

export function hConv(T, d) {
  const Tw = T + 273.15, Ta = TA + 273.15, Tf = (Tw + Ta) / 2;
  const k = 0.0263 * Math.pow(Tf / 300, 0.85);
  const nu = 1.57e-5 * Math.pow(Tf / 300, 1.75);
  const Pr = 0.71, a = nu / Pr;
  const Ra = 9.81 * (1 / Tf) * (Tw - Ta) * Math.pow(d, 3) / (nu * a);
  const Nu = Math.pow(0.60 + 0.387 * Math.pow(Ra, 1 / 6) / Math.pow(1 + Math.pow(0.559 / Pr, 9 / 16), 8 / 27), 2);
  return Nu * k / d;
}

export function qLoss(M, T, d) {
  if (T <= TA) return 0;
  const Tw = T + 273.15, Ta = TA + 273.15;
  return hConv(T, d) * Math.PI * d * (T - TA) + M.eps * SIG * Math.PI * d * (Math.pow(Tw, 4) - Math.pow(Ta, 4));
}

export function rhoT(M, T) {
  return M.rho * (1 + M.beta * (T - 20));
}

export function currentAtTemp(M, T, d) {
  const A = Math.PI * d * d / 4;
  return Math.sqrt(qLoss(M, T, d) / (rhoT(M, T) / A));
}

export function tempAtVoltage(M, V, L, d) {
  const A = Math.PI * d * d / 4;
  const f = (T) => currentAtTemp(M, T, d) * rhoT(M, T) * L / A - V;
  let lo = TA, hi = 3000;
  if (f(hi) < 0) return Infinity;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export function materialStrength(M, T, basis = 'uts') {
  return (basis === 'yield' ? M.Y : M.U) * strengthFraction(M, T);
}

export function forceHot(M, A, Lt, Lh, F0, ks, T) {
  if (!(ks > 0) || T <= TA) return F0;
  const Eh = M.E * (1 - M.eder * (T - 20));
  const Cc = Lt / (A * M.E);
  const Ch = Lh / (A * Eh) + (Lt - Lh) / (A * M.E);
  const eth = M.alpha * Lh * (T - TA);
  const F = (F0 * (Cc + 1 / ks) - eth) / (Ch + 1 / ks);
  return Math.max(0, F);
}

export function tempAtFos(M, A, Lt, Lh, F0, ks, basis, fos, Tcap) {
  const ratio = (T) => {
    const F = forceHot(M, A, Lt, Lh, F0, ks, T);
    return F > 0 ? materialStrength(M, T, basis) / (F / A) : Infinity;
  };
  if (ratio(TA) < fos) return null;
  for (let T = TA + 2; T <= Tcap; T += 2) {
    if (ratio(T) < fos) return T - 2;
  }
  return Tcap;
}

export function calculateWire(params, mats = DEFAULT_MATERIALS) {
  const rawMat = mats[params.mat] || mats.nichrome || DEFAULT_MATERIALS.nichrome;
  const M = toSi(rawMat);

  const d = (Number(params.dia) > 0 ? Number(params.dia) : awgDiameterMm(params.awg)) / 1000; // m
  const L = Number(params.L) / 1000; // m
  const Lt = Number(params.Lt) / 1000; // m
  const F = Number(params.F); // N
  const ks = Number(params.ks) * 1000; // N/m
  const V = Number(params.V); // V
  const Tt = Number(params.Tt); // C
  const basis = params.basis === 'yield' ? 'yield' : 'uts';
  const fosmin = Number(params.fosmin) || 1.5;

  const A = Math.PI * d * d / 4;
  const sigma = F / A;
  const Rc = rhoT(M, 20) * L / A;
  const Rh = rhoT(M, Tt) * L / A;
  const Kw = A * M.E / Lt;
  const dc = F * Lt / (A * M.E);
  const Eh = M.E * (1 - M.eder * (Tt - 20));
  const Fh = forceHot(M, A, Lt, L, F, ks, Tt);
  const dhe = Fh * (L / Eh + (Lt - L) / M.E) / A;
  const dth = M.alpha * L * (Tt - TA);
  const Sc = materialStrength(M, 20, basis);
  const Sh = materialStrength(M, Tt, basis);

  const I = currentAtTemp(M, Tt, d);
  const P = I * I * Rh;
  const Vreq = I * Rh;
  const duty = Math.pow(Vreq / V, 2);
  const Tfull = tempAtVoltage(M, V, L, d);
  const Tfos = tempAtFos(M, A, Lt, L, F, ks, basis, fosmin, M.Tmax);
  const Tfail = tempAtFos(M, A, Lt, L, F, ks, basis, 1.0, M.Tmax);
  const overTemp = Tt > M.Tmax;

  const fosC = Sc / sigma;
  const fosH = Fh > 0 ? Sh / (Fh / A) : Infinity;

  let status = 'ok';
  if (overTemp) status = 'overtemp';
  else if (fosC < 1 || fosH < 1) status = 'fail';
  else if (Fh <= 0) status = 'slack';
  else if (Vreq > V) status = 'supply';
  else if (fosH < fosmin || fosC < fosmin) status = 'marginal';

  return {
    M,
    d,
    L,
    Lt,
    A,
    sigma: sigma / 1e6, // MPa
    Fh,
    sigmaH: Fh / A / 1e6, // MPa
    Rc,
    Rh,
    Kc: F / dc / 1e3, // N/mm
    Kh: A / (L / Eh + (Lt - L) / M.E) / 1e3, // N/mm
    Keff: Fh > 0 ? Fh / (dhe + dth) / 1e3 : 0,
    Ksys: ks > 0 ? ks * Kw / (ks + Kw) / 1e3 : null,
    dc: dc * 1e3, // mm
    dhe: dhe * 1e3, // mm
    dth: dth * 1e3, // mm
    Sc: Sc / 1e6,
    Sh: Sh / 1e6,
    fosC,
    fosH,
    I,
    P,
    Vreq,
    duty,
    Tfull,
    Tfos,
    Tfail,
    overTemp,
    status,
  };
}

/* Suggest cutting speed and kerf from wire generator results */
export function suggestCuttingParams({ targetTemp, foam, awg, wireDia }) {
  const d = wireDia || awgDiameterMm(awg || 24);
  const fType = (foam || 'eps').toLowerCase();
  const fMeta = FOAMS[fType] || FOAMS.eps;
  const T = targetTemp || 250;

  // Faster cut at higher temp, slower for denser foam (XPS)
  // Baseline: at 250 C, EPS is ~220 mm/min, XPS is ~180 mm/min
  const tempRatio = Math.max(0.6, Math.min(1.4, T / fMeta.optTemp));
  const cutSpeed = Math.round(fMeta.optSpeed * tempRatio / 5) * 5;

  // Kerf: wire diameter + thermal radiation melt zone
  // Higher temp increases melt radius slightly; speed decreases melt time
  const meltExpansion = (fType === 'xps' ? 0.7 : 0.5) * Math.pow(T / 250, 1.2);
  const kerf = Math.round((d + meltExpansion) * 20) / 20;

  return {
    cutSpeed,
    kerf,
    rationale: `Suggested for ${fMeta.name} at ${Math.round(T)} °C with AWG ${awg} (${d.toFixed(2)} mm wire).`,
  };
}

export function formatNum(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a >= 1000) return Math.round(x).toLocaleString('en-US');
  if (a >= 100) return x.toFixed(0);
  if (a >= 10) return x.toFixed(1).replace(/\.0$/, '');
  if (a === 0) return '0';
  if (a >= 1) return x.toFixed(2);
  return x.toFixed(3);
}
