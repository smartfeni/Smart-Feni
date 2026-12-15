// src/lib/moreMenu.js — ⋮ (তিন-ডট) মেনু: বাতিল / ছেড়ে দেওয়ার মতো "পথে বাধা" বাটন চোখের সামনে না রেখে লুকানোর শেয়ার্ড বটম-শিট।
// ব্যবহার:  parent.appendChild(moreMenuButton([{ label: 'রাইড বাতিল', sub: 'ছোট ব্যাখ্যা', danger: true, onClick: () => ... }], 'আরও অপশন'));
// নিয়ম: আইটেম চাপলে মেনু আগে বন্ধ হয়, তারপর onClick চলে (নিশ্চিতকরণ/কারণ শিট ওই কাজের নিজের দায়িত্ব)।
// সব টেক্সট textContent দিয়ে বসে (innerHTML নয়)। স্টাইল একবারই <head>-এ যায়।

const STYLE_ID = 'sf-more-style';

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  s.textContent = [
    '.sf-more-btn{flex:none;width:46px;min-width:46px;min-height:46px;padding:0;border-radius:14px;border:1.5px solid #E2E6EE;background:#fff;color:#5A6E85;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;font-family:inherit}',
    '.sf-more-btn svg{width:20px;height:20px;fill:currentColor}',
    '.sf-more-btn:active{background:#F4F7FC}',
    '.sf-more-back{position:fixed;inset:0;z-index:99990;background:rgba(27,42,74,.5);display:flex;align-items:flex-end;justify-content:center}',
    '.sf-more-sheet{width:100%;max-width:480px;background:#fff;border-radius:22px 22px 0 0;padding:10px 14px calc(14px + env(safe-area-inset-bottom,0px));box-sizing:border-box;font-family:"Hind Siliguri",system-ui,sans-serif;color:#1B2A4A}',
    '.sf-more-grip{width:40px;height:4px;border-radius:2px;background:#E2E6EE;margin:0 auto 10px}',
    '.sf-more-title{margin:0 0 8px;font-size:13px;font-weight:700;color:#8696AE}',
    '.sf-more-item{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;min-height:52px;padding:10px 12px;margin-bottom:6px;border:0;border-radius:14px;background:#F8FAFC;color:#1B2A4A;font:inherit;font-size:15px;font-weight:700;text-align:left;cursor:pointer}',
    '.sf-more-item small{font-size:12.5px;font-weight:500;color:#5A6E85;line-height:1.4}',
    '.sf-more-item.danger{color:#B3261E}',
    '.sf-more-close{display:block;width:100%;min-height:48px;margin-top:4px;border:0;border-radius:14px;background:#1B2A4A;color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer}',
  ].join('');
  document.head.appendChild(s);
}

function dotsIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  [5, 12, 19].forEach((cy) => {
    const c = document.createElementNS(ns, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', String(cy));
    c.setAttribute('r', '2');
    svg.appendChild(c);
  });
  return svg;
}

// items: [{ label, sub?, danger?, onClick }]
export function openMoreMenu(items, opts) {
  ensureStyle();
  const o = opts || {};
  const prev = document.activeElement;
  const back = document.createElement('div');
  back.className = 'sf-more-back';
  const sheet = document.createElement('div');
  sheet.className = 'sf-more-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', o.title || 'আরও অপশন');

  const grip = document.createElement('div');
  grip.className = 'sf-more-grip';
  const title = document.createElement('p');
  title.className = 'sf-more-title';
  title.textContent = o.title || 'আরও অপশন';
  sheet.append(grip, title);

  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close(after) {
    document.removeEventListener('keydown', onKey);
    back.remove();
    try { if (prev && prev.focus) prev.focus(); } catch (_) { /* উপেক্ষা */ }
    if (typeof after === 'function') setTimeout(after, 0);
  }

  let first = null;
  (items || []).forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sf-more-item' + (it.danger ? ' danger' : '');
    b.appendChild(document.createTextNode(it.label || ''));
    if (it.sub) { const s = document.createElement('small'); s.textContent = it.sub; b.appendChild(s); }
    b.addEventListener('click', () => close(it.onClick));
    sheet.appendChild(b);
    if (!first) first = b;
  });

  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'sf-more-close';
  x.textContent = 'বন্ধ করুন';
  x.addEventListener('click', () => close());
  sheet.appendChild(x);

  back.appendChild(sheet);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  try { (first || x).focus(); } catch (_) { /* উপেক্ষা */ }
}

// ⋮ বাটন (46px চৌকো)। চাপলে openMoreMenu খোলে।
export function moreMenuButton(items, label) {
  ensureStyle();
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sf-more-btn';
  b.setAttribute('aria-label', label || 'আরও অপশন');
  b.setAttribute('aria-haspopup', 'dialog');
  b.appendChild(dotsIcon());
  b.addEventListener('click', () => openMoreMenu(items, { title: label || 'আরও অপশন' }));
  return b;
}
