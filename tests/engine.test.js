import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDat, nacaFour, airfoilStations } from '../src/lib/airfoil.js';
import { parseDXF, evaluateNurbs } from '../src/lib/dxf.js';
import { parseSVG, parseSvgTransform, multiplyMatrix, applyMatrix } from '../src/lib/svg.js';
import { buildPair, drawnLoop, resolveSource, sequenceLoops } from '../src/lib/shapes.js';
import { generate, towerPoints, generateFeedCalibration, DEFAULT_SETTINGS } from '../src/lib/engine.js';
import { MACHINE_PRESETS, applyPreset, exportMachineJson, parseMachineJson } from '../src/lib/presets.js';
import { exportProjectJson, parseProjectJson, DEFAULT_ROOT, DEFAULT_TIP } from '../src/lib/project.js';
import { signedArea, offsetLoop, bbox, dist, rayPolygonIntersection, lineSegmentIntersection, removeSelfIntersections } from '../src/lib/geometry.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' got ' + a);

test('NACA 0012 area is about 0.0822 c^2 and thickness 12 %', () => {
  const af = nacaFour('0012');
  const loop = airfoilStations(af, 400);
  close(Math.abs(signedArea(loop)), 0.0822, 0.0008, 'area');
  const b = bbox(loop);
  close(b.h, 0.12, 0.002, 'thickness');
  assert.ok(signedArea(loop) > 0, 'counter-clockwise');
  close(loop[0][0], 1, 1e-9, 'starts at trailing edge');
});

test('Selig and Lednicer files give the same airfoil', () => {
  const af = nacaFour('2412', 30);
  const up = af.upper, lo = af.lower;
  const selig = 'NACA 2412\n' + up.slice().reverse().concat(lo.slice(1)).map((p) => p[0].toFixed(6) + ' ' + p[1].toFixed(6)).join('\n');
  const led = 'NACA 2412\n ' + up.length + '. ' + lo.length + '.\n\n' + up.map((p) => p[0].toFixed(6) + ' ' + p[1].toFixed(6)).join('\n') + '\n\n' + lo.map((p) => p[0].toFixed(6) + ' ' + p[1].toFixed(6)).join('\n');
  const a = airfoilStations(parseDat(selig), 100), b = airfoilStations(parseDat(led), 100);
  assert.equal(a.length, b.length);
  a.forEach((p, i) => { close(p[0], b[i][0], 1e-5); close(p[1], b[i][1], 1e-5); });
  const ref = airfoilStations(af, 100);
  a.forEach((p, i) => close(p[1], ref[i][1], 2e-3));
});

