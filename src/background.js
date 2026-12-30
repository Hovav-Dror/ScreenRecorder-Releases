import { planFullCapture, MAX_FILE_BYTES } from './geometry.js';

let creating;
let lastCapture = 0;
let captureQueue = Promise.resolve();
let openingRecorder;
let recorderStatusOwner;
let badgeQueue = Promise.resolve();
const jobs = new Map();
function cancelOnSwitch({ tabId, windowId }) {
  for (const job of jobs.values()) {
    if (job.windowId === windowId && job.tabId !== tabId) job.cancelled = true;
  }
}

function beginCapture(tab, details) {
  if (jobs.has(tab.id)) throw new Error('A capture is already running on this page. Press Escape to cancel it.');
  const job = { tabId: tab.id, windowId: tab.windowId, cancelled: false, ...details };
  if (!jobs.size) chrome.tabs.onActivated.addListener(cancelOnSwitch);
  jobs.set(tab.id, job);
  return job;
}
function endCapture(job) {
  jobs.delete(job.tabId);
  if (!jobs.size) chrome.tabs.onActivated.removeListener(cancelOnSwitch);
}

const tabRecordings = new Map();
const pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });
const content = (tabId, type, data = {}, documentId) =>
  chrome.tabs.sendMessage(tabId, { target: 'content', type, ...data }, documentId ? { documentId } : {});
