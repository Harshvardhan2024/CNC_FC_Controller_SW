import React, { useState, useRef, useEffect, useCallback } from 'react';

const VW_X = -150, VW_Y = -100, VW_W = 300, VW_H = 200;

function parsePoints(str) {
  if (!str) return [];
  return String(str).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .map((l) => l.split(/[\s,;]+/).map(Number)).filter((a) => a.length >= 2 && !a.some(Number.isNaN)).map((a) => [a[0], a[1]]);
}

export default function DrawingCanvas({ cls, drawn, onChange }) {
  const [tool, setTool] = useState('polyline'); // 'polyline' | 'rect'
  const [snap, setSnap] = useState(true);
  const [gridStep, setGridStep] = useState(10);
  const [cursor, setCursor] = useState(null);
  const [rectStart, setRectStart] = useState(null);
  const [isClosed, setIsClosed] = useState(true);
  const svgRef = useRef(null);

  // Active points
  const [pts, setPts] = useState(() => {
    if (Array.isArray(drawn.pts) && drawn.pts.length >= 3) return drawn.pts;
    if (drawn.points) {
      const p = parsePoints(drawn.points);
      if (p.length >= 3) return p;
    }
    return [
      [-50, -30],
      [50, -30],
      [50, 30],
      [-50, 30],
    ];
  });

  const commitPoints = useCallback((newPts, closed = true) => {
    setPts(newPts);
    setIsClosed(closed);
    if (closed && newPts.length >= 3) {
      onChange({
        type: 'canvas',
        pts: newPts,
        points: newPts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('\n'),
      });
    }
  }, [onChange]);

  // Read mouse position mapped to mm coordinates
  const getCoords = (e) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const clientX = e.clientX ?? (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
    const clientY = e.clientY ?? (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
    const px = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));

    const rawX = VW_X + px * VW_W;
    const rawY = -(VW_Y + py * VW_H); // +Y is up

    if (snap) {
      return [
        Math.round(rawX / gridStep) * gridStep,
        Math.round(rawY / gridStep) * gridStep,
      ];
    }
    return [Math.round(rawX * 10) / 10, Math.round(rawY * 10) / 10];
  };

  const onPointerMove = (e) => {
    const coords = getCoords(e);
    if (coords) setCursor(coords);
  };

  const onPointerLeave = () => {
    setCursor(null);
  };

  const onCanvasClick = (e) => {
    const p = getCoords(e);
    if (!p) return;

    if (tool === 'rect') {
      if (!rectStart) {
        setRectStart(p);
      } else {
        const x1 = Math.min(rectStart[0], p[0]);
        const x2 = Math.max(rectStart[0], p[0]);
        const y1 = Math.min(rectStart[1], p[1]);
        const y2 = Math.max(rectStart[1], p[1]);
        if (Math.abs(x2 - x1) < 1e-3 || Math.abs(y2 - y1) < 1e-3) {
          setRectStart(null);
          return;
        }
        const rectPts = [
          [x1, y1],
          [x2, y1],
          [x2, y2],
          [x1, y2],
        ];
        setRectStart(null);
        commitPoints(rectPts, true);
      }
      return;
    }

    // Polyline tool
    if (isClosed) {
      // Start a new polyline with first vertex
      setPts([p]);
      setIsClosed(false);
      return;
    }

    // If clicking near first point and have >= 3 points, close it
    if (pts.length >= 3) {
      const d0 = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]);
      if (d0 <= (snap ? gridStep * 1.2 : 8)) {
        commitPoints(pts, true);
        return;
      }
    }

    // Add point
    const nextPts = [...pts, p];
    setPts(nextPts);
  };

  const handleClose = () => {
    if (pts.length >= 3) {
      commitPoints(pts, true);
    }
  };

  const handleUndo = () => {
    if (tool === 'rect' && rectStart) {
      setRectStart(null);
      return;
    }
    if (pts.length > 1) {
      const next = pts.slice(0, -1);
      setPts(next);
      if (isClosed) setIsClosed(false);
    } else {
      setPts([]);
      setIsClosed(false);
    }
  };

  const handleClear = () => {
    setPts([]);
    setRectStart(null);
    setIsClosed(false);
  };

  const color = cls === 'tip' ? 'var(--hot)' : 'var(--cold)';

  // Build grid lines
  const gridLines = [];
  const minX = Math.ceil(VW_X / gridStep) * gridStep;
  const maxX = Math.floor((VW_X + VW_W) / gridStep) * gridStep;
  for (let x = minX; x <= maxX; x += gridStep) {
    const isAxis = x === 0;
    gridLines.push(
      <line key={'gx-' + x} x1={x} x2={x} y1={VW_Y} y2={VW_Y + VW_H}
        stroke={isAxis ? 'var(--line-strong)' : 'var(--grid)'}
        strokeWidth={isAxis ? 1.5 : 0.8} vectorEffect="non-scaling-stroke" />
    );
  }
  const minY = Math.ceil(-((VW_Y + VW_H)) / gridStep) * gridStep;
  const maxY = Math.floor(-VW_Y / gridStep) * gridStep;
  for (let y = minY; y <= maxY; y += gridStep) {
    const isAxis = y === 0;
    gridLines.push(
      <line key={'gy-' + y} x1={VW_X} x2={VW_X + VW_W} y1={-y} y2={-y}
        stroke={isAxis ? 'var(--line-strong)' : 'var(--grid)'}
        strokeWidth={isAxis ? 1.5 : 0.8} vectorEffect="non-scaling-stroke" />
    );
  }

  // Points SVG representation
  const toSvgStr = (list) => list.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join(' ');

  return (
    <div className="draw-canvas-box">
      <div className="draw-toolbar">
        <div className="btnrow" style={{ gap: 6 }}>
          <button type="button" className={'btn' + (tool === 'polyline' ? ' primary' : '')}
            style={{ minHeight: 32, padding: '4px 10px', fontSize: 13 }}
            onClick={() => { setTool('polyline'); setRectStart(null); }}>
            Polyline
          </button>
          <button type="button" className={'btn' + (tool === 'rect' ? ' primary' : '')}
            style={{ minHeight: 32, padding: '4px 10px', fontSize: 13 }}
            onClick={() => { setTool('rect'); setRectStart(null); }}>
            Rectangle
          </button>
          {!isClosed && pts.length >= 3 && (
            <button type="button" className="btn" style={{ minHeight: 32, padding: '4px 10px', fontSize: 13 }} onClick={handleClose}>
              Close shape
            </button>
          )}
          <button type="button" className="btn" style={{ minHeight: 32, padding: '4px 10px', fontSize: 13 }} onClick={handleUndo} disabled={!pts.length && !rectStart}>
            Undo
          </button>
          <button type="button" className="btn" style={{ minHeight: 32, padding: '4px 10px', fontSize: 13 }} onClick={handleClear}>
            Clear
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
            Snap
          </label>
          <select value={gridStep} onChange={(e) => setGridStep(Number(e.target.value))} style={{ minHeight: 32, padding: '2px 6px', fontSize: 13, width: 'auto' }}>
            <option value={5}>5 mm grid</option>
            <option value={10}>10 mm grid</option>
            <option value={20}>20 mm grid</option>
            <option value={25}>25 mm grid</option>
          </select>
        </div>
      </div>

      <div className="draw-svg-wrap">
        <svg ref={svgRef} className="draw-svg" viewBox={`${VW_X} ${VW_Y} ${VW_W} ${VW_H}`}
          onClick={onCanvasClick} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}
          role="application" aria-label="Interactive drawing canvas">
          {gridLines}

          {/* Coordinate axes ticks labels */}
          <text x={VW_X + 4} y={-4} fill="var(--muted)" fontSize="8" fontFamily="var(--font-mono)">X-</text>
          <text x={VW_X + VW_W - 14} y={-4} fill="var(--muted)" fontSize="8" fontFamily="var(--font-mono)">X+</text>
          <text x={4} y={VW_Y + 10} fill="var(--muted)" fontSize="8" fontFamily="var(--font-mono)">Y+</text>
          <text x={4} y={VW_Y + VW_H - 4} fill="var(--muted)" fontSize="8" fontFamily="var(--font-mono)">Y-</text>

          {/* Existing closed polygon or open polyline */}
          {pts.length > 1 && (isClosed ? (
            <polygon points={toSvgStr(pts)} fill="color-mix(in srgb, currentColor 10%, transparent)"
              stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" style={{ color }} />
          ) : (
            <polyline points={toSvgStr(pts)} fill="none"
              stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          ))}

          {/* Rubber band line to cursor in unclosed polyline mode */}
          {!isClosed && tool === 'polyline' && pts.length > 0 && cursor && (
            <line x1={pts[pts.length - 1][0]} y1={-pts[pts.length - 1][1]} x2={cursor[0]} y2={-cursor[1]}
              stroke={color} strokeWidth="1.5" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          )}

          {/* Rectangle preview during 2nd corner drag */}
          {tool === 'rect' && rectStart && cursor && (
            <polygon points={toSvgStr([
              [Math.min(rectStart[0], cursor[0]), Math.min(rectStart[1], cursor[1])],
              [Math.max(rectStart[0], cursor[0]), Math.min(rectStart[1], cursor[1])],
              [Math.max(rectStart[0], cursor[0]), Math.max(rectStart[1], cursor[1])],
              [Math.min(rectStart[0], cursor[0]), Math.max(rectStart[1], cursor[1])],
            ])} fill="color-mix(in srgb, currentColor 8%, transparent)" stroke={color} strokeWidth="1.5" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" style={{ color }} />
          )}

          {/* Drawn vertices dots */}
          {pts.map((p, i) => (
            <circle key={i} cx={p[0]} cy={-p[1]} r={i === 0 && !isClosed && pts.length >= 3 ? 5 : 3}
              fill={i === 0 && !isClosed && pts.length >= 3 ? 'var(--hot)' : color}
              stroke="var(--surface)" strokeWidth="1" />
          ))}

          {/* First point snap target ring when closable */}
          {!isClosed && pts.length >= 3 && (
            <circle cx={pts[0][0]} cy={-pts[0][1]} r={8} fill="none" stroke="var(--hot)" strokeWidth="1.5" strokeDasharray="2 2" />
          )}

          {/* Cursor target */}
          {cursor && (
            <g transform={`translate(${cursor[0]}, ${-cursor[1]})`}>
              <circle r={4} fill="none" stroke="var(--ink)" strokeWidth="1" />
              <line x1={-6} x2={6} y1={0} y2={0} stroke="var(--ink)" strokeWidth="0.8" />
              <line x1={0} x2={0} y1={-6} y2={6} stroke="var(--ink)" strokeWidth="0.8" />
            </g>
          )}
        </svg>
      </div>

      <div className="draw-status">
        <span>
          {tool === 'polyline' ? (
            isClosed ? `Closed outline with ${pts.length} points. Click on canvas to draw a new shape.` :
              pts.length === 0 ? 'Click to place the first point.' :
              `Placed ${pts.length} point(s). Click next point, or click the start ring / "Close shape" to finish.`
          ) : (
            rectStart ? 'Click opposite corner to complete rectangle.' : 'Click to place the first corner of the rectangle.'
          )}
        </span>
        {cursor && (
          <span style={{ color: 'var(--ink)' }}>X: {cursor[0].toFixed(1)} mm, Y: {cursor[1].toFixed(1)} mm</span>
        )}
      </div>
    </div>
  );
}
