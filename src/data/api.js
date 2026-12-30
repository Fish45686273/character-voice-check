import * as mock from './mock-api.js';
import { createRealApi } from './real-api.js';

// 由 FastAPI 托管时走真后端；用静态服务器单开前端时退回 mock，界面会明示。
export let api = mock.api;
export let demo = false;
export let mode = 'mock';

const listeners = new Set();
const notify = () => { for (const fn of listeners) fn(); };

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function initBackend() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (res.ok) {
      const info = await res.json();
      if (info?.ok) {
        demo = !!info.demo;
        api = createRealApi(notify);
        mode = 'real';
        return { mode, authRequired: !!info.auth_required, version: info.version };
      }
    }
  } catch { /* 没有后端就用 mock */ }
  mock.subscribe(notify);
  return { mode, authRequired: false };
}

export async function resetToSeed() {
  if (mode === 'real') return api.resetToSeed();
  mock.resetToSeed();
  return { ok: true };
}

export { getToken, setToken } from './real-api.js';