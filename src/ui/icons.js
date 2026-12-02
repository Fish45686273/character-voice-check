// 静态可信标记，不含用户数据。图标一律 currentColor，跟随选中态着色。
const PATHS = {
  rehearsal: '<path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h7A2.5 2.5 0 0 1 15 6.5v4A2.5 2.5 0 0 1 12.5 13H8l-3.4 2.6A.6.6 0 0 1 3.6 15V13A2.5 2.5 0 0 1 3 10.5z"/><path d="M17.5 8H19a2.5 2.5 0 0 1 2.5 2.5v4A2.5 2.5 0 0 1 21 17v2.1a.6.6 0 0 1-1 .5L16.6 17H12a2.5 2.5 0 0 1-2.4-1.8"/>',
  inspect: '<path d="M8 3.5h8a1.5 1.5 0 0 1 1.5 1.5v1H6.5V5A1.5 1.5 0 0 1 8 3.5z"/><path d="M6.5 6H5.2A1.7 1.7 0 0 0 3.5 7.7v11.6A1.7 1.7 0 0 0 5.2 21h13.6a1.7 1.7 0 0 0 1.7-1.7V7.7A1.7 1.7 0 0 0 18.8 6h-1.3"/><path d="M7 13.4l2.3 2.3L15.4 9.6"/>',
  compare: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/>',
  export: '<path d="M13.5 3.5H6.8A1.8 1.8 0 0 0 5 5.3v13.4a1.8 1.8 0 0 0 1.8 1.8h10.4a1.8 1.8 0 0 0 1.8-1.8V9z"/><path d="M13.5 3.5V9H19"/><path d="M12 18v-6"/><path d="M9.4 14.6L12 12l2.6 2.6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  panel: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15.2 15.2L20 20"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  reset: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4.5V10h-5.5"/>',
  scene: '<path d="M3.5 8.5l8.5-4.5 8.5 4.5-8.5 4.5z"/><path d="M3.5 12.5l8.5 4.5 8.5-4.5"/><path d="M3.5 16.5l8.5 4.5 8.5-4.5"/>',
  settings: '<circle cx="12" cy="12" r="3.1"/><path d="M19.4 14.5a1.6 1.6 0 0 0 .33 1.77l.06.06a1.9 1.9 0 1 1-2.7 2.7l-.06-.06a1.6 1.6 0 0 0-1.77-.33 1.6 1.6 0 0 0-.97 1.47V21a1.9 1.9 0 1 1-3.8 0v-.1a1.6 1.6 0 0 0-1.05-1.47 1.6 1.6 0 0 0-1.77.33l-.06.06a1.9 1.9 0 1 1-2.7-2.7l.06-.06a1.6 1.6 0 0 0 .33-1.77 1.6 1.6 0 0 0-1.47-.97H3a1.9 1.9 0 1 1 0-3.8h.1a1.6 1.6 0 0 0 1.47-1.05 1.6 1.6 0 0 0-.33-1.77l-.06-.06a1.9 1.9 0 1 1 2.7-2.7l.06.06a1.6 1.6 0 0 0 1.77.33H9a1.6 1.6 0 0 0 .97-1.47V3a1.9 1.9 0 1 1 3.8 0v.1a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.77-.33l.06-.06a1.9 1.9 0 1 1 2.7 2.7l-.06.06a1.6 1.6 0 0 0-.33 1.77V9a1.6 1.6 0 0 0 1.47.97H21a1.9 1.9 0 1 1 0 3.8h-.1a1.6 1.6 0 0 0-1.5.53z"/>',
};

export function icon(name, size = 20, stroke = 1.6) {
  const span = document.createElement('span');
  span.className = 'ico-svg';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML =
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">` +
    (PATHS[name] ?? '') + '</svg>';
  return span;
}