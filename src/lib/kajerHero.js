// path: src/lib/kajerHero.js
// ============================================================
// কাজের হিরো — মেইন অ্যাপ ও Pro-র শেয়ার্ড অংশ
//   • লেখা/সংখ্যা হেল্পার (bn, তারিখ, সময়, অবস্থার নাম)
//   • কল / WhatsApp লিংক
//   • বুকিংয়ের চ্যাট শিট (RPC kh_get_messages / kh_send_message; খোলা থাকলে প্রতি ৫ সেকেন্ডে রিফ্রেশ)
// সব ইউজার-লেখা textContent দিয়ে বসানো।
// ============================================================
import { supabase } from './supabase.js';

const BN = '০১২৩৪৫৬৭৮৯';
export const bn = (n) => String(n).replace(/\d/g, (d) => BN[d]);
export const toEn = (s) => String(s || '').replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export const UNIT_BN = { hour: 'ঘণ্টা', day: 'দিন', job: 'পুরো কাজ' };

export function qtyText(b) {
  const q = Number(b.qty);
  return bn(Number.isInteger(q) ? q : q.toFixed(1)) + ' ' + (UNIT_BN[b.unit] || '');
}

const MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
export function dateText(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const today = new Date();
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((new Date(y, m - 1, d) - t) / 86400000);
  if (diff === 0) return 'আজ';
  if (diff === 1) return 'আগামীকাল';
  return bn(d) + ' ' + MONTHS[m - 1];
}
export function timeText(hhmm) {
  if (!hhmm) return '';
  const [h, m] = String(hhmm).split(':').map(Number);
  const part = h < 5 ? 'রাত' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকেল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
  const h12 = ((h + 11) % 12) + 1;
  return part + ' ' + bn(h12) + ':' + bn(String(m).padStart(2, '0'));
}
export const whenText = (b) => [dateText(b.work_date), timeText(b.work_time)].filter(Boolean).join(', ');

// side: 'customer' | 'worker'
export function statusMeta(status, side) {
  const c = side === 'customer';
  return ({
    requested: { label: c ? 'হিরোর সাড়ার অপেক্ষায়' : 'নতুন রিকোয়েস্ট', tone: 'wait' },
    countered: { label: c ? 'হিরো পাল্টা দাম দিয়েছেন' : 'পাল্টা দাম দিয়েছেন', tone: 'wait' },
    accepted: { label: c ? 'হিরো গ্রহণ করেছেন' : 'গ্রহণ করেছেন', tone: 'ok' },
    on_way: { label: c ? 'হিরো রওনা দিয়েছেন' : 'রওনা দিয়েছেন', tone: 'ok' },
    working: { label: 'কাজ চলছে', tone: 'ok' },
    completed: { label: 'কাজ সম্পন্ন', tone: 'done' },
    rejected: { label: c ? 'হিরো নিতে পারেননি' : 'রিজেক্ট করেছেন', tone: 'off' },
    cancelled: { label: 'বাতিল', tone: 'off' },
    expired: { label: 'মেয়াদ শেষ', tone: 'off' },
  })[status] || { label: status, tone: 'off' };
}
export const isLive = (s) => ['requested', 'countered', 'accepted', 'on_way', 'working'].includes(s);

export function telHref(phone) { return 'tel:' + String(phone || '').replace(/[^\d+]/g, ''); }
export function waHref(phone) {
  let p = String(phone || '').replace(/[^\d]/g, '');
  if (p.startsWith('0')) p = '88' + p;
  return 'https://wa.me/' + p;
}

// RPC-র বাংলা বার্তা থাকলে সেটাই, না হলে সাধারণ বার্তা
export function errText(error, fallback = 'হয়নি, আবার চেষ্টা করুন') {
  const m = String((error && error.message) || '');
  return /[ঀ-৿]/.test(m) ? m : fallback;
}

export function toast(msg, type) {
  if (typeof window.showToast === 'function') window.showToast(msg, type || 'error');
}

// ---------------- চ্যাট শিট ----------------
let chatUi = null;
let chatTimer = 0;
let chatBooking = null;

