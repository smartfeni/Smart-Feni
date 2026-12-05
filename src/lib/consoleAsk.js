// path: src/lib/consoleAsk.js
// ============================================================
// কনসোল: ব্রাউজারের prompt()-এর বদলে নিচ থেকে ওঠা শিট (মোবাইলে বড় লেখার ঘর, বাংলা বাটন)।
//   askText({ title, label, hint, value, placeholder, multiline, type, required, minLength, maxLength, okText, danger })
//     → Promise<string|null>   (বাতিল/বাইরে চাপলে null; ঐচ্ছিক হলে খালি '' আসতে পারে)
//   askChoice({ title, hint, options: [{ label, sub, value }] }) → Promise<value|null>
// স্টাইল inline (JS দিয়ে বানানো HTML-এ scoped CSS কাজ করে না)।
// ============================================================

const FONT = "font:inherit;";

function base(title, hint) {
  const ov = document.createElement('div');
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,.45);display:flex;align-items:flex-end;justify-content:center;';
  const sh = document.createElement('div');
  sh.style.cssText = 'width:100%;max-width:520px;background:#fff;border-radius:20px 20px 0 0;padding:18px 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box;display:flex;flex-direction:column;gap:12px;max-height:88vh;overflow:auto;color:#1B2A4A;';
  const h = document.createElement('h3');
  h.textContent = title;
  h.style.cssText = 'margin:0;font-size:17px;font-weight:700;';
  sh.appendChild(h);
  if (hint) {
    const p = document.createElement('p');
    p.textContent = hint;
    p.style.cssText = 'margin:-4px 0 0;font-size:13px;color:#5F6B7E;line-height:1.5;';
    sh.appendChild(p);
  }
  ov.appendChild(sh);
  return { ov, sh };
}

function btn(text, kind) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  const st = kind === 'ok'
    ? 'background:#FF6B35;border-color:#FF6B35;color:#fff;'
    : kind === 'danger'
      ? 'background:#B3261E;border-color:#B3261E;color:#fff;'
      : 'background:#fff;border-color:#E7E2DA;color:#1B2A4A;';
  b.style.cssText = 'flex:1;height:48px;border-radius:12px;border:1px solid;' + FONT + 'font-size:15px;font-weight:600;cursor:pointer;' + st;
  return b;
}

function open(ov, onClose) {
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  document.body.appendChild(ov);
  const close = (v) => {
    document.removeEventListener('keydown', onKey);
    ov.remove();
    document.body.style.overflow = prevOverflow;
    onClose(v);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(null); };
  document.addEventListener('keydown', onKey);
  ov.addEventListener('click', (e) => { if (e.target === ov) close(null); });
  return close;
}

export function askText(o = {}) {
  return new Promise((resolve) => {
    const { ov, sh } = base(o.title || 'লিখুন', o.hint);
    const lab = document.createElement('label');
    lab.style.cssText = 'display:flex;flex-direction:column;gap:6px;font-size:13.5px;font-weight:600;';
    const lt = document.createElement('span');
    lt.textContent = o.label || '';
    if (o.required) {
      const star = document.createElement('span');
      star.textContent = ' *';
      star.style.color = '#D14343';
      lt.appendChild(star);
    }
    if (o.label) lab.appendChild(lt);
    const inp = document.createElement(o.multiline ? 'textarea' : 'input');
    if (!o.multiline) inp.type = o.type || 'text';
    if (o.type === 'tel') inp.inputMode = 'tel';
    inp.value = o.value || '';
    inp.placeholder = o.placeholder || '';
    if (o.maxLength) inp.maxLength = o.maxLength;
    if (o.required) inp.required = true;
    inp.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid #E7E2DA;border-radius:12px;padding:11px 12px;' + FONT + 'font-size:15px;color:#1B2A4A;font-weight:400;' + (o.multiline ? 'min-height:96px;resize:vertical;' : 'height:48px;');
    lab.appendChild(inp);
    sh.appendChild(lab);
    const err = document.createElement('p');
    err.style.cssText = 'margin:-6px 0 0;font-size:12.5px;color:#D14343;';
    err.hidden = true;
    sh.appendChild(err);
    inp.addEventListener('input', () => { err.hidden = true; inp.style.borderColor = '#E7E2DA'; });
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;';
    const cancel = btn('বাতিল');
    const ok = btn(o.okText || 'ঠিক আছে', o.danger ? 'danger' : 'ok');
    row.append(cancel, ok);
    sh.appendChild(row);
    const close = open(ov, resolve);
    cancel.addEventListener('click', () => close(null));
    const submit = () => {
      const v = inp.value.trim();
      const min = o.minLength || (o.required ? 1 : 0);
      if (v.length < min) {
        err.textContent = o.required && !v ? 'এই ঘরটা পূরণ করুন' : 'কমপক্ষে ' + min + ' অক্ষর লিখুন';
        err.hidden = false;
        inp.style.borderColor = '#D14343';
        inp.focus();
        return;
      }
      close(v);
    };
    ok.addEventListener('click', submit);
    if (!o.multiline) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    setTimeout(() => inp.focus(), 50);
  });
}

export function askChoice(o = {}) {
  return new Promise((resolve) => {
    const { ov, sh } = base(o.title || 'বেছে নিন', o.hint);
    const close = open(ov, resolve);
    (o.options || []).forEach((opt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.style.cssText = 'display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;padding:12px 14px;border:1px solid #E7E2DA;border-radius:12px;background:#fff;' + FONT + 'color:#1B2A4A;text-align:left;cursor:pointer;';
      const t = document.createElement('b');
      t.textContent = opt.label;
      t.style.cssText = 'font-size:15px;';
      b.appendChild(t);
      if (opt.sub) {
        const s = document.createElement('small');
        s.textContent = opt.sub;
        s.style.cssText = 'font-size:13px;color:#5F6B7E;';
        b.appendChild(s);
      }
      b.addEventListener('click', () => close(opt.value));
      sh.appendChild(b);
    });
    const cancel = btn('বাতিল');
    cancel.addEventListener('click', () => close(null));
    sh.appendChild(cancel);
  });
}
