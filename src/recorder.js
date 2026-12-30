import { mountIcons } from './icons.js';
import { Recording, supportedFormats, QUALITIES } from './recording.js';
import { RecordingFeedback } from './recording-feedback.js';
import { recordingDuration, playSelection, trimRecording } from './recording-trim.js';
mountIcons();
const $ = selector => document.querySelector(selector);
const formats = supportedFormats();
const feedback = new RecordingFeedback();
const currentTab = chrome.tabs.getCurrent();
const canStop = phase => phase === 'recording' || phase === 'paused';
let sourceTabId = Number(new URLSearchParams(location.hash.slice(1)).get('source')) || null;
let pendingSource;
history.replaceState(null, '', location.pathname);
let result, saved = false, downloadTimer;
let trim, trimming, selectionPlayback;
const video = $('#video'), trimControls = $('#trim'), saveButton = $('#save');
const trimStart = $('#trim-start'), trimEnd = $('#trim-end');
const MIN_TRIM_TICKS = 25; // Quarter second, with the controls in hundredths of a second.
for (const format of formats) $('#format').add(new Option(format.name, format.mime));
for (const [key, { height, fps }] of Object.entries(QUALITIES)) $('#quality').add(new Option(`${height}p · ${fps} fps`, key));
const time = ms => { const seconds = Math.floor(ms / 1000); return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`; };
const size = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function releasePreview() {
  clearTimeout(downloadTimer);
  downloadTimer = null;
  result?.abort.abort();
  trimming?.abort(); selectionPlayback?.abort();
  trimming = selectionPlayback = null;
  video.pause(); video.removeAttribute('src'); video.load();
  if (result) URL.revokeObjectURL(result.url);
  if (result?.clip) URL.revokeObjectURL(result.clip.url);
  result = trim = null; saved = false;
  renderTrim();
}
function render(state) {
  const stoppable = canStop(state.phase), active = stoppable || state.phase === 'stopping';
  $('#setup').hidden = state.phase !== 'idle';
  $('#live').hidden = ['idle', 'preview', 'selecting'].includes(state.phase);
  $('#live').dataset.phase = state.phase;
  $('#region-select').hidden = state.phase !== 'selecting';
  $('#preview').hidden = state.phase !== 'preview';
  $('#pause').hidden = !stoppable;
  $('#pause').textContent = state.phase === 'paused' ? 'Resume' : 'Pause';
  $('#stop').hidden = !active;
  $('#stop').disabled = state.phase === 'stopping';
  $('#discard-live').hidden = !stoppable;
  $('#cancel').hidden = active;
  $('#state-label').textContent = ({ acquiring: 'Preparing recording', starting: 'Starting recording…', countdown: `Starting in ${state.countdown}…`, recording: 'Recording', paused: 'Paused', stopping: 'Finishing…' })[state.phase] || '';
  $('#signal').style.background = state.phase === 'recording' ? '#e34f4f' : '#e1a644';
  $('#timer').textContent = time(state.elapsed);
  $('#timer').hidden = state.phase === 'countdown';
  $('#countdown-number').hidden = state.phase !== 'countdown';
  $('#countdown-number').textContent = state.countdown;
  $('#size').textContent = size(state.bytes);
  $('#live-hint').textContent = state.phase === 'acquiring' ? 'Finish the browser’s sharing or microphone prompt. Cancel here to release any source already opened.' : state.phase === 'countdown' ? 'Switch to what you want to show. Keep this tab open for controls.' : state.phase === 'paused' ? 'No new frames are recorded while paused. Screen and microphone sharing remain connected until you stop.' : 'Keep this tab open. You can also stop from the ScreenRecorder toolbar popup or the browser’s Stop sharing control.';
  $('#status').textContent = state.message;
  document.title = `${state.phase === 'countdown' ? `Starting in ${state.countdown}…` : state.phase === 'recording' ? '● Recording' : state.phase === 'paused' ? 'Paused' : 'Record a video'} · ScreenRecorder`;
  feedback.update(state);
  if (state.phase === 'idle' && pendingSource !== undefined) {
    const id = pendingSource;
    pendingSource = undefined;
    void chooseSource(id, true);
  }
}
const clock = new URL('./recording-clock-worker.js', import.meta.url);
const recording = new Recording({ onChange: render,
  interval: (callback, ms) => { const worker = new Worker(clock); worker.onmessage = callback; worker.postMessage(ms); return worker; },
  clear: worker => worker?.terminate(), onResult: output => {
  result = { ...output, url: URL.createObjectURL(output.blob), abort: new AbortController() }; saved = false;
  video.src = result.url;
  $('#filename').value = `Recording-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
  $('#extension').textContent = `.${result.extension}`;
  $('#result-info').textContent = `${result.extension.toUpperCase()} · ${size(result.blob.size)} · Capture and microphone released`;
  void prepareTrim(result);
} });
render(recording.snapshot());
async function chooseSource(id, announce = false) {
  sourceTabId = id;
  const option = $('#source option[value=tab]');
  option.disabled = !id;
  $('#source').value = id ? 'tab' : 'display';
  updateSourceHint();
  if (!id) {
    option.textContent = 'Tab opened from the toolbar';
    return;
  }
  try {
    const tab = await chrome.tabs.get(id);
    if (sourceTabId !== id) return;
    if (!/^(https?|file):/.test(tab.url || '')) throw new Error('The source tab is no longer available.');
    const title = (tab.title || new URL(tab.url).hostname).slice(0, 80);
    option.textContent = `This tab: ${title}`;
    if (announce) $('#status').textContent = `Source changed to “${title}”, the tab you last opened the extension from.`;
  } catch {
    if (sourceTabId === id) void chooseSource(null);
  }
}
function updateSourceHint() {
  const tab = $('#source').value === 'tab', region = $('#capture-mode').value === 'region';
  $('#source-hint').textContent = tab
    ? `${region ? 'Select the rectangle here, then the' : 'The'} countdown runs on that tab. Chrome may ask for tab recording permission the first time.`
    : region ? 'Choose a tab in the sharing prompt, then select the rectangle here. The countdown shows in this recorder.'
      : 'Choose a tab, window, or screen. The countdown shows in this recorder. For a countdown on a page, open the extension from that page.';
  $('#start').lastChild.textContent = region ? (tab ? 'Select rectangle in this tab' : 'Choose tab & select rectangle') : (tab ? 'Record this tab' : 'Choose source & record');
}
$('#source').onchange = updateSourceHint;
if (sourceTabId) void chooseSource(sourceTabId);
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.target !== 'recorder') return;
  void currentTab.then(tab => {
    if (message.ownerTabId !== tab.id) return;
    if (message.type === 'get-phase') { respond({ phase: recording.phase }); return; }
    if (message.type === 'stop') {
      if (canStop(recording.phase)) {
        $('#discard-dialog').close('cancel');
        recording.stop();
      } else if (!['stopping', 'preview'].includes(recording.phase)) { respond({ ok: false }); return; }
      respond({ ok: true });
      return;
    }
    if (message.type === 'source-choice') {
      if (recording.phase === 'idle') void chooseSource(message.tabId);
      else pendingSource = message.tabId;
    }
    if (message.type === 'cancel-countdown' && ['acquiring', 'selecting', 'countdown', 'starting'].includes(recording.phase)) recording.discard();
    respond({ ok: true });
  });
  return true;
});
if (!formats.length || !navigator.mediaDevices?.getDisplayMedia) {
  $('#start').disabled = true;
  $('#status').textContent = 'Screen recording is unavailable in this browser. Use a current Chrome or Brave release.';
}
$('#start').onclick = () => {
  feedback.arm($('#sound-cues').checked);
  const quality = $('#quality').value, region = $('#capture-mode').value === 'region', sharedAudio = $('#shared-audio').checked;
  const targeted = $('#source').value === 'tab', tabId = sourceTabId, run = {};
  // Request optional permission directly from this click, before any await/import.
  const permission = targeted ? chrome.permissions.request({ permissions: ['tabCapture'] }).catch(() => false) : null;
  void recording.start({ quality, mime: $('#format').value, region, tabSource: targeted,
    acquireDisplay: targeted ? async (_, { signal }) => (await import('./recording-tab.js')).captureTab(tabId, { quality, sharedAudio }, permission, signal) : undefined,
    prepareCountdown: targeted ? async ({ signal }) => (await import('./recording-tab.js')).prepareTabCountdown(tabId, signal, feedback, run) : undefined,
    beforeEncode: targeted ? async () => (await import('./recording-tab.js')).beforeTabEncode(run) : undefined,
    countdown: Number($('#countdown').value), microphone: $('#microphone').checked, sharedAudio,
    prepareRegion: async (display, lifecycle) => {
      const [{ selectRegion }, tab] = await Promise.all([import('./recording-region.js'), chrome.tabs.getCurrent()]);
      lifecycle.signal.throwIfAborted();
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return selectRegion(display, { video: $('#region-source'), overlay: $('#region-overlay'), box: $('#region-box'),
        readout: $('#region-readout'), confirm: $('#region-start'), all: $('#region-all') }, QUALITIES[quality], { ...lifecycle, tabSource: targeted });
    } });
};
$('#capture-mode').onchange = updateSourceHint;
$('#region-cancel').onclick = () => recording.discard();
addEventListener('keydown', event => {
  if (event.key === 'Escape' && ['acquiring', 'selecting', 'countdown', 'starting'].includes(recording.phase)) {
    event.preventDefault(); recording.discard();
  }
});
$('#pause').onclick = () => recording.phase === 'paused' ? recording.resume() : recording.pause();
$('#stop').onclick = () => recording.stop();
$('#cancel').onclick = () => recording.discard();
const prompts = {
  discard: ['Discard this recording?', 'Your temporary recording will be released. Saved files stay available.', 'Discard'],
  close: ['Close the recorder?', 'Check that your download has finished first. The temporary preview will be released.', 'Close']
};
async function confirmDiscard(kind = 'discard') {
  const dialog = $('#discard-dialog');
  if (dialog.open) return false;
  const [title, body, action] = prompts[kind];
  $('#discard-title').textContent = title; dialog.querySelector('p').textContent = body;
  dialog.querySelector('[value=discard]').textContent = action;
  dialog.querySelector('[value=cancel]').textContent = result ? 'Keep preview' : 'Keep recording';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'discard'), { once: true });
  });
}
async function discard() {
  if (!await confirmDiscard()) return;
  releasePreview(); recording.discard();
}
$('#discard').onclick = discard;
$('#discard-live').onclick = discard;

