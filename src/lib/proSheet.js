// path: src/lib/proSheet.js
// ============================================================
// Pro অ্যাপের শেয়ার্ড বটম-শিট ও নিশ্চিত-করার ডায়ালগ (ব্রাউজারের confirm()/alert()-এর বদলে)।
//   openSheet({ title, body, onClose }) → { el, body, close }
//       body: একটা DOM নোড (ফর্ম ইত্যাদি)। বাইরে চাপ / ✕ / Esc → বন্ধ।
//   proAsk({ title, msg, yes, no, danger }) → Promise<boolean>
// সব লেখা textContent দিয়ে বসে। স্টাইল একবার <style id="pkStyle"> হিসেবে ইনজেক্ট হয়।
// ============================================================

const CSS = `
.pk-ov { position:fixed; inset:0; z-index:2600; background:rgba(15,23,42,.5); display:flex; align-items:flex-end; justify-content:center; }
.pk-ov[hidden] { display:none; }
.pk-sh { width:100%; max-width:560px; max-height:92vh; overflow:auto; overscroll-behavior:contain; background:#fff; border-radius:24px 24px 0 0; padding:8px 16px calc(18px + env(safe-area-inset-bottom)); font-family:'Hind Siliguri',system-ui,sans-serif; color:#1B2A4A; box-sizing:border-box; }
.pk-sh * { box-sizing:border-box; }
.pk-grab { width:44px; height:5px; border-radius:99px; background:#E2E8F0; margin:4px auto 8px; }
.pk-hd { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px; }
.pk-hd b { font-size:17px; }
.pk-x { width:44px; height:44px; flex:none; border-radius:22px; border:0; background:#F1F4F8; color:#1B2A4A; font-size:16px; cursor:pointer; }
.pk-msg { font-size:14.5px; color:#475569; margin:0 0 16px; line-height:1.55; }
.pk-row { display:flex; gap:10px; }
.pk-btn { flex:1; min-height:48px; border-radius:14px; border:0; font:inherit; font-weight:700; font-size:15px; cursor:pointer; background:#F1F4F8; color:#1B2A4A; }
.pk-btn.pri { background:#FF6B35; color:#fff; }
.pk-btn.dan { background:#D14343; color:#fff; }
.pk-btn:disabled { opacity:.6; cursor:not-allowed; }
`;

function injectStyle() {
  if (document.getElementById('pkStyle')) return;
  const s = document.createElement('style');
  s.id = 'pkStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

let openCount = 0;

export function openSheet({ title, body, onClose }) {
  injectStyle();
  const ov = el('div', 'pk-ov');
  const sh = el('div', 'pk-sh');
  sh.setAttribute('role', 'dialog');
  sh.setAttribute('aria-modal', 'true');
  sh.appendChild(el('div', 'pk-grab'));
  const hd = el('div', 'pk-hd');
  const tt = el('b', '', title || '');
  tt.id = 'pkT' + Date.now();
  sh.setAttribute('aria-labelledby', tt.id);
  hd.appendChild(tt);
  const x = el('button', 'pk-x');
  x.type = 'button';
  x.setAttribute('aria-label', 'বন্ধ করুন');
  x.appendChild(el('i', 'fas fa-xmark'));
  hd.appendChild(x);
  sh.appendChild(hd);
  if (body) sh.appendChild(body);
  ov.appendChild(sh);
  document.body.appendChild(ov);
  if (openCount++ === 0) document.documentElement.style.overflow = 'hidden';
  const prevFocus = document.activeElement;

  let closed = false;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    ov.remove();
    if (--openCount === 0) document.documentElement.style.overflow = '';
    try { prevFocus && prevFocus.focus && prevFocus.focus(); } catch (e) { /* ফোকাস ফেরানো ঐচ্ছিক */ }
    if (onClose) onClose();
  }
  x.addEventListener('click', close);
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  document.addEventListener('keydown', onKey);
  setTimeout(() => { const f = sh.querySelector('input:not([type=hidden]):not([type=file]),textarea,select,.pk-btn'); (f || x).focus(); }, 60);
  return { el: ov, body: sh, close };
}

export function proAsk({ title, msg, yes, no, danger }) {
  return new Promise((resolve) => {
    let val = false;
    const box = el('div');
    if (msg) box.appendChild(el('p', 'pk-msg', msg));
    const row = el('div', 'pk-row');
    const n = el('button', 'pk-btn', no || 'না');
    n.type = 'button';
    const y = el('button', 'pk-btn ' + (danger ? 'dan' : 'pri'), yes || 'হ্যাঁ');
    y.type = 'button';
    row.appendChild(n);
    row.appendChild(y);
    box.appendChild(row);
    const s = openSheet({ title, body: box, onClose: () => resolve(val) });
    n.addEventListener('click', () => s.close());
    y.addEventListener('click', () => { val = true; s.close(); });
  });
}
