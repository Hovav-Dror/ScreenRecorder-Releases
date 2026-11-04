// Frame-driven processing keeps the crop running when the recorder tab is hidden.
// This worker is created only after a rectangle is explicitly confirmed.
self.onmessage = async ({ data: { readable, writable, rect, source, output } }) => {
  const reader = readable.getReader(), writer = writable.getWriter();
  let ready = false;
  try {
    // Draw at (0, 0) because MediaRecorder can turn offset RGB frames black during conversion.
    const canvas = new OffscreenCanvas(output.width, output.height);
    const context = canvas.getContext('2d', { alpha: false });
    while (true) {
      const { value: frame, done } = await reader.read();
      if (done) break;
      let cropped;
      try {
        if (frame.displayWidth !== source.w || frame.displayHeight !== source.h) throw new Error('The shared tab changed size. Recording stopped to preserve your selected rectangle. Save this clip and select a new area.');
        context.drawImage(frame, rect.x, rect.y, rect.w, rect.h, 0, 0, output.width, output.height);
        cropped = new VideoFrame(canvas, { timestamp: frame.timestamp });
        await writer.write(cropped);
        if (!ready) { ready = true; self.postMessage({ ready: true }); }
      } finally { cropped?.close(); frame.close(); }
    }
    self.postMessage({ error: 'The selected-area video source ended.' });
  } catch (error) { self.postMessage({ error: error.message || 'Selected-area video processing failed. Recording stopped.' }); }
  finally { await Promise.allSettled([reader.cancel(), writer.abort()]); }
};