const trimTime = seconds => `${time(Math.round(seconds * 100) * 10)}.${(Math.round(seconds * 100) % 100).toString().padStart(2, '0')}`;
const selectedTime = tick => Math.min(tick / 100, trim.duration);
const isTrimmed = () => trim && (trim.start !== 0 || trim.end !== trim.max);
function renderTrim() {
  trimControls.hidden = !trim;
  trimControls.disabled = !!trimming;
  $('#trim-export').hidden = !trimming;
  saveButton.disabled = !!(trimming || downloadTimer);
  saveButton.lastChild.textContent = isTrimmed() ? 'Save trimmed video' : 'Save video';
  if (!trim) return;
  const start = selectedTime(trim.start), end = selectedTime(trim.end);
  for (const [input, value, seconds] of [[trimStart, trim.start, start], [trimEnd, trim.end, end]]) {
    input.max = trim.max; input.value = value;
    input.setAttribute('aria-valuetext', trimTime(seconds));
    $(`#${input.id}-time`).textContent = trimTime(seconds);
  }
  const timeline = $('#trim-timeline');
  timeline.style.setProperty('--start', `${start / trim.duration * 100}%`);
  timeline.style.setProperty('--end', `${end / trim.duration * 100}%`);
  $('#trim-length').textContent = `${trimTime(end - start)} selected`;
  $('#trim-reset').disabled = !isTrimmed();
  $('#trim-play').textContent = selectionPlayback ? 'Stop selection' : 'Play selection';
}

