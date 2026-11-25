# CNC Hotwire Tools

A React + Vite website for a four-axis hot wire foam cutter with a rotary table.

- **Home**: links to the tools.
- **Cutting and G-code** (`/#/cutter`): load or draw a root and a tip profile, set the machine and cut, preview both towers, download G-code.
- **Wire generator** (`/#/generator`): wire stiffness, stress, factor of safety, resistance and safe current. It is the original single-file tool, embedded unchanged from `public/generator.html`. It saves its latest result in `localStorage` (`hotwire.lastResult`) so the cutter can read the wire power.
- **How it works** (`/#/about`): the model, the assumptions and a first-cut checklist.

## Run it

```
npm install
npm run dev        # http://localhost:5173
npm test           # engine tests (node --test)
npm run build      # output in dist/
npm run preview    # serve dist/ locally
```

The site uses a hash router and `base: './'`, so the contents of `dist/` work from any folder or from GitHub Pages without extra setup. Opening `dist/index.html` straight from disk does not work in most browsers (module scripts); serve it instead.

## Deploy to GitHub Pages

1. Push this project to the repository (`main` branch).
2. In the repository: Settings, Pages, Source: **GitHub Actions**.
3. `.github/workflows/deploy.yml` runs the tests, builds and publishes.

Or without Actions: run `npm run build` and upload the *contents* of `dist/` to the repository root (replacing the old `index.html`), with Pages set to Deploy from a branch, `main`, `/ (root)`.

## Code map

```
src/lib/geometry.js   loops, offset (kerf), resampling, bulge arcs
src/lib/airfoil.js    .dat (Selig and Lednicer) reader, NACA 4-digit, cosine chord stations
src/lib/dxf.js        DXF reader (LINE, ARC, CIRCLE, ELLIPSE, LWPOLYLINE, POLYLINE, SPLINE approx)
src/lib/svg.js        SVG reader (path incl. curves and arcs, rect, circle, ellipse, polygon, polyline, line)
src/lib/shapes.js     drawn shapes, source resolution, root/tip pairing with point correspondence
src/lib/engine.js     tower projection, kerf, lead-in, feed, rotary passes, G-code writer, warnings
src/pages/            Home, Cutter, Generator, About
src/components/       Plot (SVG), ShapePanel, Fields
tests/engine.test.js  12 tests for the engine
public/generator.html the original wire generator
```

See `ANTIGRAVITY_HANDOFF.md` for the full history, decisions and the list of next steps.
