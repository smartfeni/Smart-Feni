// ============================================================
// শেয়ার্ড ভাঁজ (fold) — লম্বা সেকশন ডিফল্টে ভাঁজ করা রাখতে (CLAUDE.md নিয়ম)।
// মার্কআপ:
//   <button type="button" class="sf-fold-head" data-sf-fold="key" aria-expanded="false">
//     <span>শিরোনাম</span><i class="fas fa-chevron-down" aria-hidden="true"></i>
//   </button>
//   <div class="sf-fold-body" data-sf-fold-body hidden>…</div>
// কার্ডের ভেতরে (কার্ডের নিজের ব্যাকগ্রাউন্ড থাকলে) বাটনে .plain যোগ করো।
// বাটনের ঠিক পরের সিবলিং বডি। ডিফল্টে খোলা রাখতে aria-expanded="true" আর বডিতে hidden নয়।
// খোলা/বন্ধ অবস্থা sessionStorage-এ (পেজ পাথ + key), ফেরত এলে একই থাকে।
// initFoldSections() একাধিকবার ডাকলেও লিসেনার একবারই বসে।
// ============================================================

const STORE = 'sf_fold_v1';

function readStore() {
  try { return JSON.parse(sessionStorage.getItem(STORE) || '{}') || {}; } catch (_) { return {}; }
}
function writeStore(m) {
  try { sessionStorage.setItem(STORE, JSON.stringify(m)); } catch (_) { /* উপেক্ষা */ }
}
const keyOf = (btn) => window.location.pathname + '#' + (btn.dataset.sfFold || '');

function setOpen(btn, open) {
  const body = btn.nextElementSibling;
  btn.setAttribute('aria-expanded', String(open));
  if (body && body.hasAttribute('data-sf-fold-body')) body.hidden = !open;
}

function injectStyle() {
  if (document.getElementById('sfFoldStyle')) return;
  const s = document.createElement('style');
  s.id = 'sfFoldStyle';
  s.textContent = `
.sf-fold-head{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;background:#fff;border:0;border-radius:14px;padding:13px 14px;font:inherit;font-weight:800;font-size:.95rem;color:#1B2A4A;text-align:left;cursor:pointer;box-shadow:0 2px 10px rgba(15,23,42,.05);margin:0 0 8px}
.sf-fold-head>span{display:flex;align-items:center;gap:8px;min-width:0}
.sf-fold-head>span>i{color:#FF6B35}
.sf-fold-head>i{color:#FF6B35;font-size:.8rem;transition:transform .2s;flex:none}
.sf-fold-head[aria-expanded="true"]>i{transform:rotate(180deg)}
.sf-fold-head:focus-visible{outline:2px solid #FF6B35;outline-offset:2px}
.sf-fold-body{margin:0 0 12px}
.sf-fold-head.plain{background:transparent;box-shadow:none;padding:0;margin:0;border-radius:8px}
.sf-fold-head.plain+.sf-fold-body{margin:12px 0 0}
[data-sf-fold-body][hidden]{display:none!important}`;
  document.head.appendChild(s);
}

export function initFoldSections() {
  injectStyle();
  const saved = readStore();
  document.querySelectorAll('[data-sf-fold]').forEach((btn) => {
    const k = keyOf(btn);
    if (k in saved) setOpen(btn, !!saved[k]);
  });
  if (window.__sfFoldBound) return;
  window.__sfFoldBound = true;
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sf-fold]');
    if (!btn) return;
    const open = btn.getAttribute('aria-expanded') !== 'true';
    setOpen(btn, open);
    const m = readStore();
    m[keyOf(btn)] = open;
    writeStore(m);
    if (open) window.dispatchEvent(new CustomEvent('smartfeni:fold-open', { detail: { key: btn.dataset.sfFold } }));
  });
}
