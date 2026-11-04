import { mountIcons } from './icons.js';
mountIcons();
const recordButton = document.querySelector('#record');
const stopButton = document.querySelector('#stop-recording');
const status = document.querySelector('#status');
let recorderPhase = 'idle', stopPending = false, phaseRequest = 0;

function renderRecorder() {
  const active = ['recording', 'paused', 'stopping'].includes(recorderPhase);
  const finishing = stopPending || recorderPhase === 'stopping';
  stopButton.hidden = !active;
  stopButton.disabled = finishing;
  stopButton.querySelector('strong').textContent = finishing ? 'Finishing recording…' : 'Stop recording';
  stopButton.querySelector('small').textContent = recorderPhase === 'paused' ? 'Recording paused' : 'Recording in progress';
  recordButton.hidden = active;
  recordButton.querySelector('strong').textContent = recorderPhase === 'preview' ? 'Open video preview' : 'Record a video';
  recordButton.querySelector('small').textContent = recorderPhase === 'preview' ? 'Play, trim, or save your recording' : 'Choose a tab, window, or screen';
}

async function refreshRecorder() {
  const request = ++phaseRequest;
  const result = await chrome.runtime.sendMessage({ target: 'background', type: 'get-recorder-phase' }).catch(() => null);
  if (request !== phaseRequest || !result?.ok || !result.phase) return;
  recorderPhase = result.phase;
  renderRecorder();
}
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('recorder.html') &&
    message?.target === 'background' && message.type === 'recorder-status') void refreshRecorder();
});
void refreshRecorder();

stopButton.onclick = async () => {
  stopPending = true;
  status.textContent = '';
  renderRecorder();
  try {
    const result = await chrome.runtime.sendMessage({ target: 'background', type: 'stop-recording' });
    if (!result?.ok) throw new Error(result?.error || 'Could not stop the recording.');
    window.close();
  } catch (error) {
    status.textContent = error.message;
    await refreshRecorder();
  } finally {
    stopPending = false;
    renderRecorder();
  }
};
recordButton.onclick = async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.runtime.sendMessage({ target: 'background', type: 'open-recorder', tabId: tab?.id });
    if (!result?.ok) throw new Error(result?.error || 'Could not open the recorder.');
    window.close();
  } catch (error) { status.textContent = error.message; }
};
document.querySelector('#annotate').onclick = async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('editor.html') });
  window.close();
};
for (const button of document.querySelectorAll('[data-mode]')) {
  button.addEventListener('click', async () => {
    document.querySelectorAll('button').forEach(b => b.disabled = true);
    status.textContent = '';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const result = await chrome.runtime.sendMessage({ target: 'background', type: 'start', mode: button.dataset.mode, tabId: tab.id });
      if (!result?.ok) throw new Error(result?.error || 'Could not start the screenshot.');
      window.close();
    } catch (error) {
      status.textContent = error.message;
      document.querySelectorAll('button').forEach(b => b.disabled = false);
      renderRecorder();
    }
  });
}
