import React, { useState, useRef, useEffect, useMemo } from 'react';
import { bbox } from '../lib/geometry.js';

export default function ThreeDView({
  settings,
  preview,
  currentIndex = 0,
}) {
  const [yaw, setYaw] = useState(-35); // rotation around vertical axis (deg)
  const [pitch, setPitch] = useState(25); // tilt angle (deg)
  const [zoom, setZoom] = useState(1.0);
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, yaw: 0, pitch: 0 });

  if (!preview || !preview.seq || !preview.seq.length) return null;

  const D = Number(settings.towerDistance) || 600;
  const a = Number(settings.blockStart) || 200;
  const t = Number(settings.blockThickness) || 100;
  const bTip = a + t;

  // Bounding box of foam and tower moves to center the model
  const allPts = preview.root.concat(preview.tip).concat(preview.left).concat(preview.right);
  const bb = bbox(allPts);
  const cx = (bb.x0 + bb.x1) / 2;
  const cy = (bb.y0 + bb.y1) / 2;
  const cz = D / 2;
  const maxSpan = Math.max(bb.w, bb.h, D) || 1;

  // 3D rotation projection: translates center to (0,0,0), rotates, and projects to 2D
  const radYaw = (yaw * Math.PI) / 180;
  const radPitch = (pitch * Math.PI) / 180;
  const cosY = Math.cos(radYaw), sinY = Math.sin(radYaw);
  const cosP = Math.cos(radPitch), sinP = Math.sin(radPitch);

  const project = (x, y, z) => {
    // Translate relative to center
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;

    // Yaw around Y (up)
    const x1 = dx * cosY - dz * sinY;
    const z1 = dx * sinY + dz * cosY;

    // Pitch around X
    const y2 = dy * cosP - z1 * sinP;
    const z2 = dy * sinP + z1 * cosP;

    // Orthographic projection with scaling
    const scale = (260 / maxSpan) * zoom;
    const px = 300 + x1 * scale;
    const py = 220 - y2 * scale; // flip Y for screen coordinates
    return [px, py, z2];
  };

  // Drag to rotate handlers
  const onPointerDown = (e) => {
    isDragging.current = true;
    dragStart.current = { x: e.clientX, y: e.clientY, yaw, pitch };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!isDragging.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setYaw(((dragStart.current.yaw + dx * 0.6 + 180) % 360) - 180);
    setPitch(Math.max(-85, Math.min(85, dragStart.current.pitch + dy * 0.6)));
  };

  const onPointerUp = (e) => {
    isDragging.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
  };

  // Wire at current position
  const curIdx = Math.min(currentIndex, preview.seq.length - 1);
  const curLeft = preview.left[curIdx] || [0, 0];
  const curRight = preview.right[curIdx] || [0, 0];

  const pWireL = project(curLeft[0], curLeft[1], 0);
  const pWireR = project(curRight[0], curRight[1], D);

  // Tower planes (Z = 0 and Z = D)
  const twL = [
    project(bb.x0 - 20, bb.y0 - 20, 0),
    project(bb.x1 + 20, bb.y0 - 20, 0),
    project(bb.x1 + 20, bb.h + bb.y0 + 20, 0),
    project(bb.x0 - 20, bb.h + bb.y0 + 20, 0),
  ];
  const twR = [
    project(bb.x0 - 20, bb.y0 - 20, D),
    project(bb.x1 + 20, bb.y0 - 20, D),
    project(bb.x1 + 20, bb.h + bb.y0 + 20, D),
    project(bb.x0 - 20, bb.h + bb.y0 + 20, D),
  ];

  // Foam Block prism (Z = a to Z = bTip)
  const foamBox = [
    project(bb.x0, bb.y0, a), project(bb.x1, bb.y0, a), project(bb.x1, bb.y1, a), project(bb.x0, bb.y1, a),
    project(bb.x0, bb.y0, bTip), project(bb.x1, bb.y0, bTip), project(bb.x1, bb.y1, bTip), project(bb.x0, bb.y1, bTip),
  ];

  // Helper to format polygon / polyline points
  const toPts = (pts3D) => pts3D.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

  // Projected 3D paths
  const root3D = preview.root.map((p) => project(p[0], p[1], a));
  const tip3D = preview.tip.map((p) => project(p[0], p[1], bTip));
  const left3D = preview.left.map((p) => project(p[0], p[1], 0));
  const right3D = preview.right.map((p) => project(p[0], p[1], D));

  return (
    <div className="plot" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16, color: 'var(--ink)' }}>3D Machine & Toolpath View</h3>
        <div className="btnrow" style={{ fontSize: 12 }}>
          <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => { setYaw(-35); setPitch(25); setZoom(1.0); }}>
            Isometric
          </button>
          <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => { setYaw(0); setPitch(0); }}>
            Front (XY)
          </button>
          <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => { setYaw(-90); setPitch(0); }}>
            Side (YZ)
          </button>
          <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => { setYaw(0); setPitch(90); }}>
            Top (XZ)
          </button>
          <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => setZoom((z) => Math.min(2.5, z * 1.2))}>
            + Zoom
          </button>
          <button type="button" className="btn" style={{ minHeight: 28, padding: '2px 8px', fontSize: 12 }} onClick={() => setZoom((z) => Math.max(0.5, z / 1.2))}>
            − Zoom
          </button>
        </div>
      </div>

      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        style={{
          border: '1px solid var(--line)',
          borderRadius: 6,
          background: 'var(--surface)',
          touchAction: 'none',
          cursor: 'grab',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox="0 0 600 440"
          role="img"
          aria-label="3D hotwire cutter interactive view"
          style={{ display: 'block', width: '100%', height: 'auto', maxHeight: 420 }}
        >
          {/* Machine base rails connecting towers at bottom */}
          <line x1={twL[0][0]} y1={twL[0][1]} x2={twR[0][0]} y2={twR[0][1]} stroke="var(--line-strong)" strokeWidth="1.5" strokeDasharray="3 3" />
          <line x1={twL[1][0]} y1={twL[1][1]} x2={twR[1][0]} y2={twR[1][1]} stroke="var(--line-strong)" strokeWidth="1.5" strokeDasharray="3 3" />

          {/* Left Tower Plane Boundary (Z = 0) */}
          <polygon points={toPts(twL)} fill="none" stroke="var(--cold)" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.6" />
          <text x={twL[3][0] + 4} y={twL[3][1] - 4} fill="var(--cold)" fontSize="11" fontFamily="var(--font-mono)">
            Left Tower (Z=0)
          </text>

          {/* Right Tower Plane Boundary (Z = D) */}
          <polygon points={toPts(twR)} fill="none" stroke="var(--hot)" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.6" />
          <text x={twR[3][0] + 4} y={twR[3][1] - 4} fill="var(--hot)" fontSize="11" fontFamily="var(--font-mono)">
            Right Tower (Z={D}mm)
          </text>

          {/* Foam Block 3D Box (Z = a to Z = a+t) */}
          <polygon points={toPts([foamBox[0], foamBox[1], foamBox[2], foamBox[3]])} fill="color-mix(in srgb, var(--ink) 5%, transparent)" stroke="var(--line-strong)" strokeWidth="1" />
          <polygon points={toPts([foamBox[4], foamBox[5], foamBox[6], foamBox[7]])} fill="color-mix(in srgb, var(--ink) 5%, transparent)" stroke="var(--line-strong)" strokeWidth="1" />
          <line x1={foamBox[0][0]} y1={foamBox[0][1]} x2={foamBox[4][0]} y2={foamBox[4][1]} stroke="var(--line-strong)" strokeWidth="1" />
          <line x1={foamBox[1][0]} y1={foamBox[1][1]} x2={foamBox[5][0]} y2={foamBox[5][1]} stroke="var(--line-strong)" strokeWidth="1" />
          <line x1={foamBox[2][0]} y1={foamBox[2][1]} x2={foamBox[6][0]} y2={foamBox[6][1]} stroke="var(--line-strong)" strokeWidth="1" />
          <line x1={foamBox[3][0]} y1={foamBox[3][1]} x2={foamBox[7][0]} y2={foamBox[7][1]} stroke="var(--line-strong)" strokeWidth="1" />
          <text x={foamBox[0][0] + 4} y={foamBox[0][1] + 14} fill="var(--muted)" fontSize="10" fontFamily="var(--font-mono)">
            Foam Block ({t}mm)
          </text>

          {/* Left Tower Toolpath */}
          <polyline points={toPts(left3D)} fill="none" stroke="var(--cold)" strokeWidth="1.2" opacity="0.6" />

          {/* Right Tower Toolpath */}
          <polyline points={toPts(right3D)} fill="none" stroke="var(--hot)" strokeWidth="1.2" opacity="0.6" />

          {/* Root Cut Profile on Foam Face 1 */}
          <polygon points={toPts(root3D)} fill="color-mix(in srgb, var(--cold) 10%, transparent)" stroke="var(--cold)" strokeWidth="2" />

          {/* Tip Cut Profile on Foam Face 2 */}
          <polygon points={toPts(tip3D)} fill="color-mix(in srgb, var(--hot) 10%, transparent)" stroke="var(--hot)" strokeWidth="2" />

          {/* The Active Wire Line in 3D */}
          <line
            x1={pWireL[0]}
            y1={pWireL[1]}
            x2={pWireR[0]}
            y2={pWireR[1]}
            stroke="var(--hot)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Left wire point */}
          <circle cx={pWireL[0]} cy={pWireL[1]} r="4" fill="var(--cold)" />
          {/* Right wire point */}
          <circle cx={pWireR[0]} cy={pWireR[1]} r="4" fill="var(--hot)" />
        </svg>

        <div style={{ position: 'absolute', bottom: 8, left: 10, font: '500 11px var(--font-mono)', color: 'var(--muted)', pointerEvents: 'none' }}>
          Drag mouse / touch to rotate 3D view (Yaw: {Math.round(yaw)}°, Pitch: {Math.round(pitch)}°)
        </div>
      </div>

      <div className="legend" style={{ marginTop: 8 }}>
        <span><i style={{ background: 'var(--cold)' }} />Left Tower & Root Profile (Z={a}mm)</span>
        <span><i style={{ background: 'var(--hot)' }} />Right Tower & Tip Profile (Z={bTip}mm)</span>
        <span><i style={{ background: 'var(--line-strong)' }} />Foam Block Boundaries</span>
        <span style={{ fontWeight: 600 }}><i style={{ background: 'var(--hot)', height: 5 }} />Active Hotwire Line</span>
      </div>
    </div>
  );
}
