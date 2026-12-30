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
function drawMask(context, object, canvas, crop) {
  const region = bounds(object);
  if (region.w === 0 || region.h === 0) return;
  const sx = canvas.width / crop.w, sy = canvas.height / crop.h;
  const left = Math.max(0, Math.floor((region.x - crop.x) * sx));
  const top = Math.max(0, Math.floor((region.y - crop.y) * sy));
  const right = Math.min(canvas.width, Math.ceil((region.x + region.w - crop.x) * sx));
  const bottom = Math.min(canvas.height, Math.ceil((region.y + region.h - crop.y) * sy));
  if (right <= left || bottom <= top) return;
  // Cover every touched output pixel, including both edges at fractional zoom.
  if (object.type === 'redact') {
    context.resetTransform();
    context.fillStyle = '#101010';
    context.fillRect(left, top, right - left, bottom - top);
    return;
  }

  // Keep blur padding in source-image pixels when output is enlarged.
  const scale = Math.min(1, 1 / sx);
  const radius = object.blur * sx * scale;
  const padding = Math.ceil(radius * 3);
  const width = Math.ceil((right - left) * scale), height = Math.ceil((bottom - top) * scale);
  const scratch = document.createElement('canvas');
  scratch.width = width + 2 * padding;
  scratch.height = height + 2 * padding;
  const buffer = scratch.getContext('2d');
  // Extend the region's edge pixels so tight selections stay opaque on opaque images.
  const columns = [[left, 1, 0, padding], [left, right - left, padding, width], [right - 1, 1, padding + width, padding]];
  const rows = [[top, 1, 0, padding], [top, bottom - top, padding, height], [bottom - 1, 1, padding + height, padding]];
  for (const [sourceY, sourceHeight, destY, destHeight] of rows) {
    for (const [sourceX, sourceWidth, destX, destWidth] of columns) {
      buffer.imageSmoothingEnabled = destWidth <= sourceWidth && destHeight <= sourceHeight;
      buffer.drawImage(canvas, sourceX, sourceY, sourceWidth, sourceHeight, destX, destY, destWidth, destHeight);
    }
  }
  buffer.rect(padding, padding, width, height);
  buffer.clip();
  buffer.globalCompositeOperation = 'copy';
  buffer.filter = `blur(${radius}px)`;
  buffer.drawImage(scratch, 0, 0);

  context.rect(region.x, region.y, region.w, region.h);
  context.clip();
  context.globalAlpha = 1;
  context.globalCompositeOperation = 'copy';
  context.drawImage(scratch, padding, padding, width, height, crop.x + left / sx, crop.y + top / sy, (right - left) / sx, (bottom - top) / sy);
  scratch.width = scratch.height = 0;
}
function drawObject(context, object, canvas, state) {
  const { type, x, y, w, h, color, stroke } = object;
  context.save();
  if (color) context.strokeStyle = context.fillStyle = color;
  if (stroke) context.lineWidth = stroke;
  context.lineCap = 'round'; context.lineJoin = 'round';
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
  else if (type === 'redact' || type === 'blur') drawMask(context, object, canvas, state.crop);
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
