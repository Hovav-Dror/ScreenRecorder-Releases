import { clamp, rectangle } from './geometry.js';
import { History, bounds, transform, defaults, outputSize, validateSize, cropState, constrain, hitTest, convertHighlight } from './editor-model.js';
import { renderImage, textMetrics } from './editor-render.js';
import { setupImports, blobDataURL } from './editor-import.js';
import { mountIcons } from './icons.js';

const $ = selector => document.querySelector(selector);
const canvas = $('#image'), overlay = $('#interaction'), surface = $('#surface'), viewport = $('#viewport');
const ui = overlay.getContext('2d');
const names = { select: 'Select', hand: 'Hand', crop: 'Crop', arrow: 'Arrow', line: 'Line', rectangle: 'Rectangle', ellipse: 'Ellipse', text: 'Text', pen: 'Pen', highlight: 'Highlighter', blur: 'Blur', redact: 'Redact' };
const descriptions = {
  select: 'Choose an annotation to move, resize, or restyle it.', hand: 'Drag to explore the image at any zoom level.',
  crop: 'Keep exactly the part you need. Preview before applying.', arrow: 'Point to what matters. Hold Shift to snap the angle.',
  line: 'Draw a line. Hold Shift for a straight horizontal, vertical, or diagonal line.',
  rectangle: 'Frame a detail, or add a translucent fill. Hold Shift for a square.',
  ellipse: 'Circle a detail, or add a translucent fill. Hold Shift for a circle.',
  text: 'Click to add text. Double-click existing text to edit it.', pen: 'Draw a freehand mark. Hold Shift for a straight stroke.',
  highlight: 'Sweep over text or details with a transparent marker.', blur: 'Soften a region of the image.',
  redact: 'Cover a region with a fully opaque black block.'
};
const swatches = [
  ['#facc15', 'Yellow'], ['#fb923c', 'Orange'], ['#ef4444', 'Red'], ['#ec4899', 'Pink'], ['#a855f7', 'Purple'], ['#6366f1', 'Indigo'],
  ['#3b82f6', 'Blue'], ['#06b6d4', 'Cyan'], ['#14b8a6', 'Teal'], ['#22c55e', 'Green'], ['#ffffff', 'White'], ['#151b2c', 'Black']
];
let image, history, state, selected = null, draft = null, cropDraft = null, gesture = null;
let tool = 'select', zoom = 1, autoFit = true, spaceDown = false, textPoint, textId, resizeBase, busyImport = false, exported = null;
const preferences = new Map();
const styleFor = type => preferences.get(type) || defaults(type);
const current = () => state?.objects.find(object => object.id === selected);
const effectiveType = () => current()?.type || tool;
const scale = () => { const size = outputSize(state); return { x: size.w / state.crop.w, y: size.h / state.crop.h }; };
function status(text, error = false) { $('#status').textContent = text; $('#status').dataset.error = String(error); }
function commit() { history.commit(state); render(); }
// Work counts as saved when the current history state matches the last copied or saved one.
const signature = () => JSON.stringify(history.states[history.index]);
const unsaved = () => Boolean(image && history) && signature() !== exported;
function markExported() { exported = signature(); }
function cancelGesture() { gesture = draft = null; if (history) state = history.value; }

mountIcons();
for (const [color, name] of swatches) {
  const button = document.createElement('button'); button.className = 'swatch'; button.dataset.color = color;
  button.style.setProperty('--swatch', color); button.setAttribute('aria-label', name); button.title = name;
  if (color === '#ffffff') button.dataset.light = 'true';
  button.onclick = () => { updateStyle('color', color); syncProperties(); };
  $('#palette').append(button);
}

