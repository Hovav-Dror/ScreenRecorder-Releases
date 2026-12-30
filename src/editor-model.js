// @ts-check
import { MAX_CAPTURE_PIXELS, MAX_CAPTURE_SIDE, rectangle } from './geometry.js';
/** @import {Point, Rect, Size} from './geometry.js' */
/** @typedef {Rect & {id: string, points?: Point[]} & (
 *   {type:'redact'} | {type:'blur'} & typeof styles.blur |
 *   {type:'text', text:string} & typeof styles.text |
 *   {type:'pen'} & typeof pen | {type:'highlight'} & typeof styles.highlight |
 *   {type:'line'} & typeof line | {type:'arrow'} & typeof styles.arrow |
 *   {type:'rectangle'|'ellipse'} & typeof shape
 * )} Mark
 * @typedef {{crop: Rect, output?: Size, objects: Mark[]}} ImageState
 */

export class History {
  // Only plain crop, size and annotation data belongs here. The bitmap stays outside history.
  /** @param {ImageState} initial */
  constructor(initial, limit = 80) { this.states = [JSON.stringify(initial)]; this.index = 0; this.limit = limit; }
  get snapshot() { return this.states[this.index]; }
  /** @returns {ImageState} */
  get value() { return JSON.parse(this.snapshot); }
  /** @param {ImageState} value */
  commit(value) {
    const snapshot = JSON.stringify(value);
    if (snapshot === this.snapshot) return;
    this.states.splice(this.index + 1);
    this.states.push(snapshot);
    if (this.states.length > this.limit) this.states.shift();
    this.index = this.states.length - 1;
  }
  undo() { if (this.index > 0) this.index--; return this.value; }
  redo() { if (this.index < this.states.length - 1) this.index++; return this.value; }
}
/** @param {Mark} object */
export function bounds(object) {
  if (object.points?.length) {
    const xs = object.points.map(p => p.x), ys = object.points.map(p => p.y);
    return rectangle({ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) });
  }
  return rectangle({ x: object.x, y: object.y }, { x: object.x + object.w, y: object.y + object.h });
}

const ink = { color: '#6366f1', opacity: 1 };
const pen = { ...ink, stroke: 4 };
const line = { ...pen, dash: 'solid' };
const shape = { ...line, fill: false, fillColor: ink.color, fillOpacity: .2 };
const styles = {
  pen, line, rectangle: shape, ellipse: shape,
  arrow: { ...line, arrowStyle: 'open' },
  text: { ...ink, fontFamily: 'Arial', fontSize: 32, bold: false },
  highlight: { color: '#facc15', stroke: 24, opacity: .35, highlightMode: 'brush' },
  blur: { blur: 24 }, redact: {}, hand: {}, select: {}, crop: {}
};
/** @param {keyof typeof styles} type */
export function defaults(type) { return { ...styles[type] }; }

