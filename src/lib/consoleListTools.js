// path: src/lib/consoleListTools.js
// ============================================================
// কনসোলের লম্বা তালিকার জন্য ছোট সাহায্য: খোঁজার বক্স আর "আরো দেখুন" বাটন।
// খোঁজা ক্লায়েন্টে (লোড হওয়া সারিতে): বাংলা/ইংরেজি অঙ্ক এক ধরা হয়, ছোট-বড় হাতের অক্ষর এক,
// কয়েকটা শব্দ দিলে সবগুলো মিলতে হবে।
// ব্যবহার: listings, payments, wallets।
// ============================================================

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normQ(s) {
  return String(s == null ? '' : s)
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// q: আগে থেকে normQ করা খোঁজার লেখা; fields: যেকোনো মান (null বাদ)
export function matchesQ(q, fields) {
  if (!q) return true;
  const hay = normQ(fields.filter((f) => f != null && f !== '').join(' '));
  // ফোন নম্বরে স্পেস/ড্যাশ থাকলেও মিলুক
  const hayDigits = hay.replace(/[\s-]/g, '');
  return q.split(' ').every((t) => hay.includes(t) || (/^\+?\d+$/.test(t) && hayDigits.includes(t)));
}

const SEARCH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="width:18px;height:18px;color:#5F6B7E;flex:none"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

// onChange(normQ লেখা) — টাইপ থামার ২০০ms পর
export function searchBox(placeholder, onChange, initial = '') {
  const wrap = document.createElement('label');
  wrap.style.cssText = 'display:flex;align-items:center;gap:10px;height:46px;padding:0 14px;background:#fff;border:1px solid #E7E2DA;border-radius:12px;box-sizing:border-box;width:100%;';
  wrap.innerHTML = SEARCH_SVG;
  const input = document.createElement('input');
  input.type = 'search';
  input.placeholder = placeholder;
  input.value = initial;
  input.setAttribute('aria-label', placeholder);
  input.autocomplete = 'off';
  input.style.cssText = 'border:0;outline:0;background:transparent;flex:1;min-width:0;font:inherit;font-size:14.5px;color:#1B2A4A;';
  wrap.appendChild(input);
  let t = null;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => onChange(normQ(input.value)), 200);
  });
  return { el: wrap, input };
}

export function moreButton(text, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.style.cssText = 'align-self:center;width:100%;max-width:360px;margin:4px auto 0;height:46px;border-radius:12px;border:1px solid #E7E2DA;background:#fff;color:#1B2A4A;font:inherit;font-size:14.5px;font-weight:600;cursor:pointer;display:block;';
  b.addEventListener('click', onClick);
  return b;
}

// খোঁজার ফলাফলে কিছু না মিললে
export function noMatch(text = 'খোঁজার সাথে কিছু মেলেনি।') {
  const d = document.createElement('div');
  d.textContent = text;
  d.style.cssText = 'padding:26px 16px;text-align:center;background:#fff;border:1px solid #E7E2DA;border-radius:16px;color:#5F6B7E;';
  return d;
}