function injectChatCss() {
  if (document.getElementById('khChatCss')) return;
  const s = document.createElement('style');
  s.id = 'khChatCss';
  s.textContent = [
    '.khc-bg{position:fixed;inset:0;background:rgba(27,42,74,.45);z-index:1300}',
    '.khc{position:fixed;left:0;right:0;bottom:0;z-index:1301;max-width:640px;margin:0 auto;height:min(78vh,640px);background:#fff;border-radius:24px 24px 0 0;display:flex;flex-direction:column;font-family:"Hind Siliguri",system-ui,sans-serif;color:#1B2A4A}',
    '.khc[hidden],.khc-bg[hidden]{display:none}',
    '.khc-head{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #EEF0F4}',
    '.khc-head b{flex:1;font-size:16px;overflow-wrap:anywhere}',
    '.khc-x{width:44px;height:44px;border:0;border-radius:12px;background:#F2F4F8;color:#1B2A4A;font-size:16px;cursor:pointer}',
    '.khc-list{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:8px;background:#F8FAFC}',
    '.khc-m{max-width:80%;padding:8px 12px;border-radius:16px;font-size:14.5px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;background:#fff;box-shadow:0 1px 2px rgba(27,42,74,.08);align-self:flex-start}',
    '.khc-m.mine{align-self:flex-end;background:#FF6B35;color:#fff}',
    '.khc-m small{display:block;font-size:12px;opacity:.75;margin-top:2px}',
    '.khc-empty{margin:auto;text-align:center;color:#6B7488;font-size:14px;line-height:1.6;padding:20px}',
    '.khc-form{display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid #EEF0F4}',
    '.khc-form textarea{flex:1;min-height:46px;max-height:120px;border:1.5px solid #E3E7EE;border-radius:14px;padding:10px 12px;font:inherit;font-size:15px;resize:none;color:#1B2A4A}',
    '.khc-form button{flex:none;min-width:64px;min-height:46px;border:0;border-radius:14px;background:#FF6B35;color:#fff;font:inherit;font-weight:700;cursor:pointer}',
    '.khc-closed{padding:12px 14px calc(12px + env(safe-area-inset-bottom));text-align:center;font-size:13px;color:#6B7488;border-top:1px solid #EEF0F4}',
  ].join('');
  document.head.appendChild(s);
}

function buildChat() {
  injectChatCss();
  const bg = el('div', 'khc-bg');
  bg.hidden = true;
  const box = el('div', 'khc');
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'চ্যাট');
  const head = el('div', 'khc-head');
  const title = el('b', null, 'চ্যাট');
  title.setAttribute('data-no-i18n', '');
  const x = el('button', 'khc-x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'চ্যাট বন্ধ করুন');
  head.append(title, x);
  const list = el('div', 'khc-list');
  list.setAttribute('aria-live', 'polite');
  const form = el('form', 'khc-form');
  const ta = el('textarea');
  ta.rows = 1;
  ta.maxLength = 1000;
  ta.placeholder = 'মেসেজ লিখুন';
  ta.setAttribute('aria-label', 'মেসেজ');
  const send = el('button', null, 'পাঠান');
  send.type = 'submit';
  form.append(ta, send);
  const closed = el('div', 'khc-closed', 'এই বুকিংয়ে এখন আর মেসেজ পাঠানো যাবে না।');
  box.append(head, list, form, closed);
  document.body.append(bg, box);
  const close = () => { bg.hidden = true; box.hidden = true; clearInterval(chatTimer); chatBooking = null; };
  x.addEventListener('click', close);
  bg.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = ta.value.trim();
    if (!msg || !chatBooking) return;
    send.disabled = true;
    const { error } = await supabase.rpc('kh_send_message', { p_booking_id: chatBooking, p_message: msg });
    send.disabled = false;
    if (error) { toast(errText(error, 'মেসেজ যায়নি, আবার চেষ্টা করুন')); return; }
    ta.value = '';
    loadChat(true);
  });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  chatUi = { bg, box, title, list, form, ta, closed, close };
}

