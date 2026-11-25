import React from 'react';
import { Link } from 'react-router-dom';

export default function Home() {
  return (
    <div className="wrap">
      <section className="hero">
        <h1>Hot wire foam cutting,<br />from wire to G-code</h1>
        <p>Check that your wire holds up at cutting temperature, then turn an airfoil, a drawing or a simple shape into G-code for a four-axis hot wire cutter with a rotary table.</p>
      </section>

      <div className="cards">
        <Link to="/cutter" className="card">
          <h2>Cutting and G-code</h2>
          <p>Load airfoil .dat, DXF or SVG files or draw a shape. Set the machine and cut, preview the wire paths on both towers and download the G-code.</p>
          <span className="go">Open the cutting tool</span>
        </Link>
        <Link to="/generator" className="card">
          <h2>Wire generator</h2>
          <p>Stiffness, stress, factor of safety, resistance and safe current range for Nichrome, Kanthal and stainless steel wire, with Excel and CSV downloads.</p>
          <span className="go">Open the wire generator</span>
        </Link>
        <Link to="/about" className="card">
          <h2>How it works</h2>
          <p>The wire model, how the cutter maps a shape onto two towers, how feed rate is set, and a checklist for the first test cut.</p>
          <span className="go">Read how it works</span>
        </Link>
      </div>

      <section className="sec">
        <h2>A typical workflow</h2>
        <ol className="steps">
          <li><strong>Pick the wire.</strong> Use the wire generator to find the current and power that bring your wire to cutting temperature without overloading it.</li>
          <li><strong>Describe the part.</strong> Load a root profile and a tip profile, or one shape for a straight cut.</li>
          <li><strong>Describe the machine.</strong> Tower spacing, block position, travel and axis names.</li>
          <li><strong>Preview.</strong> Check both tower paths and the wire at any point along the cut.</li>
          <li><strong>Download and test.</strong> Run it with the wire off first, then on scrap foam.</li>
        </ol>
      </section>
    </div>
  );
}
