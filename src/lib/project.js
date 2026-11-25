import { DEFAULT_SETTINGS } from './engine.js';

export const newSpec = (size, ox) => ({
  source: 'naca', naca: '2412', datText: '', datName: '', loops: [], loopIndex: 0, fileName: '', fileWarn: [], fileError: '',
  drawn: { type: 'rect', w: 100, h: 50, r: 0, d: 50, n: 6, points: '0 0\n50 0\n50 30\n0 30' },
  tf: { size, rotation: 0, ox, oy: 0, startAt: 'right' },
});

export const DEFAULT_ROOT = newSpec(200, 0);
export const DEFAULT_TIP = newSpec(120, 40);

export function exportProjectJson({ S, root, tip, same }) {
  const project = {
    format: 'cnc-hotwire-project-v1',
    version: 1,
    savedAt: new Date().toISOString(),
    same: same !== false,
    settings: { ...S },
    root: {
      source: root.source,
      naca: root.naca,
      datText: root.datText || '',
      datName: root.datName || '',
      loops: root.loops || [],
      loopIndex: root.loopIndex || 0,
      fileName: root.fileName || '',
      fileWarn: root.fileWarn || [],
      fileError: root.fileError || '',
      drawn: { ...(root.drawn || {}) },
      tf: { ...(root.tf || {}) },
    },
    tip: {
      source: tip.source,
      naca: tip.naca,
      datText: tip.datText || '',
      datName: tip.datName || '',
      loops: tip.loops || [],
      loopIndex: tip.loopIndex || 0,
      fileName: tip.fileName || '',
      fileWarn: tip.fileWarn || [],
      fileError: tip.fileError || '',
      drawn: { ...(tip.drawn || {}) },
      tf: { ...(tip.tf || {}) },
    },
  };
  return JSON.stringify(project, null, 2) + '\n';
}

export function parseProjectJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('The file is not valid JSON.');
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Project file must contain a JSON object.');
  }

  if (data.format === 'cnc-hotwire-machine-v1') {
    throw new Error('This file contains machine settings, not a full project. Use "Load machine JSON" in section 2 (Machine).');
  }

  if (!data.settings && !data.root && !data.S) {
    throw new Error('No project settings or shape definitions were found in this file.');
  }

  const rawS = data.settings || data.S || {};
  const S = { ...DEFAULT_SETTINGS, ...rawS };
  const same = data.same !== false;

  const normalizeSpec = (spec, fallback) => {
    if (!spec || typeof spec !== 'object') return fallback;
    return {
      source: spec.source || fallback.source,
      naca: spec.naca !== undefined ? String(spec.naca) : fallback.naca,
      datText: typeof spec.datText === 'string' ? spec.datText : '',
      datName: typeof spec.datName === 'string' ? spec.datName : '',
      loops: Array.isArray(spec.loops) ? spec.loops : [],
      loopIndex: Number(spec.loopIndex) || 0,
      fileName: typeof spec.fileName === 'string' ? spec.fileName : '',
      fileWarn: Array.isArray(spec.fileWarn) ? spec.fileWarn : [],
      fileError: typeof spec.fileError === 'string' ? spec.fileError : '',
      drawn: { ...fallback.drawn, ...(spec.drawn || {}) },
      tf: { ...fallback.tf, ...(spec.tf || {}) },
    };
  };

  const root = normalizeSpec(data.root, DEFAULT_ROOT);
  const tip = normalizeSpec(data.tip, DEFAULT_TIP);

  return { S, root, tip, same };
}
