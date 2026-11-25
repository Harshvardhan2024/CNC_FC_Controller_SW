import test from 'node:test';
import assert from 'node:assert/strict';
import { nacaFour, airfoilStations } from '../src/lib/airfoil.js';
import { buildPair, resolveSource } from '../src/lib/shapes.js';
import { generate, DEFAULT_SETTINGS, generateFeedCalibration } from '../src/lib/engine.js';
import { exportProjectJson, parseProjectJson } from '../src/lib/project.js';
import { MACHINE_PRESETS, applyPreset, exportMachineJson, parseMachineJson } from '../src/lib/presets.js';
import { calculateWire, suggestCuttingParams } from '../src/lib/wire.js';

test('End-to-end flow: Tapered wing with NACA 2412 root and 0012 tip generates valid 4-axis G-code', () => {
  // 1. Root shape: NACA 2412
  const rootSrc = resolveSource({ source: 'naca', naca: '2412' }).src;
  const rootTf = { size: 220, rotation: 2.0, ox: 0, oy: 0 };

  // 2. Tip shape: NACA 0012
  const tipSrc = resolveSource({ source: 'naca', naca: '0012' }).src;
  const tipTf = { size: 140, rotation: -1.0, ox: 50, oy: 15 };

  // 3. Build paired stations
  const pair = buildPair(rootSrc, rootTf, tipSrc, tipTf, 120);
  assert.equal(pair.R.length, pair.T.length);
  assert.ok(pair.R.length >= 120);

  // 4. Configure machine & cutting parameters
  const S = {
    ...DEFAULT_SETTINGS,
    towerDistance: 800,
    blockStart: 150,
    blockThickness: 500,
    cutSpeed: 220,
    kerf: 1.25,
    kerfMode: 'outside',
    leadIn: 10,
    duty: 45,
    pwmMax: 255,
  };

  // 5. Generate G-code
  const res = generate(S, pair.R, pair.T);
  assert.equal(res.errors.length, 0);
  assert.ok(res.gcode.includes('M106 P0 S115'), 'contains wire power PWM');
  assert.ok(res.gcode.includes('M107 P0'), 'contains wire off');
  assert.ok(res.stats.segments > 100, 'has over 100 cut segments');
  assert.ok(res.stats.timeMin > 0, 'has cut time estimate');
});

test('Project save and load round-trip preserves state across cutter sessions', () => {
  const projectData = {
    S: { ...DEFAULT_SETTINGS, cutSpeed: 195, kerf: 1.15, duty: 52 },
    root: { source: 'naca', naca: '4412', tf: { size: 250, rotation: 1.5, ox: 10, oy: 5 } },
    tip: { source: 'naca', naca: '0009', tf: { size: 130, rotation: -2.0, ox: 60, oy: 20 } },
    same: false,
  };

  const exported = exportProjectJson(projectData);
  assert.ok(exported.includes('"version": 1'));

  const parsed = parseProjectJson(exported);
  assert.equal(parsed.S.cutSpeed, 195);
  assert.equal(parsed.S.kerf, 1.15);
  assert.equal(parsed.S.duty, 52);
  assert.equal(parsed.root.naca, '4412');
  assert.equal(parsed.tip.naca, '0009');
  assert.equal(parsed.same, false);
});

test('Tool linking: Wire calculations feed directly into cutting suggestions', () => {
  // Wire generator calculation
  const wireResult = calculateWire({
    mat: 'nichrome',
    awg: 28,
    L: 600,
    Lt: 1000,
    F: 14.5,
    ks: 0.0116,
    V: 24,
    Tt: 250,
    foam: 'eps',
  });

  assert.ok(wireResult.I > 0);
  assert.ok(wireResult.duty > 0 && wireResult.duty <= 1.0);

  // Suggested cutting parameters
  const suggestion = suggestCuttingParams({
    targetTemp: 250,
    foam: 'eps',
    awg: 28,
  });

  assert.equal(typeof suggestion.cutSpeed, 'number');
  assert.equal(typeof suggestion.kerf, 'number');
  assert.ok(suggestion.cutSpeed >= 180 && suggestion.cutSpeed <= 260);
  assert.ok(suggestion.kerf >= 0.8 && suggestion.kerf <= 2.0);
});
