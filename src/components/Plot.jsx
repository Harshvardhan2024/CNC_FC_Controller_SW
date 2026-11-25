import React from 'react';

/* Simple equal-scale SVG plot. series: [{ pts, color, width, dash, closed }], marks: [{ p, color }] */
export default function Plot({ title, series, marks = [], caption, legend }) {
  const all = series.flatMap((s) => s.pts).concat(marks.map((m) => m.p));
  if (!all.length) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of all) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);
  const pad = Math.max(w, h) * 0.06;
  const vx = x0 - pad, vy = y0 - pad, vw = w + 2 * pad, vh = h + 2 * pad;
  const R = Math.max(vw, vh) * 0.012;
  const fy = (y) => vy + vh - (y - vy); // flip y so up is up
  const toPts = (pts) => pts.map(([x, y]) => x.toFixed(3) + ',' + fy(y).toFixed(3)).join(' ');
  const grid = [];
  if (x0 <= 0 && x1 >= 0) grid.push(<line key="gx" x1={0} x2={0} y1={vy} y2={vy + vh} stroke="var(--grid)" strokeWidth="1" vectorEffect="non-scaling-stroke" />);
  if (y0 <= 0 && y1 >= 0) grid.push(<line key="gy" x1={vx} x2={vx + vw} y1={fy(0)} y2={fy(0)} stroke="var(--grid)" strokeWidth="1" vectorEffect="non-scaling-stroke" />);
  return (
    <div className="plot">
      <h3>{title}</h3>
      <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
        {grid}
        {series.map((s, i) => (
          s.pts.length > 1 && (s.closed ? (
            <polygon key={i} points={toPts(s.pts)} fill={s.fill || 'none'} stroke={s.color} strokeWidth={s.width || 2} strokeDasharray={s.dash} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          ) : (
            <polyline key={i} points={toPts(s.pts)} fill="none" stroke={s.color} strokeWidth={s.width || 2} strokeDasharray={s.dash} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          ))
        ))}
        {marks.map((m, i) => <circle key={i} cx={m.p[0]} cy={fy(m.p[1])} r={R} fill={m.color} />)}
      </svg>
      {legend && (
        <div className="legend">
          {legend.map((l) => <span key={l.label}><i style={{ background: l.color }} />{l.label}</span>)}
        </div>
      )}
      {caption && <div className="cap">{caption}</div>}
    </div>
  );
}