async function prepareTrim(output) {
  if (!video.captureStream) return;
  try {
    const duration = await recordingDuration(video, output.abort.signal);
    if (result !== output || !Number.isFinite(duration)) return;
    if (Math.round(duration) < Math.floor(output.elapsed / 1000)) {
      $('#result-info').textContent = `The file is shorter than the timer (${trimTime(duration)} of ${time(output.elapsed)}). Check the end before sharing.`;
    }
    if (duration <= MIN_TRIM_TICKS / 100) return;
    const max = Math.ceil(duration * 100);
    trim = { duration, max, start: 0, end: max };
    renderTrim();
  } catch { /* The original is still available for playback and download. */ }
}

function setBoundary(boundary, value, seek) {
  if (!trim || trimming) return;
  selectionPlayback?.abort(); video.pause();
  const min = boundary === 'start' ? 0 : trim.start + MIN_TRIM_TICKS;
  const max = boundary === 'start' ? Math.floor(selectedTime(trim.end) * 100 - MIN_TRIM_TICKS + 1e-6) : trim.max;
  const next = Math.max(min, Math.min(max, value));
  if (trim[boundary] !== next) saved = false;
  trim[boundary] = next;
  if (seek) video.currentTime = selectedTime(next);
  renderTrim();
}
trimStart.oninput = () => setBoundary('start', trimStart.valueAsNumber, true);
trimEnd.oninput = () => setBoundary('end', trimEnd.valueAsNumber, true);
const playheadTick = () => video.currentTime >= trim.duration ? trim.max : Math.round(video.currentTime * 100);
$('#trim-start-here').onclick = () => setBoundary('start', playheadTick());
$('#trim-end-here').onclick = () => setBoundary('end', playheadTick());
$('#trim-reset').onclick = () => {
  selectionPlayback?.abort(); video.pause(); video.currentTime = 0;
  trim.start = 0; trim.end = trim.max; saved = false;
  renderTrim();
};
$('#trim-play').onclick = async () => {
  if (selectionPlayback) { selectionPlayback.abort(); return; }
  const controller = selectionPlayback = new AbortController();
  renderTrim();
  try { await playSelection(video, selectedTime(trim.start), selectedTime(trim.end), controller.signal); }
  catch { if (!controller.signal.aborted) $('#status').textContent = 'Could not play the selection. Try the video controls.'; }
  finally { if (selectionPlayback === controller) { selectionPlayback = null; renderTrim(); } }
};

