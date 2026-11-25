import { dist, offsetLoop, startNormal, rayPolygonIntersection } from './geometry.js';

export const DEFAULT_SETTINGS = {
  // machine
  firmware: 'marlin',
  towerDistance: 600, blockStart: 200, blockThickness: 100,
  originX: 100, originY: 80,
  travelLX: 500, travelLY: 500, travelRX: 500, travelRY: 500,
  axisLX: 'X', axisLY: 'Y', axisRX: 'Z', axisRY: 'A', axisRot: 'B',
  invLX: false, invLY: false, invRX: false, invRY: false,
  maxTilt: 25,
  // cutting
  cutSpeed: 200, travelFeed: 1200, maxFeed: 3000,
  kerf: 1.5, kerfMode: 'outside', leadIn: 10, points: 240,
  fwRef: 'max', inverseTime: false,
  pierceMode: 'auto', pierceX: 0, pierceY: 0, pierceDwell: 2000,
  // wire power
  duty: 10, pwmMax: 255, wireOn: 'M106 P0 S{pwm}', wireOff: 'M107 P0', preheat: 3000, dryRun: false,
  // rotary table
  rotary: 'none', passes: 4, step: 90, rotStart: 0, rotFeed: 600,
  rotTurns: 1, rotOverlap: 5, rotDirection: 'cw', rotCenterX: 0, rotCenterY: 0,
  header: 'G21 ; millimetres\nG90 ; absolute positioning', footer: '',
};

/* Where the wire meets each tower plane when it passes through root point r (at z = a) and tip point t (at z = a + thickness). */
export function towerPoints(r, t, S) {
  const k1 = S.blockStart / S.blockThickness;
  const k2 = (S.towerDistance - S.blockStart - S.blockThickness) / S.blockThickness;
  return {
    left: [r[0] + (r[0] - t[0]) * k1, r[1] + (r[1] - t[1]) * k1],
    right: [t[0] + (t[0] - r[0]) * k2, t[1] + (t[1] - r[1]) * k2],
  };
}

const f3 = (v) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(3).replace(/\.?0+$/, '') || '0';
const fmt = (v) => { const s = f3(v); return s === '-0' ? '0' : s; };

function validate(S) {
  const e = [];
  const pos = (k, name) => { if (!(Number(S[k]) > 0)) e.push(name + ' must be above 0.'); };
  pos('towerDistance', 'Tower distance'); pos('blockThickness', 'Block thickness'); pos('cutSpeed', 'Cut speed');
  pos('travelFeed', 'Travel feed'); pos('maxFeed', 'Maximum feed'); pos('points', 'Points per profile');
  if (!(S.blockStart >= 0)) e.push('Block start must be 0 or more.');
  if (S.blockStart + S.blockThickness > S.towerDistance) e.push('The foam block (start + thickness) is longer than the distance between the towers.');
  if (!(S.kerf >= 0)) e.push('Kerf must be 0 or more.');
  if (!(S.leadIn >= 0)) e.push('Lead-in must be 0 or more.');
  if (S.rotary === 'indexed' && !(S.passes >= 1)) e.push('Passes must be at least 1.');
  if (S.rotary === 'continuous' && !(Number(S.rotTurns) > 0)) e.push('Rotary turns must be above 0.');
  return e;
}

