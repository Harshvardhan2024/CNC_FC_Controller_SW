import test from 'node:test';
import assert from 'node:assert/strict';
import {
  awgDiameterMm,
  toSi,
  strengthFraction,
  hConv,
  qLoss,
  rhoT,
  currentAtTemp,
  tempAtVoltage,
  materialStrength,
  forceHot,
  tempAtFos,
  calculateWire,
  suggestCuttingParams,
  DEFAULT_MATERIALS,
  FOAMS,
} from '../src/lib/wire.js';

const close = (a, b, tol, msg) =>
  assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' got ' + a);

test('AWG diameter follows standard formula', () => {
  // AWG 20 is ~0.812 mm, AWG 24 is ~0.511 mm, AWG 28 is ~0.321 mm, AWG 30 is ~0.255 mm
  close(awgDiameterMm(20), 0.812, 0.005, 'AWG 20');
  close(awgDiameterMm(24), 0.511, 0.005, 'AWG 24');
  close(awgDiameterMm(28), 0.321, 0.005, 'AWG 28');
  close(awgDiameterMm(30), 0.255, 0.005, 'AWG 30');
});

test('Wire electrical resistance and temp coefficient rhoT', () => {
  const M = toSi(DEFAULT_MATERIALS.nichrome);
  // at 20 C, rhoT == M.rho
  close(rhoT(M, 20), M.rho, 1e-12, 'rho at 20C');
  // at 220 C (delta 200), rho increases by beta * 200
  close(rhoT(M, 220), M.rho * (1 + 6e-5 * 200), 1e-12, 'rho at 220C');
});

test('Churchill-Chu convection and radiation heat loss qLoss', () => {
  const M = toSi(DEFAULT_MATERIALS.nichrome);
  const d = 0.5e-3; // 0.5 mm
  // At ambient temp (25 C), heat loss must be 0
  assert.equal(qLoss(M, 25, d), 0);
  // At 250 C, heat loss is positive and realistic (~30 - 70 W/m for 0.5mm wire)
  const q250 = qLoss(M, 250, d);
  assert.ok(q250 > 20 && q250 < 100, 'qLoss at 250C is ' + q250);
});

test('Spring-wire series elasticity and forceHot', () => {
  const M = toSi(DEFAULT_MATERIALS.nichrome);
  const d = 0.5e-3;
  const A = Math.PI * d * d / 4;
  const Lt = 1.0; // 1000 mm
  const Lh = 0.7; // 700 mm
  const F0 = 15.0; // 15 N
  const ks = 11.6; // 0.0116 N/mm = 11.6 N/m (as specified in handoff)

  // Cold temperature (25 C): forceHot should return F0
  close(forceHot(M, A, Lt, Lh, F0, ks, 25), 15.0, 1e-6, 'cold force');

  // With a very soft spring (ks = 0.001 N/m), wire expands under heat and tension drops significantly
  const Fsoft = forceHot(M, A, Lt, Lh, F0, 1e-3, 300);
  assert.ok(Fsoft < F0, 'tension drops with soft spring');

  // With zero spring rate (ks = 0), forceHot preserves constant tension F0
  close(forceHot(M, A, Lt, Lh, F0, 0, 300), F0, 1e-6, 'constant force when ks=0');
});

test('Stiffness formulas: Kc = AE/Lt and Kh = A / (Lh/Eh + (Lt - Lh)/E)', () => {
  const params = {
    mat: 'nichrome',
    awg: 28,
    L: 600,   // heated
    Lt: 1000, // overall
    F: 15,
    ks: 0.0116,
    V: 24,
    Tt: 250,
    basis: 'uts',
    fosmin: 1.5,
  };
  const res = calculateWire(params);
  // Check that Kc equals A * E / Lt in N/mm
  const d = awgDiameterMm(28) / 1000;
  const A = Math.PI * d * d / 4;
  const E = 200e9;
  const expectedKc = (A * E / 1.0) / 1e3;
  close(res.Kc, expectedKc, 0.05, 'cold stiffness Kc');
  assert.ok(res.Kh > 0, 'hot stiffness Kh is positive');
  assert.ok(res.Kh < res.Kc, 'hot stiffness Kh is slightly lower than Kc due to thermal softening of heated segment');
});

test('calculateWire produces valid electrical and safety results', () => {
  const params = {
    mat: 'nichrome',
    awg: 26,
    L: 600,
    Lt: 900,
    F: 14,
    ks: 0.0116,
    V: 24,
    Tt: 250,
    basis: 'uts',
    fosmin: 1.5,
  };
  const res = calculateWire(params);

  assert.ok(res.I > 1.0 && res.I < 5.0, 'current between 1 and 5 A: ' + res.I);
  assert.ok(res.P > 10 && res.P < 150, 'power is sensible: ' + res.P);
  assert.ok(res.Vreq > 0, 'voltage required is positive');
  assert.ok(res.fosC > 1.0, 'cold FOS is safe');
  assert.ok(res.fosH > 1.0, 'hot FOS is safe');
  assert.ok(['ok', 'marginal', 'supply'].includes(res.status), 'valid status: ' + res.status);
});

test('suggestCuttingParams generates recommendations for EPS and XPS', () => {
  const eps = suggestCuttingParams({ targetTemp: 240, foam: 'eps', awg: 26 });
  assert.ok(eps.cutSpeed >= 180 && eps.cutSpeed <= 260, 'EPS cut speed around 220: ' + eps.cutSpeed);
  assert.ok(eps.kerf >= 0.8 && eps.kerf <= 2.0, 'EPS kerf realistic: ' + eps.kerf);

  const xps = suggestCuttingParams({ targetTemp: 260, foam: 'xps', awg: 26 });
  // XPS is denser, recommended cut speed should be lower or kerf larger
  assert.ok(xps.cutSpeed <= eps.cutSpeed, 'XPS cuts slower than EPS');
  assert.ok(xps.kerf >= eps.kerf, 'XPS kerf is typically wider');
});
