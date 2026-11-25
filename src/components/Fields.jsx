import React from 'react';

export function Num({ label, unit, value, onChange, step = 'any', min, hint, id }) {
  const i = id || 'f-' + label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={i}>{label}</label>
      <div className="ctl">
        <input id={i} type="number" inputMode="decimal" step={step} min={min} value={value} onChange={(e) => onChange(e.target.value)} />
        {unit && <span className="u">{unit}</span>}
      </div>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Text({ label, value, onChange, hint, placeholder, mono = true, id }) {
  const i = id || 'f-' + label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={i}>{label}</label>
      <input id={i} type="text" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} style={mono ? null : { fontFamily: 'var(--font-body)' }} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Select({ label, value, onChange, options, hint, id }) {
  const i = id || 'f-' + label.replace(/\W+/g, '-').toLowerCase();
  return (
    <div className="field">
      <label htmlFor={i}>{label}</label>
      <select id={i} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Check({ label, checked, onChange, hint }) {
  return (
    <div className="field">
      <label className="check" style={{ textTransform: 'none', letterSpacing: 0, fontSize: 15, fontWeight: 500, color: 'var(--ink)' }}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}
