// 默认用文本节点，用户输入不经过 innerHTML，避免注入。
import { icon } from './icons.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    if (Array.isArray(kid)) append(el, kid);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function mount(el, ...kids) {
  clear(el);
  append(el, kids);
  return el;
}

export function avatar(name, tint) {
  return h('div', { class: 'avatar', dataset: { tint: tint || 'indigo' }, 'aria-hidden': 'true' },
    String(name ?? '?').slice(0, 1));
}

export function emptyState(icoName, text, actionLabel, onAction) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-ico' }, icon(icoName, 40, 1.2)),
    h('div', { class: 'muted' }, text),
    actionLabel ? h('button', { class: 'btn btn-primary btn-sm', onclick: onAction }, actionLabel) : null
  );
}

export function toast(message, actionLabel, onAction, ms = 5000) {
  const host = document.getElementById('toasts');
  const node = h('div', { class: 'toast' },
    h('span', { class: 'grow' }, message),
    actionLabel ? h('button', {
      class: 'btn btn-sm',
      onclick: () => { onAction?.(); remove(); },
    }, actionLabel) : null
  );
  host.append(node);
  const timer = setTimeout(remove, ms);
  function remove() {
    clearTimeout(timer);
    node.remove();
  }
  return remove;
}

// 把命中片段原地标红，其余保持纯文本
export function highlightHits(text, hits) {
  const frag = document.createDocumentFragment();
  const sorted = [...hits].filter((x) => x.index >= 0).sort((a, b) => a.index - b.index);
  let cursor = 0;
  for (const hit of sorted) {
    if (hit.index < cursor) continue;
    if (hit.index > cursor) frag.append(document.createTextNode(text.slice(cursor, hit.index)));
    frag.append(h('span', {
      class: 'hit',
      tabindex: '0',
      title: `${hit.label}：${hit.detail}`,
    }, hit.fragment));
    cursor = hit.index + hit.fragment.length;
  }
  if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
  return frag;
}