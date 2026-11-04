import { MIN_CROP_FRAME_RATE, QUALITIES } from './recording.js';

async function request(type, data = {}) {
  const response = await chrome.runtime.sendMessage({ target: 'background', type, ...data });
  if (!response?.ok) throw new Error(response?.error || 'Tab recording could not start. Open the extension from the tab you want to record.');
  return response;
}

export async function captureTab(tabId, { quality, sharedAudio, region }, permission, signal) {
  if (!await permission) throw new Error('Tab recording permission was declined. Allow it to record this tab, or choose the browser sharing prompt.');
  signal.throwIfAborted();
  const { id } = await request('tab-recording-stream', { tabId });
  const size = QUALITIES[quality] || QUALITIES.standard;
  const mandatory = { chromeMediaSource: 'tab', chromeMediaSourceId: id };
  // The crop track cannot request a refresh from the source when MediaRecorder starts.
  const frameRate = region ? { minFrameRate: MIN_CROP_FRAME_RATE } : {};
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { mandatory: { ...mandatory, maxWidth: size.width, maxHeight: size.height, maxFrameRate: 30, ...frameRate } },
    audio: sharedAudio ? { mandatory } : false
  });
  let audio;
  const release = () => { stream.getTracks().forEach(track => track.stop()); if (audio) void audio.close().catch(() => {}); };
  if (signal.aborted) { release(); signal.throwIfAborted(); }
  signal.addEventListener('abort', release, { once: true });
  stream.getVideoTracks()[0].addEventListener('ended', release, { once: true });
  // tabCapture mutes the tab's original output; preserve playback when audio is requested.
  if (sharedAudio && stream.getAudioTracks().length) {
    try {
      audio = new AudioContext(); audio.createMediaStreamSource(stream).connect(audio.destination); await audio.resume();
      signal.throwIfAborted();
    } catch (error) { release(); throw error; }
  }
  return stream;
}

export async function prepareTabCountdown(tabId, signal, feedback, run) {
  signal.throwIfAborted();
  const { token } = await request('tab-recording-countdown', { tabId });
  run.token = token;
  const release = () => {
    if (feedback.tabToken === token) feedback.tabToken = null;
    void request('tab-recording-end', { token }).catch(() => {});
  };
  if (signal.aborted) { release(); signal.throwIfAborted(); }
  signal.addEventListener('abort', release, { once: true });
  feedback.tabToken = token;
}

export const beforeTabEncode = run => request('tab-recording-before-encode', { token: run.token });
