(() => {
  const isPdf = ['application/pdf', 'text/pdf'].includes(document.contentType);
  if (globalThis.__screenRecorderInstalled) return isPdf;
  globalThis.__screenRecorderInstalled = true;
  let host, root, state, watchdog, fullRequest = 0;
  const pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const dimensions = () => ({ w: innerWidth, h: innerHeight });
  const send = (type, data = {}) => chrome.runtime.sendMessage({ target: 'background', type, ...data });
  const css = `:host{all:initial!important;position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;margin:0!important;padding:0!important;border:0!important;z-index:2147483647!important;background:transparent!important;color:#fff!important;font:13px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important}:host([data-hidden]){visibility:hidden!important}:host([data-passive]){pointer-events:none!important}*{box-sizing:border-box}button{font:inherit;cursor:pointer;border:0;border-radius:7px;padding:9px 13px;background:#343c4d;color:#fff}button:hover,button:focus-visible{background:#555fd2;outline:2px solid #b2b6ff}button.primary{background:#6568f1}button:disabled{opacity:.5}.shade{position:absolute;inset:0;cursor:crosshair;background:#11182770}.selection{position:absolute;border:1px solid #b6baff;box-shadow:0 0 0 99999px #11182770;cursor:move;display:none}.handle{position:absolute;width:11px;height:11px;background:#fff;border:2px solid #6669e9;border-radius:2px}.nw{left:-6px;top:-6px;cursor:nwse-resize}.ne{right:-6px;top:-6px;cursor:nesw-resize}.sw{left:-6px;bottom:-6px;cursor:nesw-resize}.se{right:-6px;bottom:-6px;cursor:nwse-resize}.size{padding:0 6px;white-space:nowrap;font-variant-numeric:tabular-nums}.toolbar{position:absolute;display:flex;align-items:center;justify-content:center;width:max-content;gap:6px;background:#1e2635;padding:7px;border:1px solid #ffffff25;border-radius:11px;box-shadow:0 8px 32px #0004;max-width:calc(100vw - 12px);flex-wrap:wrap}.hint{position:absolute;left:50%;top:24px;transform:translateX(-50%);background:#1e2635;padding:12px 18px;border-radius:10px;width:max-content;max-width:calc(100vw - 16px);text-align:center;pointer-events:none}.progress{position:absolute;bottom:24px;right:24px;display:flex;align-items:center;gap:20px;background:#1e2635;padding:13px 16px;border-radius:12px;box-shadow:0 6px 30px #0004}.error{max-width:450px;line-height:1.5}[hidden]{display:none!important}`;
  const pickerCss = `
    :host{overflow:clip!important}
    .panel-backdrop{position:absolute;inset:0;cursor:crosshair}
    .panel-outline{pointer-events:none;box-shadow:0 0 0 99999px #11182755}
    .panel-picker{position:absolute;top:16px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:max-content;max-width:calc(100vw - 24px);background:#1e2635;padding:9px 12px;border:1px solid #ffffff25;border-radius:11px;box-shadow:0 8px 32px #0004}
    .panel-picker select{font:inherit;color:inherit;background:#343c4d;border:1px solid #ffffff50;border-radius:7px;padding:7px;max-width:min(240px,72vw)}
    .panel-picker select:focus-visible{outline:2px solid #b2b6ff}
    .panel-picker label[hidden]{display:none}
    .panel-frame-option{display:flex;align-items:center;gap:4px;margin:0 4px}
  `;
  function mount() {
    finish();
    host = document.createElement('div');
    host.setAttribute('popover', 'manual');
    root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${css}${pickerCss}</style>`;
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
    window.removeEventListener('wheel', scrollArea, true);
    window.removeEventListener('touchmove', block, true);
  }
  function cancel() {
    const request = state?.request;
    finish();
    try { void send('cancel', { request }).catch(() => {}); } catch { /* An extension reload may invalidate this script. */ }
  }
  function key(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel(); return; }
    if (state?.mode !== 'area' && state?.mode !== 'full') return;
    if (state.mode === 'area' && state.rect && root.activeElement?.matches('.selection')) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') { block(event); return action('copy'); }
      if (event.key === 'Enter') { block(event); return action('capture'); }
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (state.mode !== 'area') return;
      if (!state.busy && ['PageDown', 'PageUp'].includes(event.key)) {
        state.chooseScroller();
        (state.pane || window).scrollBy({ top: (event.key === 'PageDown' ? 1 : -1) * areaHeight(), behavior: 'instant' });
        return;
      }
      const r = state.rect;
      if (!r || !event.key.startsWith('Arrow') || state.busy) return;
      const amount = event.shiftKey ? 10 : 1;
      const dx = event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0;
      const dy = event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0;
      if (event.altKey) { r.w = clamp(r.w + dx, 2, areaRight() - r.x); r.h = clamp(r.h + dy, 2, pageHeight() - r.y); }
      else { r.x = clamp(r.x + dx, areaLeft(), areaRight() - r.w); r.y = clamp(r.y + dy, 0, pageHeight() - r.h); }
      update();
    }
  }
  function block(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  function scrollArea(event) {
    block(event);
    if (state.busy || event.ctrlKey) return;
    const hovered = state.chooseScroller(event);
    const unit = event.deltaMode === 2 ? areaHeight() : event.deltaMode === 1 ? 16 : 1;
    (state.pane || hovered || window).scrollBy({ top: event.deltaY * unit, behavior: 'instant' });
  }
  function resized() { cancel(); }
  // Keep X in screen coordinates and Y in the active scroller's content coordinates.
  const areaHeight = () => state.pane?.clientHeight || state.viewport.clientHeight || innerHeight;
  const areaTop = () => state.pane ? paneOrigin(state.pane).y : 0;
  const areaOffset = () => state.pane ? state.pane.scrollTop - areaTop() : scrollY;
  const areaLeft = () => state.pane ? paneOrigin(state.pane).x : 0;
  const areaRight = () => state.pane ? areaLeft() + state.pane.clientWidth : innerWidth;
  const pageHeight = () => Math.max(areaHeight(), (state.pane || state.scroller).scrollHeight);
  function update() {
    if (!state.rect) return;
    const r = { ...state.rect, y: state.rect.y - areaOffset() };
    const selection = root.querySelector('.selection');
    Object.assign(selection.style, { display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    root.querySelector('.shade').style.background = 'transparent';
    root.querySelector('.hint').hidden = true;
    root.querySelector('.size').textContent = `${Math.round(r.w)} × ${Math.round(r.h)}`;
    const toolbar = root.querySelector('.toolbar');
    toolbar.hidden = false;
    const below = r.y + r.h + 12, above = r.y - toolbar.offsetHeight - 12;
    const limit = innerHeight - toolbar.offsetHeight - 6;
    toolbar.style.left = `${clamp(r.x + r.w - toolbar.offsetWidth, 6, innerWidth - toolbar.offsetWidth - 6)}px`;
    toolbar.style.top = `${below > limit && above >= 6 ? above : clamp(below, 6, limit)}px`;
  }
  const copyHelp = 'Quick Copy requires a secure page (HTTPS). Use Capture, then Copy image in the editor for this page.';
  async function copyImage(result) {
    const blob = await (await fetch(result.image)).blob();
    result.image = null;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  }
  async function action(value) {
    if (!state?.rect || state.busy) return;
    const current = state;
    current.busy = true;
    host.setAttribute('data-hidden', '');
    await pause(80);
    if (state !== current) return;
    try {
      if (value === 'copy' && !navigator.clipboard?.write) throw new Error(copyHelp);
      const rect = { ...current.rect, y: current.rect.y - areaOffset() };
      if (rect.y < areaTop() || rect.y + rect.h > areaTop() + areaHeight()) {
        Object.assign(current, {
          mode: 'full-choice', targets: [current.pane || null], index: 0, request: ++fullRequest,
          area: { ...current.rect, x: current.rect.x - areaLeft() }, copy: value === 'copy'
        });
        return requestFullCapture(current);
      }
      const result = await send('area-action', { action: value, rect, viewport: dimensions() });
      if (!result?.ok) throw new Error(result?.error || 'Capture failed.');
      if (state !== current) return;
      if (value === 'copy') await copyImage(result);
      if (state === current) finish();
    } catch (error) {
      if (state !== current) return;
      current.busy = false;
      host.removeAttribute('data-hidden');
      const hint = root.querySelector('.hint');
      hint.hidden = false;
      hint.textContent = error.message;
    }
  }
  function area() {
    mount();
    const scroller = document.scrollingElement || document.documentElement;
    const viewport = document.compatMode === 'BackCompat' ? scroller : document.documentElement;
    state = { mode: 'area', rect: null, busy: false, scroller, viewport };
    root.innerHTML += `<div class="shade"></div><div class="selection" tabindex="0" role="group" aria-label="Selected area. Arrow keys move; Alt and arrow keys resize; Shift increases the step.">${['nw', 'ne', 'sw', 'se'].map(c => `<span class="handle ${c}" data-handle="${c}"></span>`).join('')}</div><div class="hint" role="status">Drag to select · Scroll while dragging to extend · Esc to cancel</div><div class="toolbar" role="toolbar" aria-label="Selection actions" hidden><span class="size"></span><button class="primary" data-action="copy" title="Copy (⌘ / Ctrl + C)">Copy</button><button data-action="capture" title="Open in editor (Enter)">Capture ↗</button><button data-action="cancel" aria-label="Cancel selection">Cancel</button></div>`;
    for (const button of root.querySelectorAll('[data-action]')) {
      const value = button.dataset.action;
      button.onclick = value === 'cancel' ? cancel : () => action(value);
    }
    const wholeView = () => ({ x: 0, y: scrollY, w: innerWidth, h: areaHeight() });
    let drag;
    const pointerY = y => areaOffset() + clamp(y, areaTop(), areaTop() + areaHeight());
    // Wait until the first scroll so a plain drag can still span several panels.
    state.chooseScroller = event => {
      if (state.pane) return;
      if (!state.rect) {
        // Before drawing, let the wheel position the list under the pointer.
        if (event) return document.elementsFromPoint(event.clientX, event.clientY).find(pane =>
          pane !== host && pane !== scroller && pane.scrollHeight > pane.clientHeight &&
          canScroll(getComputedStyle(pane).overflowY));
        return;
      }
      const { x, y, w, h } = state.rect;
      const top = y - scrollY;
      const candidates = document.elementsFromPoint(x + w / 2, top + h / 2);
      // On a fixed dashboard a drag may start in the controls or the gutter.
      // Follow the panel under the pointer, trimming the fixed margins on scroll.
      const snap = drag && !drag.move && !drag.handle && scroller.scrollHeight <= viewport.clientHeight + 1;
      if (snap) candidates.unshift(...document.elementsFromPoint(drag.clientX, drag.clientY));
      for (const pane of new Set(candidates)) {
        if (pane === host || pane === scroller || pane.scrollHeight <= pane.clientHeight) continue;
        const size = measurePane(pane);
        if (!size || size.height <= size.viewportHeight) continue;
        const origin = paneOrigin(pane);
        const right = origin.x + size.viewportWidth, bottom = origin.y + size.viewportHeight;
        if (snap) {
          if (x > right || x + w < origin.x || top > bottom || top + h < origin.y) continue;
        } else if (x < origin.x || x + w > right || top < origin.y || top + h > bottom) continue;
        state.pane = pane;
        const shift = areaOffset() - scrollY;
        state.rect.y += shift;
        if (drag) {
          drag.point.y += shift;
          if (drag.move || drag.handle) drag.rect.y += shift;
          else {
            drag.point.x = clamp(drag.point.x, origin.x, right);
            drag.point.y = clamp(drag.point.y, pane.scrollTop, pane.scrollTop + size.viewportHeight);
            redraw();
          }
        }
        break;
      }
    };
    root.addEventListener('pointerdown', event => {
      if (event.button !== 0 || state.busy || event.target.closest('button, .toolbar')) return;
      event.preventDefault();
      const handle = event.target.dataset.handle;
      const move = event.target.closest('.selection') && !handle;
      const previousPane = state.pane;
      if (!move && !handle) state.pane = null;
      const point = { x: clamp(event.clientX, areaLeft(), areaRight()), y: pointerY(event.clientY) };
      drag = { previousPane, point, clientX: event.clientX, clientY: event.clientY, rect: state.rect ? { ...state.rect } : null, handle, move };
      if (!move && !handle) state.rect = { ...point, w: 0, h: 0 };
      event.target.setPointerCapture(event.pointerId);
    });
    function redraw() {
      if (state.busy) return;
      if (!drag) return update();
      const x = clamp(drag.clientX, areaLeft(), areaRight()), y = pointerY(drag.clientY);
      if (drag.move) state.rect = { ...drag.rect, x: clamp(drag.rect.x + x - drag.point.x, areaLeft(), areaRight() - drag.rect.w), y: clamp(drag.rect.y + y - drag.point.y, 0, pageHeight() - drag.rect.h) };
      else {
        const anchor = drag.handle ? { x: drag.handle.includes('w') ? drag.rect.x + drag.rect.w : drag.rect.x, y: drag.handle.includes('n') ? drag.rect.y + drag.rect.h : drag.rect.y } : drag.point;
        state.rect = { x: Math.min(anchor.x, x), y: Math.min(anchor.y, y), w: Math.abs(x - anchor.x), h: Math.abs(y - anchor.y) };
      }
      update();
    }
    window.addEventListener('scroll', redraw, true);
    state.restore = () => window.removeEventListener('scroll', redraw, true);
    root.addEventListener('pointermove', event => {
      if (!drag) return;
      drag.clientX = event.clientX;
      drag.clientY = event.clientY;
      redraw();
    });
    root.addEventListener('pointerup', () => {
      if (!drag) return;
      redraw();
      const previous = drag.rect;
      // A click without a drag keeps the existing selection; the first one selects the viewport.
      if (state.rect.w < 3 || state.rect.h < 3) {
        state.pane = drag.previousPane;
        state.rect = previous || wholeView();
        update();
      }
      drag = null;
      root.querySelector('.selection').focus({ preventScroll: true });
    });
    // A keyboard user can start with the viewport, then use arrows to adjust it.
    const all = document.createElement('button');
    all.textContent = 'Select entire viewport';
    all.style.pointerEvents = 'auto';
    all.onclick = () => { state.rect = wholeView(); update(); root.querySelector('.selection').focus({ preventScroll: true }); };
    root.querySelector('.hint').append(' · ', all);
    all.focus();
    window.addEventListener('resize', resized);
    window.addEventListener('wheel', scrollArea, { passive: false, capture: true });
    window.addEventListener('touchmove', block, { passive: false, capture: true });
  }
  const canScroll = overflow => ['auto', 'scroll', 'overlay'].includes(overflow);
  function paneOrigin(pane) {
    const rect = pane.getBoundingClientRect();
    return { x: rect.left + pane.clientLeft, y: rect.top + pane.clientTop };
  }
  function paneFitsViewport({ x, y }, width, height) {
    return x >= -0.5 && y >= -0.5 && x + width <= innerWidth + 0.5 && y + height <= innerHeight + 0.5;
  }
  function measurePane(pane) {
    const viewportWidth = pane.clientWidth, viewportHeight = pane.clientHeight;
    const style = getComputedStyle(pane);
    const width = canScroll(style.overflowX) ? pane.scrollWidth : viewportWidth;
    const height = canScroll(style.overflowY) ? pane.scrollHeight : viewportHeight;
    if (!pane.isConnected || style.visibility !== 'visible' || (width <= viewportWidth && height <= viewportHeight) ||
        !paneFitsViewport(paneOrigin(pane), viewportWidth, viewportHeight)) return null;
    return { width, height, viewportWidth, viewportHeight };
  }
  function findCapturePanes(scroller) {
    const minWidth = Math.min(120, innerWidth / 3), minHeight = Math.min(120, innerHeight / 3);
    const minArea = innerWidth * innerHeight / 12;
    const panes = [];
    for (const element of document.querySelectorAll('body, body *')) {
      const w = element.clientWidth, h = element.clientHeight;
      if (element === scroller || w < minWidth || h < minHeight || w * h < minArea ||
          (element.scrollWidth <= w && element.scrollHeight <= h) || element.matches('textarea, select, pre')) continue;
      if (measurePane(element)) panes.push({ element, area: w * h });
    }
    return panes.sort((a, b) => b.area - a.area).map(pane => pane.element);
  }
  function panelLabel(pane, index) {
    if (!pane) return 'Page scroll';
    const sidebar = 'aside, nav, [role=complementary], [role=navigation]';
    const landmark = pane.closest(`main, [role=main], ${sidebar}`);
    function accessibleName(element) {
      if (!element) return '';
      const ids = element.getAttribute('aria-labelledby')?.trim().split(/\s+/) || [];
      return ids.map(id => document.getElementById(id)?.textContent).join(' ').trim() ||
        element.getAttribute('aria-label')?.trim();
    }
    const title = accessibleName(pane) || accessibleName(landmark) ||
      pane.querySelector(':scope > h1, :scope > h2, :scope > h3')?.textContent.trim();
    if (title) return title.replace(/\s+/g, ' ').slice(0, 80);
    if (landmark?.matches(sidebar)) return 'Sidebar';
    if (pane === landmark) return 'Main panel';
    const { x } = paneOrigin(pane);
    if (x + pane.clientWidth <= innerWidth / 3) return 'Left panel';
    if (x >= innerWidth * 2 / 3) return 'Right panel';
    return `Panel ${index + 1}`;
  }
  async function requestFullCapture(current) {
    if (current.requesting) return;
    current.requesting = true;
    try {
      const result = await send('full-capture', { request: current.request });
      if (!result?.ok) throw new Error(result?.error || 'Could not start full-page capture.');
    } catch (error) {
      if (state === current) showError(error.message);
    }
  }
  function showPanelPicker(current) {
    root.innerHTML += `
      <div class="panel-backdrop"></div>
      <div class="selection panel-outline" aria-hidden="true"></div>
      <div class="panel-picker" role="group" aria-label="Full page capture">
        <label for="scroll-area">Scroll area</label>
        <select id="scroll-area" title="Click a panel on the page or choose from the list"></select>
        <label class="panel-frame-option"><input type="checkbox">Keep header and sidebar</label>
        <button class="primary" data-action="capture-panel">Capture</button>
        <button data-action="cancel-panel">Cancel</button>
      </div>`;
    const select = root.querySelector('select');
    const outline = root.querySelector('.panel-outline');
    const frameOption = root.querySelector('.panel-frame-option');
    const keepFrame = frameOption.querySelector('input');
    keepFrame.checked = current.keepFrame;
    keepFrame.onchange = () => { current.keepFrame = keepFrame.checked; };
    const highlight = () => {
      current.index = Number(select.value);
      const pane = current.targets[current.index];
      frameOption.hidden = !pane;
      const { x, y } = pane ? paneOrigin(pane) : { x: 0, y: 0 };
      Object.assign(outline.style, {
        display: 'block', left: `${x}px`, top: `${y}px`,
        width: `${pane?.clientWidth ?? innerWidth}px`, height: `${pane?.clientHeight ?? innerHeight}px`
      });
    };
    current.targets.forEach((pane, index) => select.add(new Option(panelLabel(pane, index), index)));
    select.add(new Option('Full page (all panels)', current.targets.length));
    select.onchange = highlight;
    root.querySelector('.panel-backdrop').onclick = event => {
      if (current.requesting) return;
      // Prefer the smaller scroll area when panels overlap.
      const index = current.targets.findLastIndex(pane => {
        if (!pane) return true;
        const { x, y } = paneOrigin(pane);
        return event.clientX >= x && event.clientX < x + pane.clientWidth &&
          event.clientY >= y && event.clientY < y + pane.clientHeight;
      });
      if (index >= 0) {
        select.value = index;
        highlight();
      }
    };
    root.querySelector('[data-action=capture-panel]').onclick = event => {
      event.currentTarget.disabled = true;
      select.disabled = keepFrame.disabled = true;
      void requestFullCapture(current);
    };
    root.querySelector('[data-action=cancel-panel]').onclick = cancel;
    highlight();
    select.focus({ preventScroll: true });
    window.addEventListener('resize', resized);
    window.addEventListener('wheel', block, { passive: false, capture: true });
    window.addEventListener('touchmove', block, { passive: false, capture: true });
  }
  function prepareFull(keepFrame) {
    if (state?.mode === 'full' || state?.requesting) throw new Error('A capture is already running on this page.');
    finish();
    const doc = document.documentElement, scroller = document.scrollingElement || doc;
    const viewport = document.compatMode === 'BackCompat' ? scroller : doc;
    const rootStyle = getComputedStyle(doc);
    const overflow = rootStyle.overflowY === 'visible' && rootStyle.overflowX === 'visible' && document.body
      ? getComputedStyle(document.body) : rootStyle;
    const pageScrolls = (scroller.scrollHeight > viewport.clientHeight + 1 && !['hidden', 'clip'].includes(overflow.overflowY)) ||
      (scroller.scrollWidth > viewport.clientWidth + 1 && !['hidden', 'clip'].includes(overflow.overflowX));
    const targets = findCapturePanes(scroller);
    if (pageScrolls || !targets.length) targets.unshift(null);
    if (targets.length > 1) mount();
    const current = { mode: 'full-choice', request: ++fullRequest, targets, index: 0, scroller, viewport, keepFrame };
    state = current;
    if (targets.length > 1) showPanelPicker(current);
    else void requestFullCapture(current);
  }
  function fullPosition({ pane, area, originalScroll, leftOffset, viewportWidth, viewportHeight, screen }) {
    if (innerWidth !== screen.w || innerHeight !== screen.h || devicePixelRatio !== state.scale) {
      throw new Error('The page resized during capture. Try again once the layout settles.');
    }
    const origin = pane ? paneOrigin(pane) : { x: 0, y: 0 };
    if (pane && (!pane.isConnected || pane.clientWidth !== viewportWidth || pane.clientHeight !== viewportHeight ||
        !paneFitsViewport(origin, viewportWidth, viewportHeight))) {
      throw new Error('The scrolling panel changed during capture. Try again once the page settles.');
    }
    const x = pane ? pane.scrollLeft : scrollX, y = pane ? pane.scrollTop : scrollY;
    // Area tiles are relative to the selection, including when the last scroll clamps.
    if (area) return { scroll: { x: x - originalScroll.left - area.x, y: y - area.y }, origin };
    return { scroll: { x: x + leftOffset, y }, origin };
  }
  function pageBackground(pane) {
    for (let element = pane?.parentElement || document.body; element; element = element.parentElement) {
      const color = getComputedStyle(element).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)') return color;
    }
    return '#fff';
  }
  function restoreTarget(current) {
    for (const [element, [value, priority]] of current.hidden) {
      if (value) element.style.setProperty('opacity', value, priority);
      else element.style.removeProperty('opacity');
    }
    current.hidden.clear();
    if (current.active) (current.active.pane || window).scrollTo({ ...current.active.originalScroll, behavior: 'instant' });
  }
  function fullStart(request) {
    if (state?.mode !== 'full-choice' || state.request !== request || !state.requesting) throw new Error('Capture canceled.');
    const { targets, index, scroller, viewport, keepFrame, area, copy } = state;
    const all = index === targets.length;
    const screen = dimensions();
    const regions = (all ? targets : [targets[index]]).map(pane => {
      const size = pane ? measurePane(pane) : {
        width: scroller.scrollWidth, height: scroller.scrollHeight,
        viewportWidth: viewport.clientWidth, viewportHeight: viewport.clientHeight
      };
      if (!size) throw new Error('A selected panel changed. Start Full page again.');
      // Both the document and its panels can scroll left from a right-to-left origin.
      const leftOffset = getComputedStyle(pane || scroller).direction === 'rtl' ? size.width - size.viewportWidth : 0;
      const originalScroll = pane ? { left: pane.scrollLeft, top: pane.scrollTop } : { left: scrollX, top: scrollY };
      if (area) {
        size.width = area.w;
        size.height = area.h;
        if (!pane) size.viewportWidth = innerWidth;
      }
      return { ...size, area, pane, leftOffset, screen, originalScroll, origin: pane ? paneOrigin(pane) : null };
    });
    const frame = all || (keepFrame && regions[0].pane) ? screen : null;
    mount();
    const style = document.createElement('style');
    style.textContent = `html{scroll-behavior:auto!important;scroll-snap-type:none!important;overflow-anchor:none!important}*{scroll-behavior:auto!important;overflow-anchor:none!important;scroll-snap-type:none!important;animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}`;
    document.documentElement.append(style);
    state = {
      mode: 'full', request, last: Date.now(), regions, frame, scale: devicePixelRatio, hidden: new Map(),
      restore() {
        restoreTarget(this);
        style.remove();
      }
    };
    root.innerHTML += `<div class="progress"><span role="status">Preparing full-page capture…</span><button>Cancel</button></div>`;
    root.querySelector('button').onclick = cancel;
    host.setAttribute('data-passive', '');
    root.querySelector('.progress').style.pointerEvents = 'auto';
    // Scrolling between a tile's positioning and its capture would misalign the stitch.
    window.addEventListener('wheel', block, { passive: false, capture: true });
    window.addEventListener('touchmove', block, { passive: false, capture: true });
    watchdog = setInterval(() => { if (state?.mode === 'full' && Date.now() - state.last > 15000) { finish(); showError('Capture stopped. The original page position has been restored.'); } }, 1000);
    return {
      regions: regions.map(({ width, height, viewportWidth, viewportHeight, origin }) => ({ width, height, viewportWidth, viewportHeight, origin })),
      copy, scale: state.scale, frame, background: frame ? pageBackground(regions.find(region => region.pane)?.pane) : null
    };
  }
  function hideOverlays(current, region, first) {
    const { pane, viewportWidth, viewportHeight } = region;
    const origin = pane && paneOrigin(pane);
    if (!pane && first) return;
    for (const element of document.querySelectorAll('body *')) {
      if (current.hidden.has(element) || (pane && element.contains(pane))) continue;
      const style = getComputedStyle(element);
      const { position } = style;
      const anchoredOutsidePane = pane && position === 'absolute' && !pane.contains(element.offsetParent);
      if (position !== 'fixed' && position !== 'sticky' && !anchoredOutsidePane) continue;
      if (pane) {
        const rect = element.getBoundingClientRect();
        if (rect.right <= origin.x || rect.left >= origin.x + viewportWidth ||
            rect.bottom <= origin.y || rect.top >= origin.y + viewportHeight) continue;
        // Bottom-pinned controls can cover content even in the first screenshot.
        const bottomPinned = position === 'sticky' ? style.bottom !== 'auto' :
          rect.top >= origin.y + viewportHeight / 2 && rect.bottom >= origin.y + viewportHeight - Math.min(128, viewportHeight / 4);
        const outsidePane = !pane.contains(element);
        if (first && !bottomPinned && (current.frame || !outsidePane)) continue;
      }
      current.hidden.set(element, [element.style.getPropertyValue('opacity'), element.style.getPropertyPriority('opacity')]);
      // Opacity also hides descendants that set their own visibility.
      element.style.setProperty('opacity', '0', 'important');
    }
  }
  async function fullScroll(m) {
    if (state?.mode !== 'full' || state.request !== m.request) throw new Error('Capture canceled.');
    const current = state;
    const region = current.regions[m.region];
    if (current.active !== region) {
      restoreTarget(current);
      current.active = region;
    }
    const { pane, leftOffset, viewportWidth, viewportHeight } = region;
    const { x, y, w, h } = m.tile;
    current.last = Date.now();
    host.setAttribute('data-hidden', '');
    const left = region.area ? region.originalScroll.left : x - leftOffset;
    const top = y + (region.area?.y ?? 0);
    (pane || window).scrollTo({ left, top, behavior: 'instant' });
    await pause(250);
    // Give visible lazy images a bounded opportunity to decode.
    const images = [...document.images].filter(image => { const r = image.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
    await Promise.race([Promise.allSettled(images.map(image => image.decode())), pause(750)]);
    if (state !== current) throw new Error('Capture canceled.');
    hideOverlays(current, region, m.index === 0 && !region.area);
    await pause(70);
    if (state !== current) throw new Error('Capture canceled.');
    const position = fullPosition(region);
    const { scroll } = position;
    // The final tile can be reached only by clamping the scroll to the end.
    // Allow for scroll coordinates rounded to a device pixel.
    if (scroll.x > x + 1 || scroll.y > y + 1 ||
        scroll.x + viewportWidth < x + w - 1 || scroll.y + viewportHeight < y + h - 1) {
      throw new Error('The page could not scroll far enough. Use Visible part or Selected area.');
    }
    current.expected = position;
    return { ...position, viewport: dimensions() };
  }
  function showError(error) {
    mount(); state = { mode: 'error' };
    host.setAttribute('data-passive', '');
    root.innerHTML += '<div class="progress error" role="alert"><span></span><button>Dismiss</button></div>';
    root.querySelector('span').textContent = error;
    root.querySelector('.progress').style.pointerEvents = 'auto';
    root.querySelector('button').onclick = finish;
  }
  async function readPdf(maxBytes) {
    if (!isPdf) throw new Error('The tab no longer contains a PDF.');
    const signal = AbortSignal.timeout(15000);
    const response = await fetch(location.href, { credentials: 'same-origin', cache: 'force-cache', redirect: 'error', signal });
    if (!response.ok || !response.body) throw new Error('The PDF could not be read.');
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) return { tooLarge: true };
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    const blob = new Blob(chunks, { type: 'application/pdf' });
    if (!(await blob.slice(0, 1024).text()).includes('%PDF-')) throw new Error('The PDF could not be read.');
    const file = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return { file };
  }
  chrome.runtime.onMessage.addListener((m, sender, respond) => {
    if (m?.target !== 'content' || sender.id !== chrome.runtime.id) return;
    (async () => {
      if (m.type === 'area-start') { area(); return {}; }
      if (m.type === 'read-pdf') return readPdf(m.maxBytes);
      if (m.type === 'finish') {
        if (m.request !== undefined && state?.request !== m.request) return { finished: false };
        finish();
        if (m.error) showError(m.error);
        return { finished: true };
      }
      if (m.type === 'full-prepare') { prepareFull(m.keepFrame); return {}; }
      if (m.type === 'full-start') return fullStart(m.request);
      if (m.type === 'full-scroll') return fullScroll(m);
      if (m.type === 'area-copy') {
        if (state?.mode !== 'full' || state.request !== m.request) throw new Error('Capture canceled.');
        await copyImage(m);
        return {};
      }
      if (m.type === 'full-progress') {
        // Sent after each tile's capture: confirm the page did not move in between.
        if (state?.mode !== 'full' || state.request !== m.request) throw new Error('Capture canceled.');
        const { scroll, origin } = fullPosition(state.active);
        const expected = state.expected;
        if (scroll.x !== expected.scroll.x || scroll.y !== expected.scroll.y || origin.x !== expected.origin.x || origin.y !== expected.origin.y) {
          throw new Error('The page scrolled during capture. Try again without scrolling.');
        }
        state.last = Date.now();
        host.removeAttribute('data-hidden');
        root.querySelector('[role=status]').textContent = `Capturing ${m.index} of ${m.total}… · Escape to cancel`;
        return {};
      }
      throw new Error('Unknown page capture operation.');
    })().then(value => respond({ ...value, ok: true }), error => respond({ ok: false, error: error.message }));
    return true;
  });
  window.addEventListener('pagehide', finish);
  return isPdf;
})();
