export const MACHINE_PRESETS = {
  marlin: {
    id: 'marlin',
    name: 'Marlin (SKR 1.4 Turbo)',
    status: 'unverified placeholder',
    note: 'Default placeholder for SKR 1.4 Turbo. Verify axis letters, steps per mm, and fan/wire pin against your Configuration.h and wiring.',
    patch: {
      firmware: 'marlin',
      axisLX: 'X', axisLY: 'Y', axisRX: 'Z', axisRY: 'A', axisRot: 'B',
      wireOn: 'M106 P0 S{pwm}', wireOff: 'M107 P0', pwmMax: 255,
      header: 'G21 ; millimetres\nG90 ; absolute positioning',
      footer: '',
    },
  },
  grbl: {
    id: 'grbl',
    name: 'GRBL (multi-axis)',
    status: 'untested',
    note: 'Standard GRBL spindle/PWM commands (M3 S{pwm} / M5, 0 to 1000). Untested on hardware.',
    patch: {
      firmware: 'grbl',
      axisLX: 'X', axisLY: 'Y', axisRX: 'Z', axisRY: 'A', axisRot: 'B',
      wireOn: 'M3 S{pwm}', wireOff: 'M5', pwmMax: 1000,
      header: 'G21 ; millimetres\nG90 ; absolute positioning',
      footer: 'M5 ; wire off',
    },
  },
  mach3: {
    id: 'mach3',
    name: 'Mach3',
    status: 'untested',
    note: 'Standard Mach3 spindle/PWM commands (M3 S{pwm} / M5, 0 to 100). Untested on hardware.',
    patch: {
      firmware: 'mach3',
      axisLX: 'X', axisLY: 'Y', axisRX: 'Z', axisRY: 'A', axisRot: 'B',
      wireOn: 'M3 S{pwm}', wireOff: 'M5', pwmMax: 100,
      header: 'G21 ; millimetres\nG90 ; absolute positioning\nG94 ; units per minute',
      footer: 'M5 ; wire off\nM30 ; end of program',
    },
  },
  klipper: {
    id: 'klipper',
    name: 'Klipper',
    status: 'untested',
    note: 'Standard Klipper fan PWM commands (M106 S{pwm} / M107, 0 to 255). Untested on hardware.',
    patch: {
      firmware: 'klipper',
      axisLX: 'X', axisLY: 'Y', axisRX: 'Z', axisRY: 'A', axisRot: 'B',
      wireOn: 'M106 S{pwm}', wireOff: 'M107', pwmMax: 255,
      header: 'G21 ; millimetres\nG90 ; absolute positioning',
      footer: 'M107 ; wire off',
    },
  },
};

export const MACHINE_KEYS = [
  'firmware',
  'towerDistance', 'blockStart', 'blockThickness', 'originX', 'originY', 'maxTilt',
  'travelLX', 'travelLY', 'travelRX', 'travelRY',
  'axisLX', 'axisLY', 'axisRX', 'axisRY', 'axisRot',
  'invLX', 'invLY', 'invRX', 'invRY',
  'travelFeed', 'maxFeed', 'fwRef', 'inverseTime',
  'pwmMax', 'wireOn', 'wireOff', 'header', 'footer',
  'rotary', 'passes', 'step', 'rotStart', 'rotFeed', 'rotTurns', 'rotOverlap', 'rotDirection', 'rotCenterX', 'rotCenterY',
];

export function applyPreset(settings, presetId) {
  const preset = MACHINE_PRESETS[presetId];
  if (!preset) return settings;
  return { ...settings, ...preset.patch };
}

export function exportMachineJson(settings) {
  const out = {};
  for (const k of MACHINE_KEYS) {
    if (k in settings) out[k] = settings[k];
  }
  return JSON.stringify({ format: 'cnc-hotwire-machine-v1', settings: out }, null, 2) + '\n';
}

export function parseMachineJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('The file is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The machine file must contain a JSON object.');
  }
  const src = data.settings && typeof data.settings === 'object' ? data.settings : data;
  const patch = {};
  let count = 0;
  for (const k of MACHINE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(src, k)) {
      patch[k] = src[k];
      count++;
    }
  }
  if (!count) throw new Error('No machine settings were found in this file.');
  return patch;
}
