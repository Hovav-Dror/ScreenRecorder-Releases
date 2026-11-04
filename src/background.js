import { planTiles } from './geometry.js';

let creating;
let lastCapture = 0;
let captureQueue = Promise.resolve();
let openingRecorder;
let recorderStatusOwner;
let badgeQueue = Promise.resolve();
// Watch tab switches only while a capture runs, so ordinary browsing does not wake the worker.
function cancelOnSwitch({ tabId, windowId }) {
  for (const [id, job] of jobs) if (id !== tabId) chrome.tabs.get(id).then(tab => { if (tab.windowId === windowId) job.cancelled = true; }).catch(() => {});
}
const jobs = new class extends Map {
  set(key, value) { super.set(key, value); if (!chrome.tabs.onActivated.hasListener(cancelOnSwitch)) chrome.tabs.onActivated.addListener(cancelOnSwitch); return this; }
  delete(key) { const deleted = super.delete(key); if (!this.size) chrome.tabs.onActivated.removeListener(cancelOnSwitch); return deleted; }
}();
const tabRecordings = new Map();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const content = (tabId, type, data = {}) => chrome.tabs.sendMessage(tabId, { target: 'content', type, ...data });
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

async function capture(tabId, windowId) {
  // Serialize globally: Chrome allows at most two captures per second.
  const operation = captureQueue.then(async () => {
    await pause(Math.max(0, 550 - (Date.now() - lastCapture)));
    const [active] = await chrome.tabs.query({ active: true, windowId });
    if (active?.id !== tabId) throw new Error('Capture stopped because you switched tabs. Return to the page and try again.');
    lastCapture = Date.now();
    return chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  });
  captureQueue = operation.catch(() => {});
  return operation;
}

async function openEditor(id) {
  try {
    const tab = await chrome.tabs.create({ url: chrome.runtime.getURL(`editor.html?session=${encodeURIComponent(id)}`) });
    await engine('bind', { id, tabId: tab.id });
  } catch (error) { await engine('discard', { id }); throw error; }
}
function check(job) { if (job.cancelled) throw new Error('Capture canceled.'); }
const filename = () => `Screenshot-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`;

async function fullPage(tab, job) {
  const id = crypto.randomUUID();
  try {
    const page = await content(tab.id, 'full-start');
    if (!page.ok) throw new Error(page.error);
    const plan = planTiles(page);
    await engine('mosaic-start', { id, width: plan.width, height: plan.height });
    for (const [index, tile] of plan.tiles.entries()) {
      check(job);
      const position = await content(tab.id, 'full-scroll', { x: tile.x, y: tile.y, index, total: plan.tiles.length });
      if (!position.ok) throw new Error(position.error);
      check(job);
      const image = await capture(tab.id, tab.windowId);
      check(job);
      // Also verifies that the page did not scroll between positioning and capture.
      const progress = await content(tab.id, 'full-progress', { index: index + 1, total: plan.tiles.length });
      if (!progress.ok) throw new Error(progress.error);
      await engine('mosaic-tile', { id, image, tile, scroll: position.scroll, viewport: position.viewport, scale: page.scale });
    }
    check(job);
    const result = await engine('mosaic-end', { id, name: filename() });
    await content(tab.id, 'finish');
    await openEditor(result.id);
  } catch (error) {
    await engine('discard', { id }).catch(() => {});
    await content(tab.id, 'finish', { error: job.cancelled ? '' : error.message }).catch(() => {});
  } finally { jobs.delete(tab.id); }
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
        if (source) await recorderMessage(existing.tabId, { type: 'source-choice', tabId: source.id }).catch(() => {});
        await focusRecorder(existing.tabId);
      } else await chrome.tabs.create({ url: chrome.runtime.getURL(`recorder.html${source ? `#source=${source.id}` : ''}`) });
    })().finally(() => { openingRecorder = null; });
    await openingRecorder;
    return {};
  }
  if (message.type === 'import-image') {
    if (!sender.url?.startsWith(chrome.runtime.getURL('editor.html'))) throw new Error('Open the editor to import an image.');
    if (typeof message.image !== 'string' || message.image.length > 48 * 1024 * 1024 || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(message.image)) throw new Error('Choose a supported image smaller than 32 MB.');
    const result = await engine('image', { image: message.image, name: String(message.name || 'Imported image').slice(0, 180) });
    await openEditor(result.id);
    return {};
  }
  if (message.type === 'start') {
    if (sender.url !== chrome.runtime.getURL('popup.html')) throw new Error('Open the extension popup to start a capture.');
    if (!['area', 'visible', 'full'].includes(message.mode)) throw new Error('Unknown capture mode.');
    const tab = await chrome.tabs.get(message.tabId);
    if (!/^(https?|file):/.test(tab.url || '')) throw new Error('Open a regular webpage first. Browser settings, the web store, and other protected pages cannot use area or scrolling capture.');
    if (jobs.has(tab.id)) throw new Error('A capture is already running on this page. Press Escape to cancel it.');
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content.js'] }); }
    catch { throw new Error('This page blocks capture tools. Try a regular webpage, or enable file access for a local file.'); }
    if (message.mode === 'area') {
      const result = await content(tab.id, 'area-start');
      if (!result.ok) throw new Error(result.error);
      return {};
    }
    const job = { cancelled: false };
    jobs.set(tab.id, job);
    if (message.mode === 'full') { void fullPage(tab, job); return {}; }
    let handoff;
    try {
      await content(tab.id, 'finish');
      const result = await engine('image', { image: await capture(tab.id, tab.windowId), name: filename() });
      handoff = result.id;
      check(job);
      await openEditor(result.id);
      return {};
    } catch (error) { if (handoff) await engine('discard', { id: handoff }).catch(() => {}); throw error; }
    finally { jobs.delete(tab.id); }
  }
  if (message.type === 'area-action') {
    if (!sender.tab || sender.frameId !== 0 || !['copy', 'capture'].includes(message.action)) throw new Error('Invalid selection request.');
    if (jobs.has(sender.tab.id)) throw new Error('Another capture is in progress.');
    const job = { cancelled: false };
    jobs.set(sender.tab.id, job);
    let handoff;
    try {
      const image = await capture(sender.tab.id, sender.tab.windowId);
      check(job);
      const result = await engine('image', { image, rect: message.rect, viewport: message.viewport, copy: message.action === 'copy', name: filename() });
      handoff = result.id;
      check(job);
      if (message.action === 'capture') await openEditor(result.id);
      return message.action === 'copy' ? { image: result.image } : {};
    } catch (error) { if (handoff) await engine('discard', { id: handoff }).catch(() => {}); throw error; }
    finally { jobs.delete(sender.tab.id); }
  }
  if (message.type === 'cancel') { if (sender.tab) { const job = jobs.get(sender.tab.id); if (job) job.cancelled = true; } return {}; }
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
