// ============================================================
// রিপোর্ট ও সাপোর্ট — শেয়ার্ড হেল্পার (ডিসে ২০২৬, SF ok)
// ব্যবহার: SupportChat.astro (মেইন /support ও Pro /pro/support) এবং /console/support।
// ডাটা: support_threads / support_messages (লেখা শুধু RPC: support_open, support_send,
//        support_admin_start, support_close, support_mark, support_my_thread)।
// ছবি: private bucket support-images, পাথ <নিজের uid>/<সময়>.jpg, দেখানো signed URL দিয়ে।
// টিক (WhatsApp-এর মত): ✓ পাঠানো, ✓✓ পৌঁছেছে (ধূসর), ✓✓ দেখেছে (নীল)।
// সব ইউজারের লেখা textContent দিয়ে বসে।
// ============================================================
import { supabase } from './supabase.js';
import { compressImage } from './imageCompress.js';
import { getSignedUrl } from './storageSigned.js';

export const BUCKET = 'support-images';
const BN = '০১২৩৪৫৬৭৮৯';
export const bn = (v) => String(v).replace(/\d/g, (d) => BN[d]);

export const TOPICS = [
  { key: 'error', label: 'অ্যাপে সমস্যা/এরর', icon: 'fa-bug' },
  { key: 'order', label: 'অর্ডার/রাইড/বুকিং', icon: 'fa-receipt' },
  { key: 'payment', label: 'টাকা/পেমেন্ট', icon: 'fa-wallet' },
  { key: 'other', label: 'অন্যান্য', icon: 'fa-comment-dots' },
];
// অ্যাপের রিপোর্ট থেকে খোলা থ্রেডের বিষয় (DB: private.report_to_support); ইউজার নিজে এগুলো বাছে না
export const REPORT_TOPICS = [
  { key: 'ride', label: 'রাইড রিপোর্ট', icon: 'fa-van-shuttle' },
  { key: 'delivery', label: 'ডেলিভারি রিপোর্ট', icon: 'fa-motorcycle' },
  { key: 'shop', label: 'শপ রিপোর্ট', icon: 'fa-store' },
  { key: 'listing', label: 'লিস্টিং রিপোর্ট', icon: 'fa-flag' },
  { key: 'booking', label: 'বুকিং রিপোর্ট', icon: 'fa-calendar-check' },
];
export const topicLabel = (k) => (TOPICS.find((t) => t.key === k) || REPORT_TOPICS.find((t) => t.key === k) || TOPICS[3]).label;

export const ERR = {
  AUTH_REQUIRED: 'আগে লগইন করুন',
  EMPTY: 'কিছু লিখুন বা ছবি দিন',
  DAILY_LIMIT: 'আজ ৩টার বেশি নতুন রিপোর্ট দেওয়া যায় না, আগেরটাতেই লিখুন',
  RATE_LIMIT: 'একটু ধীরে লিখুন, এক মিনিট পর আবার পাঠান',
  CLOSED: 'চ্যাটটি বন্ধ হয়ে গেছে',
  FORBIDDEN: 'অনুমতি নেই',
  NOT_FOUND: 'চ্যাট পাওয়া যায়নি',
  BAD_IMAGE: 'ছবিটা আবার দিন',
};
export function errText(error) {
  const m = String((error && error.message) || '');
  const k = Object.keys(ERR).find((x) => m.includes(x));
  return k ? ERR[k] : 'পাঠানো যায়নি, নেট চেক করে আবার চেষ্টা করুন';
}

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function timeText(iso) {
  const d = new Date(iso);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const part = h < 12 ? 'AM' : 'PM';
  h = h % 12 || 12;
  return bn(h + ':' + m) + ' ' + part;
}
export function dayText(iso) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'আজ';
  if (d.toDateString() === y.toDateString()) return 'গতকাল';
  return bn(d.getDate()) + '/' + bn(d.getMonth() + 1) + '/' + bn(d.getFullYear());
}
export function agoText(iso) {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'এইমাত্র';
  if (min < 60) return bn(min) + ' মিনিট';
  const h = Math.round(min / 60);
  if (h < 24) return bn(h) + ' ঘণ্টা';
  return dayText(iso);
}

