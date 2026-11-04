// Injected only into the exact tab being recorded, using the existing activeTab grant.
(() => {
  if (globalThis.__screenRecorderCountdown) return;
  globalThis.__screenRecorderCountdown = true;
  const RING = 2 * Math.PI * 54;
  let host, root, token, timer, total;
  function clear() {
    clearTimeout(timer); host?.remove(); host = root = null;
    document.removeEventListener('keydown', escape, true);
  }
  function cancel() {
    void chrome.runtime.sendMessage({ target: 'background', type: 'tab-recording-cancel', token }).catch(() => clear());
  }
  function escape(event) {
    if (host?.dataset.phase === 'countdown' && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel(); }
  }
  function mount(next) {
    clear(); token = next;
    host = document.createElement('div'); host.setAttribute('data-screenrecorder-countdown', '');
    host.setAttribute('popover', 'manual');
    root = host.attachShadow({ mode: 'closed' });
    // A dimmed page, large dial, and draining ring make the countdown hard to miss. It clears before encoding.
    root.innerHTML = `<style>:host{all:initial!important;position:fixed!important;inset:0!important;margin:0!important;padding:0!important;border:0!important;width:100vw!important;height:100vh!important;background:#0b10208c!important;pointer-events:none!important;z-index:2147483647!important;color:#fff!important;font:16px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important}.card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:grid;justify-items:center;gap:16px;max-width:92vw;text-align:center}strong{font-size:clamp(18px,3.2vmin,28px);text-shadow:0 2px 12px #000b}.dial{position:relative;display:grid;place-items:center;width:min(58vmin,380px);aspect-ratio:1;border-radius:50%;background:#182233f2;box-shadow:0 0 0 10px #ffffff14,0 24px 90px #000a}svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}circle{fill:none;stroke-width:7}.track{stroke:#ffffff24}.sweep{stroke:#ff5a5f;stroke-linecap:round;stroke-dasharray:${RING}}b{font-size:min(34vmin,230px);font-weight:800;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:-.04em}.pop{animation:pop .5s cubic-bezier(.2,.9,.3,1.2)}@keyframes pop{from{transform:scale(1.35);opacity:0}}small{color:#e6e9f7;font-size:14px;text-shadow:0 1px 8px #000b}button{pointer-events:auto;cursor:pointer;border:1px solid #ffffff80;border-radius:8px;padding:10px 18px;background:#0000005c;color:white;font:inherit;font-size:14px}button:hover{background:#000000a0}@media (prefers-reduced-motion:reduce){.pop{animation:none}.sweep{transition:none!important}}</style><div class="card" role="status" aria-live="polite" aria-atomic="true"><strong>Recording starts in</strong><div class="dial"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="54"/><circle class="sweep" cx="60" cy="60" r="54"/></svg><b></b></div><small>Not recording yet · Esc to cancel</small><button>Cancel recording</button></div>`;
    total = 0;
    root.querySelector('button').onclick = cancel;
    document.documentElement.append(host); host.showPopover();
    document.addEventListener('keydown', escape, true);
    host.dataset.phase = 'countdown';
    timer = setTimeout(clear, 20000);
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.target !== 'tab-countdown') return;
    if (message.type === 'mount') { mount(message.token); respond({ ok: true }); return; }
    if (message.token !== token) { respond({ ok: false }); return; }
    if (message.type === 'clear') { clear(); respond({ ok: true }); return; }
    if (message.type === 'before-encode') {
      clear();
      // Wait for the captured page to paint without the countdown before encoding.
      let done = false;
      const finish = () => { if (!done) { done = true; respond({ ok: true }); } };
      setTimeout(finish, 180);
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(finish, 80)));
      return true;
    }
    if (message.type === 'state' && message.phase === 'countdown' && host) {
      host.dataset.countdown = String(message.countdown);
      const number = root.querySelector('b'), sweep = root.querySelector('.sweep');
      number.textContent = message.countdown;
      number.classList.remove('pop'); void number.offsetWidth; number.classList.add('pop');
      // Drain the ring smoothly through each second, starting full at the first number.
      if (!total) { total = Math.max(1, message.countdown); sweep.style.strokeDashoffset = '0'; void sweep.getBoundingClientRect(); }
      sweep.style.transition = 'stroke-dashoffset 1s linear';
      sweep.style.strokeDashoffset = String(RING * Math.min(1, (total - message.countdown + 1) / total));
      clearTimeout(timer); timer = setTimeout(clear, 20000);
    }
    respond({ ok: true });
  });
  addEventListener('pagehide', clear);
})();
