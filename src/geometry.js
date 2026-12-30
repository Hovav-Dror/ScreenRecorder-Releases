// @ts-check
/** @typedef {{x: number, y: number}} Point
 * @typedef {{w: number, h: number}} Size
 * @typedef {Point & Size} Rect
 * @typedef {{width: number, height: number, viewportWidth: number, viewportHeight: number}} Page
 * @typedef {Page & {origin: Point | null}} Region
 */

/** @type {(value: number, min: number, max: number) => number} */
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const MAX_CAPTURE_SIDE = 30000;
export const MAX_CAPTURE_PIXELS = 64000000;
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_CAPTURE_TILES = 60;

/** @param {Point} a @param {Point} b */
export function rectangle(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** @param {Rect} rect @param {Size} viewport @param {Size} image */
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

/** @param {number} width @param {number} height @param {number} scale @param {number} count */
function captureSize(width, height, scale, count) {
  const pixelWidth = Math.round(width * scale), pixelHeight = Math.round(height * scale);
  if (!(pixelWidth > 0 && pixelHeight > 0)) throw new Error("This page has invalid capture dimensions.");
  if (Math.max(pixelWidth, pixelHeight) > MAX_CAPTURE_SIDE || pixelWidth * pixelHeight > MAX_CAPTURE_PIXELS || count > MAX_CAPTURE_TILES) {
    throw new Error("This capture is too large for one screenshot (30,000 pixels per side, 64 megapixels, or 60 tiles). Try capturing one panel or use Selected area or Visible part.");
  }
  return { width: pixelWidth, height: pixelHeight };
}

/** @param {Page & {scale?: number}} page */
export function planTiles({ width, height, viewportWidth, viewportHeight, scale = 1 }) {
  if (![width, height, viewportWidth, viewportHeight, scale].every(v => Number.isFinite(v) && v > 0)) {
    throw new Error("This page has invalid capture dimensions.");
  }
  const count = Math.ceil(width / viewportWidth) * Math.ceil(height / viewportHeight);
  const size = captureSize(width, height, scale, count);
  const tiles = [];
  for (let y = 0; y < height; y += viewportHeight) {
    for (let x = 0; x < width; x += viewportWidth) {
      tiles.push({ x, y, w: Math.min(viewportWidth, width - x), h: Math.min(viewportHeight, height - y) });
    }
  }
  return { ...size, tiles };
}

/** @param {{regions: Region[], frame: Size | null, scale: number}} page */
export function planFullCapture({ regions, frame, scale }) {
  if (!regions.length || (!frame && regions.length !== 1)) throw new Error("Choose a scroll area to capture.");
  if (!frame) {
    const { width, height, tiles } = planTiles({ ...regions[0], scale });
    return { width, height, panels: [{ index: 0, offset: { x: 0, y: 0 }, tiles }], total: tiles.length, backdrop: [] };
  }
  const panels = regions.map((region, index) => ({
    ...region, index, offset: { x: 0, y: 0 }, tiles: planTiles({ ...region, scale }).tiles
  }));
  const byLeft = panels.flatMap(panel => panel.origin ? [{ panel, ...panel.origin }] : []).sort((a, b) => a.x - b.x);
  const sideBySide = byLeft.length === panels.length && byLeft.every(({ x }, index) => {
    const previous = byLeft[index - 1];
    return !previous || x >= previous.x + previous.panel.viewportWidth - 0.5;
  });
  let width = frame.w, height = frame.h;
  const backdrop = [];
  if (sideBySide) {
    let left = 0, shift = 0;
    for (const { panel, x: start, y: top } of byLeft) {
      const x = clamp(start, left, frame.w);
      const y = clamp(top, 0, frame.h);
      const right = Math.min(x + panel.viewportWidth, frame.w);
      const bottom = Math.min(y + panel.viewportHeight, frame.h);
      const extraWidth = panel.width - panel.viewportWidth, extraHeight = panel.height - panel.viewportHeight;
      panel.offset = { x: x + shift, y };
      backdrop.push(
        { x: left, y: 0, w: x - left, h: frame.h, destX: left + shift, destY: 0 },
        { x, y: 0, w: right - x, h: y, destX: x + shift, destY: 0 },
        { x, y: bottom, w: right - x, h: frame.h - bottom, destX: x + shift, destY: bottom + extraHeight }
      );
      left = right;
      shift += extraWidth;
      height = Math.max(height, frame.h + extraHeight);
    }
    backdrop.push({ x: left, y: 0, w: frame.w - left, h: frame.h, destX: left + shift, destY: 0 });
    width += shift;
  } else {
    // Nested or overlapping regions need separate space to show all their content.
    if (byLeft.length < panels.length) height = 0;
    else backdrop.push({ x: 0, y: 0, ...frame, destX: 0, destY: 0 });
    for (const panel of panels) {
      panel.offset = { x: 0, y: height };
      height += panel.height;
      width = Math.max(width, panel.width);
    }
  }
  const total = panels.reduce((count, panel) => count + panel.tiles.length, 0);
  const size = captureSize(width, height, scale, total);
  return { ...size, panels, total, backdrop };
}
