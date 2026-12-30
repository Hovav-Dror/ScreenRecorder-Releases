// Loaded only by recorder.html. No storage, uploads, background engine, or codecs.
export const MAX_RECORDING_MS = 10 * 60 * 1000;
export const MAX_RECORDING_BYTES = 256 * 1024 * 1024;
export const MIN_TAB_FRAME_RATE = 5;
export const startDelay = seconds => [0, 3, 5, 10].includes(seconds) ? seconds * 1000 : 3000;
export const QUALITIES = {
  small: { width: 1280, height: 720, fps: 10, bitrate: 1_200_000 },
  standard: { width: 1920, height: 1080, fps: 30, bitrate: 2_500_000 }
};

export function supportedFormats(Recorder = globalThis.MediaRecorder) {
  const candidates = [
    { name: 'WebM', mime: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { name: 'WebM', mime: 'video/webm', extension: 'webm' },
    { name: 'MP4', mime: 'video/mp4', extension: 'mp4' }
  ];
  return candidates.filter((format, index) => Recorder?.isTypeSupported(format.mime) &&
    !candidates.slice(0, index).some(previous => previous.name === format.name && Recorder.isTypeSupported(previous.mime)));
}

export function captureOptions({ quality, sharedAudio = false, region = false } = {}) {
  const { width, height, fps } = QUALITIES[quality] || QUALITIES.small;
  return {
    video: { width: { max: width }, height: { max: height }, frameRate: { max: fps }, ...(region ? { displaySurface: 'browser' } : {}) },
    audio: sharedAudio,
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'exclude',
    systemAudio: sharedAudio ? 'include' : 'exclude'
  };
}

export function captureError(error) {
  if (error?.name === 'NotAllowedError') return 'Sharing was canceled or blocked. Try again; on macOS, check Screen & System Audio Recording in System Settings if needed.';
  if (error?.name === 'NotReadableError') return 'The selected source could not be read. Check the browser’s screen recording access in system settings, then try again.';
  if (error?.name === 'NotFoundError') return 'No capture source or microphone was available. Check the device, or turn off Microphone and try again.';
  return error?.message || 'Recording could not start. Try another source or format.';
}

const TIME_LIMIT = 'Stopped at the 10 minute session limit, which includes paused time. Save this clip before starting another.';

export class Recording {
  // Window timers need global call sites when used through this instance.
  constructor({ devices = globalThis.navigator?.mediaDevices, Recorder = globalThis.MediaRecorder,
    Stream = globalThis.MediaStream, Audio = globalThis.AudioContext, now = () => performance.now(),
    interval = (callback, ms) => setInterval(callback, ms), clear = timer => clearInterval(timer),
    onChange = () => {}, onResult = () => {} } = {}) {
    Object.assign(this, { devices, Recorder, Stream, Audio, now, interval, clear, onChange, onResult });
    this.phase = 'idle';
    this.session = null;
    this.message = '';
  }

  snapshot() {
    const s = this.session;
    const elapsed = s?.startedAt == null ? 0 : (s.pausedAt ?? this.now()) - s.startedAt - s.pausedMs;
    return { phase: this.phase, elapsed: Math.max(0, elapsed), bytes: s?.bytes || 0, message: this.message,
      countdown: s?.deadline ? Math.max(0, Math.ceil((s.deadline - this.now()) / 1000)) : 0 };
  }
  emit() { this.onChange(this.snapshot()); }
  current(s) { return this.session === s; }
  adopt(s, stream) {
    if (!this.current(s)) { stream.getTracks().forEach(track => track.stop()); return false; }
    s.streams.add(stream);
    return true;
  }
  release(s) {
    this.clear(s.timer);
    s.abort.abort();
    s.video?.removeEventListener('ended', s.ended);
    for (const stream of s.streams) stream.getTracks().forEach(track => track.stop());
    s.streams.clear();
    if (s.audio) void s.audio.close().catch(() => {});
    s.audio = null;
  }
  reset(s, message = '') {
    if (!this.current(s)) return;
    this.session = null;
    this.release(s);
    s.parts.length = 0;
    if (s.recorder) {
      s.recorder.onstart = s.recorder.ondataavailable = s.recorder.onstop = s.recorder.onerror = null;
      if (s.recorder.state !== 'inactive') { try { s.recorder.stop(); } catch {} }
    }
    this.phase = 'idle'; this.message = message; this.emit();
  }

  async start(options = {}) {
    if (this.session || this.phase === 'preview') return;
    const s = { streams: new Set(), parts: [], bytes: 0, pausedMs: 0, startedAt: null, stopAt: Infinity, abort: new AbortController() };
    this.session = s; this.phase = 'acquiring'; this.message = ''; this.emit();
    try {
      if ((!options.acquireDisplay && !this.devices?.getDisplayMedia) || !this.Recorder) throw new Error('This browser does not support screen recording. Use a current Chrome or Brave release.');
      // This must be the first asynchronous operation, directly from a click.
      const display = await (options.acquireDisplay ? options.acquireDisplay(captureOptions(options), { signal: s.abort.signal }) : this.devices.getDisplayMedia(captureOptions(options)));
      if (!this.adopt(s, display)) return;
      s.video = display.getVideoTracks()[0];
      if (!s.video || s.video.readyState === 'ended') throw new Error('The selected source has stopped sharing. Choose it again.');
      s.ended = () => this.stop('Sharing ended.');
      s.video.addEventListener('ended', s.ended);
      // Release unrequested audio immediately, including while a mic prompt is open.
      if (!options.sharedAudio) display.getAudioTracks().forEach(track => track.stop());
      let outputVideo = s.video;
      if (options.region) {
        if (!options.tabSource && s.video.getSettings?.().displaySurface !== 'browser') throw new Error('For a rectangle recording, choose a browser tab in the sharing prompt. Windows and screens need Entire source.');
        if (!options.prepareRegion) throw new Error('Rectangle recording is unavailable. Choose Entire source or try a current Chrome or Brave release.');
        this.phase = 'selecting'; this.emit();
        const cropped = await options.prepareRegion(display, { signal: s.abort.signal,
          onError: message => { if (this.current(s)) this.stop(message); } });
        if (!this.adopt(s, cropped)) return;
        outputVideo = cropped.getVideoTracks()[0];
        if (!outputVideo || outputVideo.readyState === 'ended') throw new Error('The selected-area video stopped. Choose the source and rectangle again.');
        this.phase = 'acquiring'; this.emit();
      }
      let microphone;
      if (options.microphone) {
        microphone = await this.devices.getUserMedia({ video: false, audio: { echoCancellation: true, noiseSuppression: true } });
        if (!this.adopt(s, microphone)) return;
        if (!microphone.getAudioTracks().some(track => track.readyState === 'live')) throw new Error('The microphone stopped. Try again or turn off Microphone.');
      }
      const displayAudio = options.sharedAudio && display.getAudioTracks().some(track => track.readyState === 'live');
      const sources = [displayAudio && display, microphone].filter(Boolean);
      let audioTracks = sources.flatMap(stream => stream.getAudioTracks()).filter(track => track.readyState === 'live');
      if (sources.length > 1) {
        s.audio = new this.Audio();
        const destination = s.audio.createMediaStreamDestination();
        this.adopt(s, destination.stream);
        for (const source of sources) s.audio.createMediaStreamSource(new this.Stream(source.getAudioTracks())).connect(destination);
        await s.audio.resume();
        if (!this.current(s)) return;
        audioTracks = destination.stream.getAudioTracks();
      }
      if (!this.current(s)) return;
      const stream = new this.Stream([outputVideo, ...audioTracks]);
      const format = supportedFormats(this.Recorder).find(f => f.mime === options.mime) || supportedFormats(this.Recorder)[0];
      if (!format) throw new Error('No supported recording format was found in this browser.');
      s.format = format;
      s.bitrate = (QUALITIES[options.quality] || QUALITIES.small).bitrate;
      s.recorder = new this.Recorder(stream, { mimeType: format.mime,
        videoBitsPerSecond: s.bitrate, audioBitsPerSecond: 128_000 });
      // The encoder can start later than the request. Keep that delay out of the timer.
      s.recorder.onstart = () => {
        s.startedAt = s.pausedAt ?? this.now();
        s.pausedMs = 0;
      };
      s.recorder.ondataavailable = event => {
        if (!this.current(s) || !event.data.size || s.discard) return;
        s.parts.push(event.data); s.bytes += event.data.size;
        if (s.bytes >= MAX_RECORDING_BYTES) this.stop('Stopped at the 256 MB memory limit. Save this clip before starting another.');
        else if (this.now() >= s.stopAt) this.stop(TIME_LIMIT);
      };
      s.recorder.onerror = () => {
        if (!this.current(s)) return;
        // Keep what was already encoded rather than losing the whole clip.
        if (!s.bytes || s.discard) { this.reset(s, 'The browser’s encoder failed. Recording was released; try another format or lower quality.'); return; }
        this.message = 'The browser’s encoder failed, so recording stopped. The clip recorded so far is ready; try another format or lower quality next time.';
        this.finish(s);
      };
      s.recorder.onstop = () => this.finish(s);
      this.message = options.sharedAudio && !displayAudio ? 'No shared audio was provided. Only your microphone will be recorded if enabled.' : '';
      if (options.prepareCountdown) {
        await options.prepareCountdown({ signal: s.abort.signal });
        if (!this.current(s)) return;
      }
      s.beforeEncode = options.beforeEncode;
      s.deadline = this.now() + startDelay(options.countdown);
      this.phase = 'countdown';
      s.timer = this.interval(() => this.tick(s), 250);
      this.tick(s);
    } catch (error) { if (this.current(s)) this.reset(s, captureError(error)); }
  }

  finish(s) {
    if (!this.current(s)) return;
    const blob = !s.discard && s.bytes ? new Blob(s.parts, { type: s.recorder.mimeType || s.format.mime }) : null;
    const { message, elapsed } = this.snapshot();
    this.reset(s);
    if (blob) {
      this.phase = 'preview'; this.message = message || 'Recording ready. Preview it, then save or discard.';
      this.onResult({ blob, elapsed, extension: s.format.extension, mime: s.format.mime, bitrate: s.bitrate }); this.emit();
    } else if (!s.discard) { this.message = 'The recording was empty. Try a longer clip.'; this.emit(); }
  }

  tick(s) {
    if (!this.current(s)) return;
    if (this.phase === 'countdown' && this.now() >= s.deadline) {
      if (s.video.readyState === 'ended') { this.reset(s, 'Sharing ended before recording started.'); return; }
      const begin = () => {
        if (!this.current(s)) return;
        try { s.stopAt = this.now() + MAX_RECORDING_MS; s.recorder.start(1000); s.deadline = null; this.phase = 'recording'; this.emit(); }
        catch (error) { this.reset(s, captureError(error)); }
      };
      if (s.beforeEncode) {
        this.phase = 'starting'; this.emit();
        Promise.resolve().then(() => s.beforeEncode()).then(begin, error => this.reset(s, captureError(error)));
        return;
      }
      begin();
    }
    if (this.now() >= s.stopAt) this.stop(TIME_LIMIT);
    // Render only when something visible changed, not on every tick.
    const view = this.snapshot(), key = `${view.phase}:${Math.floor(view.elapsed / 1000)}:${view.countdown}:${view.bytes}`;
    if (key !== s.view) { s.view = key; this.emit(); }
  }
  pause() {
    const s = this.session;
    if (this.phase !== 'recording') return;
    try { s.recorder.pause(); s.pausedAt = this.now(); this.phase = 'paused'; this.emit(); }
    catch (error) { this.reset(s, captureError(error)); }
  }
  resume() {
    const s = this.session;
    if (this.phase !== 'paused') return;
    try { s.recorder.resume(); s.pausedMs += this.now() - s.pausedAt; s.pausedAt = null; this.phase = 'recording'; this.emit(); }
    catch (error) { this.reset(s, captureError(error)); }
  }
  stop(message = '') {
    const s = this.session;
    if (!s || this.phase === 'stopping') return;
    if (!['recording', 'paused'].includes(this.phase)) { this.reset(s, message || 'Recording canceled.'); return; }
    s.pausedAt ??= this.now();
    this.phase = 'stopping'; if (message) this.message = message;
    this.clear(s.timer);
    try { s.recorder.stop(); this.release(s); this.emit(); }
    catch (error) { this.reset(s, captureError(error)); }
  }
  discard() {
    const s = this.session;
    if (s) { s.discard = true; this.stop(); }
    else { this.phase = 'idle'; this.message = 'Recording discarded.'; this.emit(); }
  }
  dispose() { if (this.session) this.reset(this.session); }
}