// ✓ / ✓✓ / নীল ✓✓
export function ticks(m) {
  const s = el('span', 'sc-tick' + (m.seen_at ? ' seen' : ''));
  s.textContent = m.seen_at || m.delivered_at ? '✓✓' : '✓';
  s.setAttribute('aria-label', m.seen_at ? 'দেখেছে' : m.delivered_at ? 'পৌঁছেছে' : 'পাঠানো হয়েছে');
  return s;
}

// ছবি আপলোড → পাথ
export async function uploadImage(file) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('AUTH_REQUIRED');
  const blob = await compressImage(file, { maxDimension: 1400, quality: 0.78 });
  const path = session.user.id + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg';
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) {
    if (window.SFReportError) window.SFReportError({ kind: 'upload_fail', action: 'support_image', title: 'সাপোর্ট ছবি আপলোড ব্যর্থ', message: String(error.message || '') });
    throw error;
  }
  return path;
}

// ফুলস্ক্রিন ছবি
export function openImage(url) {
  const ov = el('div', 'sc-viewer');
  ov.setAttribute('role', 'dialog');
  const img = document.createElement('img');
  img.src = url; img.alt = '';
  const x = el('button', 'sc-viewer-x', '✕');
  x.type = 'button'; x.setAttribute('aria-label', 'বন্ধ করুন');
  ov.append(img, x);
  const close = () => ov.remove();
  ov.addEventListener('click', close);
  document.body.appendChild(ov);
}

// একটা মেসেজ বাবল। opts: { mine, who (অ্যাডমিন সাইডে নাম), showTicks }
export function bubble(m, opts) {
  if (m.role === 'system' || m.sender_role === 'system') {
    const s = el('div', 'sc-sys');
    s.appendChild(el('span', null, m.body || ''));
    return s;
  }
  const row = el('div', 'sc-row' + (opts.mine ? ' me' : ''));
  const b = el('div', 'sc-bub');
  if (m.image_path) {
    const im = document.createElement('img');
    im.className = 'sc-img'; im.alt = 'ছবি'; im.loading = 'lazy';
    getSignedUrl(supabase, BUCKET, m.image_path).then((u) => { im.src = u; im.addEventListener('click', () => openImage(u)); });
    b.appendChild(im);
  }
  if (m.body) {
    const t = el('div', 'sc-txt', m.body);
    t.setAttribute('data-no-i18n', '');
    b.appendChild(t);
  }
  const meta = el('div', 'sc-meta');
  meta.appendChild(el('span', null, timeText(m.created_at)));
  if (opts.mine && opts.showTicks !== false) meta.appendChild(ticks(m));
  b.appendChild(meta);
  row.appendChild(b);
  if (opts.who) {
    const w = el('div', 'sc-who', opts.who);
    w.setAttribute('data-no-i18n', '');
    row.appendChild(w);
  }
  return row;
}

// মেসেজ তালিকা আঁকা (দিন অনুযায়ী ভাগ)। mineFn(m), whoFn(m)
export function renderMessages(box, list, mineFn, whoFn) {
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.textContent = '';
  let lastDay = '';
  list.forEach((m) => {
    const d = dayText(m.created_at);
    if (d !== lastDay) { box.appendChild(el('div', 'sc-day', d)); lastDay = d; }
    box.appendChild(bubble(m, { mine: mineFn(m), who: whoFn ? whoFn(m) : '' }));
  });
  if (nearBottom || !box.dataset.ready) { box.scrollTop = box.scrollHeight; box.dataset.ready = '1'; }
}

