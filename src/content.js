(() => {
  if (globalThis.__screenRecorderInstalled) return;
  globalThis.__screenRecorderInstalled = true;
  let host, root, state, watchdog;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const dimensions = () => ({ w: innerWidth, h: innerHeight });
  const send = (type, data = {}) => chrome.runtime.sendMessage({ target: 'background', type, ...data });
  const css = `:host{all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;margin:0!important;padding:0!important;border:0!important;z-index:2147483647!important;background:transparent!important;color:#fff!important;font:13px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important}:host([data-hidden]){visibility:hidden!important}:host([data-passive]){pointer-events:none!important}*{box-sizing:border-box}button{font:inherit;cursor:pointer;border:0;border-radius:7px;padding:9px 13px;background:#343c4d;color:#fff}button:hover,button:focus-visible{background:#555fd2;outline:2px solid #b2b6ff}button.primary{background:#6568f1}button:disabled{opacity:.5}.shade{position:absolute;inset:0;cursor:crosshair;background:#11182770}.selection{position:absolute;border:1px solid #b6baff;box-shadow:0 0 0 99999px #11182770;cursor:move;display:none}.handle{position:absolute;width:11px;height:11px;background:#fff;border:2px solid #6669e9;border-radius:2px}.nw{left:-6px;top:-6px;cursor:nwse-resize}.ne{right:-6px;top:-6px;cursor:nesw-resize}.sw{left:-6px;bottom:-6px;cursor:nesw-resize}.se{right:-6px;bottom:-6px;cursor:nwse-resize}.size{position:absolute;top:7px;left:7px;background:#171d2bd9;padding:4px 7px;border-radius:4px;white-space:nowrap;pointer-events:none}.toolbar{position:absolute;display:flex;align-items:center;gap:6px;background:#1e2635;padding:7px;border:1px solid #ffffff25;border-radius:11px;box-shadow:0 8px 32px #0004;max-width:calc(100vw - 12px);flex-wrap:wrap}.hint{position:absolute;left:50%;top:24px;transform:translateX(-50%);background:#1e2635;padding:12px 18px;border-radius:10px;white-space:nowrap;pointer-events:none}.progress{position:absolute;bottom:24px;right:24px;display:flex;align-items:center;gap:20px;background:#1e2635;padding:13px 16px;border-radius:12px;box-shadow:0 6px 30px #0004}.error{max-width:450px;line-height:1.5}[hidden]{display:none!important}`;
  function mount() {
    finish();
    host = document.createElement('div');
    host.setAttribute('popover', 'manual');
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${css}</style>`;
    document.documentElement.append(host);
    host.showPopover();
    document.addEventListener('keydown', key, true);
  }
  function finish() {
    clearInterval(watchdog);
    if (state?.restore) state.restore();
    host?.remove(); host = root = state = null;
    document.removeEventListener('keydown', key, true);
    window.removeEventListener('resize', resized);
    window.removeEventListener('wheel', block, true);
    window.removeEventListener('touchmove', block, true);
  }
  function cancel() { finish(); try { void send('cancel').catch(() => {}); } catch { /* An extension reload may invalidate this script. */ } }
  function key(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel(); return; }
    if (state?.mode !== 'area' && state?.mode !== 'full') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (state.mode !== 'area') return;
      const r = state.rect;
      if (!r || !event.key.startsWith('Arrow') || state.busy) return;
      const amount = event.shiftKey ? 10 : 1;
      const dx = event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0;
      const dy = event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0;
      if (event.altKey) { r.w = clamp(r.w + dx, 2, innerWidth - r.x); r.h = clamp(r.h + dy, 2, innerHeight - r.y); }
      else { r.x = clamp(r.x + dx, 0, innerWidth - r.w); r.y = clamp(r.y + dy, 0, innerHeight - r.h); }
      update();
    }
  }
  function block(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  function resized() { cancel(); }
  function update() {
    const r = state.rect;
    if (!r) return;
    const selection = root.querySelector('.selection');
    Object.assign(selection.style, { display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    root.querySelector('.shade').style.background = 'transparent';
    root.querySelector('.size').textContent = `${Math.round(r.w)} × ${Math.round(r.h)}`;
    const toolbar = root.querySelector('.toolbar');
    toolbar.hidden = false;
    Object.assign(toolbar.style, { left: `${clamp(r.x + r.w - toolbar.offsetWidth, 6, Math.max(6, innerWidth - toolbar.offsetWidth - 6))}px`, top: `${clamp(r.y + r.h + 12, 6, Math.max(6, innerHeight - toolbar.offsetHeight - 6))}px` });
  }
  async function action(value) {
    if (!state?.rect || state.busy) return;
    const current = state;
    current.busy = true;
    host.setAttribute('data-hidden', '');
    await pause(80);
    try {
      const result = await send('area-action', { action: value, rect: current.rect, viewport: dimensions() });
      if (!result?.ok) throw new Error(result?.error || 'Capture failed.');
      if (state !== current) return;
      if (value === 'copy') {
        if (!navigator.clipboard?.write) throw new Error('Quick Copy requires a secure page (HTTPS). Use Capture, then Copy image in the editor for this page.');
        const blob = await (await fetch(result.image)).blob();
        result.image = null;
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      }
      if (state === current) finish();
    } catch (error) {
      if (state !== current) return;
      current.busy = false;
      host.removeAttribute('data-hidden');
      root.querySelector('.hint').textContent = error.message;
    }
  }
  function area() {
    mount(); state = { mode: 'area', rect: null, busy: false };
    root.innerHTML += `<div class="shade"></div><div class="selection" tabindex="0" role="group" aria-label="Selected area. Arrow keys move; Alt and arrow keys resize; Shift increases the step."><span class="size"></span>${['nw', 'ne', 'sw', 'se'].map(c => `<span class="handle ${c}" data-handle="${c}"></span>`).join('')}</div><div class="hint" role="status">Drag to select an area · Escape to cancel</div><div class="toolbar" role="toolbar" aria-label="Selection actions" hidden><button data-action="copy">Copy</button><button class="primary" data-action="capture">Capture ↗</button><button data-action="cancel" aria-label="Cancel selection">Cancel</button></div>`;
    root.querySelectorAll('[data-action]').forEach(b => b.onclick = () => b.dataset.action === 'cancel' ? cancel() : action(b.dataset.action));
    let drag;
    root.addEventListener('pointerdown', event => {
      if (event.button !== 0 || state.busy || event.target.closest('button, .toolbar')) return;
      event.preventDefault();
      const point = { x: clamp(event.clientX, 0, innerWidth), y: clamp(event.clientY, 0, innerHeight) };
      const handle = event.target.dataset.handle;
      const move = event.target.closest('.selection') && !handle;
      drag = { point, rect: state.rect ? { ...state.rect } : null, handle, move };
      if (!move && !handle) state.rect = { ...point, w: 0, h: 0 };
      event.target.setPointerCapture(event.pointerId);
    });
    root.addEventListener('pointermove', event => {
      if (!drag || state.busy) return;
      const x = clamp(event.clientX, 0, innerWidth), y = clamp(event.clientY, 0, innerHeight);
      if (drag.move) state.rect = { ...drag.rect, x: clamp(drag.rect.x + x - drag.point.x, 0, innerWidth - drag.rect.w), y: clamp(drag.rect.y + y - drag.point.y, 0, innerHeight - drag.rect.h) };
      else {
        const anchor = drag.handle ? { x: drag.handle.includes('w') ? drag.rect.x + drag.rect.w : drag.rect.x, y: drag.handle.includes('n') ? drag.rect.y + drag.rect.h : drag.rect.y } : drag.point;
        state.rect = { x: Math.min(anchor.x, x), y: Math.min(anchor.y, y), w: Math.abs(x - anchor.x), h: Math.abs(y - anchor.y) };
      }
      update();
    });
    root.addEventListener('pointerup', () => {
      if (!drag) return;
      const previous = drag.rect;
      drag = null;
      // A click without a drag keeps the existing selection; the first one selects the viewport.
      if (state.rect.w < 3 || state.rect.h < 3) { state.rect = previous || { x: 0, y: 0, w: innerWidth, h: innerHeight }; update(); }
      root.querySelector('.selection').focus();
    });
    // A keyboard user can start with the viewport, then use arrows to adjust it.
    const all = document.createElement('button');
    all.textContent = 'Select entire viewport';
    all.style.pointerEvents = 'auto';
    all.onclick = () => { state.rect = { x: 0, y: 0, w: innerWidth, h: innerHeight }; update(); root.querySelector('.selection').focus(); };
    root.querySelector('.hint').append(' · ', all);
    all.focus();
    window.addEventListener('resize', resized);
    window.addEventListener('wheel', block, { passive: false, capture: true });
    window.addEventListener('touchmove', block, { passive: false, capture: true });
  }
  function fullStart() {
    mount();
    const scroll = { x: scrollX, y: scrollY };
    const changed = [];
    const style = document.createElement('style');
    style.textContent = `html{scroll-behavior:auto!important;scroll-snap-type:none!important;overflow-anchor:none!important}*{scroll-behavior:auto!important;overflow-anchor:none!important;scroll-snap-type:none!important;animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}`;
    document.documentElement.append(style);
    state = { mode: 'full', last: Date.now(), changed, restore() { style.remove(); for (const [element, value, priority] of changed) { if (value) element.style.setProperty('visibility', value, priority); else element.style.removeProperty('visibility'); } window.scrollTo({ left: scroll.x, top: scroll.y, behavior: 'instant' }); } };
    root.innerHTML += `<div class="progress"><span role="status">Preparing full-page capture…</span><button>Cancel</button></div>`;
    root.querySelector('button').onclick = cancel;
    host.setAttribute('data-passive', '');
    root.querySelector('.progress').style.pointerEvents = 'auto';
    // Scrolling between a tile's positioning and its capture would misalign the stitch.
    window.addEventListener('wheel', block, { passive: false, capture: true });
    window.addEventListener('touchmove', block, { passive: false, capture: true });
    watchdog = setInterval(() => { if (state?.mode === 'full' && Date.now() - state.last > 15000) { finish(); showError('Capture stopped. The original page position has been restored.'); } }, 1000);
    const doc = document.documentElement, body = document.body;
    return { width: Math.max(doc.scrollWidth, body?.scrollWidth || 0), height: Math.max(doc.scrollHeight, body?.scrollHeight || 0), viewportWidth: doc.clientWidth, viewportHeight: doc.clientHeight, scale: devicePixelRatio };
  }
  async function fullScroll(m) {
    if (state?.mode !== 'full') throw new Error('Capture canceled.');
    state.last = Date.now();
    host.setAttribute('data-hidden', '');
    if (m.index === 1) {
      for (const element of document.querySelectorAll('body *')) {
        const position = getComputedStyle(element).position;
        if (position === 'fixed' || position === 'sticky') {
          state.changed.push([element, element.style.getPropertyValue('visibility'), element.style.getPropertyPriority('visibility')]);
          element.style.setProperty('visibility', 'hidden', 'important');
        }
      }
    }
    window.scrollTo({ left: m.x, top: m.y, behavior: 'instant' });
    await pause(250);
    // Give visible lazy images a bounded opportunity to decode.
    const images = [...document.images].filter(image => { const r = image.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
    await Promise.race([Promise.allSettled(images.map(image => image.decode())), pause(750)]);
    await pause(70);
    if (state?.mode !== 'full') throw new Error('Capture canceled.');
    if (Math.abs(scrollX - m.x) > innerWidth || Math.abs(scrollY - m.y) > innerHeight) throw new Error('This page uses a custom scrolling container. Use Visible part or Selected area.');
    state.expected = { x: scrollX, y: scrollY };
    return { scroll: state.expected, viewport: dimensions() };
  }
  function showError(error) {
    mount(); state = { mode: 'error' };
    host.setAttribute('data-passive', '');
    root.innerHTML += '<div class="progress error" role="alert"><span></span><button>Dismiss</button></div>';
    root.querySelector('span').textContent = error;
    root.querySelector('.progress').style.pointerEvents = 'auto';
    root.querySelector('button').onclick = finish;
  }
  chrome.runtime.onMessage.addListener((m, sender, respond) => {
    if (m?.target !== 'content' || sender.id !== chrome.runtime.id) return;
    (async () => {
      if (m.type === 'area-start') { area(); return {}; }
      if (m.type === 'finish') { finish(); if (m.error) showError(m.error); return {}; }
      if (m.type === 'full-start') return fullStart();
      if (m.type === 'full-scroll') return fullScroll(m);
      if (m.type === 'full-progress') {
        // Sent after each tile's capture: confirm the page did not move in between.
        if (state?.mode === 'full' && state.expected && (scrollX !== state.expected.x || scrollY !== state.expected.y)) throw new Error('The page scrolled during capture. Try again without scrolling.');
        if (state?.mode === 'full') { state.last = Date.now(); host.removeAttribute('data-hidden'); root.querySelector('[role=status]').textContent = `Capturing ${m.index} of ${m.total}… · Escape to cancel`; }
        return {};
      }
      throw new Error('Unknown page capture operation.');
    })().then(value => respond({ ...value, ok: true }), error => respond({ ok: false, error: error.message }));
    return true;
  });
  window.addEventListener('pagehide', finish);
})();
