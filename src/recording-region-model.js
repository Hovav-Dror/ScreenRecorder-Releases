// @ts-check
import { clamp, pixelCrop, rectangle } from './geometry.js';
/** @import {Point, Rect, Size} from './geometry.js' */

/** @param {Point} a @param {Point} b @param {Size} viewport @param {Size} source */
export function regionFromPoints(a, b, viewport, source) {
  const rect = rectangle(a, b);
  if (rect.w < 2 || rect.h < 2) return null;
  const crop = pixelCrop(rect, viewport, source);
  return crop.w >= 2 && crop.h >= 2 ? crop : null;
}

/** @param {Rect} rect @param {string} key @param {Size & {resize?: boolean, step?: number}} options */
export function adjustRegion(rect, key, { resize = false, step = 1, w, h }) {
  const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
  const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
  return resize ? { ...rect, w: clamp(rect.w + dx, 2, w - rect.x), h: clamp(rect.h + dy, 2, h - rect.y) } :
    { ...rect, x: clamp(rect.x + dx, 0, w - rect.w), y: clamp(rect.y + dy, 0, h - rect.h) };
}

/** @param {Rect} rect @param {{width:number, height:number}} maximum */
export function regionOutput(rect, maximum) {
  if (![rect.x, rect.y, rect.w, rect.h].every(Number.isFinite) || rect.x < 0 || rect.y < 0 || rect.w < 2 || rect.h < 2) throw new Error('Choose a rectangle at least 2 pixels wide and high.');
  const scale = Math.min(1, maximum.width / rect.w, maximum.height / rect.h);
  // Even encoder dimensions avoid format-specific failures without enlarging a clip.
  return { width: Math.max(2, Math.floor(rect.w * scale / 2) * 2), height: Math.max(2, Math.floor(rect.h * scale / 2) * 2) };
}
