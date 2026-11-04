function mediaEvent(video, event, signal, trigger = () => {}) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', canceled);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('Could not read the recording.')); };
    const canceled = () => { cleanup(); reject(signal.reason); };
    const timer = setTimeout(failed, 8000);
    video.addEventListener(event, ready, { once: true });
    video.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', canceled, { once: true });
    try { trigger(); } catch (error) { cleanup(); reject(error); }
  });
}

async function seekRecording(video, time, signal) {
  signal.throwIfAborted();
  if (!video.seeking && Math.abs(video.currentTime - time) < 0.001) return;
  await mediaEvent(video, 'seeked', signal, () => { video.currentTime = time; });
}

export async function recordingDuration(video, signal) {
  if (!video.readyState) await mediaEvent(video, 'loadedmetadata', signal);
  // MediaRecorder's streamed WebM can report Infinity until Chrome reads its end.
  if (video.duration !== Infinity) return video.duration;
  // Probe a separate element so loading trim controls never moves the preview playhead.
  const probe = document.createElement('video');
  probe.preload = 'metadata';
  try {
    await mediaEvent(probe, 'loadedmetadata', signal, () => { probe.src = video.src; });
    if (probe.duration === Infinity) await seekRecording(probe, 1e10, signal);
    return probe.duration;
  } finally {
    probe.removeAttribute('src'); probe.load();
  }
}

// Follow the media clock, which also works for recordings with few video frames.
// timeupdate alone can lag by a quarter of a second.
function watchEnd(video, end, onEnd, onError, onProgress = () => {}) {
  let timer, lastTime = -1, lastUpdate = performance.now();
  const tick = () => {
    const time = video.currentTime;
    if (time >= end || video.ended) { onEnd(); return; }
    if (time > lastTime) { lastTime = time; lastUpdate = performance.now(); }
    if (performance.now() - lastUpdate > 8000) { onError(new Error('Playback stalled.')); return; }
    onProgress(time);
    timer = setTimeout(tick, Math.max(4, Math.min(100, (end - time) * 1000 / video.playbackRate)));
  };
  timer = setTimeout(tick, 0);
  return () => clearTimeout(timer);
}

export async function playSelection(video, start, end, signal) {
  video.pause();
  await seekRecording(video, start, signal);
  await new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const cleanup = () => {
      stopWatching();
      video.removeEventListener('pause', paused);
      video.removeEventListener('seeking', stop);
      signal.removeEventListener('abort', stop);
      video.pause();
    };
    const stop = () => { cleanup(); resolve(); };
    const fail = error => { cleanup(); reject(error); };
    const paused = () => { if (video.paused) stop(); };
    const stopWatching = watchEnd(video, end, stop, fail);
    video.addEventListener('pause', paused);
    video.addEventListener('seeking', stop);
    signal.addEventListener('abort', stop, { once: true });
    void video.play().catch(fail);
  });
}

export async function trimRecording({ url, mime, bitrate }, start, end, signal, onProgress) {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true;
  let stream, recorder;
  try {
    // Set the initial playback position before the first frame is loaded.
    await mediaEvent(video, 'loadeddata', signal, () => { video.src = start ? `${url}#t=${start}` : url; });
    await seekRecording(video, start, signal);
    stream = video.captureStream();
    if (!stream.getVideoTracks().length) throw new Error('No video track was available.');
    // captureStream includes the original audio even though local playback is muted.
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 128_000 });
    return await new Promise((resolve, reject) => {
      signal.throwIfAborted();
      let stopWatching;
      const chunks = [];
      const cleanup = () => {
        clearTimeout(timeout);
        stopWatching?.();
        signal.removeEventListener('abort', canceled);
        video.removeEventListener('error', failed);
        recorder.onstop = recorder.onerror = recorder.ondataavailable = null;
      };
      const fail = error => { cleanup(); reject(error); };
      const failed = () => fail(new Error('The browser could not encode the selected clip.'));
      const canceled = () => fail(signal.reason);
      const finish = () => {
        if (recorder.state !== 'inactive') recorder.stop();
        video.pause();
      };
      const timeout = setTimeout(failed, (end - start + 10) * 1000);
      signal.addEventListener('abort', canceled, { once: true });
      video.addEventListener('error', failed, { once: true });
      recorder.onerror = failed;
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        cleanup();
        if (!chunks.length || (!video.ended && video.currentTime < end - 0.1)) {
          reject(new Error('The selected clip could not be recorded in full.'));
        } else {
          resolve(new Blob(chunks, { type: recorder.mimeType }));
        }
      };
      try {
        recorder.start();
        // Arm the boundary check immediately, including while play() is starting.
        stopWatching = watchEnd(video, end, finish, fail, time => onProgress((time - start) / (end - start)));
        void video.play().catch(fail);
      } catch (error) { fail(error); }
    });
  } finally {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    stream?.getTracks().forEach(track => track.stop());
    video.pause(); video.removeAttribute('src'); video.load();
  }
}