const isRecorder = context => context.documentUrl?.split(/[?#]/)[0] === chrome.runtime.getURL('recorder.html');
const recorderContexts = async () => (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).filter(isRecorder);
const fromRecorder = sender => sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL('recorder.html');
const recorderMessage = (ownerTabId, data) => chrome.runtime.sendMessage({ target: 'recorder', ownerTabId, ...data });
async function focusRecorder(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
const tabCountdown = (binding, type, data = {}) => chrome.tabs.sendMessage(binding.tabId,
  { target: 'tab-countdown', type, token: binding.token, ...data }, { documentId: binding.documentId });
async function endTabRecording(token) {
  const binding = tabRecordings.get(token);
  if (!binding) return;
  tabRecordings.delete(token);
  await tabCountdown(binding, 'clear').catch(() => {});
}
async function sourceTab(id) {
  if (!Number.isInteger(id) || id <= 0) throw new Error('Open the extension from the tab you want to record.');
  const tab = await chrome.tabs.get(id);
  if (!/^(https?|file):/.test(tab.url || '')) throw new Error('Open the extension from a regular webpage to record that tab with an on-page countdown.');
  return tab;
}

function recordingBadge(phase = 'idle', countdown = 0) {
  const text = ({ acquiring: '…', selecting: 'AREA', starting: '…', countdown: String(countdown), recording: 'REC', paused: '❚❚', stopping: '…' })[phase] || '';
  const title = ({ acquiring: 'Choose a recording source', selecting: 'Select a recording rectangle', countdown: `Recording starts in ${countdown} seconds`, recording: 'Recording · Open for controls', paused: 'Recording paused · Open for controls', stopping: 'Finishing recording' })[phase] || 'Take a screenshot';
  badgeQueue = badgeQueue.catch(() => {}).then(() => Promise.all([
    chrome.action.setBadgeText({ text }), chrome.action.setTitle({ title }),
    chrome.action.setBadgeBackgroundColor({ color: phase === 'recording' ? '#c92a2a' : '#806000' })
  ]));
  return badgeQueue;
}

async function engine(type, data = {}) {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [chrome.runtime.getURL('offscreen.html')] });
  if (!contexts.length) {
    if (!creating) creating = chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Crop and stitch screenshot image blobs locally in memory.' }).finally(() => { creating = null; });
    await creating;
  }
  const result = await chrome.runtime.sendMessage({ target: 'offscreen', type, ...data });
  if (!result?.ok) throw new Error(result?.error || 'Image processing is unavailable. Try again.');
  return result;
}

function capture(job) {
  const { tabId, windowId } = job;
  // Serialize globally: Chrome allows at most two captures per second.
  const operation = captureQueue.then(async () => {
    await pause(Math.max(0, 550 - (Date.now() - lastCapture)));
    check(job);
    const [active] = await chrome.tabs.query({ active: true, windowId });
    if (active?.id !== tabId) throw new Error('Capture stopped because you switched tabs. Return to the page and try again.');
    lastCapture = Date.now();
    return chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  });
  captureQueue = operation.catch(() => {});
  return operation;
}

async function openEditor(id, crop = false) {
  const params = new URLSearchParams({ session: id });
  if (crop) params.set('tool', 'crop');
  const tab = await chrome.tabs.create({ url: chrome.runtime.getURL(`editor.html?${params}`) });
  await engine('bind', { id, tabId: tab.id });
}
function check(job) { if (job.cancelled) throw new Error('Capture canceled.'); }
const filename = () => `Screenshot-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;
const scrollingAccessError = 'Full-page capture is unavailable here. Choose Visible part to capture what’s on screen.';
const pdfFileHelp = 'Could not read the PDF from this tab. Save it from the PDF viewer, then choose Open image or PDF.';

async function readPdf(tabId, documentId) {
  const source = await content(tabId, 'read-pdf', { maxBytes: MAX_FILE_BYTES }, documentId).catch(() => null);
  if (!source?.ok) throw new Error(pdfFileHelp);
  if (source.tooLarge) throw new Error('A PDF must be 32 MB or smaller to capture it as an image.');
  return source.file;
}

// Every single-image request produces either clipboard pixels or one editor handoff.
/** @param {{kind: 'visible' | 'crop'} | {kind: 'pdf', documentId: string} | {kind: 'file', file: string, name: string} |
 * {kind: 'area', action: 'copy' | 'capture', rect: import('./geometry.js').Rect, viewport: import('./geometry.js').Size}} source */
async function captureImage(tab, source) {
  const job = beginCapture(tab);
  let id;
  try {
    let image;
    switch (source.kind) {
      case 'file': image = source.file; break;
      case 'pdf': image = await readPdf(tab.id, source.documentId); break;
      case 'area': image = await capture(job); break;
      case 'visible':
      case 'crop':
        await content(tab.id, 'finish').catch(() => {});
        image = await capture(job);
        break;
    }
    check(job);
    const area = source.kind === 'area' ? source : null;
    const copy = area?.action === 'copy';
    const name = source.kind === 'file' ? source.name : filename();
    const result = await engine('image', { image, rect: area?.rect, viewport: area?.viewport, copy, name });
    id = result.id;
    check(job);
    if (copy) return { image: result.image };
    await openEditor(id, source.kind === 'crop');
    return {};
  } catch (error) {
    if (id) await engine('discard', { id }).catch(() => {});
    throw error;
  } finally { endCapture(job); }
}

async function fullPage(tab, job) {
  const id = crypto.randomUUID();
  const onPage = (type, data) => content(tab.id, type, { request: job.request, ...data }, job.documentId);
  try {
    check(job);
    const page = await onPage('full-start');
    if (!page.ok) throw new Error(page.error);
    const plan = planFullCapture(page);
    await engine('mosaic-start', { id, width: plan.width, height: plan.height, background: page.background });
    let captured = 0;
    for (const panel of plan.panels) {
      for (const [index, tile] of panel.tiles.entries()) {
        check(job);
        const position = await onPage('full-scroll', { tile, index, region: panel.index });
        if (!position.ok) throw new Error(position.error);
        check(job);
        const image = await capture(job);
        check(job);
        // Also verifies that the page did not scroll between positioning and capture.
        const progress = await onPage('full-progress', { index: ++captured, total: plan.total });
        if (!progress.ok) throw new Error(progress.error);
        await engine('mosaic-tile', {
          id, image, tile, origin: position.origin, scroll: position.scroll, viewport: position.viewport,
          scale: page.scale, offset: panel.offset, backdrop: captured === 1 ? plan.backdrop : []
        });
      }
    }
    check(job);
    const result = await engine('mosaic-end', { id, name: filename(), copy: page.copy });
    check(job);
    if (page.copy) {
      const copied = await onPage('area-copy', { image: result.image });
      if (!copied.ok) throw new Error(copied.error);
    }
    check(job);
    const finish = await onPage('finish');
    if (!finish?.finished) throw new Error('Capture canceled.');
    check(job);
    if (!page.copy) await openEditor(id);
  } catch (error) {
    await engine('discard', { id }).catch(() => {});
    await onPage('finish', { error: job.cancelled ? '' : error.message }).catch(() => {});
  } finally { endCapture(job); }
}

async function handle(message, sender) {
  if (['tab-recording-stream', 'tab-recording-countdown', 'tab-recording-before-encode', 'tab-recording-end'].includes(message.type)) {
    if (!fromRecorder(sender) || !sender.tab) throw new Error('Open the recorder to use tab recording.');
    if (message.type === 'tab-recording-stream') {
      await sourceTab(message.tabId);
      if (!await chrome.permissions.contains({ permissions: ['tabCapture'] })) throw new Error('Allow the optional tab recording permission first.');
      const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: message.tabId, consumerTabId: sender.tab.id });
      return { id };
    }
    if (message.type === 'tab-recording-countdown') {
      const tab = await sourceTab(message.tabId), token = crypto.randomUUID();
      let binding;
      try {
        const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/tab-countdown.js'] });
        binding = { token, tabId: tab.id, documentId: injection.documentId, owner: sender.tab.id };
        tabRecordings.set(token, binding);
        await tabCountdown(binding, 'mount');
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
        return { token };
      } catch {
        if (binding) await endTabRecording(token);
        throw new Error('The countdown could not open on that page. Open the extension from the target tab again, then retry.');
      }
    }
    const binding = tabRecordings.get(message.token);
    if (!binding && message.type === 'tab-recording-end') return {};
    if (!binding || binding.owner !== sender.tab.id) throw new Error('This tab recording has ended. Open the extension from the source tab and retry.');
    if (message.type === 'tab-recording-end') { await endTabRecording(message.token); return {}; }
    const result = await tabCountdown(binding, 'before-encode');
    if (!result?.ok) throw new Error('The source page changed before recording started. Open the extension there and retry.');
    return {};
  }
  if (message.type === 'tab-recording-cancel') {
    const binding = tabRecordings.get(message.token);
    if (!binding || sender.tab?.id !== binding.tabId || sender.documentId !== binding.documentId) throw new Error('This countdown has ended.');
    await recorderMessage(binding.owner, { type: 'cancel-countdown' });
    return {};
  }
  if (message.type === 'recorder-status') {
    if (!fromRecorder(sender) || !sender.tab) throw new Error('Recording status must come from the recorder.');
    if (!['idle', 'acquiring', 'selecting', 'countdown', 'starting', 'recording', 'paused', 'stopping', 'preview'].includes(message.phase)) throw new Error('Invalid recording status.');
    if (message.phase === 'countdown' && (!Number.isInteger(message.countdown) || message.countdown < 0 || message.countdown > 10)) throw new Error('Invalid recording countdown.');
    const active = !['idle', 'preview'].includes(message.phase);
    if (!active && recorderStatusOwner != null && recorderStatusOwner !== sender.tab.id) return {};
    recorderStatusOwner = active ? sender.tab.id : null;
    await recordingBadge(message.phase, message.countdown);
    const binding = tabRecordings.get(message.tabToken);
    if (binding?.owner === sender.tab.id && message.phase === 'countdown') {
      await tabCountdown(binding, 'state', { phase: message.phase, countdown: message.countdown });
    }
    return {};
  }
  if (['get-recorder-phase', 'stop-recording'].includes(message.type)) {
    if (sender.url !== chrome.runtime.getURL('popup.html')) throw new Error('Open the extension popup to control recording.');
    const [recorder] = await recorderContexts();
    if (message.type === 'get-recorder-phase') {
      if (!recorder) return { phase: 'idle' };
      return recorderMessage(recorder.tabId, { type: 'get-phase' });
    }
    if (!recorder) throw new Error('The recorder is no longer open.');
    const result = await recorderMessage(recorder.tabId, { type: 'stop' });
    if (!result?.ok) throw new Error('There is no active recording to stop.');
    await focusRecorder(recorder.tabId);
    return {};
  }
  if (message.type === 'open-recorder') {
    if (sender.url !== chrome.runtime.getURL('popup.html')) throw new Error('Open the extension popup to use the recorder.');
    // Reuse its tab, including an unsaved preview, without persistent tab access.
    if (!openingRecorder) openingRecorder = (async () => {
      const source = Number.isInteger(message.tabId) ? await sourceTab(message.tabId).catch(() => null) : null;
      const [existing] = await recorderContexts();
      if (existing?.tabId >= 0) {
        if (message.tabId !== existing.tabId) {
          await recorderMessage(existing.tabId, { type: 'source-choice', tabId: source?.id ?? null }).catch(() => {});
        }
        await focusRecorder(existing.tabId);
      } else await chrome.tabs.create({ url: chrome.runtime.getURL(`recorder.html${source ? `#source=${source.id}` : ''}`) });
    })().finally(() => { openingRecorder = null; });
    await openingRecorder;
    return {};
  }
  if (message.type === 'import-file') {
    if (!sender.tab || sender.url?.split('?')[0] !== chrome.runtime.getURL('editor.html') ||
        typeof message.file !== 'string' || !message.file.startsWith('blob:' + chrome.runtime.getURL(''))) {
      throw new Error('Open the editor to import a file.');
    }
    return captureImage(sender.tab, { kind: 'file', file: message.file, name: String(message.name || 'Imported image').slice(0, 180) });
  }
  if (message.type === 'start') {
    if (sender.url !== chrome.runtime.getURL('popup.html')) throw new Error('Open the extension popup to start a capture.');
    const { mode } = message;
    if (!['area', 'visible', 'full'].includes(mode)) throw new Error('Unknown capture mode.');
    const tab = await chrome.tabs.get(message.tabId);
    let injection;
    if (mode !== 'visible') {
      try { [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content.js'] }); }
      catch { /* The browser can allow visible capture even when it blocks scripts. */ }
    }
    if (jobs.has(tab.id)) throw new Error('A capture is already running on this page. Press Escape to cancel it.');
    if (mode === 'area' && injection) {
      const result = await content(tab.id, 'area-start', {}, injection.documentId);
      if (!result.ok) throw new Error(result.error);
      return {};
    }
    if (mode === 'full' && !injection?.result) {
      const url = tab.url || '';
      if (!injection && /^file:.*\.pdf(?:[?#]|$)/i.test(url)) throw new Error(pdfFileHelp);
      if (!injection && url.startsWith('file:')) throw new Error('Enable Allow access to file URLs in the extension details to capture a local file.');
      if (!injection || !/^(https?|file):/.test(url)) throw new Error(scrollingAccessError);
      const result = await content(tab.id, 'full-prepare', { keepFrame: message.keepFrame !== false }, injection.documentId);
      if (!result.ok) throw new Error(result.error);
      return {};
    }
    return captureImage(tab, mode === 'full' ? { kind: 'pdf', documentId: injection.documentId }
      : { kind: mode === 'area' ? 'crop' : 'visible' });
  }
  if (message.type === 'full-capture') {
    if (!sender.tab || sender.frameId !== 0 || !sender.documentId || !Number.isSafeInteger(message.request)) {
      throw new Error('Invalid full-page capture request.');
    }
    const job = beginCapture(sender.tab, { request: message.request, documentId: sender.documentId });
    void fullPage(sender.tab, job);
    return {};
  }
  if (message.type === 'area-action') {
    if (!sender.tab || sender.frameId !== 0 || !['copy', 'capture'].includes(message.action)) throw new Error('Invalid selection request.');
    const { action, rect, viewport } = message;
    return captureImage(sender.tab, { kind: 'area', action, rect, viewport });
  }
  if (message.type === 'cancel') {
    const job = jobs.get(sender.tab?.id);
    if (job && (!job.documentId || (sender.documentId === job.documentId && message.request === job.request))) job.cancelled = true;
    return {};
  }
  if (message.type === 'editor-take') {
    if (!sender.tab || new URL(sender.url).pathname !== '/editor.html' || !sender.url.startsWith(chrome.runtime.getURL('editor.html'))) throw new Error('Invalid editor session.');
    return engine('take', { id: message.id, tabId: sender.tab.id });
  }
  throw new Error('Unknown capture request.');
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== 'background' || sender.id !== chrome.runtime.id) return;
  handle(message, sender).then(value => respond({ ...value, ok: true }), error => respond({ ok: false, error: error.message }));
  return true;
});
chrome.tabs.onRemoved.addListener(tabId => {
  for (const [token, binding] of tabRecordings) if (binding.owner === tabId || binding.tabId === tabId) void endTabRecording(token);
  const job = jobs.get(tabId); if (job) job.cancelled = true;
  // One query of live contexts, rather than relying on worker memory surviving suspension.
  chrome.runtime.getContexts({ contextTypes: ['TAB', 'OFFSCREEN_DOCUMENT'] }).then(contexts => {
    if (!contexts.some(isRecorder) || recorderStatusOwner === tabId) { recorderStatusOwner = null; void recordingBadge(); }
    // Avoid creating an offscreen document just to remove a nonexistent session.
    if (contexts.some(context => context.contextType === 'OFFSCREEN_DOCUMENT')) return engine('remove-owner', { tabId });
  }).catch(() => {});
});