// শেয়ার্ড CSS (is:global জায়গায় একবার বসে)
export const SUPPORT_CSS = `
.sc-msgs { flex: 1; overflow-y: auto; padding: 12px 12px 6px; display: flex; flex-direction: column; gap: 6px; background: #EFE7DD; background-image: radial-gradient(rgba(27,42,74,.035) 1px, transparent 1px); background-size: 18px 18px; }
.sc-day { align-self: center; font-size: 12px; color: #3B4458; background: rgba(255,255,255,.9); border-radius: 8px; padding: 3px 10px; margin: 6px 0; }
.sc-sys { align-self: center; max-width: 86%; text-align: center; font-size: 12.5px; color: #5B4A00; background: #FFF6D6; border-radius: 10px; padding: 6px 12px; margin: 4px 0; line-height: 1.5; }
.sc-row { display: flex; flex-direction: column; align-items: flex-start; max-width: 82%; }
.sc-row.me { align-self: flex-end; align-items: flex-end; }
.sc-bub { background: #fff; border-radius: 4px 14px 14px 14px; padding: 7px 10px 5px; box-shadow: 0 1px 1px rgba(0,0,0,.08); min-width: 64px; }
.sc-row.me .sc-bub { background: #DCF8C6; border-radius: 14px 4px 14px 14px; }
.sc-txt { font-size: 15px; line-height: 1.5; color: #111B21; white-space: pre-wrap; overflow-wrap: anywhere; }
.sc-img { display: block; max-width: 230px; max-height: 280px; width: 100%; border-radius: 10px; margin-bottom: 4px; background: #E9EDEF; cursor: zoom-in; object-fit: cover; min-height: 80px; }
.sc-meta { display: flex; justify-content: flex-end; align-items: center; gap: 4px; font-size: 11px; color: #667781; margin-top: 2px; }
.sc-tick { font-size: 12px; letter-spacing: -3px; color: #8696A0; padding-right: 3px; font-weight: 700; }
.sc-tick.seen { color: #34B7F1; }
.sc-who { font-size: 11px; color: #667781; margin: 2px 4px 0; }
.sc-viewer { position: fixed; inset: 0; z-index: 100000; background: rgba(0,0,0,.92); display: flex; align-items: center; justify-content: center; }
.sc-viewer img { max-width: 100%; max-height: 100%; object-fit: contain; }
.sc-viewer-x { position: absolute; top: calc(12px + env(safe-area-inset-top)); right: 12px; width: 44px; height: 44px; border-radius: 50%; border: 0; background: rgba(255,255,255,.15); color: #fff; font-size: 18px; cursor: pointer; }
.sc-compose { display: flex; align-items: flex-end; gap: 8px; padding: 8px 10px calc(8px + env(safe-area-inset-bottom)); background: #F0F2F5; border-top: 1px solid #E3E6EA; }
.sc-compose textarea { flex: 1; min-width: 0; resize: none; border: 0; border-radius: 22px; padding: 11px 16px; font: inherit; font-size: 15.5px; line-height: 1.4; max-height: 120px; background: #fff; color: #111B21; outline: none; }
.sc-cbtn { width: 46px; height: 46px; border-radius: 50%; border: 0; flex: none; display: flex; align-items: center; justify-content: center; font-size: 17px; cursor: pointer; background: transparent; color: #54656F; }
.sc-cbtn.send { background: #FF6B35; color: #fff; }
.sc-cbtn:disabled { opacity: .55; }
.sc-attach { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #F0F2F5; border-top: 1px solid #E3E6EA; }
.sc-attach[hidden] { display: none; }
.sc-attach img { width: 54px; height: 54px; object-fit: cover; border-radius: 10px; }
.sc-attach span { flex: 1; font-size: 13px; color: #3B4458; }
.sc-attach button { width: 36px; height: 36px; border-radius: 50%; border: 0; background: #fff; cursor: pointer; color: #1B2A4A; }
.sc-closed { padding: 12px 14px calc(12px + env(safe-area-inset-bottom)); background: #F0F2F5; border-top: 1px solid #E3E6EA; text-align: center; font-size: 13.5px; color: #3B4458; }
`;
