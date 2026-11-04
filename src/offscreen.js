import { pixelCrop } from './geometry.js';
import { Sessions } from './sessions.js';

// Handoffs are blob URLs: the editor (same extension origin) fetches the bytes directly,
// so large images never pass through extension messaging as base64 strings.
const sessions = new Sessions(60000, undefined, value => URL.revokeObjectURL(value.image));
const mosaics = new Sessions(60000, undefined, surface => { surface.width = surface.height = 0; });
setInterval(() => { sessions.sweep(); mosaics.sweep(); }, 10000);
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
async function bitmap(url) { return createImageBitmap(await (await fetch(url)).blob()); }
function storeBlob(blob, name) {
  const id = crypto.randomUUID();
  sessions.put(id, { image: URL.createObjectURL(blob), name });
  return { id };
}
async function store(surface, name) {
  try {
    const blob = await new Promise(resolve => surface.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The screenshot could not be encoded.');
    return storeBlob(blob, name);
  } finally { surface.width = surface.height = 0; }
}

async function handle(m) {
  if (m.type === 'image') {
    // An uncropped image is handed over as-is; the editor validates its dimensions when decoding.
    if (!m.rect && !m.copy) return storeBlob(await (await fetch(m.image)).blob(), m.name);
    const image = await bitmap(m.image);
    try {
      if (Math.max(image.width, image.height) > 30000 || image.width * image.height > 64000000) throw new Error('This image is too large (30,000 px per side or 64 megapixels).');
      const crop = m.rect ? pixelCrop(m.rect, m.viewport, { w: image.width, h: image.height }) : { x: 0, y: 0, w: image.width, h: image.height };
      const output = canvas(crop.w, crop.h);
      output.getContext('2d').drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
      if (m.copy) {
        // Quick Copy goes to a content script, which cannot read extension blob URLs.
        const image = output.toDataURL('image/png');
        output.width = output.height = 0;
        return { image };
      }
      return store(output, m.name);
    } finally { image.close(); }
  }
  if (m.type === 'mosaic-start') {
    mosaics.put(m.id, canvas(m.width, m.height));
    return {};
  }
  if (m.type === 'mosaic-tile') {
    const output = mosaics.take(m.id);
    const image = await bitmap(m.image);
    try {
      const sx = image.width / m.viewport.w, sy = image.height / m.viewport.h;
      const left = Math.round(m.tile.x * m.scale), top = Math.round(m.tile.y * m.scale);
      const right = Math.round((m.tile.x + m.tile.w) * m.scale), bottom = Math.round((m.tile.y + m.tile.h) * m.scale);
      output.getContext('2d').drawImage(image, (m.tile.x - m.scroll.x) * sx, (m.tile.y - m.scroll.y) * sy,
        m.tile.w * sx, m.tile.h * sy, left, top, right - left, bottom - top);
      mosaics.put(m.id, output);
    } finally { image.close(); }
    return {};
  }
  if (m.type === 'mosaic-end') return store(mosaics.take(m.id), m.name);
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