/* R and T are closed loops (first point repeated) of equal length in profile coordinates. */
export function generate(inS, R, T) {
  const S = { ...DEFAULT_SETTINGS, ...inS };
  const errors = validate(S);
  if (errors.length) return { errors };

  if (R && R.multi && Array.isArray(R.pairs)) {
    const allResults = R.pairs.map((p) => {
      const subSettings = {
        ...S,
        kerfMode: p.isCavity ? 'inside' : S.kerfMode,
      };
      return generate(subSettings, p.R, p.T);
    });

    const combinedErrors = allResults.flatMap((r) => r.errors || []);
    if (combinedErrors.length) return { errors: combinedErrors };

    const combinedWarnings = allResults.flatMap((r) => r.warnings || []);
    const gcodeBlocks = [];
    gcodeBlocks.push('; CNC Hotwire Tools: generated multi-loop G-code (' + R.pairs.length + ' loops sequenced)');
    gcodeBlocks.push('; cutting order: ' + R.pairs.map((p, i) => (i + 1) + '. ' + (p.isCavity ? 'Cavity (' + p.name + ')' : 'Perimeter (' + p.name + ')')).join(', '));
    gcodeBlocks.push(...String(S.header).split(/\r?\n/).filter((l) => l.trim().length));

    let totalTime = 0, totalSegs = 0, cutRoot = 0, cutTip = 0;
    const allSeq = [];
    const allLeft = [];
    const allRight = [];

    allResults.forEach((r, i) => {
      const p = R.pairs[i];
      gcodeBlocks.push('; --- LOOP ' + (i + 1) + ' of ' + R.pairs.length + ': ' + (p.isCavity ? 'Cavity (' + p.name + ')' : 'Outer Perimeter (' + p.name + ')') + ' ---');
      const bodyLines = r.gcode.split(/\r?\n/).filter((l) => {
        if (!l.trim()) return false;
        if (l.startsWith('; CNC Hotwire Tools: generated G-code') || l.startsWith('G21 ;') || l.startsWith('G90 ;')) return false;
        return true;
      });
      gcodeBlocks.push(...bodyLines);
      totalTime += r.stats.timeMin;
      totalSegs += r.stats.segments;
      cutRoot += r.stats.cutRoot;
      cutTip += r.stats.cutTip;
      if (r.preview) {
        allSeq.push(...r.preview.seq);
        allLeft.push(...r.preview.left);
        allRight.push(...r.preview.right);
      }
    });

    gcodeBlocks.push(...String(S.footer).split(/\r?\n/).filter((l) => l.trim().length));
    const fullGcode = gcodeBlocks.join('\n') + '\n';
    const lastRes = allResults[allResults.length - 1];

    return {
      errors: [],
      gcode: fullGcode,
      warnings: combinedWarnings,
      stats: {
        lines: gcodeBlocks.length,
        segments: totalSegs,
        points: R.pairs[0].R.length,
        cutRoot,
        cutTip,
        timeMin: totalTime,
        maxTilt: Math.max(...allResults.map((r) => r.stats.maxTilt || 0)),
        feedMin: Math.min(...allResults.map((r) => r.stats.feedMin || 0)),
        feedMax: Math.max(...allResults.map((r) => r.stats.feedMax || 0)),
        ranges: lastRes.stats.ranges,
        passes: 1,
      },
      preview: {
        root: lastRes.preview.root,
        tip: lastRes.preview.tip,
        left: allLeft,
        right: allRight,
        seq: allSeq,
        leadCount: 1,
      },
    };
  }

  if (R.length !== T.length) return { errors: ['Root and tip paths have a different number of points.'] };

  const warnings = [];
  let Ro = R.slice(0, -1), To = T.slice(0, -1);

  if (S.rotary === 'continuous') {
    const cx = Number(S.rotCenterX) || 0, cy = Number(S.rotCenterY) || 0;
    const turns = Math.max(0.1, Number(S.rotTurns) || 1);
    const overlap = Number(S.rotOverlap) || 0;
    const totalDeg = turns * 360 + overlap;
    const dir = S.rotDirection === 'ccw' ? 1 : -1;
    const startAng = Number(S.rotStart) || 0;
    const N = Math.max(72, Math.round(Number(S.points) || 240));

    const samples = [];
    let rMissing = false;
    for (let k = 0; k <= N; k++) {
      const frac = k / N;
      const bDeg = startAng + dir * frac * totalDeg;
      const theta = (bDeg * Math.PI) / 180;
      const rR = rayPolygonIntersection(cx, cy, theta, Ro);
      const rT = rayPolygonIntersection(cx, cy, theta, To);
      if (rR === null || rT === null) rMissing = true;
      samples.push({
        bDeg,
        rR: rR !== null ? rR : 20,
        rT: rT !== null ? rT : 20,
      });
    }

    if (rMissing) {
      warnings.push('Rotary center (' + cx + ', ' + cy + ') is outside or touches the edge of the profile. Verify Center X/Y or center your shape.');
    }

    const kOffset = S.kerfMode === 'outside' ? S.kerf / 2 : S.kerfMode === 'inside' ? -S.kerf / 2 : 0;
    const lead = S.leadIn;

    const wirePos = (rRoot, rTip) => [
      [cx + rRoot + kOffset, cy],
      [cx + rTip + kOffset, cy],
    ];

    const seq = [];
    const bAngles = [];

    const rR0 = samples[0].rR, rT0 = samples[0].rT;
    if (lead > 0) {
      seq.push(wirePos(rR0 + lead, rT0 + lead));
      bAngles.push(samples[0].bDeg);
    }

    for (const sm of samples) {
      seq.push(wirePos(sm.rR, sm.rT));
      bAngles.push(sm.bDeg);
    }

    const rRLast = samples[samples.length - 1].rR, rTLast = samples[samples.length - 1].rT;
    if (lead > 0) {
      seq.push(wirePos(rRLast + lead, rTLast + lead));
      bAngles.push(samples[samples.length - 1].bDeg);
    }

    const towers = seq.map(([r, t]) => towerPoints(r, t, S));
    const val = (pos, o, inv) => (inv ? o - pos : o + pos);
    const mc = towers.map((tw) => ({
      LX: val(tw.left[0], S.originX, S.invLX), LY: val(tw.left[1], S.originY, S.invLY),
      RX: val(tw.right[0], S.originX, S.invRX), RY: val(tw.right[1], S.originY, S.invRY),
    }));

    const ranges = { LX: [Infinity, -Infinity], LY: [Infinity, -Infinity], RX: [Infinity, -Infinity], RY: [Infinity, -Infinity] };
    let maxTilt = 0;
    mc.forEach((m, i) => {
      for (const k of Object.keys(ranges)) { ranges[k][0] = Math.min(ranges[k][0], m[k]); ranges[k][1] = Math.max(ranges[k][1], m[k]); }
      const tw = towers[i];
      const tilt = Math.atan(Math.hypot(tw.right[0] - tw.left[0], tw.right[1] - tw.left[1]) / S.towerDistance) * 180 / Math.PI;
      if (tilt > maxTilt) maxTilt = tilt;
    });
    const names = { LX: S.axisLX, LY: S.axisLY, RX: S.axisRX, RY: S.axisRY };
    const travel = { LX: S.travelLX, LY: S.travelLY, RX: S.travelRY, RY: S.travelRY };
    for (const k of Object.keys(ranges)) {
      const [lo, hi] = ranges[k];
      if (lo < -1e-6) warnings.push('Axis ' + names[k] + ' goes to ' + fmt(lo) + ' mm, below its zero. Increase the origin offset or move the shape.');
      if (hi > travel[k] + 1e-6) warnings.push('Axis ' + names[k] + ' needs ' + fmt(hi) + ' mm of travel but is set to ' + travel[k] + ' mm.');
    }
    if (maxTilt > S.maxTilt) warnings.push('The wire tilts up to ' + maxTilt.toFixed(1) + ' degrees from square, above the ' + S.maxTilt + ' degree limit.');

    const lines = [];
    let timeMin = 0, lastF = null, feedMin = Infinity, feedMax = 0, clampedCount = 0, cutR = 0, cutT = 0, segs = 0;
    const wireOn = () => {
      if (S.dryRun) {
        lines.push('; wire stays off (dry run)');
        return;
      }
      const pwm = Math.round(S.duty / 100 * S.pwmMax);
      lines.push(String(S.wireOn).replace(/\{pwm\}/g, String(pwm)).replace(/\{duty\}/g, String(S.duty)));
      if (S.preheat > 0) lines.push('G4 P' + Math.round(S.preheat) + ' ; let the wire heat up');
    };
    const axesWithB = (m, bDeg) => S.axisLX + fmt(m.LX) + ' ' + S.axisLY + fmt(m.LY) + ' ' + S.axisRX + fmt(m.RX) + ' ' + S.axisRY + fmt(m.RY) + ' ' + S.axisRot + fmt(bDeg);

    lines.push('; CNC Hotwire Tools: generated G-code (Continuous rotary lathe mode)');
    lines.push('; axes: left tower ' + S.axisLX + S.axisLY + ', right tower ' + S.axisRX + S.axisRY + ', rotary ' + S.axisRot);
    lines.push('; cut speed ' + S.cutSpeed + ' mm/min, kerf ' + S.kerf + ' mm (' + S.kerfMode + '), turns ' + turns + ' (' + totalDeg.toFixed(1) + ' deg)');
    if (S.dryRun) lines.push('; DRY RUN: wire off for the entire program');
    lines.push(...String(S.header).split(/\r?\n/).filter((l) => l.trim().length));

    lines.push('G1 ' + axesWithB(mc[0], bAngles[0]) + ' F' + fmt(S.travelFeed) + ' ; move to start, wire off');
    wireOn();
    if (S.inverseTime) lines.push('G93 ; inverse time feed');

    for (let i = 1; i < seq.length; i++) {
      const a = mc[i - 1], b = mc[i];
      const angA = bAngles[i - 1], angB = bAngles[i];
      const dAngRad = Math.abs(angB - angA) * Math.PI / 180;
      const dAngDeg = Math.abs(angB - angA);

      const rPrevR = Math.hypot(seq[i - 1][0][0] - cx, seq[i - 1][0][1] - cy);
      const rCurrR = Math.hypot(seq[i][0][0] - cx, seq[i][0][1] - cy);
      const arcR = Math.hypot(rCurrR * dAngRad, rCurrR - rPrevR);

      const rPrevT = Math.hypot(seq[i - 1][1][0] - cx, seq[i - 1][1][1] - cy);
      const rCurrT = Math.hypot(seq[i][1][0] - cx, seq[i][1][1] - cy);
      const arcT = Math.hypot(rCurrT * dAngRad, rCurrT - rPrevT);

      const foam = Math.max(arcR, arcT);
      if (foam < 1e-9 && dAngDeg < 1e-6) continue;

      const dl = Math.hypot(b.LX - a.LX, b.LY - a.LY), dr = Math.hypot(b.RX - a.RX, b.RY - a.RY);
      const tMin = (foam > 1e-9 ? foam / S.cutSpeed : dAngDeg / S.rotFeed);
      if (tMin < 1e-9) continue;

      let F;
      if (S.inverseTime) {
        F = 1 / tMin;
      } else {
        const linDist = S.fwRef === 'left' ? dl : S.fwRef === 'right' ? dr : Math.max(dl, dr);
        F = linDist > 1e-5 ? linDist / tMin : (dAngDeg / tMin);
      }

      let tReal = tMin;
      if (!S.inverseTime && F > S.maxFeed) {
        F = S.maxFeed;
        tReal = (Math.max(dl, dr) || dAngDeg) / F;
        clampedCount++;
      }

      timeMin += tReal; cutR += arcR; cutT += arcT; segs++;
      feedMin = Math.min(feedMin, F); feedMax = Math.max(feedMax, F);
      const word = S.inverseTime ? 1 / tMin : F;
      let line = 'G1 ' + axesWithB(b, angB);
      if (lastF === null || Math.abs(word - lastF) > 0.005 * Math.abs(lastF)) {
        line += ' F' + (S.inverseTime ? word.toFixed(4) : fmt(word));
        lastF = word;
      }
      lines.push(line);
    }

    if (S.inverseTime) lines.push('G94 ; back to units per minute');
    lines.push(S.wireOff + ' ; wire off');
    lines.push(...String(S.footer).split(/\r?\n/).filter((l) => l.trim().length));

    if (clampedCount) warnings.push(clampedCount + ' move(s) would need more than the ' + S.maxFeed + ' mm/min feed limit.');
    if (!Number.isFinite(feedMin)) feedMin = 0;

    return {
      errors: [],
      gcode: lines.join('\n') + '\n',
      warnings,
      stats: {
        lines: lines.length, segments: segs, points: Ro.length,
        cutRoot: cutR, cutTip: cutT, timeMin,
        maxTilt, feedMin, feedMax, ranges, passes: 1,
      },
      preview: {
        root: Ro.concat([Ro[0]]), tip: To.concat([To[0]]),
        left: towers.map((t) => t.left), right: towers.map((t) => t.right),
        seq, leadCount: lead > 0 || isPierceCavity ? 1 : 0,
      },
    };
  }

  if (S.kerfMode !== 'none' && S.kerf > 0) {
    const d = (S.kerfMode === 'outside' ? 1 : -1) * S.kerf / 2;
    const a = offsetLoop(Ro, d), b = offsetLoop(To, d);
    Ro = a.pts; To = b.pts;
    if (a.clamped + b.clamped > 4) warnings.push((a.clamped + b.clamped) + ' sharp corner point(s) were offset with a limited mitre. Check the kerf compensation near corners.');
  }

  // sequence of [root point, tip point] pairs
  let seq = Ro.map((p, i) => [p, To[i]]);
  seq.push([Ro[0], To[0]]);
  const lead = S.kerfMode === 'inside' ? 0 : S.leadIn;
  let isPierceCavity = false;
  let pxR = 0, pyR = 0, pxT = 0, pyT = 0;
  if (lead > 0) {
    const nr = startNormal(Ro), nt = startNormal(To);
    const lp = [[Ro[0][0] + nr[0] * lead, Ro[0][1] + nr[1] * lead], [To[0][0] + nt[0] * lead, To[0][1] + nt[1] * lead]];
    seq = [lp].concat(seq, [lp]);
  } else if (S.kerfMode === 'inside') {
    isPierceCavity = true;
    if (S.pierceMode === 'custom') {
      pxR = Number(S.pierceX) || 0; pyR = Number(S.pierceY) || 0;
      pxT = Number(S.pierceX) || 0; pyT = Number(S.pierceY) || 0;
    } else {
      pxR = Ro.reduce((s, p) => s + p[0], 0) / Ro.length;
      pyR = Ro.reduce((s, p) => s + p[1], 0) / Ro.length;
      pxT = To.reduce((s, p) => s + p[0], 0) / To.length;
      pyT = To.reduce((s, p) => s + p[1], 0) / To.length;
    }
    const piercePt = [[pxR, pyR], [pxT, pyT]];
    seq = [piercePt].concat(seq, [piercePt]);
  }

  // machine coordinates
  const towers = seq.map(([r, t]) => towerPoints(r, t, S));
  const val = (pos, o, inv) => (inv ? o - pos : o + pos);
  const mc = towers.map((tw) => ({
    LX: val(tw.left[0], S.originX, S.invLX), LY: val(tw.left[1], S.originY, S.invLY),
    RX: val(tw.right[0], S.originX, S.invRX), RY: val(tw.right[1], S.originY, S.invRY),
  }));

  // limits and tilt
  const ranges = { LX: [Infinity, -Infinity], LY: [Infinity, -Infinity], RX: [Infinity, -Infinity], RY: [Infinity, -Infinity] };
  let maxTilt = 0;
  mc.forEach((m, i) => {
    for (const k of Object.keys(ranges)) { ranges[k][0] = Math.min(ranges[k][0], m[k]); ranges[k][1] = Math.max(ranges[k][1], m[k]); }
    const tw = towers[i];
    const tilt = Math.atan(Math.hypot(tw.right[0] - tw.left[0], tw.right[1] - tw.left[1]) / S.towerDistance) * 180 / Math.PI;
    if (tilt > maxTilt) maxTilt = tilt;
  });
  const names = { LX: S.axisLX, LY: S.axisLY, RX: S.axisRX, RY: S.axisRY };
  const travel = { LX: S.travelLX, LY: S.travelLY, RX: S.travelRX, RY: S.travelRY };
  for (const k of Object.keys(ranges)) {
    const [lo, hi] = ranges[k];
    if (lo < -1e-6) warnings.push('Axis ' + names[k] + ' goes to ' + fmt(lo) + ' mm, below its zero. Increase the origin offset or move the shape.');
    if (hi > travel[k] + 1e-6) warnings.push('Axis ' + names[k] + ' needs ' + fmt(hi) + ' mm of travel but is set to ' + travel[k] + ' mm.');
  }
  if (maxTilt > S.maxTilt) warnings.push('The wire tilts up to ' + maxTilt.toFixed(1) + ' degrees from square, above the ' + S.maxTilt + ' degree limit. Move the block closer to the middle or reduce the taper.');

  // build the motion
  const lines = [];
  const speed = S.cutSpeed;
  let timeMin = 0, lastF = null, feedMin = Infinity, feedMax = 0, clampedCount = 0, cutR = 0, cutT = 0, segs = 0;
  const wireOn = () => {
    if (S.dryRun) {
      lines.push('; wire stays off (dry run)');
      return;
    }
    const pwm = Math.round(S.duty / 100 * S.pwmMax);
    lines.push(String(S.wireOn).replace(/\{pwm\}/g, String(pwm)).replace(/\{duty\}/g, String(S.duty)));
    if (S.preheat > 0) lines.push('G4 P' + Math.round(S.preheat) + ' ; let the wire heat up');
  };
  const axes = (m) => S.axisLX + fmt(m.LX) + ' ' + S.axisLY + fmt(m.LY) + ' ' + S.axisRX + fmt(m.RX) + ' ' + S.axisRY + fmt(m.RY);

  lines.push('; CNC Hotwire Tools: generated G-code');
  lines.push('; axes: left tower ' + S.axisLX + S.axisLY + ', right tower ' + S.axisRX + S.axisRY + (S.rotary === 'indexed' ? ', rotary ' + S.axisRot : ''));
  lines.push('; cut speed ' + speed + ' mm/min, kerf ' + S.kerf + ' mm (' + S.kerfMode + '), wire power ' + (S.dryRun ? '0 % (dry run)' : S.duty + ' %'));
  if (S.dryRun) lines.push('; DRY RUN: wire off for the entire program');
  lines.push(...String(S.header).split(/\r?\n/).filter((l) => l.trim().length));

  const passes = S.rotary === 'indexed' ? Math.max(1, Math.round(S.passes)) : 1;
  for (let p = 0; p < passes; p++) {
    if (S.rotary === 'indexed') {
      const ang = S.rotStart + p * S.step;
      lines.push('; pass ' + (p + 1) + ' of ' + passes + ', rotary at ' + fmt(ang) + ' degrees');
      lines.push('G1 ' + S.axisRot + fmt(ang) + ' F' + fmt(S.rotFeed));
    }
    if (isPierceCavity) {
      lines.push('; pierce entry hole inside cavity at (' + pxR.toFixed(1) + ', ' + pyR.toFixed(1) + ')');
    }
    lines.push('G1 ' + axes(mc[0]) + ' F' + fmt(S.travelFeed) + ' ; move to start, wire off');
    wireOn();
    if (isPierceCavity && S.pierceDwell > 0) {
      lines.push('G4 P' + Math.round(S.pierceDwell) + ' ; dwell to heat up wire at pierce hole');
    }
    if (S.inverseTime) lines.push('G93 ; inverse time feed');
    lastF = null;
    for (let i = 1; i < seq.length; i++) {
      const lenR = dist(seq[i - 1][0], seq[i][0]), lenT = dist(seq[i - 1][1], seq[i][1]);
      const foam = Math.max(lenR, lenT);
      if (foam < 1e-9) continue;
      const a = mc[i - 1], b = mc[i];
      const dl = Math.hypot(b.LX - a.LX, b.LY - a.LY), dr = Math.hypot(b.RX - a.RX, b.RY - a.RY);
      const fw = S.fwRef === 'left' ? dl : S.fwRef === 'right' ? dr : Math.max(dl, dr);
      if (fw < 1e-9) continue;
      const tMin = foam / speed;
      let F = fw / tMin;
      let tReal = tMin;
      if (!S.inverseTime && F > S.maxFeed) { F = S.maxFeed; tReal = fw / F; clampedCount++; }
      timeMin += tReal; cutR += lenR; cutT += lenT; segs++;
      feedMin = Math.min(feedMin, F); feedMax = Math.max(feedMax, F);
      const word = S.inverseTime ? 1 / tMin : F;
      let line = 'G1 ' + axes(b);
      if (lastF === null || Math.abs(word - lastF) > 0.005 * Math.abs(lastF)) { line += ' F' + (S.inverseTime ? word.toFixed(4) : fmt(word)); lastF = word; }
      lines.push(line);
    }
    if (S.inverseTime) lines.push('G94 ; back to units per minute');
    lines.push(S.wireOff + ' ; wire off');
  }
  lines.push(...String(S.footer).split(/\r?\n/).filter((l) => l.trim().length));
  if (clampedCount) warnings.push(clampedCount + ' move(s) would need more than the ' + S.maxFeed + ' mm/min feed limit. They were slowed to the limit, so the cut is slower there.');
  if (S.fwRef !== 'max' && !S.inverseTime) warnings.push('Feed is set from the ' + S.fwRef + ' tower only. The other tower may move faster than the feed you expect.');
  if (!Number.isFinite(feedMin)) feedMin = 0;

  return {
    errors: [],
    gcode: lines.join('\n') + '\n',
    warnings,
    stats: {
      lines: lines.length, segments: segs, points: Ro.length,
      cutRoot: cutR, cutTip: cutT, timeMin: timeMin * passes,
      maxTilt, feedMin, feedMax, ranges, passes,
    },
    preview: {
      root: Ro.concat([Ro[0]]), tip: To.concat([To[0]]),
      left: towers.map((t) => t.left), right: towers.map((t) => t.right),
      seq, leadCount: lead > 0 || isPierceCavity ? 1 : 0,
    },
  };
}

