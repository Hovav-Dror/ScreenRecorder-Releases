import { bounds, arrowControl, outputSize } from './editor-model.js';

export function textMetrics(context, object) {
  context.font = `${object.bold ? '700' : '400'} ${object.fontSize}px ${object.fontFamily || 'Arial'}`;
  const lines = object.text.split('\n');
  return { w: Math.max(1, ...lines.map(line => context.measureText(line).width)), h: lines.length * object.fontSize * 1.25 };
}
function head(context, tip, angle, size, solid) {
  context.beginPath();
  context.moveTo(tip.x - size * Math.cos(angle - Math.PI / 6), tip.y - size * Math.sin(angle - Math.PI / 6));
  context.lineTo(tip.x, tip.y);
  context.lineTo(tip.x - size * Math.cos(angle + Math.PI / 6), tip.y - size * Math.sin(angle + Math.PI / 6));
  if (solid) { context.closePath(); context.fill(); } else context.stroke();
}
function drawObject(context, object, canvas, state) {
  const { type, x, y, w, h, color, stroke } = object;
  context.save();
  context.strokeStyle = context.fillStyle = color;
  context.lineWidth = stroke; context.lineCap = 'round'; context.lineJoin = 'round';
  context.globalAlpha = object.opacity ?? 1;
  if (object.dash === 'dashed') context.setLineDash([stroke * 3, stroke * 2]);
  if (object.dash === 'dotted') context.setLineDash([.1, stroke * 2]);
  context.beginPath();
  if (type === 'rectangle' || type === 'ellipse') {
    if (type === 'rectangle') context.rect(x, y, w, h);
    else context.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    if (object.fill) { context.save(); context.globalAlpha *= object.fillOpacity ?? .2; context.fillStyle = object.fillColor || color; context.fill(); context.restore(); }
    context.stroke();
  } else if (type === 'line' || type === 'arrow') {
    const end = { x: x + w, y: y + h }, control = arrowControl(object);
    context.moveTo(x, y);
    if (type === 'arrow' && object.arrowStyle === 'curved') context.quadraticCurveTo(control.x, control.y, end.x, end.y);
    else context.lineTo(end.x, end.y);
    context.stroke(); context.setLineDash([]);
    if (type === 'arrow') {
      const angle = object.arrowStyle === 'curved' ? Math.atan2(end.y - control.y, end.x - control.x) : Math.atan2(h, w);
      const size = Math.min(Math.hypot(w, h) * .45, Math.max(12, stroke * 4));
      head(context, end, angle, size, object.arrowStyle === 'solid');
      if (object.arrowStyle === 'double') head(context, { x, y }, Math.atan2(-h, -w), size, false);
    }
  } else if (object.points) {
    if (type === 'highlight') context.lineCap = 'butt';
    object.points.forEach((p, i) => i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y));
    if (object.points.length === 1) { const p = object.points[0]; context.lineTo(p.x + .01, p.y); }
    context.stroke();
  } else if (type === 'text') {
    textMetrics(context, object); context.textBaseline = 'top';
    object.text.split('\n').forEach((line, index) => context.fillText(line, x, y + index * object.fontSize * 1.25));
  } else if (type === 'highlight') context.fillRect(x, y, w, h);
  else if (type === 'redact') { context.globalAlpha = 1; context.fillStyle = '#101010'; context.fillRect(x, y, w, h); }
  else if (type === 'blur') {
    const b = bounds(object), size = outputSize(state), sx = size.w / state.crop.w, sy = size.h / state.crop.h;
    const left = Math.max(0, Math.floor((b.x - state.crop.x) * sx)), top = Math.max(0, Math.floor((b.y - state.crop.y) * sy));
    const right = Math.min(canvas.width, Math.ceil((b.x + b.w - state.crop.x) * sx)), bottom = Math.min(canvas.height, Math.ceil((b.y + b.h - state.crop.y) * sy));
    if (right > left && bottom > top) {
      const scratch = document.createElement('canvas'); scratch.width = right - left; scratch.height = bottom - top;
      scratch.getContext('2d').drawImage(canvas, left, top, scratch.width, scratch.height, 0, 0, scratch.width, scratch.height);
      context.rect(b.x, b.y, b.w, b.h); context.clip(); context.filter = `blur(${(object.blur || 12) * sx}px)`;
      context.drawImage(scratch, state.crop.x + left / sx, state.crop.y + top / sy, scratch.width / sx, scratch.height / sy);
      scratch.width = scratch.height = 0;
    }
  }
  context.restore();
}
export function renderImage(canvas, image, state, draft = null) {
  const size = outputSize(state), context = canvas.getContext('2d'), crop = state.crop;
  if (canvas.width !== size.w || canvas.height !== size.h) { canvas.width = size.w; canvas.height = size.h; }
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, size.w, size.h);
  context.save(); context.scale(size.w / crop.w, size.h / crop.h); context.translate(-crop.x, -crop.y);
  state.objects.forEach(object => drawObject(context, object, canvas, state));
  if (draft && draft.type !== 'crop') drawObject(context, draft, canvas, state);
  context.restore();
}
