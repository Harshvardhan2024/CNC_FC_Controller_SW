import React, { useEffect } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Cutter from './pages/Cutter.jsx';
import Generator from './pages/Generator.jsx';
import About from './pages/About.jsx';

function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

export default function App() {
  return (
    <div className="site">
      <ScrollTop />
      <header className="topbar">
        <div className="wrap topbar-in">
          <NavLink to="/" className="brand" end>
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-name">CNC Hotwire Tools</span>
          </NavLink>
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/cutter">Cutting and G-code</NavLink>
            <NavLink to="/generator">Wire generator</NavLink>
            <NavLink to="/about">How it works</NavLink>
          </nav>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/cutter" element={<Cutter />} />
          <Route path="/generator" element={<Generator />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
      <footer className="foot">
        <div className="wrap">
          <p>Typical material values and a simplified machine model. Always test a new G-code file with the wire off and a scrap block before cutting.</p>
        </div>
      </footer>
    </div>
  );
}
