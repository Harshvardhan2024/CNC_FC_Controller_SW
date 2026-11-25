import React from 'react';
import { Link } from 'react-router-dom';

export default function About() {
  return (
    <div className="wrap">
      <div className="pagehead">
        <h1 style={{ fontSize: 'clamp(32px,5vw,48px)' }}>How it works</h1>
        <p>What each tool calculates, the simplifications behind it, and how to run the first test cut safely.</p>
      </div>

      <div className="prose">
        <div className="callout">
          <strong>Before the first cut.</strong> The G-code is generated from a simplified model. Run it with the wire off and the foam removed first, watch both towers move together, then cut scrap foam with a low wire power.
        </div>

        <h2>The wire generator</h2>
        <p>The generator works out what happens to a spring-tensioned wire when it heats up.</p>
        <ul>
          <li><strong>Area and resistance.</strong> <code>A = πd²/4</code> and <code>R = ρL<sub>h</sub>/A</code> over the heated length between the positive and negative terminals. Resistivity rises with temperature.</li>
          <li><strong>Stiffness.</strong> Power off, <code>K = AE/L</code> over the overall wire length. Power on, the same formula with the lower modulus of the hot wire in the heated section.</li>
          <li><strong>Tension.</strong> The wire and the spring are in series. When the heated section grows by <code>αL<sub>h</sub>ΔT</code> the spring relaxes, so the tension falls a little.</li>
          <li><strong>Stress and factor of safety.</strong> <code>σ = F/A</code>, compared with tensile or yield strength at that temperature.</li>
          <li><strong>Current.</strong> From a heat balance of the wire against natural convection and radiation at the target temperature. PWM duty is the share of full supply power needed.</li>
        </ul>
        <p>Material values are typical datasheet figures. Enter the numbers for your own spool for real work. <Link to="/generator">Open the generator.</Link></p>

        <h2>The cutting tool</h2>
        <h3>Two profiles, two towers</h3>
        <p>A hot wire is a straight line between two towers. To cut a shape on the root face and a different shape on the tip face, the wire has to pass through a point on each face at the same moment. The tool picks matching points on the root and tip profiles, extends the straight line through each pair out to the tower planes, and writes those tower positions as X/Y and Z/A moves.</p>
        <div className="formula">left = root + (root − tip) · a / t<br />right = tip + (tip − root) · (D − a − t) / t</div>
        <p>Here D is the distance between towers, a is the distance from the left tower to the root face and t is the block thickness. A block close to one tower makes that tower move less and the far one more, so very thin blocks far from a tower give large tower moves.</p>

        <h3>Matching the two profiles</h3>
        <ul>
          <li>Two airfoils are matched at the same chord positions, so the leading edges and trailing edges meet.</li>
          <li>Two copies of the same drawn or imported shape keep their corners and match corner to corner.</li>
          <li>Any other pair is matched by equal fractions of the outline length.</li>
        </ul>

        <h3>Kerf, cavities and pierce entries</h3>
        <p>The hot wire melts a gap wider than the wire. For an outside cut the path is moved outward by half the kerf, in both planes. Tight inside corners are protected by automatic self-intersection removal so offset paths do not form inverted loops.</p>
        <p>For inside cavity cuts (such as lightening holes or spar pass-throughs), the tool generates an automated pierce entry. The wire moves with heat off to a pierce hole inside the cavity (automatic centroid or user coordinates), dwells to heat the wire, cuts in to the cavity perimeter, finishes the loop, and exits along the same slit back to the pierce hole.</p>

        <h3>Multi-loop sequencing</h3>
        <p>DXF and SVG drawings with multiple closed loops can be sequenced automatically. Standard CNC ordering cuts internal cavities first while the stock block is fully rigid, and cuts the outer perimeter last so the finished part separates cleanly at the end of the job.</p>

        <h3>CAD import: NURBS splines and SVG transforms</h3>
        <ul>
          <li><strong>DXF NURBS evaluation:</strong> DXF <code>SPLINE</code> entities are evaluated using true De Boor rational B-spline (NURBS) mathematics across knot vectors, preserving the exact design curves rather than simple polygon approximations.</li>
          <li><strong>SVG transform hierarchy:</strong> Standard SVG affine transforms (<code>translate</code>, <code>scale</code>, <code>rotate</code>, <code>matrix</code>, <code>skew</code>) are composed hierarchically across <code>&lt;g&gt;</code> groups and shape elements.</li>
        </ul>

        <h3>Feed rate and multi-axis firmware semantics</h3>
        <p>You set the cut speed as the speed of the wire through the foam. On a tapered cut the larger profile limits it, because the wire has to cover more distance on that face. Each move is then given the feed rate that makes the controller finish it in that time.</p>
        <p>Controllers differ in how they calculate the duration of a multi-axis move (G94 units-per-minute mode):</p>
        <ul>
          <li><strong>Marlin motion planner (<code>planner.cpp</code>):</strong> Standard Marlin calculates movement vector distance using Cartesian axes: <code>distance = &radic;(dX&sup2; + dY&sup2; + dZ&sup2;)</code>. On a 4-axis hotwire cutter running on an SKR 1.4 Turbo, the left tower uses X and Y, while the right tower uses Z and A (or E0/E1 mapped as extra linear axes). If Marlin does not include the extra 4th axis (<code>A</code>) in its Euclidean distance calculation, a move with large motion on the right vertical axis may execute in the time calculated for the smaller XYZ motion, causing the wire to move faster than intended.</li>
          <li><strong>Klipper:</strong> Klipper synchronizes all secondary steppers to the primary toolhead (XYZ) duration. If a move has minimal XYZ displacement but large secondary axis displacement, motion limits on the extra steppers or velocity capping will take effect.</li>
          <li><strong>Inverse time feed (G93):</strong> In G93 mode, the <code>F</code> word specifies <code>1 / time_in_minutes</code> for that exact move. The firmware does not need to guess or compute multi-axis distance: it simply executes the move across all coordinated axes in <code>1 / F</code> minutes. In Marlin, this requires enabling <code>INVERSE_TIME_FEED_RATE</code> in <code>Configuration_adv.h</code>.</li>
        </ul>
        <p>The cutting tool defaults to <strong>The longer of the two towers</strong> (<code>fwRef: 'max'</code>). Use the built-in <strong>Feed calibration helper</strong> in the cutting page to generate a short wire-off test file, time each tower's movement with a stopwatch, and verify whether your firmware handles both towers symmetrically.</p>

        <h3>Rotary table</h3>
        <p>The cutting tool supports two rotary cutting modes for 4-axis plus rotary table configurations:</p>
        <ul>
          <li><strong>Indexed passes:</strong> Repeats the 2D cut profile at several discrete table angles (e.g. 4, 8, or 12 passes for faceted fuselages or polygonal spars). The wire turns off while the table rotates to each index position.</li>
          <li><strong>Continuous lathe-style cutting:</strong> The foam workpiece turns continuously on the rotary table (axis B) while the wire cuts radially to peel the surface of revolution. Tapered fuselages, nose cones, and nacelles are produced by pairing different root and tip radii. Lead-in and lead-out moves safely enter and exit the foam, and a configurable overlap ensures a smooth, ridge-free seam.</li>
        </ul>

        <h3>Wire power</h3>
        <p>The wire on and off commands are editable text. They default to <code>M106 P0 S&#123;pwm&#125;</code> and <code>M107 P0</code>, which drive the first fan output of a Marlin-style board. Use the commands that switch your wire's MOSFET. The duty can come from the wire generator.</p>

        <h2>Setting up your SKR 1.4 Turbo</h2>
        <ul>
          <li>The board has five stepper drivers, which is enough for two tower axes pairs plus a rotary table.</li>
          <li>The default axis names are X and Y for the left tower, Z and A for the right tower and B for the rotary. Change them in the machine settings to match your firmware configuration.</li>
          <li>Set steps per mm for each axis in the firmware, and the rotary axis in steps per degree.</li>
          <li>Use the invert checkboxes if an axis moves the wrong way. The right tower often needs one axis inverted.</li>
        </ul>

        <h2>Test checklist</h2>
        <ol>
          <li>Home the machine and check the axis directions with small manual moves.</li>
          <li>Set the origin so every axis stays within its travel.</li>
          <li>Run the file with the wire off and no foam. Watch that both towers start and finish each move together.</li>
          <li>Cut a scrap block at low power and measure the result. Adjust the kerf.</li>
          <li>Raise the wire power only until the cut is clean.</li>
        </ol>

        <h2>Limits of the model</h2>
        <ul>
          <li>The wire is treated as perfectly straight between the towers. A real wire bows slightly when it cuts, which rounds tight corners.</li>
          <li>The kerf is a fixed number. It changes with wire temperature and speed, so measure it on your foam.</li>
          <li>Offsetting sharp inside corners can overlap. The tool warns when a mitre had to be limited.</li>
          <li>Material properties are typical values, not certified data.</li>
        </ul>
      </div>
    </div>
  );
}
