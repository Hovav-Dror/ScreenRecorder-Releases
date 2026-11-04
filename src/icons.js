// Small, bundled SVGs keep controls consistent across operating systems.
const paths = {
  video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 9 5-3v12l-5-3z"/>',
  capture: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 8h8v8H8z"/>',
  select: '<path d="m5 3 14 9-7 1-3 7z"/>',
  hand: '<path d="M8 12V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-5a2 2 0 0 1 4 0v8c0 5-3 7-7 7-3 0-4-2-6-4l-3-4a2 2 0 0 1 3-2l1 1"/>',
  crop: '<path d="M7 3v14h14M3 7h14v14"/>',
  resize: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 16 8-8M11 8h5v5M8 11v5h5"/>',
  arrow: '<path d="M5 19 19 5M7 5h12v12"/>',
  line: '<path d="M5 19 19 5"/>',
  rectangle: '<rect x="4" y="5" width="16" height="14" rx="1"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8" ry="7"/>',
  text: '<path d="M4 6V4h16v2M12 4v16M8 20h8"/>',
  pen: '<path d="m15 4 5 5-11 11H4v-5zM12 7l5 5M4 20l5-1"/>',
  highlight: '<path d="m13 3 8 8-8 8-8-8zM6 12l6 6-4 3H3v-5zM3 22h15"/><path d="m11 5 8 8"/>',
  blur: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 4v16M12 4v16M16 4v16M4 8h16M4 12h16M4 16h16" opacity=".5"/>',
  redact: '<rect x="4" y="6" width="16" height="12" rx="2" fill="currentColor" stroke="none"/>',
  undo: '<path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m16 4 5 5-5 5M21 9H10a6 6 0 0 0 0 12h3"/>',
  clear: '<path d="M4 7h16M9 3h6l1 4H8zM6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  save: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6"/>',
  open: '<path d="M3 7h7l2-3h9v16H3z"/><path d="m8 14 3-3 5 5 3-3"/>',
  paste: '<path d="M9 5H5v16h14V5h-4"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M8 12h8M8 16h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 8a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1-1.5 3M12 17h.01"/>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4M14 11v6M11 14h6"/>',
  forward: '<path d="m12 3 8 5-8 5-8-5zM4 12l8 5 8-5M4 16l8 5 8-5"/>',
  backward: '<path d="m12 3 8 5-8 5-8-5zM4 12l8 5 8-5M4 16l8 5 8-5"/>',
  visible: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18M6 6h.01M9 6h.01"/>',
  full: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="m9 10 3-3 3 3m-6 4 3 3 3-3"/>',
  check: '<path d="m5 12 4 4L19 6"/>'
};
export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.capture}</svg>`;
}
export function mountIcons(scope = document) {
  scope.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
}