let lastCount = -1;
async function loadChat(scroll) {
  if (!chatBooking || !chatUi) return;
  const { data, error } = await supabase.rpc('kh_get_messages', { p_booking_id: chatBooking });
  if (error || !data) return;
  const msgs = data.messages || [];
  chatUi.form.hidden = !data.can_send;
  chatUi.closed.hidden = !!data.can_send;
  if (msgs.length === lastCount && !scroll) return;
  lastCount = msgs.length;
  const list = chatUi.list;
  list.textContent = '';
  if (!msgs.length) {
    list.appendChild(el('div', 'khc-empty', 'এখনো কোনো মেসেজ নেই। কাজের খুঁটিনাটি, সময় বা ঠিকানা নিয়ে এখানে কথা বলে নিন।'));
  }
  const staff = data.me === 'staff';
  msgs.forEach((m) => {
    // স্টাফ (কনসোল) শুধু পড়ে: হিরো ডানে, কাস্টমার বামে, নামের লেবেলসহ
    const right = staff ? m.from === 'worker' : m.mine;
    const b = el('div', 'khc-m' + (right ? ' mine' : ''));
    b.setAttribute('data-no-i18n', '');
    if (staff) { const lb = el('small', null, m.from === 'worker' ? 'হিরো' : 'কাস্টমার'); lb.style.marginTop = '0'; lb.style.fontWeight = '700'; b.appendChild(lb); }
    b.appendChild(document.createTextNode(m.message));
    const t = new Date(m.created_at);
    b.appendChild(el('small', null, timeText(String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'))));
    list.appendChild(b);
  });
  list.scrollTop = list.scrollHeight;
}

// bookingId, title (যেমন হিরো/কাস্টমারের নাম)
export function openChat(bookingId, title) {
  if (!chatUi) buildChat();
  chatBooking = bookingId;
  lastCount = -1;
  chatUi.title.textContent = title || 'চ্যাট';
  chatUi.list.textContent = '';
  chatUi.bg.hidden = false;
  chatUi.box.hidden = false;
  loadChat(true);
  clearInterval(chatTimer);
  chatTimer = setInterval(() => { if (document.visibilityState === 'visible') loadChat(false); }, 5000);
  setTimeout(() => chatUi.ta.focus(), 50);
}

// কারণ লেখার ছোট প্রম্পট (নেটিভ prompt নয়, কারণ Android WebView-এ কাজ করে না নির্ভরযোগ্যভাবে)
export function askReason(title, placeholder, confirmText) {
  return new Promise((resolve) => {
    injectChatCss();
    const bg = el('div', 'khc-bg');
    const box = el('div', 'khc');
    box.style.height = 'auto';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const head = el('div', 'khc-head');
    head.appendChild(el('b', null, title));
    const x = el('button', 'khc-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'বন্ধ করুন');
    head.appendChild(x);
    const form = el('form', 'khc-form');
    form.style.flexDirection = 'column';
    const ta = el('textarea');
    ta.rows = 3;
    ta.maxLength = 200;
    ta.placeholder = placeholder || 'কারণ লিখুন';
    ta.setAttribute('aria-label', 'কারণ');
    const go = el('button', null, confirmText || 'নিশ্চিত করুন');
    go.type = 'submit';
    form.append(ta, go);
    box.append(head, form);
    document.body.append(bg, box);
    const done = (v) => { bg.remove(); box.remove(); resolve(v); };
    x.addEventListener('click', () => done(null));
    bg.addEventListener('click', () => done(null));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = ta.value.trim();
      if (!v) { toast('কারণ লিখুন', 'warning'); ta.focus(); return; }
      done(v);
    });
    setTimeout(() => ta.focus(), 50);
  });
}

// ---------------- রিপোর্ট শিট ----------------
export const REPORT_REASONS = [
  ['no_show', 'কথামতো আসেননি / সাড়া দেননি'],
  ['behavior', 'খারাপ আচরণ'],
  ['overcharge', 'কথার চেয়ে বেশি টাকা চেয়েছেন'],
  ['poor_work', 'কাজের মান খারাপ'],
  ['fake', 'ভুয়া বা প্রতারণা মনে হচ্ছে'],
  ['other', 'অন্য সমস্যা'],
];
export const REPORT_BN = Object.fromEntries(REPORT_REASONS);

// রিপোর্ট পাঠালে true, বাতিল করলে false
export function openReport(bookingId) {
  return new Promise((resolve) => {
    injectChatCss();
    const bg = el('div', 'khc-bg');
    const box = el('div', 'khc');
    box.style.height = 'auto';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'সমস্যা রিপোর্ট করুন');
    const head = el('div', 'khc-head');
    head.appendChild(el('b', null, 'সমস্যা রিপোর্ট করুন'));
    const x = el('button', 'khc-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'বন্ধ করুন');
    head.appendChild(x);
    const form = el('form', 'khc-form');
    form.style.flexDirection = 'column';
    const hint = el('div', null, 'আমাদের টিম দুই পক্ষের সাথে কথা বলে ব্যবস্থা নেবে। রিপোর্টটি অন্য পক্ষ দেখবেন না।');
    hint.style.cssText = 'font-size:13px;color:#5B6478;line-height:1.5';
    const sel = el('select');
    sel.setAttribute('aria-label', 'সমস্যার ধরন');
    sel.style.cssText = 'min-height:48px;border:1.5px solid #E3E7EE;border-radius:14px;padding:0 12px;font:inherit;font-size:15px;color:#1B2A4A;background:#fff';
    const o0 = el('option', null, 'কী সমস্যা হয়েছে?');
    o0.value = '';
    sel.appendChild(o0);
    REPORT_REASONS.forEach(([k, l]) => { const o = el('option', null, l); o.value = k; sel.appendChild(o); });
    const ta = el('textarea');
    ta.rows = 3;
    ta.maxLength = 600;
    ta.placeholder = 'কী হয়েছে একটু খুলে লিখুন';
    ta.setAttribute('aria-label', 'বিস্তারিত');
    const go = el('button', null, 'রিপোর্ট পাঠান');
    go.type = 'submit';
    form.append(hint, sel, ta, go);
    box.append(head, form);
    document.body.append(bg, box);
    const done = (v) => { bg.remove(); box.remove(); resolve(v); };
    x.addEventListener('click', () => done(false));
    bg.addEventListener('click', () => done(false));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!sel.value) { toast('সমস্যার ধরন বাছাই করুন', 'warning'); sel.focus(); return; }
      go.disabled = true;
      const { error } = await supabase.rpc('kh_report_booking', { p_booking_id: bookingId, p_reason: sel.value, p_details: ta.value.trim() || null });
      go.disabled = false;
      if (error) { toast(errText(error)); return; }
      toast('রিপোর্ট পেয়েছি ✓ আমাদের টিম শীঘ্রই যোগাযোগ করবে', 'success');
      done(true);
    });
  });
}