/** @param {Extract<Mark, {type:'highlight'}>} object @param {'area'|'brush'} mode */
export function convertHighlight(object, mode) {
  const result = { ...object, highlightMode: mode }, b = bounds(object);
  if (mode === 'area' && object.points) {
    const padding = object.stroke / 2;
    Object.assign(result, { x: b.x - padding, y: b.y - padding, w: Math.max(1, b.w + padding * 2), h: Math.max(1, b.h + padding * 2) });
    delete result.points;
  } else if (mode === 'brush' && !object.points) {
    result.points = [{ x: b.x, y: b.y + b.h / 2 }, { x: b.x + b.w, y: b.y + b.h / 2 }];
    result.stroke = Math.max(1, Math.min(80, b.h));
  }
  return result;
}
/** @param {ImageState} state */
export function outputSize(state) { return state.output || { w: state.crop.w, h: state.crop.h }; }
/** @param {number} width @param {number} height */
export function validateSize(width, height) {
  if (![width, height].every(v => Number.isInteger(v) && v > 0) || Math.max(width, height) > MAX_CAPTURE_SIDE || width * height > MAX_CAPTURE_PIXELS) {
    throw new Error('Use whole-number dimensions up to 30,000 px per side and 64 megapixels.');
  }
  return { w: width, h: height };
}
/** @param {ImageState} state @param {Rect} rect */
export function cropState(state, rect) {
  const old = state.crop, size = outputSize(state);
  const x = Math.max(old.x, Math.round(rect.x)), y = Math.max(old.y, Math.round(rect.y));
  const right = Math.min(old.x + old.w, Math.round(rect.x + rect.w));
  const bottom = Math.min(old.y + old.h, Math.round(rect.y + rect.h));
  if (right - x < 2 || bottom - y < 2) throw new Error('Select a crop at least 2 × 2 pixels.');
  return { ...state, crop: { x, y, w: right - x, h: bottom - y }, output: validateSize(Math.max(1, Math.round((right - x) * size.w / old.w)), Math.max(1, Math.round((bottom - y) * size.h / old.h))) };
}
/** @param {Rect} object */
export function arrowControl(object) {
  return { x: object.x + object.w / 2 - object.h * .35, y: object.y + object.h / 2 + object.w * .35 };
}
/** @param {Point} start @param {Point} end @param {keyof typeof styles} type */
export function constrain(start, end, type) {
  const dx = end.x - start.x, dy = end.y - start.y;
  if (type === 'rectangle' || type === 'ellipse' || type === 'crop') {
    const size = Math.min(Math.abs(dx), Math.abs(dy));
    return { x: start.x + Math.sign(dx) * size, y: start.y + Math.sign(dy) * size };
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, distance = Math.hypot(dx, dy);
  return { x: start.x + Math.cos(angle) * distance, y: start.y + Math.sin(angle) * distance };
}
/** @param {Point} p @param {Point} a @param {Point} b */
function distanceToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** @param {Mark} object @param {Point} point */
export function hitTest(object, point, tolerance = 6) {
  const b = bounds(object), margin = ('stroke' in object ? object.stroke / 2 : 0) + tolerance;
  if (object.points?.length) return object.points.some((p, i, points) => distanceToSegment(point, points[Math.max(0, i - 1)], p) <= margin);
  if (object.type === 'arrow' || object.type === 'line') {
    let previous = { x: object.x, y: object.y };
    if (object.type === 'line' || object.arrowStyle !== 'curved') return distanceToSegment(point, previous, { x: object.x + object.w, y: object.y + object.h }) <= margin;
    const control = arrowControl(object), end = { x: object.x + object.w, y: object.y + object.h };
    for (let i = 1; i <= 24; i++) {
      const t = i / 24, u = 1 - t;
      const next = { x: u * u * object.x + 2 * u * t * control.x + t * t * end.x, y: u * u * object.y + 2 * u * t * control.y + t * t * end.y };
      if (distanceToSegment(point, previous, next) <= margin) return true;
      previous = next;
    }
    return false;
  }
  if (point.x < b.x - margin || point.x > b.x + b.w + margin || point.y < b.y - margin || point.y > b.y + b.h + margin) return false;
  if (object.type === 'ellipse') {
    const rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);
    const radius = Math.hypot((point.x - b.x - rx) / rx, (point.y - b.y - ry) / ry);
    return object.fill ? radius <= 1 + tolerance / Math.min(rx, ry) : Math.abs(radius - 1) <= margin / Math.min(rx, ry);
  }
  if (object.type === 'rectangle' && !object.fill) return Math.min(Math.abs(point.x - b.x), Math.abs(point.x - b.x - b.w), Math.abs(point.y - b.y), Math.abs(point.y - b.y - b.h)) <= margin;
  return true;
}
/** @param {Mark} object @param {Rect} from @param {Rect} to */
export function transform(object, from, to) {
  /** @param {Point} p */
  const point = p => ({ x: to.x + (p.x - from.x) * to.w / (from.w || 1), y: to.y + (p.y - from.y) * to.h / (from.h || 1) });
  const result = { ...object };
  if (object.points) result.points = object.points.map(point);
  else {
    const a = point({ x: object.x, y: object.y }), b = point({ x: object.x + object.w, y: object.y + object.h });
    Object.assign(result, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
  }
  if (result.type === 'text') result.fontSize = Math.max(8, result.fontSize * to.h / (from.h || 1));
  return result;
}
