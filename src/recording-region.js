import { regionFromPoints, adjustRegion, regionOutput } from './recording-region-model.js';
import { MIN_CROP_FRAME_RATE } from './recording.js';

export const regionSupported = () => typeof MediaStreamTrackProcessor === 'function' &&
  typeof MediaStreamTrackGenerator === 'function' && typeof OffscreenCanvas === 'function';

function cropStream(track, rect, source, maximum, signal, onError) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const generated = new MediaStreamTrackGenerator({ kind: 'video' });
    let worker, ready = false, timer;
    const cleanup = () => { clearTimeout(timer); generated.stop(); worker?.terminate(); };
    const fail = message => {
      cleanup();
      if (ready) onError(message);
      else reject(new Error(message));
    };
    signal.addEventListener('abort', () => { cleanup(); reject(new DOMException('Selection canceled.', 'AbortError')); }, { once: true });
    try {
      const processor = new MediaStreamTrackProcessor({ track });
      worker = new Worker(new URL('./recording-crop-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.error) { fail(data.error); return; }
        if (!data.ready || ready) return;
        clearTimeout(timer); ready = true; resolve(new MediaStream([generated]));
      };
      worker.onerror = event => { event.preventDefault(); fail('Selected-area video processing failed. Recording stopped; choose the source and rectangle again.'); };
      timer = setTimeout(() => fail('No video frames arrived. Keep the shared tab visible and try selecting the rectangle again.'), 10000);
      worker.postMessage({ readable: processor.readable, writable: generated.writable, rect, source, output: regionOutput(rect, maximum) },
        [processor.readable, generated.writable]);
    } catch (error) { fail(error.message); }
  });
}

export async function selectRegion(display, { video, overlay, box, readout, confirm, all }, maximum, { signal, onError, tabSource }) {
  signal.throwIfAborted();
  if (!regionSupported()) throw new Error('This browser cannot record a rectangle. Choose Entire source or use a current Chrome or Brave release.');
  const track = display.getVideoTracks()[0];
  if (!tabSource) {
    // The browser picker only accepts a frame-rate minimum after sharing begins.
    const constraints = track.getConstraints();
    const { width, height, aspectRatio } = track.getSettings();
    try {
      await track.applyConstraints({
        ...constraints,
        width: { ...constraints.width, ideal: width },
        height: { ...constraints.height, ideal: height },
        aspectRatio: { ideal: aspectRatio },
        frameRate: { ...constraints.frameRate, min: MIN_CROP_FRAME_RATE }
      });
    } catch (error) {
      if (error.name !== 'OverconstrainedError') throw error;
    }
    signal.throwIfAborted();
  }
  return new Promise((resolve, reject) => {
    const events = new AbortController();
    let rect, source, anchor, finished = false;
    confirm.disabled = true; box.hidden = true;
    readout.textContent = 'Loading your shared tab…';
    const releaseView = () => {
      events.abort(); video.pause(); video.srcObject = null; video.load(); box.hidden = true;
    };
    signal.addEventListener('abort', () => { releaseView(); reject(new DOMException('Selection canceled.', 'AbortError')); }, { once: true });
    const show = () => {
      confirm.disabled = !rect || rect.w < 2 || rect.h < 2;
      box.hidden = !rect;
      if (!rect) { readout.textContent = 'Drag a rectangle on the preview. Recording has not started.'; return; }
      Object.assign(box.style, { left: `${rect.x / source.w * 100}%`, top: `${rect.y / source.h * 100}%`, width: `${rect.w / source.w * 100}%`, height: `${rect.h / source.h * 100}%` });
      const output = regionOutput(rect, maximum);
      readout.textContent = `Selected ${rect.w} × ${rect.h} pixels · Video ${output.width} × ${output.height} · Not recording yet`;
    };
    const point = event => {
      const bounds = overlay.getBoundingClientRect();
      return { x: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)), y: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)) };
    };
    overlay.addEventListener('pointerdown', event => {
      if (!source || event.button !== 0 || finished) return;
      event.preventDefault(); anchor = point(event); overlay.setPointerCapture(event.pointerId);
    }, { signal: events.signal });
    overlay.addEventListener('pointermove', event => {
      if (!anchor || finished) return;
      const bounds = overlay.getBoundingClientRect();
      rect = regionFromPoints(anchor, point(event), { w: bounds.width, h: bounds.height }, source); show();
    }, { signal: events.signal });
    overlay.addEventListener('pointerup', () => { anchor = null; overlay.focus(); }, { signal: events.signal });
    overlay.addEventListener('pointercancel', () => { anchor = null; }, { signal: events.signal });
    overlay.addEventListener('keydown', event => {
      if (!rect || finished || !event.key.startsWith('Arrow')) return;
      event.preventDefault(); rect = adjustRegion(rect, event.key, { resize: event.altKey, step: event.shiftKey ? 10 : 1, ...source }); show();
    }, { signal: events.signal });
    all.addEventListener('click', () => { if (!source || finished) return; rect = { x: 0, y: 0, ...source }; show(); overlay.focus(); }, { signal: events.signal });
    confirm.addEventListener('click', async () => {
      if (!rect || finished) return;
      finished = true; confirm.disabled = true; readout.textContent = 'Preparing the selected rectangle…';
      try {
        const stream = await cropStream(track, rect, source, maximum, signal, onError);
        releaseView(); resolve(stream);
      } catch (error) { releaseView(); reject(error); }
    }, { signal: events.signal });
    video.srcObject = new MediaStream([track]);
    void video.play().then(() => {
      signal.throwIfAborted();
      source = { w: video.videoWidth, h: video.videoHeight };
      if (!source.w || !source.h) throw new Error('The shared tab has no video frames. Choose it again.');
      show(); overlay.focus();
    }).catch(error => { releaseView(); reject(error); });
  });
}
