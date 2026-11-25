# Handoff: CNC Hotwire Tools (continue the build)

Paste this whole file into Antigravity as the first message, with the project folder open. Do the work in the order given under "Next steps". Ask the owner before changing anything listed under "Do not change without asking".

## 1. Who and what

- Owner: Harsh, final-year aeronautical engineering student in Belagavi, India. Comfortable with CAD and engineering maths, a beginner with git and the terminal (Windows). Explain commands in plain language and give one command per line.
- Goal: a complete website for his hot wire foam cutting machine: (a) a wire calculator, (b) a cutting program that turns shapes into G-code.
- Machine: a four-axis hot wire cutter plus a rotary table. Controller: BigTreeTech SKR 1.4 Turbo (five stepper drivers: X, Y, Z, E0, E1). Firmware: **Marlin** (confirmed by the owner; version and the multi-axis configuration are not yet known). Five drivers are enough for X, Y (left tower), two right-tower axes and the rotary, which needs a Marlin build with extra linear axes configured in `Configuration.h`.
- Wire: a spring-tensioned Nichrome, Kanthal or stainless steel wire. Tension about 14 to 15 N, from four door-holder springs (about 7 to 7.5 N each; two in parallel at each end). Measured spring rate about 0.0116 N/mm (307 g at 245 mm and 366 g at 295 mm). The wire is much longer than the heated section: the heated length is between the + and − terminals, and the overall wire length runs to the springs.
- Hosting: free GitHub Pages. Repository: `Harshvardhan2024/CNC_FC_G_Wire_Data_Generator` (public), branch `main`. Live site: `https://harshvardhan2024.github.io/CNC_FC_G_Wire_Data_Generator/`. Before this project the repo held a single `index.html` (the wire generator) and a README.
- Harsh has no paid Claude plan and no API or MCP access, so the work happens by hand-off. Keep documentation good enough that a new session can continue from the repo alone.

## 2. What exists now (all built and passing)

A Vite 5 + React 18 + react-router-dom 6 project with a hash router and relative base, so it works on GitHub Pages without server settings.

- Pages: Home, Cutting and G-code, Wire generator (iframe of `public/generator.html`), How it works.
- Engine (`src/lib/`), tested by 12 Node tests (`npm test`, all passing) and a browser smoke test (all four pages load, G-code is produced, no console errors, no horizontal scroll at 390 px):
  - Inputs: NACA 4-digit, airfoil `.dat` (Selig and Lednicer), DXF, SVG, drawn shapes (rectangle with corner radius, circle, ellipse, polygon, point list).
  - Per-end transform: chord or width, rotation (washout), offset X and Y (sweep and dihedral), start side for non-airfoil shapes.
  - Root and tip pairing: chord stations for two airfoils, corner-to-corner for two copies of one shape, equal arc length otherwise.
  - Tower projection: the wire passes through the root point at z = a and the tip point at z = a + t. `left = root + (root − tip)·a/t`, `right = tip + (tip − root)·(D − a − t)/t`.
  - Kerf compensation (outside, inside, none) by mitre offset with a limit. Straight lead-in and lead-out.
  - Feed: cut speed is the wire speed through the foam, set by the longer profile on each move. The F value is chosen so the controller finishes the move in that time, assuming the controller measures a move by the longer of the two towers' X/Y distances (options for left only, right only, and G93 inverse time).
  - Wire power commands (editable text, `{pwm}` placeholder, default `M106 P0 S{pwm}` and `M107 P0`), heat-up dwell, wire power percent.
  - Rotary: indexed passes (repeat the cut at several angles, wire off while the table turns).
  - Warnings: travel limits and negative axis positions, wire tilt, feed limit, clamped mitres, block longer than tower spacing.
  - Preview: foam profiles, tower paths, wire from the side and from above with a position slider; G-code text, download and copy.
  - Settings are remembered in `localStorage` (`hotwire.cutter.v1`); shape files are not stored.
- Wire generator (`public/generator.html`): single-file tool, previously published. Writes `hotwire.lastResult` to `localStorage` so the cutter's "Use wire power from the generator" button can read the PWM duty.

## 3. Wire model decisions already made (do not regress these)

The owner corrected the model several times. Keep:

1. The spring is dynamic. Wire and spring are in series: `F_hot = max(0, [F0·(Cc + 1/ks) − α·Lh·ΔT] / (Ch + 1/ks))`, with spring rate 0 meaning a constant force.
2. Two lengths: heated length Lh (resistance, current, thermal growth) and overall length Lt (cold stiffness and stretch).
3. Thermal growth applies only to the heated length. Cold stretch uses the overall length.
4. Factor of safety defaults to **tensile** strength at temperature, with yield as an option. (Annealed yield made a 28 AWG wire fail at 44 N, which contradicts what the owner saw on the machine.)
5. Stiffness power off is `AE/L` over the overall length. Stiffness power on is `A / (Lh/E_hot + (Lt − Lh)/E)`, the true stiffness, not force divided by total stretch (that ratio confused the owner).
6. Current comes from a heat balance (Churchill and Chu natural convection plus radiation) at the target temperature. PWM duty is `(V_required / V_supply)²`.
7. Material values are typical datasheet figures, shown as editable. Custom wire types can be added with the + button and are stored in the browser.