/* Feed calibration helper: generates a short 3-move test file with wire off.
   Move 1: Left tower (axisLX)
   Move 2: Right tower horizontal (axisRX)
   Move 3: Right tower vertical (axisRY)
   Each move travels `distance` mm at feed `feed` mm/min. Expected duration is (distance / feed) * 60 s. */
export function generateFeedCalibration(inS, options = {}) {
  const S = { ...DEFAULT_SETTINGS, ...inS };
  const distMm = Number(options.distance) || 100;
  const testFeed = Number(options.feed) || 300;
  const expectedSec = (distMm / testFeed) * 60;

  const startLX = Math.max(0, Number(S.originX) || 0);
  const startLY = Math.max(0, Number(S.originY) || 0);
  const startRX = Math.max(0, Number(S.originX) || 0);
  const startRY = Math.max(0, Number(S.originY) || 0);

  const lines = [
    '; CNC Hotwire Tools: Feed Rate Calibration Test',
    '; WIRE OFF: this program tests axis motion timing only (no heat).',
    '; Test distance: ' + distMm + ' mm, Feed rate: F' + testFeed + ' mm/min',
    '; Expected time per move: ' + expectedSec.toFixed(1) + ' s (' + (distMm / testFeed).toFixed(3) + ' min)',
    ';',
    '; How to test:',
    '; 1. Run this file on your machine with foam removed and wire power disconnected/off.',
    '; 2. Use a stopwatch to time Move 1 (Left tower), Move 2 (Right X), and Move 3 (Right Y).',
    '; 3. Compare measured seconds to the expected ' + expectedSec.toFixed(1) + ' s.',
    ';',
    ...String(S.header).split(/\r?\n/).filter((l) => l.trim().length),
    S.wireOff + ' ; ensure wire heater is off',
    'G90 ; absolute positioning',
    'G94 ; units per minute mode',
    '; Move to start position at travel feed',
    'G1 ' + S.axisLX + fmt(startLX) + ' ' + S.axisLY + fmt(startLY) + ' ' + S.axisRX + fmt(startRX) + ' ' + S.axisRY + fmt(startRY) + ' F' + fmt(S.travelFeed),
    'G4 P2000 ; pause 2 s before Move 1',
    '; --- MOVE 1: Left tower (' + S.axisLX + ', ' + distMm + ' mm at F' + testFeed + ') ---',
    'G1 ' + S.axisLX + fmt(startLX + distMm) + ' F' + fmt(testFeed),
    'G4 P3000 ; pause 3 s (record Left time)',
    'G1 ' + S.axisLX + fmt(startLX) + ' F' + fmt(S.travelFeed) + ' ; return Left tower',
    'G4 P2000 ; pause 2 s before Move 2',
    '; --- MOVE 2: Right tower horizontal (' + S.axisRX + ', ' + distMm + ' mm at F' + testFeed + ') ---',
    'G1 ' + S.axisRX + fmt(startRX + distMm) + ' F' + fmt(testFeed),
    'G4 P3000 ; pause 3 s (record Right X time)',
    'G1 ' + S.axisRX + fmt(startRX) + ' F' + fmt(S.travelFeed) + ' ; return Right X',
    'G4 P2000 ; pause 2 s before Move 3',
    '; --- MOVE 3: Right tower vertical (' + S.axisRY + ', ' + distMm + ' mm at F' + testFeed + ') ---',
    'G1 ' + S.axisRY + fmt(startRY + distMm) + ' F' + fmt(testFeed),
    'G4 P3000 ; pause 3 s (record Right Y time)',
    'G1 ' + S.axisRY + fmt(startRY) + ' F' + fmt(S.travelFeed) + ' ; return Right Y',
    S.wireOff + ' ; wire off',
    ...String(S.footer).split(/\r?\n/).filter((l) => l.trim().length),
  ];

  return {
    gcode: lines.join('\n') + '\n',
    distance: distMm,
    feed: testFeed,
    expectedSec,
  };
}
