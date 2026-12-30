import { mountIcons } from './icons.js';
mountIcons();

const record = document.querySelector('#record');
const stop = document.querySelector('#stop-recording');
const status = document.querySelector('#status');
const keepFrame = document.querySelector('#keep-frame');
const preference = 'keep-header-and-sidebar';
try { keepFrame.checked = localStorage.getItem(preference) !== 'false'; }
catch { /* Preferences can be disabled. */ }
keepFrame.onchange = () => {
  try { localStorage.setItem(preference, String(keepFrame.checked)); }
  catch { /* Still applies to this capture. */ }
};

let phase, pending = false;
function render() {
  const active = ['recording', 'paused', 'stopping'].includes(phase);
  record.hidden = active;
  stop.hidden = !active;
  record.querySelector('strong').textContent = phase === 'preview' ? 'Open video preview' : 'Record a video';
  stop.querySelector('small').textContent = phase === 'paused' ? 'Recording paused' : 'Recording in progress';
  stop.querySelector('strong').textContent = phase === 'stopping' ? 'Finishing recording…' : 'Stop recording';
  for (const control of document.querySelectorAll('button, input')) control.disabled = pending;
  stop.disabled = pending || phase === 'stopping';
}

const send = (type, data = {}) => chrome.runtime.sendMessage({ target: 'background', type, ...data });
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('recorder.html') &&
      message?.target === 'background' && message.type === 'recorder-status') {
    phase = message.phase;
    render();
  }
});
send('get-recorder-phase').then(initial => {
  if (initial?.ok && !phase) { phase = initial.phase; render(); }
}).catch(() => {});

document.querySelector('main').onclick = async event => {
  const button = event.target.closest('button');
  if (!button || pending) return;
  pending = true;
  status.textContent = '';
  render();
  try {
    if (button.id === 'annotate') {
      await chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') });
    } else {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const type = button.dataset.mode ? 'start' : button === stop ? 'stop-recording' : 'open-recorder';
      const result = await send(type, { mode: button.dataset.mode, tabId: tab?.id, keepFrame: keepFrame.checked });
      if (!result?.ok) throw new Error(result?.error || 'Could not start. Reopen ScreenRecorder and try again.');
    }
    window.close();
  } catch (error) {
    status.textContent = error.message;
    pending = false;
    render();
  }
};
