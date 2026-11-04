export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function rectangle(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

export function pixelCrop(rect, viewport, image) {
  if (![rect.x, rect.y, rect.w, rect.h, viewport.w, viewport.h, image.w, image.h].every(Number.isFinite) ||
      viewport.w <= 0 || viewport.h <= 0 || rect.w <= 0 || rect.h <= 0 || image.w <= 0 || image.h <= 0) {
    throw new Error("The selected area is empty or invalid.");
  }
  const x = clamp(Math.round(rect.x * image.w / viewport.w), 0, image.w - 1);
  const y = clamp(Math.round(rect.y * image.h / viewport.h), 0, image.h - 1);
  const right = clamp(Math.round((rect.x + rect.w) * image.w / viewport.w), x + 1, image.w);
  const bottom = clamp(Math.round((rect.y + rect.h) * image.h / viewport.h), y + 1, image.h);
  return { x, y, w: right - x, h: bottom - y };
}

export function planTiles({ width, height, viewportWidth, viewportHeight, scale = 1 }) {
  if (![width, height, viewportWidth, viewportHeight, scale].every(v => Number.isFinite(v) && v > 0)) {
    throw new Error("This page has invalid capture dimensions.");
  }
  const pixelWidth = Math.round(width * scale), pixelHeight = Math.round(height * scale);
  const count = Math.ceil(width / viewportWidth) * Math.ceil(height / viewportHeight);
  if (Math.max(pixelWidth, pixelHeight) > 30000 || pixelWidth * pixelHeight > 64000000 || count > 60) {
    throw new Error("This page is too large for one screenshot (30,000 pixels per side, 64 megapixels, or 60 tiles). Use Selected area or Visible part instead.");
  }
  const tiles = [];
  for (let y = 0; y < height; y += viewportHeight) {
    for (let x = 0; x < width; x += viewportWidth) {
      tiles.push({ x, y, w: Math.min(viewportWidth, width - x), h: Math.min(viewportHeight, height - y) });
    }
  }
  return { width: pixelWidth, height: pixelHeight, tiles };
}