// ৫ স্টারের রিভিউ বক্স (কাস্টমার) — onDone() সফল হলে
export function reviewBox(bookingId, onDone) {
  const wrap = el('div');
  wrap.style.cssText = 'background:#FFF7ED;border:1px solid #FED7AA;border-radius:16px;padding:12px;margin-top:10px;display:flex;flex-direction:column;gap:10px';
  wrap.appendChild(el('b', null, 'কাজটি কেমন হলো?'));
  let rating = 0;
  const stars = el('div');
  stars.setAttribute('role', 'radiogroup');
  stars.setAttribute('aria-label', 'রেটিং');
  stars.style.cssText = 'display:flex;gap:6px';
  const paint = () => stars.querySelectorAll('button').forEach((b, i) => {
    b.textContent = i < rating ? '★' : '☆';
    b.style.color = i < rating ? '#F59E0B' : '#9AA3B2';
    b.setAttribute('aria-checked', String(i + 1 === rating));
  });
  for (let i = 1; i <= 5; i += 1) {
    const b = el('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', bn(i) + ' স্টার');
    b.style.cssText = 'width:44px;height:44px;border:0;background:none;font-size:30px;cursor:pointer;line-height:1';
    b.addEventListener('click', () => { rating = i; paint(); });
    stars.appendChild(b);
  }
  paint();
  const ta = el('textarea');
  ta.rows = 2;
  ta.maxLength = 500;
  ta.placeholder = 'অন্যদের জন্য দু-এক লাইন লিখুন (ঐচ্ছিক)';
  ta.setAttribute('aria-label', 'মন্তব্য');
  ta.style.cssText = 'border:1.5px solid #E3E7EE;border-radius:12px;padding:8px 10px;font:inherit;font-size:14.5px;resize:none;color:#1B2A4A';
  const go = el('button', null, 'রিভিউ দিন');
  go.type = 'button';
  go.style.cssText = 'min-height:46px;border:0;border-radius:12px;background:#FF6B35;color:#fff;font:inherit;font-weight:700;cursor:pointer';
  go.addEventListener('click', async () => {
    if (!rating) { toast('স্টার দিয়ে রেটিং দিন', 'warning'); return; }
    go.disabled = true;
    const { error } = await supabase.rpc('kh_submit_review', { p_booking_id: bookingId, p_rating: rating, p_comment: ta.value.trim() || null });
    go.disabled = false;
    if (error) { toast(errText(error)); return; }
    toast('ধন্যবাদ! আপনার রিভিউ যুক্ত হয়েছে', 'success');
    if (onDone) onDone();
  });
  wrap.append(stars, ta, go);
  return wrap;
}

export const starText = (n) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(5 - Math.max(0, Math.min(5, n)));
