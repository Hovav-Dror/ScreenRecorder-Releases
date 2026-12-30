import { pixelCrop, MAX_CAPTURE_SIDE, MAX_CAPTURE_PIXELS } from './geometry.js';
import { Sessions } from './sessions.js';

// Handoffs are blob URLs: the editor (same extension origin) fetches the bytes directly,
// so large images never pass through extension messaging as base64 strings.
const sessions = new Sessions(60000, undefined, value => URL.revokeObjectURL(value.image));
const mosaics = new Sessions(60000, undefined, surface => { surface.width = surface.height = 0; });
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
async function bitmap(url) { return createImageBitmap(await (await fetch(url)).blob()); }
function storeBlob(blob, name, id = crypto.randomUUID()) {
  sessions.put(id, { image: URL.createObjectURL(blob), name });
  return { id };
}
async function store(surface, name, id) {
  try {
    const blob = await new Promise(resolve => { surface.toBlob(resolve, 'image/png'); });
    if (!blob) throw new Error('The screenshot could not be encoded.');
    return storeBlob(blob, name, id);
  } finally { surface.width = surface.height = 0; }
}

function drawMosaicTile(output, image, { tile, scroll, origin, viewport, scale, offset, backdrop }) {
  const context = output.getContext('2d');
  const sx = image.width / viewport.w, sy = image.height / viewport.h;
  function draw(x, y, w, h, destX, destY) {
    const left = Math.round(destX * scale), top = Math.round(destY * scale);
    const right = Math.round((destX + w) * scale), bottom = Math.round((destY + h) * scale);
    if (right > left && bottom > top) {
      context.drawImage(image, x * sx, y * sy, w * sx, h * sy, left, top, right - left, bottom - top);
    }
  }
  for (const { x, y, w, h, destX, destY } of backdrop) draw(x, y, w, h, destX, destY);
  draw(origin.x + tile.x - scroll.x, origin.y + tile.y - scroll.y, tile.w, tile.h,
    offset.x + tile.x, offset.y + tile.y);
}

function clipboardImage(output) {
  // Content scripts cannot read extension blob URLs.
  try { return { image: output.toDataURL('image/png') }; }
  finally { output.width = output.height = 0; }
}

async function handle(m) {
  if (m.type === 'image') {
    // Hand over uncropped files as-is. The editor decodes images and renders PDFs.
    if (!m.rect && !m.copy) return storeBlob(await (await fetch(m.image)).blob(), m.name);
    const image = await bitmap(m.image);
    try {
      if (Math.max(image.width, image.height) > MAX_CAPTURE_SIDE || image.width * image.height > MAX_CAPTURE_PIXELS) throw new Error('This image is too large (30,000 px per side or 64 megapixels).');
      const crop = m.rect ? pixelCrop(m.rect, m.viewport, { w: image.width, h: image.height }) : { x: 0, y: 0, w: image.width, h: image.height };
      const output = canvas(crop.w, crop.h);
      output.getContext('2d').drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
      if (m.copy) return clipboardImage(output);
      return store(output, m.name);
    } finally { image.close(); }
  }
  if (m.type === 'mosaic-start') {
    const output = canvas(m.width, m.height);
    if (m.background) {
      const context = output.getContext('2d', { alpha: false });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, m.width, m.height);
      context.fillStyle = m.background;
      context.fillRect(0, 0, m.width, m.height);
    }
    mosaics.put(m.id, output);
    return {};
  }
  if (m.type === 'mosaic-tile') {
    const output = mosaics.take(m.id);
    const image = await bitmap(m.image);
    try {
      drawMosaicTile(output, image, m);
      mosaics.put(m.id, output);
    } finally { image.close(); }
    return {};
  }
  if (m.type === 'mosaic-end') {
    const output = mosaics.take(m.id);
    return m.copy ? clipboardImage(output) : store(output, m.name, m.id);
  }
  if (m.type === 'discard') { sessions.delete(m.id); mosaics.delete(m.id); return {}; }
  if (m.type === 'bind') { sessions.bind(m.id, m.tabId); return {}; }
  if (m.type === 'take') {
    const value = sessions.take(m.id, m.tabId);
    // The editor fetches the URL immediately; revoke it shortly after either way.
    setTimeout(() => URL.revokeObjectURL(value.image), 30000);
    return value;
  }
  if (m.type === 'remove-owner') { sessions.removeOwner(m.tabId); return {}; }
  throw new Error('Unknown image operation.');
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.target !== 'offscreen' || sender.id !== chrome.runtime.id || sender.tab) return;
  handle(message).then(value => respond({ ok: true, ...value }), error => respond({ ok: false, error: error.message }));
  return true;
});
