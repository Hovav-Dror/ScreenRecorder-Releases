const MAX_BYTES = 32 * 1024 * 1024;
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export function setupImports(onImage, report) {
  const input = document.querySelector('#file-input');
  async function accept(blob, name = 'Clipboard image') {
    if (!blob || !TYPES.has(blob.type)) throw new Error('Choose a PNG, JPEG, WebP, or GIF image.');
    if (blob.size > MAX_BYTES) throw new Error('Choose an image smaller than 32 MB.');
    await onImage(blob, name.replace(/\.[^.]+$/, ''));
  }
  const open = () => input.click();
  document.querySelector('#open').onclick = document.querySelector('#empty-open').onclick = open;
  input.onchange = async () => {
    try { if (input.files[0]) await accept(input.files[0], input.files[0].name); }
    catch (error) { report(error.message, true); }
    finally { input.value = ''; }
  };
  const paste = async () => {
    try {
      // Optional permission is requested only after an explicit Paste action.
      const allowed = await chrome.permissions.request({ permissions: ['clipboardRead'] });
      if (!allowed) throw new Error('Clipboard access was not granted. You can press ⌘/Ctrl V to paste an image instead.');
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(type => TYPES.has(type));
        if (type) { await accept(await item.getType(type)); return; }
      }
      throw new Error('No image found on the clipboard. Copy an image, then try again.');
    } catch (error) { report(error.message, true); }
  };
  document.querySelector('#paste').onclick = document.querySelector('#empty-paste').onclick = paste;
  document.addEventListener('paste', event => {
    if (event.target.closest?.('input, textarea, [contenteditable]') || document.querySelector('dialog[open]')) return;
    const item = [...(event.clipboardData?.items || [])].find(item => TYPES.has(item.type));
    if (item) { event.preventDefault(); accept(item.getAsFile()).catch(error => report(error.message, true)); }
  });
  let depth = 0;
  const drop = document.querySelector('#drop-zone');
  document.addEventListener('dragenter', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault(); depth++; drop.hidden = false;
  });
  document.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
  document.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }
  });
  document.addEventListener('drop', event => {
    event.preventDefault(); depth = 0; drop.hidden = true;
    const file = event.dataTransfer.files[0];
    if (file) accept(file, file.name).catch(error => report(error.message, true));
  });
}
export function blobDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('The image could not be read.'));
    reader.readAsDataURL(blob);
  });
}