function downloadVideo(url, filename) {
  const link = document.createElement('a'); link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  // A requested download can still be canceled, so Done asks once more before releasing the blob.
  saved = true;
  $('#status').textContent = 'Download requested. Check it has finished before closing this preview.';
  downloadTimer = setTimeout(() => { downloadTimer = null; renderTrim(); }, 1500);
  renderTrim();
}

saveButton.onclick = async () => {
  const output = result;
  if (!output || trimming || downloadTimer) return;
  const name = $('#filename').value.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\.(webm|mp4)$/i, '') || 'Recording';
  const filename = `${name}.${output.extension}`;
  if (!isTrimmed()) { downloadVideo(output.url, filename); return; }
  const start = selectedTime(trim.start), end = selectedTime(trim.end);
  if (output.clip?.start === start && output.clip.end === end) { downloadVideo(output.clip.url, filename); return; }
  selectionPlayback?.abort(); video.pause();
  const controller = trimming = new AbortController();
  $('#trim-progress').value = 0;
  $('#status').textContent = 'Trimming video. Saving can take about as long as the selected clip.';
  renderTrim();
  $('#trim-cancel').focus();
  const visibility = () => {
    if (document.hidden) controller.abort(new Error('Trim stopped when the recorder tab was hidden. Save again when you’re ready.'));
  };
  document.addEventListener('visibilitychange', visibility);
  try {
    const blob = await trimRecording(output, start, end, controller.signal, value => { $('#trim-progress').value = value; });
    if (result !== output || controller.signal.aborted) return;
    if (output.clip) URL.revokeObjectURL(output.clip.url);
    output.clip = { start, end, url: URL.createObjectURL(blob) };
    downloadVideo(output.clip.url, filename);
  } catch {
    if (result === output) {
      $('#status').textContent = controller.signal.aborted
        ? controller.signal.reason.message
        : 'Could not save the trimmed clip. Try again, or choose Reset trim to save the original.';
    }
  } finally {
    document.removeEventListener('visibilitychange', visibility);
    if (trimming === controller) {
      const restoreFocus = document.activeElement === $('#trim-cancel');
      trimming = null; renderTrim();
      if (restoreFocus && !saveButton.disabled) saveButton.focus();
    }
  }
};
$('#trim-cancel').onclick = () => trimming?.abort(new Error('Trim canceled. Your original preview is still available.'));
$('#done').onclick = async () => {
  if ((recording.session || result) && !await confirmDiscard(recording.session || !saved ? 'discard' : 'close')) return;
  recording.dispose(); releasePreview(); window.close();
};
addEventListener('beforeunload', event => {
  if (recording.session || result) { event.preventDefault(); event.returnValue = ''; }
});
addEventListener('pagehide', () => { recording.dispose(); feedback.dispose(); releasePreview(); });