test('DXF: lines + bulge polyline circle', () => {
  const dxf = ['0', 'SECTION', '2', 'ENTITIES',
    '0', 'LINE', '10', '0', '20', '0', '11', '100', '21', '0',
    '0', 'LINE', '10', '100', '20', '0', '11', '100', '21', '50',
    '0', 'LINE', '10', '100', '20', '50', '11', '0', '21', '50',
    '0', 'LINE', '10', '0', '20', '50', '11', '0', '21', '0',
    '0', 'LWPOLYLINE', '90', '2', '70', '1', '10', '200', '20', '0', '42', '1', '10', '220', '20', '0', '42', '1',
    '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const r = parseDXF(dxf);
  assert.equal(r.loops.length, 2);
  const rect = r.loops.find((l) => Math.abs(l.area - 5000) < 1);
  assert.ok(rect, 'rectangle area 5000');
  const circ = r.loops.find((l) => Math.abs(l.area - Math.PI * 100) < 2);
  assert.ok(circ, 'circle radius 10 from two bulge arcs, area ' + r.loops.map((l) => l.area));
});

test('SVG: rect, circle and arc path', () => {
  const svg = '<svg><rect x="0" y="0" width="40" height="20"/><circle cx="100" cy="100" r="10"/>' +
    '<path d="M 200 100 A 10 10 0 1 1 220 100 A 10 10 0 1 1 200 100 Z"/></svg>';
  const r = parseSVG(svg);
  assert.equal(r.loops.length, 3);
  close(r.loops[0].area, 800, 1e-6);
  close(r.loops[1].area, Math.PI * 100, 2);
  close(r.loops[2].area, Math.PI * 100, 2);
});

test('kerf offset grows a circle by the offset', () => {
  const c = drawnLoop({ type: 'circle', d: 100 });
  const o = offsetLoop(c, 0.75).pts;
  const b = bbox(o);
  close(b.w, 101.5, 0.01);
});

test('tower projection puts wire through both foam faces', () => {
  const S = { ...DEFAULT_SETTINGS, towerDistance: 600, blockStart: 200, blockThickness: 100 };
  const r = [10, 20], t = [40, 5];
  const { left, right } = towerPoints(r, t, S);
  // the line from left (z=0) to right (z=600) must pass through r at z=200 and t at z=300
  const at = (z) => [left[0] + (right[0] - left[0]) * z / 600, left[1] + (right[1] - left[1]) * z / 600];
  close(at(200)[0], r[0], 1e-9); close(at(200)[1], r[1], 1e-9);
  close(at(300)[0], t[0], 1e-9); close(at(300)[1], t[1], 1e-9);
});

function pair(S0) {
  const spec = { source: 'drawn', drawn: { type: 'rect', w: 100, h: 50, r: 0 } };
  const a = resolveSource(spec).src;
  return buildPair(a, { size: 100, rotation: 0, ox: 0, oy: 0 }, a, { size: S0.tipW, rotation: 0, ox: 0, oy: 0 }, 160);
}

test('rectangle pair keeps its corners and has equal point counts', () => {
  const p = pair({ tipW: 50 });
  assert.equal(p.R.length, p.T.length);
  assert.equal(p.mode, 'matching corners');
  const hasCorner = p.R.some((q) => Math.abs(q[0] - 50) < 1e-9 && Math.abs(Math.abs(q[1]) - 25) < 1e-9);
  assert.ok(hasCorner, 'corner kept');
});

test('G-code: speed, feed and axes are consistent', () => {
  const p = pair({ tipW: 100 });
  const S = { ...DEFAULT_SETTINGS, kerf: 0, kerfMode: 'none', leadIn: 0, towerDistance: 600, blockStart: 250, blockThickness: 100, originX: 200, originY: 200, travelLX: 400, travelLY: 400, travelRX: 400, travelRY: 400, cutSpeed: 120 };
  const g = generate(S, p.R, p.T);
  assert.deepEqual(g.errors, []);
  // equal profiles: both towers move identically, so feed equals cut speed on every move
  const feeds = g.gcode.split('\n').filter((l) => l.startsWith('G1') && l.includes('F') && !l.includes('wire off')).map((l) => Number(l.match(/F([\d.]+)/)[1]));
  assert.ok(feeds.includes(120), 'cut feed 120 present: ' + feeds);
  // perimeter 300, speed 120 mm/min -> 2.5 min
  close(g.stats.timeMin, 2.5, 0.02, 'time');
  assert.match(g.gcode, /M106 P0 S26/);
  assert.match(g.gcode, /M107 P0 ; wire off/);
});

test('G-code: tapered cut makes the longer side run at cut speed', () => {
  const p = pair({ tipW: 50 });
  const S = { ...DEFAULT_SETTINGS, kerf: 0, kerfMode: 'none', leadIn: 0, towerDistance: 600, blockStart: 250, blockThickness: 100, originX: 300, originY: 300, travelLX: 800, travelLY: 800, travelRX: 800, travelRY: 800, cutSpeed: 100, maxTilt: 80, maxFeed: 99999 };
  const g = generate(S, p.R, p.T);
  assert.deepEqual(g.errors, []);
  // root perimeter 300 at 100 mm/min -> 3 min regardless of the taper
  close(g.stats.timeMin * 1, 3, 0.05 * 3 / 3 + 0.2, 'time');
  assert.ok(g.stats.cutRoot > g.stats.cutTip);
});

test('G-code: warnings for out-of-range travel and block too long', () => {
  const p = pair({ tipW: 100 });
  const g = generate({ ...DEFAULT_SETTINGS, travelLX: 50, kerf: 0, kerfMode: 'none' }, p.R, p.T);
  assert.ok(g.warnings.some((w) => /travel/.test(w)));
  const bad = generate({ ...DEFAULT_SETTINGS, blockStart: 550, blockThickness: 100 }, p.R, p.T);
  assert.ok(bad.errors.length);
});

test('G-code: rotary passes and inverse time', () => {
  const p = pair({ tipW: 100 });
  const g = generate({ ...DEFAULT_SETTINGS, kerf: 0, kerfMode: 'none', rotary: 'indexed', passes: 3, step: 120, inverseTime: true, maxTilt: 80, travelLX: 800, travelLY: 800, travelRX: 800, travelRY: 800 }, p.R, p.T);
  assert.equal((g.gcode.match(/G93/g) || []).length, 3);
  assert.match(g.gcode, /B120/);
  assert.match(g.gcode, /B240/);
});

test('kerf offsets the root path outward', () => {
  const p = pair({ tipW: 100 });
  const g = generate({ ...DEFAULT_SETTINGS, kerf: 2, kerfMode: 'outside', leadIn: 0, maxTilt: 80, travelLX: 800, travelLY: 800, travelRX: 800, travelRY: 800 }, p.R, p.T);
  const b = bbox(g.preview.root);
  close(b.w, 102, 1e-6); close(b.h, 52, 1e-6);
});

test('G-code: dry run omits wire-on command and preheat dwell', () => {
  const p = pair({ tipW: 100 });
  const g = generate({ ...DEFAULT_SETTINGS, dryRun: true, rotary: 'indexed', passes: 2, maxTilt: 80, travelLX: 800, travelLY: 800, travelRX: 800, travelRY: 800 }, p.R, p.T);
  assert.equal(g.errors.length, 0);
  assert.doesNotMatch(g.gcode, /M106/);
  assert.doesNotMatch(g.gcode, /G4\s+P/);
  assert.match(g.gcode, /DRY RUN/);
  assert.match(g.gcode, /M107 P0/);
  assert.ok(g.stats.segments > 0);
});

test('machine presets and JSON export/import round-trip', () => {
  assert.equal(DEFAULT_SETTINGS.firmware, 'marlin');
  assert.equal(DEFAULT_SETTINGS.axisLX, 'X');
  assert.equal(DEFAULT_SETTINGS.wireOn, 'M106 P0 S{pwm}');

  const grbl = applyPreset(DEFAULT_SETTINGS, 'grbl');
  assert.equal(grbl.firmware, 'grbl');
  assert.equal(grbl.wireOn, 'M3 S{pwm}');
  assert.equal(grbl.pwmMax, 1000);

  const mach3 = applyPreset(DEFAULT_SETTINGS, 'mach3');
  assert.equal(mach3.pwmMax, 100);
  assert.match(mach3.footer, /M30/);

  const klipper = applyPreset(DEFAULT_SETTINGS, 'klipper');
  assert.equal(klipper.wireOff, 'M107');

  const json = exportMachineJson({ ...grbl, towerDistance: 750, duty: 45 });
  const parsed = parseMachineJson(json);
  assert.equal(parsed.firmware, 'grbl');
  assert.equal(parsed.towerDistance, 750);
  assert.equal(parsed.duty, undefined);
  assert.ok(MACHINE_PRESETS.marlin.status.includes('unverified'));
});

test('generateFeedCalibration produces wire-off timing moves for both towers and extra axis', () => {
  const cal = generateFeedCalibration(DEFAULT_SETTINGS, { distance: 100, feed: 300 });
  assert.equal(cal.distance, 100);
  assert.equal(cal.feed, 300);
  assert.equal(cal.expectedSec, 20); // (100 / 300) * 60 = 20 s

  // G-code checks
  assert.match(cal.gcode, /WIRE OFF/);
  assert.match(cal.gcode, /M107 P0/);
  assert.doesNotMatch(cal.gcode, /M106/);
  assert.match(cal.gcode, /MOVE 1: Left tower/);
  assert.match(cal.gcode, /MOVE 2: Right tower horizontal/);
  assert.match(cal.gcode, /MOVE 3: Right tower vertical/);
  assert.match(cal.gcode, /G1 X200 F300/);
  assert.match(cal.gcode, /G1 Z200 F300/);
  assert.match(cal.gcode, /G1 A180 F300/);
});

test('project JSON export and import round-trip with shapes, DXF loops and settings', () => {
  const customRoot = {
    ...DEFAULT_ROOT,
    source: 'dxf',
    fileName: 'rib.dxf',
    loops: [{ name: 'outer', pts: [[0, 0], [150, 0], [150, 25], [0, 25]], area: 3750, w: 150, h: 25 }],
    loopIndex: 0,
    tf: { size: 150, rotation: 2.5, ox: 10, oy: 5, startAt: 'right' },
  };
  const customTip = {
    ...DEFAULT_TIP,
    source: 'dat',
    datName: 'clarky.dat',
    datText: 'Clark Y\n1.0 0.0\n0.5 0.05\n0.0 0.0\n',
    tf: { size: 100, rotation: -1.0, ox: 50, oy: 15, startAt: 'right' },
  };
  const customSettings = {
    ...DEFAULT_SETTINGS,
    cutSpeed: 250,
    kerf: 1.2,
    towerDistance: 700,
    duty: 35,
  };

  const jsonStr = exportProjectJson({
    S: customSettings,
    root: customRoot,
    tip: customTip,
    same: false,
  });

  const parsed = parseProjectJson(jsonStr);
  assert.equal(parsed.same, false);
  assert.equal(parsed.S.cutSpeed, 250);
  assert.equal(parsed.S.towerDistance, 700);
  assert.equal(parsed.root.source, 'dxf');
  assert.equal(parsed.root.fileName, 'rib.dxf');
  assert.equal(parsed.root.loops.length, 1);
  assert.equal(parsed.root.loops[0].name, 'outer');
  assert.equal(parsed.root.tf.rotation, 2.5);
  assert.equal(parsed.tip.source, 'dat');
  assert.equal(parsed.tip.datName, 'clarky.dat');
  assert.match(parsed.tip.datText, /Clark Y/);

  // Rejection checks
  assert.throws(() => parseProjectJson('invalid json'), /valid JSON/);
  assert.throws(() => parseProjectJson('{"format":"cnc-hotwire-machine-v1","settings":{}}'), /machine settings/);
  assert.throws(() => parseProjectJson('{"hello":"world"}'), /No project settings/);
});

test('drawnLoop supports interactive canvas shapes and point arrays', () => {
  const poly = drawnLoop({
    type: 'canvas',
    pts: [[0, 0], [60, 0], [60, 40], [0, 40]],
  });
  assert.equal(poly.length, 4);
  assert.equal(signedArea(poly), 2400);

  const fromStr = drawnLoop({
    type: 'canvas',
    points: '-20 -10\n20 -10\n20 10\n-20 10',
  });
  assert.equal(fromStr.length, 4);
  assert.equal(signedArea(fromStr), 800);

  const res = resolveSource({
    source: 'drawn',
    drawn: { type: 'canvas', pts: [[0, 0], [10, 0], [10, 10], [0, 10]] },
  });
  assert.ok(res.src);
  assert.equal(res.src.pts.length, 4);

  assert.throws(() => drawnLoop({ type: 'canvas', pts: [[0, 0], [10, 10]] }), /at least 3 points/);
});

test('rayPolygonIntersection finds exact radius of polygons along angles', () => {
  const square = [[-50, -50], [50, -50], [50, 50], [-50, 50]];
  const r0 = rayPolygonIntersection(0, 0, 0, square);
  close(r0, 50, 1e-6);

  const r90 = rayPolygonIntersection(0, 0, Math.PI / 2, square);
  close(r90, 50, 1e-6);

  const r45 = rayPolygonIntersection(0, 0, Math.PI / 4, square);
  close(r45, 50 * Math.SQRT2, 1e-6);

  // Outside ray (when center is outside square)
  const missed = rayPolygonIntersection(200, 200, 0, square);
  assert.equal(missed, null);
});

test('G-code: continuous rotary lathe-style cutting generates continuous B moves', () => {
  const circleRoot = drawnLoop({ type: 'circle', d: 100 });
  const circleTip = drawnLoop({ type: 'circle', d: 60 });
  const p = buildPair({ type: 'loop', name: 'root', pts: circleRoot }, { size: 100, rotation: 0, ox: 0, oy: 0 },
    { type: 'loop', name: 'tip', pts: circleTip }, { size: 60, rotation: 0, ox: 0, oy: 0 }, 120);

  const g = generate({
    ...DEFAULT_SETTINGS,
    rotary: 'continuous',
    rotTurns: 1,
    rotOverlap: 10,
    rotDirection: 'cw',
    rotStart: 0,
    points: 120,
    leadIn: 10,
    maxTilt: 80,
    travelLX: 800, travelLY: 800, travelRX: 800, travelRY: 800,
  }, p.R, p.T);

  assert.equal(g.errors.length, 0);
  assert.match(g.gcode, /Continuous rotary lathe mode/);
  assert.match(g.gcode, /M106/);
  assert.match(g.gcode, /M107 P0/);
  assert.match(g.gcode, /B-370/); // 360 + 10 = 370 deg in cw (-dir)
  assert.ok(g.stats.segments > 50);
  assert.ok(g.stats.timeMin > 0);
});

test('DXF evaluateNurbs generates accurate smooth B-splines', () => {
  const ctrl = [[0, 0], [50, 100], [100, 0]];
  const knots = [0, 0, 0, 1, 1, 1]; // clamped degree 2
  const pts = evaluateNurbs(2, knots, ctrl);
  assert.ok(pts.length >= 24);
  // Starts at ctrl[0], ends at ctrl[2]
  close(pts[0][0], 0, 1e-4);
  close(pts[0][1], 0, 1e-4);
  close(pts[pts.length - 1][0], 100, 1e-4);
  close(pts[pts.length - 1][1], 0, 1e-4);
  // Midpoint of quadratic Bezier with control point at (50, 100) is at y=50
  const mid = pts[Math.floor(pts.length / 2)];
  close(mid[0], 50, 2);
  close(mid[1], 50, 2);
});

test('SVG transforms and nested groups translate and scale geometry properly', () => {
  const svg = `
    <svg viewBox="0 0 500 500">
      <g transform="translate(100, 50)">
        <rect x="0" y="0" width="40" height="20" transform="scale(2, 2)" />
      </g>
    </svg>
  `;
  const res = parseSVG(svg);
  assert.equal(res.loops.length, 1);
  const b = bbox(res.loops[0].pts);
  // Rectangle width was 40 * 2 = 80, height 20 * 2 = 40
  close(b.w, 80, 1e-4);
  close(b.h, 40, 1e-4);
  // Left corner translated by +100
  close(b.x0, 100, 1e-4);
});

test('removeSelfIntersections cleanly trims crossing loops on offset paths', () => {
  // A path that has a self-intersecting loop: (0,0) -> (40, 40) -> (40, 0) -> (0, 40) -> (0,0)
  // Segments (0,0)-(40,40) and (40,0)-(0,40) cross at (20, 20)
  const selfCross = [[0, 0], [40, 40], [40, 0], [0, 40]];
  const cleaned = removeSelfIntersections(selfCross);
  assert.ok(cleaned.length >= 3);
  // Intersect helper check
  const inter = lineSegmentIntersection([0, 0], [40, 40], [0, 40], [40, 0]);
  assert.ok(inter);
  close(inter[0], 20, 1e-4);
  close(inter[1], 20, 1e-4);
});

test('G-code: inside cavity cutting generates pierce entry and dwell', () => {
  const circle = drawnLoop({ type: 'circle', d: 80 });
  const p = buildPair({ type: 'loop', name: 'cavity', pts: circle }, { size: 80, rotation: 0, ox: 0, oy: 0 },
    { type: 'loop', name: 'cavity', pts: circle }, { size: 80, rotation: 0, ox: 0, oy: 0 }, 60);

  const g = generate({
    ...DEFAULT_SETTINGS,
    kerfMode: 'inside',
    pierceMode: 'auto',
    pierceDwell: 2500,
    travelLX: 800, travelLY: 800, travelRX: 800, travelRY: 800, maxTilt: 80,
  }, p.R, p.T);

  assert.equal(g.errors.length, 0);
  assert.match(g.gcode, /pierce entry hole/);
  assert.match(g.gcode, /G4 P2500/);
  assert.match(g.gcode, /M107 P0/);
});

test('Multi-loop sequencing orders cavities first and perimeter last', () => {
  const outer = { name: 'outer', area: 5000, pts: [[0, 0], [100, 0], [100, 50], [0, 50]] };
  const hole1 = { name: 'hole1', area: 200, pts: [[10, 10], [20, 10], [20, 20], [10, 20]] };
  const hole2 = { name: 'hole2', area: 400, pts: [[50, 10], [70, 10], [70, 30], [50, 30]] };

  const ordered = sequenceLoops([outer, hole2, hole1]);
  assert.equal(ordered.length, 3);
  // Smallest hole first, outer perimeter last
  assert.equal(ordered[0].name, 'hole1');
  assert.equal(ordered[1].name, 'hole2');
  assert.equal(ordered[2].name, 'outer');
});
