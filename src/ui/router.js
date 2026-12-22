import { h, mount } from './dom.js';
import { icon } from './icons.js';
import { createCapsule } from './motion/capsule.js';
import { renderRehearsal } from './views/rehearsal.js';
import { renderInspect } from './views/inspect.js';
import { renderCompare } from './views/compare.js';
import { renderExport } from './views/export.js';
import { renderSettings } from './views/settings.js';

export const VIEWS = [
  { id: 'rehearsal', label: '排练', ico: 'rehearsal', render: renderRehearsal },
  { id: 'inspect', label: '体检', ico: 'inspect', render: renderInspect },
  { id: 'compare', label: '指纹', ico: 'compare', render: renderCompare },
  { id: 'export', label: '导出', ico: 'export', render: renderExport },
  { id: 'settings', label: '设置', ico: 'settings', render: renderSettings },
];

export function createRouter({ railItems, dock, capsuleEl, onChange }) {
  let current = VIEWS[0].id;
  const capsule = createCapsule(capsuleEl, railItems);
  const railBtns = new Map();
  const dockBtns = new Map();

  for (const v of VIEWS) {
    const rb = h('button', {
      class: 'rail-btn', role: 'tab', title: v.label,
      'aria-label': v.label, 'aria-selected': String(v.id === current),
      onclick: () => go(v.id),
    }, icon(v.ico, 21), h('span', {}, v.label));
    railBtns.set(v.id, rb);
    railItems.append(rb);

    const db = h('button', {
      class: 'dock-btn', 'aria-label': v.label, 'aria-selected': String(v.id === current),
      onclick: () => go(v.id),
    }, h('span', { class: 'ico' }, icon(v.ico, 21)), h('span', {}, v.label));
    dockBtns.set(v.id, db);
    dock.append(db);
  }

  function go(id) {
    if (!VIEWS.some((v) => v.id === id)) return;
    current = id;
    for (const [k, b] of railBtns) b.setAttribute('aria-selected', String(k === id));
    for (const [k, b] of dockBtns) b.setAttribute('aria-selected', String(k === id));
    capsule.place(railBtns.get(id));
    onChange(id);
  }

  function refreshCapsule() {
    capsule.place(railBtns.get(current), false);
  }

  return { go, current: () => current, view: () => VIEWS.find((v) => v.id === current), refreshCapsule };
}