## 4. Known limits and not yet tested

- The engine has not been run on the real machine. Feed-rate behaviour of the SKR firmware for four-axis moves is an **assumption** (see section 2). It must be checked against the actual firmware, with the wire off.
- The wire on/off commands, the axis letters (X, Y, Z, A, B), steps per mm and the axis directions are placeholders until the owner confirms the firmware setup.
- Only indexed rotary passes exist. Continuous (lathe-style) rotary cutting is not built.
- Shapes cannot be drawn with the mouse. They are entered as dimensions or as a point list.
- DXF SPLINE entities are approximated through their points. SVG `transform` attributes are ignored.
- Kerf offset can self-intersect on tight inside corners. Only a warning is shown.
- Inside (cavity) cutting turns off the lead-in. A pierce or thread-through entry is not modelled.
- Only the largest-area loop is chosen by default from a DXF or SVG. Multi-loop jobs (several parts in one file) are not sequenced.
- The wire generator is an iframe of the old single-file page, not a React port.
- No automated browser tests are in the repository (the smoke test was a one-off script).

## 5. Next steps (in order)

1. **Set up and verify.** Run `npm install`, `npm test`, `npm run dev`. Click through every page and every control on desktop and at 390 px width. Fix anything broken. Keep the layout accessible (labels, focus rings, contrast in light and dark).
2. **Dry run mode.** Add a checkbox that writes the whole program with the wire off (no wire on command or dwell), for the first test on the machine. Make it prominent.
3. **Machine profiles.** Make Marlin the default preset. Save, load and export the machine settings as a JSON file, and add dialect presets (Marlin, GRBL, Mach3, Klipper) that set the wire commands, header and axis letters. Ask the owner which firmware his SKR runs before choosing the default.
4. **Feed semantics (important for Marlin).** In the default axis mapping X, Y (left tower) and Z (right tower horizontal) are Marlin's primary axes, while the right vertical axis and the rotary are extra axes. Marlin may not count the extra axes when it computes how long a move takes, so the feed may not match the assumption in `engine.js` (longer of the two towers). Research the Marlin source (`planner.cpp`, move distance for extra axes) and check whether G93 is supported. Add a calibration helper: a short generated file with one left-only move and one right-only move at the same F, which the owner times with the wire off, and use the result to set the feed method. Add tests.
   Original text: Research how Marlin (multi-axis build) and Klipper compute the feed of a move with extra axes. Update the default `fwRef` and document it on the How it works page. Add tests.
5. **Project save and load.** Export and import the shape settings and cutter settings as one JSON file, including loaded DXF or SVG outlines.
6. **Drawing canvas.** Let the user draw a polyline or rectangle with clicks, with snapping and a grid, in addition to the existing numeric shapes.
7. **Rotary continuous mode.** Design and add lathe-style cutting (rotating block, wire radial) for fuselages and round parts. Confirm the geometry and G-code with the owner before building it.
8. **Better geometry.** Proper NURBS for DXF splines, SVG transforms, multi-loop sequencing, kerf offset that removes self-intersections, a pierce entry for cavities.
9. **Link the tools.** Suggest cut speed and kerf from the wire temperature and foam (EPS or XPS). Port the wire generator to React components with shared state, keeping every formula in section 3 and its tests.
10. **Preview upgrade.** Animate the wire along the path and add a 3D view.
11. **Tests and checks.** Add Vitest tests for components and Playwright end-to-end tests (load an airfoil, change a setting, download G-code). Add linting. Run them in the GitHub Actions workflow.
12. **Deploy.** Push to `Harshvardhan2024/CNC_FC_G_Wire_Data_Generator`. In Settings, Pages, set Source to GitHub Actions, using `.github/workflows/deploy.yml`. Confirm the live URL works, including the generator iframe and the downloads.

## 6. Rules for working with the owner

- Do not change without asking: the wire model in section 3, the default machine values (firmware, axes, steps per mm, wire commands), and anything that deletes files in his repositories.
- Never claim the G-code is safe to run. Say what was tested and what was not.
- Explain git steps in plain language, one command per line. He keeps other projects (a portfolio and a React wing designer) in other folders; never run git commands outside this project's folder.
- Keep writing in plain, simple English with correct grammar and punctuation.
- Report what changed and what was verified at the end of each step.