function syncProperties() {
  const object = current(), type = effectiveType(), style = object || styleFor(type);
  $('#tool-name').textContent = names[type] || 'Select';
  $('#property-mode').textContent = object ? 'Selected' : 'Tool defaults';
  $('#tool-description').textContent = descriptions[type];
  const show = (id, visible) => { $('#' + id).hidden = !visible; };
  show('selection-picker-group', Boolean(state?.objects.length));
  show('highlight-options', type === 'highlight'); show('arrow-options', type === 'arrow');
  show('color-options', ['arrow', 'line', 'rectangle', 'ellipse', 'text', 'pen', 'highlight'].includes(type));
  show('stroke-options', ['arrow', 'line', 'rectangle', 'ellipse', 'pen', 'highlight'].includes(type));
  show('dash-options', ['arrow', 'line', 'rectangle', 'ellipse'].includes(type));
  show('fill-options', ['rectangle', 'ellipse'].includes(type));
  show('opacity-options', ['arrow', 'line', 'rectangle', 'ellipse', 'text', 'pen', 'highlight'].includes(type));
  show('text-options', type === 'text'); show('blur-options', type === 'blur');
  show('crop-options', tool === 'crop' && !object); show('object-actions', Boolean(object));
  show('edit-text', object?.type === 'text');
  $('#color').value = style.color || '#6366f1'; $('#color-hex').value = (style.color || '#6366f1').toUpperCase();
  $('#color-hex').setCustomValidity(''); $('#fill-color-hex').setCustomValidity('');
  $('#stroke').value = $('#stroke-number').value = style.stroke || 4;
  $('#opacity').value = Math.round((style.opacity ?? 1) * 100); $('#opacity-value').textContent = $('#opacity').value + '%';
  $('#fill').checked = Boolean(style.fill); $('#fill-fields').hidden = !style.fill;
  $('#fill-color').value = style.fillColor || style.color || '#6366f1'; $('#fill-color-hex').value = $('#fill-color').value.toUpperCase();
  $('#fill-opacity').value = Math.round((style.fillOpacity ?? .2) * 100); $('#fill-opacity-value').textContent = $('#fill-opacity').value + '%';
  $('#arrow-style').value = style.arrowStyle || 'open'; $('#dash').value = style.dash || 'solid';
  $('#highlight-mode').value = style.highlightMode || 'brush';
  $('#font-size').value = Math.round(style.fontSize || 32); $('#font-family').value = style.fontFamily || 'Arial';
  $('#font-weight').value = style.bold ? 'bold' : 'normal';
  $('#blur-strength').value = style.blur || 12; $('#blur-value').textContent = `${style.blur || 12} px`;
  $('#inspector-tip').textContent = type === 'redact' ? 'Redaction is always fully opaque. Use it to cover private details.' : type === 'blur' ? 'For private details, use solid Redact. Blur is a visual effect.' : object ? 'Changes apply to this annotation immediately. Undo is always available.' : 'Tip: hold Space to pan. Shift constrains shapes and lines.';
  $('#palette').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.color === style.color?.toLowerCase())));
  updateObjectList();
}
function updateObjectList() {
  const list = $('#annotation-list');
  const signature = JSON.stringify(state?.objects.map(o => [o.id, o.type, o.text]) || []);
  if (list.dataset.signature !== signature) {
    list.replaceChildren(new Option('None selected', ''));
    state?.objects.forEach((object, index) => list.add(new Option(`${index + 1}. ${names[object.type]}${object.text ? ' · ' + object.text.slice(0, 24) : ''}`, object.id)));
    list.dataset.signature = signature;
  }
  list.value = selected || '';
}
function updateStyle(key, value, save = true) {
  const object = current(), type = effectiveType();
  if (!names[type] || ['select', 'hand', 'crop', 'redact'].includes(type)) return;
  preferences.set(type, { ...styleFor(type), [key]: value });
  if (object) {
    object[key] = value;
    if (object.type === 'text') Object.assign(object, textMetrics(canvas.getContext('2d'), object));
    if (key === 'highlightMode') {
      const converted = convertHighlight(object, value);
      state.objects = state.objects.map(item => item.id === object.id ? converted : item);
    }
    if (save) history.commit(state);
  }
  render();
}
function selectObject(id) {
  cancelGesture(); cropDraft = null; selected = id || null;
  tool = 'select'; refreshToolButtons(); syncProperties(); render();
  status(selected ? 'Selected annotation · drag to move; use the handles to resize.' : 'Select an annotation, or choose a drawing tool.');
}
function refreshToolButtons() {
  document.querySelectorAll('[data-tool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tool === tool)));
  canvas.style.cursor = tool === 'hand' || spaceDown ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
}
function choose(type) {
  cancelGesture(); tool = type; selected = null; cropDraft = null;
  refreshToolButtons(); syncProperties(); render();
  status(descriptions[type]);
}
function layout() {
  if (!image) return;
  const size = outputSize(state);
  if (autoFit) zoom = Math.min(1, Math.max(.01, (viewport.clientWidth - 84) / size.w), Math.max(.01, (viewport.clientHeight - 84) / size.h));
  surface.style.width = `${size.w * zoom}px`; surface.style.height = `${size.h * zoom}px`;
  for (const c of [canvas, overlay]) { c.style.width = `${size.w * zoom}px`; c.style.height = `${size.h * zoom}px`; }
  $('#zoom').value = Math.round(zoom * 100);
}
function handles(object) {
  if (object.type === 'arrow' || object.type === 'line') return [{ x: object.x, y: object.y }, { x: object.x + object.w, y: object.y + object.h }];
  const b = bounds(object);
  return [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x, y: b.y + b.h }, { x: b.x + b.w, y: b.y + b.h }];
}
function renderOverlay() {
  ui.clearRect(0, 0, overlay.width, overlay.height);
  if (!image) return;
  const s = scale(), crop = state.crop, object = (draft?.type === 'crop' ? draft : null) || cropDraft || current();
  if (!object) return;
  const b = bounds(object), left = (b.x - crop.x) * s.x, top = (b.y - crop.y) * s.y;
  if (object.type === 'crop') {
    ui.fillStyle = '#17213d80'; ui.fillRect(0, 0, overlay.width, overlay.height);
    ui.clearRect(left, top, b.w * s.x, b.h * s.y);
  }
  ui.strokeStyle = '#655bdf'; ui.lineWidth = 1.4 / zoom; ui.setLineDash([5 / zoom, 4 / zoom]);
  if (!['arrow', 'line'].includes(object.type)) ui.strokeRect(left, top, b.w * s.x, b.h * s.y);
  ui.setLineDash([]);
  for (const point of handles(object)) {
    const x = (point.x - crop.x) * s.x, y = (point.y - crop.y) * s.y;
    ui.fillStyle = '#fff'; ui.fillRect(x - 4 / zoom, y - 4 / zoom, 8 / zoom, 8 / zoom); ui.strokeRect(x - 4 / zoom, y - 4 / zoom, 8 / zoom, 8 / zoom);
  }
}
function render() {
  if (!image) return;
  renderImage(canvas, image, state, draft);
  if (overlay.width !== canvas.width || overlay.height !== canvas.height) { overlay.width = canvas.width; overlay.height = canvas.height; }
  layout(); renderOverlay(); updateObjectList();
  const size = outputSize(state), count = state.objects.length;
  $('#dimensions').textContent = `${size.w.toLocaleString()} × ${size.h.toLocaleString()} px`;
  $('#image-size').textContent = `${size.w.toLocaleString()} × ${size.h.toLocaleString()}`;
  $('#annotation-count').textContent = `${count} annotation${count === 1 ? '' : 's'} · ${image.width.toLocaleString()} × ${image.height.toLocaleString()} original`;
  $('#undo').disabled = history.index === 0; $('#redo').disabled = history.index === history.states.length - 1;
  $('#clear').disabled = !count; $('#apply-crop').disabled = $('#cancel-crop').disabled = !cropDraft;
  $('#reset-crop').disabled = state.crop.x === 0 && state.crop.y === 0 && state.crop.w === image.width && state.crop.h === image.height;
  $('#selection-picker-group').hidden = !count;
  const index = state.objects.findIndex(o => o.id === selected);
  $('#backward').disabled = index <= 0; $('#forward').disabled = index < 0 || index >= count - 1;
}
function point(event) {
  const box = canvas.getBoundingClientRect(), s = scale();
  return { x: state.crop.x + clamp((event.clientX - box.left) / zoom / s.x, 0, state.crop.w), y: state.crop.y + clamp((event.clientY - box.top) / zoom / s.y, 0, state.crop.h) };
}
function showText(object = null, position = null) {
  textId = object?.id || null; textPoint = position || { x: object.x, y: object.y };
  $('#text-dialog-title').textContent = object ? 'Edit text' : 'Add text'; $('#text-input').value = object?.text || '';
  $('#text-dialog').showModal(); $('#text-input').focus();
}
canvas.addEventListener('pointerdown', event => {
  if (!image || event.button !== 0 || busyImport) return;
  canvas.focus({ preventScroll: true }); event.preventDefault();
  if (tool === 'hand' || spaceDown) return; // viewport listener handles panning.
  const p = point(event), s = scale(), tolerance = 9 / zoom / Math.min(s.x, s.y);
  if (tool === 'text') { showText(null, p); return; }
  if (tool === 'select') {
    const object = current();
    if (object) {
      const grip = handles(object), corner = grip.findIndex(c => Math.hypot(p.x - c.x, p.y - c.y) < tolerance);
      if (corner >= 0) gesture = { type: grip.length === 2 ? 'endpoint' : 'resize', corner, start: p, original: structuredClone(object), anchor: grip[grip.length - 1 - corner] };
    }
    if (!gesture) {
      selected = [...state.objects].reverse().find(o => hitTest(o, p, tolerance))?.id || null;
      if (selected) gesture = { type: 'move', start: p, original: structuredClone(current()) };
    }
    syncProperties();
  } else {
    selected = null; cropDraft = null;
    const style = { ...styleFor(tool) };
    draft = { id: crypto.randomUUID(), type: tool, ...style, x: p.x, y: p.y, w: 0, h: 0 };
    if (tool === 'pen' || (tool === 'highlight' && style.highlightMode === 'brush')) draft.points = [p];
    gesture = { type: 'draw', start: p };
  }
  canvas.setPointerCapture(event.pointerId); render();
});
canvas.addEventListener('pointermove', event => {
  if (!gesture || gesture.type === 'pan') return;
  let p = point(event);
  if (gesture.type === 'draw') {
    if (event.shiftKey) p = constrain(gesture.start, p, tool);
    if (draft.points) {
      if (event.shiftKey) draft.points = [gesture.start, p];
      else draft.points.push(p);
    } else { draft.w = p.x - gesture.start.x; draft.h = p.y - gesture.start.y; }
  } else {
    const original = gesture.original;
    let changed;
    if (gesture.type === 'endpoint') {
      if (event.shiftKey) p = constrain(gesture.anchor, p, 'arrow');
      changed = gesture.corner === 0 ? { ...original, x: p.x, y: p.y, w: gesture.anchor.x - p.x, h: gesture.anchor.y - p.y } : { ...original, w: p.x - original.x, h: p.y - original.y };
    } else {
      const from = bounds(original), to = gesture.type === 'move' ? { ...from, x: from.x + p.x - gesture.start.x, y: from.y + p.y - gesture.start.y } : rectangle(gesture.anchor, event.shiftKey ? constrain(gesture.anchor, p, 'rectangle') : p);
      changed = transform(original, from, to);
    }
    state.objects = state.objects.map(o => o.id === selected ? changed : o);
  }
  render();
});
canvas.addEventListener('pointerup', () => {
  if (!gesture || gesture.type === 'pan') return;
  if (draft) {
    const b = bounds(draft);
    if (draft.type === 'crop') {
      if (b.w >= 2 && b.h >= 2) { cropDraft = { ...b, type: 'crop' }; status('Crop preview · Enter to apply, Escape to cancel.'); }
    } else if (draft.points || b.w > 1 || b.h > 1) { state.objects.push(draft); selected = draft.id; }
    draft = null;
  }
  gesture = null; history.commit(state); syncProperties(); render();
});
canvas.addEventListener('pointercancel', () => { cancelGesture(); syncProperties(); render(); });
canvas.addEventListener('dblclick', event => {
  if (!image || tool !== 'select') return;
  const object = [...state.objects].reverse().find(o => o.type === 'text' && hitTest(o, point(event)));
  if (object) { selected = object.id; syncProperties(); showText(object); }
});
viewport.addEventListener('pointerdown', event => {
  if (!image || event.button !== 0 || !(tool === 'hand' || spaceDown)) return;
  event.preventDefault(); gesture = { type: 'pan', x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  viewport.setPointerCapture(event.pointerId); canvas.style.cursor = 'grabbing';
});
viewport.addEventListener('pointermove', event => {
  if (gesture?.type !== 'pan') return;
  viewport.scrollLeft = gesture.left - event.clientX + gesture.x; viewport.scrollTop = gesture.top - event.clientY + gesture.y;
});
viewport.addEventListener('pointerup', () => { if (gesture?.type === 'pan') { gesture = null; refreshToolButtons(); } });
viewport.addEventListener('pointercancel', () => { if (gesture?.type === 'pan') { gesture = null; refreshToolButtons(); } });
$('#text-dialog').addEventListener('close', () => {
  const text = $('#text-input').value.trim();
  if ($('#text-dialog').returnValue !== 'add' || !text || !image) return;
  const old = state.objects.find(o => o.id === textId);
  const object = { ...(old || { id: crypto.randomUUID(), type: 'text', ...styleFor('text'), ...textPoint }), text };
  Object.assign(object, textMetrics(canvas.getContext('2d'), object));
  if (old) state.objects = state.objects.map(o => o.id === old.id ? object : o); else state.objects.push(object);
  selected = object.id; commit(); syncProperties();
});
$('#edit-text').onclick = () => { if (current()?.type === 'text') showText(current()); };
document.querySelectorAll('[data-tool]').forEach(button => button.onclick = () => choose(button.dataset.tool));
$('#annotation-list').onchange = event => selectObject(event.target.value);
function historyAction(redo = false) {
  if (!history) return;
  draft = gesture = cropDraft = null; state = redo ? history.redo() : history.undo();
  if (!current()) selected = null;
  render(); syncProperties(); status(redo ? 'Change redone.' : 'Change undone.');
}
$('#undo').onclick = () => historyAction(); $('#redo').onclick = () => historyAction(true);
$('#delete').onclick = () => {
  if (!current()) return;
  state.objects = state.objects.filter(o => o.id !== selected); selected = null; commit(); syncProperties(); status('Annotation deleted.');
};
$('#duplicate').onclick = () => {
  const object = current(); if (!object) return;
  const from = bounds(object), copy = transform(object, from, { ...from, x: from.x + 16, y: from.y + 16 });
  copy.id = crypto.randomUUID(); state.objects.push(copy); selected = copy.id; commit(); syncProperties(); status('Annotation duplicated.');
};
function reorder(direction) {
  const index = state.objects.findIndex(o => o.id === selected), next = index + direction;
  if (index < 0 || next < 0 || next >= state.objects.length) return;
  [state.objects[index], state.objects[next]] = [state.objects[next], state.objects[index]]; commit();
}
$('#forward').onclick = () => reorder(1); $('#backward').onclick = () => reorder(-1);
$('#clear').onclick = () => $('#clear-dialog').showModal();
$('#clear-dialog').addEventListener('close', () => {
  if ($('#clear-dialog').returnValue !== 'clear') return;
  state.objects = []; selected = null; draft = gesture = null; commit(); syncProperties(); status('Annotations cleared. Undo restores them.');
});
function applyCrop() {
  if (!cropDraft) return;
  try { state = cropState(state, cropDraft); cropDraft = null; autoFit = true; commit(); syncProperties(); status('Crop applied. Undo restores the previous crop.'); }
  catch (error) { status(error.message, true); }
}
$('#apply-crop').onclick = applyCrop;
$('#cancel-crop').onclick = () => { cropDraft = null; render(); status('Crop canceled.'); };
$('#reset-crop').onclick = () => {
  const s = scale();
  try { const output = validateSize(Math.round(image.width * s.x), Math.round(image.height * s.y)); state = { ...state, crop: { x: 0, y: 0, w: image.width, h: image.height }, output }; cropDraft = null; autoFit = true; commit(); status('Full image restored.'); }
  catch (error) { status(error.message, true); }
};
for (const [id, key] of [['color', 'color'], ['fill-color', 'fillColor']]) {
  $('#' + id).addEventListener('input', event => { updateStyle(key, event.target.value, false); $('#' + id + '-hex').value = event.target.value.toUpperCase(); });
  $('#' + id).addEventListener('change', event => { updateStyle(key, event.target.value); syncProperties(); });
  $('#' + id + '-hex').addEventListener('change', event => {
    const value = event.target.value.trim();
    if (/^#[\da-f]{6}$/i.test(value)) { updateStyle(key, value.toLowerCase()); syncProperties(); }
    else { event.target.setCustomValidity('Use a six-digit hex color, such as #FACC15.'); event.target.reportValidity(); }
  });
  $('#' + id + '-hex').addEventListener('input', event => event.target.setCustomValidity(''));
}
for (const [id, key, factor, output] of [['stroke', 'stroke', 1, null], ['opacity', 'opacity', .01, 'opacity-value'], ['fill-opacity', 'fillOpacity', .01, 'fill-opacity-value'], ['blur-strength', 'blur', 1, 'blur-value']]) {
  const input = $('#' + id);
  input.addEventListener('input', () => {
    updateStyle(key, Number(input.value) * factor, false);
    if (id === 'stroke') $('#stroke-number').value = input.value;
    if (output) $('#' + output).textContent = input.value + (key === 'blur' ? ' px' : '%');
  });
  input.addEventListener('change', () => { updateStyle(key, Number(input.value) * factor); });
}
$('#stroke-number').onchange = event => { const value = clamp(Number(event.target.value) || 1, 1, 80); updateStyle('stroke', value); syncProperties(); };
$('#font-size').onchange = event => { updateStyle('fontSize', clamp(Number(event.target.value) || 8, 8, 300)); syncProperties(); };
for (const [id, key] of [['arrow-style', 'arrowStyle'], ['dash', 'dash'], ['font-family', 'fontFamily'], ['highlight-mode', 'highlightMode']]) {
  $('#' + id).onchange = event => { updateStyle(key, event.target.value); syncProperties(); };
}
$('#font-weight').onchange = event => updateStyle('bold', event.target.value === 'bold');
$('#fill').onchange = event => { updateStyle('fill', event.target.checked); $('#fill-fields').hidden = !event.target.checked; };

$('#resize').onclick = () => {
  resizeBase = outputSize(state); $('#resize-width').value = resizeBase.w; $('#resize-height').value = resizeBase.h;
  $('#resize-preset').value = '1'; $('#resize-error').textContent = ''; $('#resize-dialog').showModal();
};
for (const dimension of ['width', 'height']) $('#resize-' + dimension).addEventListener('input', () => {
  if (!$('#lock-ratio').checked) return;
  const value = Number($('#resize-' + dimension).value);
  if (dimension === 'width') $('#resize-height').value = Math.max(1, Math.round(value * resizeBase.h / resizeBase.w));
  else $('#resize-width').value = Math.max(1, Math.round(value * resizeBase.w / resizeBase.h));
});
$('#resize-preset').onchange = event => {
  const factor = Number(event.target.value); $('#resize-width').value = Math.max(1, Math.round(resizeBase.w * factor)); $('#resize-height').value = Math.max(1, Math.round(resizeBase.h * factor));
};
$('#apply-resize').onclick = event => {
  try { validateSize(Number($('#resize-width').value), Number($('#resize-height').value)); }
  catch (error) { event.preventDefault(); $('#resize-error').textContent = error.message; }
};
$('#resize-dialog').addEventListener('close', () => {
  if ($('#resize-dialog').returnValue !== 'resize') return;
  try { state.output = validateSize(Number($('#resize-width').value), Number($('#resize-height').value)); autoFit = true; commit(); status('Image resized. Annotations remain editable.'); }
  catch (error) { status(error.message, true); }
});
function setZoom(value, anchor = null) {
  if (!image) return;
  const box = viewport.getBoundingClientRect(), oldBox = surface.getBoundingClientRect();
  const client = anchor || { x: box.left + viewport.clientWidth / 2, y: box.top + viewport.clientHeight / 2 };
  const imagePoint = { x: (client.x - oldBox.left) / zoom, y: (client.y - oldBox.top) / zoom };
  autoFit = false; zoom = clamp(value, .01, 8); layout();
  const newBox = surface.getBoundingClientRect();
  viewport.scrollLeft += newBox.left + imagePoint.x * zoom - client.x; viewport.scrollTop += newBox.top + imagePoint.y * zoom - client.y;
  renderOverlay();
}
$('#zoom-in').onclick = () => setZoom(zoom * 1.25); $('#zoom-out').onclick = () => setZoom(zoom / 1.25);
$('#zoom').onchange = event => setZoom((Number(event.target.value) || 100) / 100);
$('#actual-size').onclick = () => setZoom(1); $('#fit').onclick = () => { autoFit = true; render(); };
viewport.addEventListener('wheel', event => {
  if (!image || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault(); setZoom(zoom * Math.exp(-event.deltaY * .005), { x: event.clientX, y: event.clientY });
}, { passive: false });
window.addEventListener('resize', () => { if (image) render(); });
$('#help').onclick = () => $('#help-dialog').showModal();
document.addEventListener('keydown', event => {
  if (event.target.closest?.('input, textarea, select, [contenteditable]') || $('dialog[open]')) return;
  if (event.key === '?') { $('#help').click(); return; }
  const modifier = event.metaKey || event.ctrlKey, key = event.key.toLowerCase();
  // Take over the browser's Save page dialog even before an image is open.
  if (modifier && key === 's') { event.preventDefault(); if (image) $('#save').click(); return; }
  if (!image) return;
  if (modifier && key === 'c' && !getSelection().toString()) { event.preventDefault(); $('#copy').click(); return; }
  if (modifier && (key === 'z' || key === 'y')) { event.preventDefault(); historyAction(key === 'y' || event.shiftKey); return; }
  if (modifier && key === 'd') { event.preventDefault(); $('#duplicate').click(); return; }
  if (modifier && ['0', '1', '+', '-', '='].includes(key)) { event.preventDefault(); if (key === '0') $('#fit').click(); else if (key === '1') setZoom(1); else setZoom(zoom * (key === '-' ? .8 : 1.25)); return; }
  if (event.code === 'Space') { event.preventDefault(); spaceDown = true; refreshToolButtons(); return; }
  if (event.key === 'Escape') { cancelGesture(); cropDraft = null; selected = null; syncProperties(); render(); return; }
  if (event.key === 'Enter' && cropDraft) { event.preventDefault(); applyCrop(); return; }
  if (['Delete', 'Backspace'].includes(event.key)) { event.preventDefault(); $('#delete').click(); return; }
  const object = current();
  if (object && event.key.startsWith('Arrow')) {
    event.preventDefault(); const amount = event.shiftKey ? 10 : 1, b = bounds(object);
    const dx = event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0;
    const dy = event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0;
    let changed;
    if (event.altKey && ['line', 'arrow'].includes(object.type)) changed = { ...object, w: object.w + dx, h: object.h + dy };
    else changed = transform(object, b, event.altKey ? { ...b, w: Math.max(1, b.w + dx), h: Math.max(1, b.h + dy) } : { ...b, x: b.x + dx, y: b.y + dy });
    state.objects = state.objects.map(o => o.id === selected ? changed : o); commit(); return;
  }
  if (event.key === 'Enter' && tool === 'text' && event.target === canvas) { showText(null, { x: state.crop.x + state.crop.w / 3, y: state.crop.y + state.crop.h / 3 }); return; }
  if (!modifier && !event.altKey) {
    const button = [...document.querySelectorAll('[data-key]')].find(button => button.dataset.key === key);
    if (button) { event.preventDefault(); button.click(); }
  }
});
document.addEventListener('keyup', event => { if (event.code === 'Space') { spaceDown = false; refreshToolButtons(); } });
window.addEventListener('blur', () => { spaceDown = false; if (gesture) { cancelGesture(); render(); } refreshToolButtons(); });

function prepareExport() {
  // A drawing or crop preview must never accidentally become part of an export.
  renderImage(canvas, image, state);
}
$('#copy').onclick = async () => {
  try { prepareExport(); const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png')); if (!blob) throw new Error('The image could not be encoded.'); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); markExported(); status('Image copied. You can keep editing.'); }
  catch (error) { status(`Could not copy: ${error.message}`, true); }
};
$('#save').onclick = () => $('#save-dialog').showModal();
$('#done').onclick = () => { if (unsaved()) $('#done-dialog').showModal(); else void closeEditor(); };
$('#done-dialog').addEventListener('close', () => { if ($('#done-dialog').returnValue === 'close') void closeEditor(); });
window.addEventListener('beforeunload', event => {
  // Chrome can only show the prompt after the user interacts with this tab.
  if (!navigator.userActivation.hasBeenActive || !unsaved()) return;
  event.preventDefault();
  event.returnValue = '';
});
async function closeEditor() {
  $('#done').disabled = true;
  try {
    const tab = await chrome.tabs.getCurrent();
    if (!tab?.id) throw new Error('This editor is not open in a tab.');
    await chrome.tabs.remove(tab.id);
  } catch (error) {
    $('#done').disabled = false;
    status(`Could not close the editor: ${error.message} You can close this tab using your browser.`, true);
  }
}
$('#save-dialog').addEventListener('close', async () => {
  if ($('#save-dialog').returnValue !== 'save') return;
  try {
    prepareExport(); const format = $('#format').value; let output = canvas;
    if (format === 'jpeg') { output = document.createElement('canvas'); output.width = canvas.width; output.height = canvas.height; const context = output.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, output.width, output.height); context.drawImage(canvas, 0, 0); }
    const blob = await new Promise(resolve => output.toBlob(resolve, `image/${format}`, .92)); if (!blob) throw new Error('The image could not be encoded.');
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = ($('#filename').value.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\.(png|jpe?g)$/i, '').trim() || 'Screenshot') + (format === 'jpeg' ? '.jpg' : '.png');
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (output !== canvas) output.width = output.height = 0;
    markExported(); status('Image sent to downloads. You can keep editing.');
  } catch (error) { status(`Could not save: ${error.message}`, true); }
});
async function loadBlob(blob, name) {
  if (busyImport) return;
  busyImport = true;
  let decoded;
  try {
    decoded = await createImageBitmap(blob); validateSize(decoded.width, decoded.height);
    if (image) {
      const result = await chrome.runtime.sendMessage({ target: 'background', type: 'import-image', image: await blobDataURL(blob), name });
      if (!result?.ok) throw new Error(result?.error || 'Could not open the image.');
      status('Imported image opened in a new tab.');
      return;
    }
    image = decoded; decoded = null;
    state = { crop: { x: 0, y: 0, w: image.width, h: image.height }, output: { w: image.width, h: image.height }, objects: [] };
    history = new History(state); autoFit = true; exported = null;
    $('#filename').value = name || 'Screenshot'; document.title = `${name || 'Image'} · ScreenRecorder`;
    $('#empty').hidden = true; surface.hidden = false;
    for (const id of ['copy', 'save', 'resize']) $('#' + id).disabled = false;
    choose('select'); status('Image ready. Choose a tool to start marking.');
  } finally { decoded?.close(); busyImport = false; }
}
setupImports(loadBlob, status);
window.addEventListener('pagehide', () => {
  image?.close(); image = history = state = null; draft = gesture = cropDraft = null;
  canvas.width = canvas.height = overlay.width = overlay.height = 0;
});
window.addEventListener('pageshow', event => {
  if (event.persisted && !image) { surface.hidden = true; $('#empty').hidden = false; for (const id of ['copy', 'save', 'resize']) $('#' + id).disabled = true; status('Session ended. Open or paste an image to start again.'); }
});
async function init() {
  choose('select');
  const id = new URLSearchParams(location.search).get('session'); window.history.replaceState(null, '', 'editor.html');
  if (!id) return;
  try {
    const result = await chrome.runtime.sendMessage({ target: 'background', type: 'editor-take', id });
    if (!result?.ok) throw new Error(result?.error || 'Could not open the screenshot.');
    const blob = await (await fetch(result.image)).blob(); result.image = null;
    await loadBlob(blob, result.name || 'Screenshot');
  } catch (error) { $('#empty-message').textContent = error.message; status(error.message, true); }
}
void init();
