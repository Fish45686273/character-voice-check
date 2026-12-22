const KEY = 'voice-check-settings';

export const DEFAULTS = {
  theme: 'paper',
  grain: 1,
  laid: 1,
  density: 1,
  separation: 0.12,
  confidence: 0.15,
  window: 3,
};

const listeners = new Set();
let current = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* 存储不可用时用默认 */ }
  return { ...DEFAULTS };
}

export function settings() { return current; }

export function subscribeSettings(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applySettings() {
  const root = document.documentElement;
  root.dataset.theme = current.theme;
  root.style.setProperty('--grain', String(current.grain));
  root.style.setProperty('--laid', String(current.laid));
  root.style.setProperty('--density', String(current.density));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', current.theme === 'paper' ? '#F4F9F8' : '#0C1113');
}

export function updateSettings(patch) {
  current = { ...current, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* 忽略配额 */ }
  applySettings();
  for (const fn of listeners) fn(current);
}

export function resetSettings() {
  current = { ...DEFAULTS };
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* 忽略配额 */ }
  applySettings();
  for (const fn of listeners) fn(current);
}