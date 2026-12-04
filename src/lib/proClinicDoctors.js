// path: src/lib/proClinicDoctors.js
// ============================================================
// Pro ক্লিনিক ধাপ C: ডাক্তার ও চেম্বার (/pro/clinic/doctors)। শেয়ার্ড DoctorsTab-এর বদলে Pro-র নিজস্ব ভিউ
// (DoctorsTab অ্যাডমিন/কনসোল/my-clinic-এ অপরিবর্তিত)।
// - খোঁজা (নাম/ইংরেজি নাম/BMDC/স্পেশালিটি), চিপ: সব / সময় নেই / ফোন নেই / ফি নেই / রিভিউতে
// - সারি: ছবি, নাম, স্পেশালিটি, কোন দিন বসেন, ফি, বাকি থাকলে ব্যাজ → ডিটেইল শিট
// - লেখা সব SECURITY DEFINER RPC দিয়ে (DoctorsTab-এর একই): rep_search_doctors, rep_add_doctor,
//   rep_save_chamber, rep_update_doctor (শুধু যিনি যোগ করেছেন), rep_remove_chamber, add_specialty
// - ছবি: doctor-photos বাকেট, আপলোডের আগে কম্প্রেস (একই পথ ও নিয়ম)
// - সময়ের ইনপুট <input type="time" data-t12-label> — শেয়ার্ড timePicker12 নিজেই ১২ ঘণ্টার পিকার বানায়
// ============================================================

import { supabase } from './supabase.js';
import { openSheet, proAsk } from './proSheet.js';
import { compressImage } from './imageCompress.js';

const isEn = () => !!(window.SFLang && window.SFLang.get() === 'en');
const COLS = 'id, doctor_id, place_name, address, upazila, serial_phone, serial_whatsapp, fee, note, updated_at, doctors!inner(id, name_bn, name_en, photo_url, specialties, degrees, bmdc_no, no_bmdc, bio, experience_years, default_fee, upazila, created_by, status), chamber_slots(weekday, start_time, end_time)';
const MAX_SLOTS = 28;
const WD_ORDER = [6, 0, 1, 2, 3, 4, 5]; // শনি থেকে (বাংলাদেশের সপ্তাহ)
const WD_BN = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WD_BN_S = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
const WD_EN_S = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const UPAZILAS = [
  ['feni-sadar', 'ফেনী সদর', 'Feni Sadar'], ['chhagalnaiya', 'ছাগলনাইয়া', 'Chhagalnaiya'], ['daganbhuiyan', 'দাগনভূঞা', 'Daganbhuiyan'],
  ['parshuram', 'পরশুরাম', 'Parshuram'], ['fulgazi', 'ফুলগাজী', 'Fulgazi'], ['sonagazi', 'সোনাগাজী', 'Sonagazi'],
];
const wdName = (d) => (isEn() ? WD_EN : WD_BN)[d];
const wdShort = (d) => (isEn() ? WD_EN_S : WD_BN_S)[d];
const upName = (slug) => { const u = UPAZILAS.find((x) => x[0] === slug); return u ? (isEn() ? u[2] : u[1]) : ''; };

// DoctorsTab-এর একই তালিকা
const ERRORS = [
  ['duplicate_bmdc', 'এই BMDC নম্বরে আগে থেকেই একজন ডাক্তার আছেন। ডাক্তার যোগ করার ধাপে নাম বা BMDC লিখে খুঁজে তাঁকে বেছে নিন।'],
  ['daily_limit', 'আজ নতুন ডাক্তার যোগের সীমা (১৫ জন) শেষ। কাল আবার চেষ্টা করুন।'],
  ['not_creator', 'এই ডাক্তারের তথ্য শুধু যে প্রতিনিধি যোগ করেছেন তিনিই বদলাতে পারবেন।'],
  ['doctor_unavailable', 'এই ডাক্তার এখনো পাবলিশড নন। অ্যাডমিন যাচাই করার পর চেম্বার যোগ করা যাবে।'],
  ['not_allowed', 'এই কাজ করার অনুমতি আপনার নেই।'],
  ['bmdc_required', 'BMDC নম্বর দিন, অথবা "BMDC নম্বর নেই" টিক দিন।'],
  ['specialty_required', 'অন্তত একটা স্পেশালিটি বাছুন।'],
  ['name_required', 'ডাক্তারের নাম দিন।'],
  ['invalid_photo', 'ছবি ঠিকমতো আপলোড হয়নি, আবার দিন।'],
  ['invalid_number', 'ফি বা অভিজ্ঞতার সংখ্যা ঋণাত্মক হতে পারবে না।'],
  ['too_many_slots', 'সর্বোচ্চ ২৮টা সময় দেওয়া যাবে।'],
  ['invalid_slot', 'সময় ঠিক নেই। প্রতিটার শেষ সময় শুরুর পরে হতে হবে।'],
  ['clinic_not_found', 'ক্লিনিক খুঁজে পাওয়া যায়নি।'],
];
const errMsg = (error) => {
  const m = String((error && error.message) || error || '');
  const hit = ERRORS.find(([k]) => m.includes(k));
  return hit ? hit[1] : 'সেভ করা যায়নি, একটু পরে আবার চেষ্টা করুন।';
};

const CSS = `
.kpd { display:flex; flex-direction:column; gap:12px; }
.kpd-note { display:flex; gap:10px; align-items:flex-start; padding:10px 14px; border-radius:16px; background:#EEF4FF; color:#1D4FA8; font-size:13px; line-height:1.55; font-weight:600; }
.kpd-note i { margin-top:3px; }
.kpd-top { display:flex; align-items:center; gap:8px; }
.kpd-top b { flex:1; font-size:15px; color:#1B2A4A; }
.kpd-add { flex:none; min-height:44px; padding:0 14px; border-radius:14px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.kpd-q { position:relative; }
.kpd-q i { position:absolute; left:14px; top:50%; transform:translateY(-50%); color:#9AA6BC; }
.kpd-q input { width:100%; min-height:46px; padding:10px 14px 10px 40px; border-radius:14px; border:1.5px solid #E2E8F0; background:#fff; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; }
.kpd-q input:focus { outline:none; border-color:#FF6B35; }
.kpd-chips { display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:2px 0; }
.kpd-chips::-webkit-scrollbar { display:none; }
.kpd-chip { flex:none; min-height:40px; padding:0 12px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.kpd-chip .n { min-width:20px; height:20px; padding:0 6px; border-radius:999px; background:#F1F4F8; font-size:12px; display:inline-flex; align-items:center; justify-content:center; }
.kpd-chip.warn .n { background:#FFE4D6; color:#C2410C; }
.kpd-chip[aria-pressed="true"] { background:#1B2A4A; border-color:#1B2A4A; color:#fff; }
.kpd-chip[aria-pressed="true"] .n { background:rgba(255,255,255,.18); color:#fff; }
.kpd-box { background:#fff; border-radius:18px; box-shadow:0 2px 12px rgba(27,42,74,.07); overflow:hidden; }
.kpd-row { display:flex; align-items:center; gap:12px; width:100%; min-height:76px; padding:10px 14px; border:0; border-top:1px solid #F1F4F8; background:none; font:inherit; color:#1B2A4A; text-align:left; cursor:pointer; }
.kpd-box > .kpd-row:first-child { border-top:0; }
.kpd-ph { width:52px; height:52px; flex:0 0 52px; border-radius:16px; background:#FFF1E8; color:#FF6B35; display:flex; align-items:center; justify-content:center; font-size:20px; overflow:hidden; }
.kpd-ph img { width:100%; height:100%; object-fit:cover; }
.kpd-tx { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
.kpd-tx b { font-size:15px; line-height:1.3; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.kpd-tx small { font-size:12.5px; color:#6B7891; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.kpd-days { display:flex; gap:3px; flex-wrap:wrap; align-items:center; }
.kpd-day { font-size:11px; font-weight:700; padding:1px 6px; border-radius:6px; background:#F1F4F8; color:#9AA6BC; }
.kpd-day.on { background:#E7F6EC; color:#17703A; }
.kpd-flag { font-size:11.5px; font-weight:700; padding:1px 8px; border-radius:999px; background:#FEF1F0; color:#B42318; }
.kpd-flag.info { background:#EEF4FF; color:#1D4FA8; }
.kpd-fee { flex:none; font-size:13px; font-weight:800; color:#1B2A4A; }
.kpd-empty { background:#fff; border-radius:18px; padding:26px 16px; text-align:center; color:#6B7891; display:flex; flex-direction:column; align-items:center; gap:10px; font-size:14px; }
.kpd-empty i { font-size:28px; color:#B0BCCB; }
.kpd-det { display:flex; flex-direction:column; gap:12px; }
.kpd-dh { display:flex; gap:12px; align-items:center; }
.kpd-dh .kpd-ph { width:64px; height:64px; flex-basis:64px; }
.kpd-kv { background:#F8FAFC; border-radius:14px; padding:4px 12px; }
.kpd-kv > div { display:flex; justify-content:space-between; gap:12px; padding:8px 0; border-top:1px solid #EEF2F8; font-size:14px; }
.kpd-kv > div:first-child { border-top:0; }
.kpd-kv span { color:#6B7891; flex:none; }
.kpd-kv b { color:#1B2A4A; text-align:right; overflow-wrap:anywhere; }
.kpd-kv b.miss { color:#B42318; }
.kpd-btn { width:100%; min-height:48px; border-radius:14px; border:0; font:inherit; font-weight:700; font-size:15px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:8px; }
.kpd-btn.pri { background:#FF6B35; color:#fff; }
.kpd-btn.soft { background:#F1F4F8; color:#1B2A4A; }
.kpd-btn.red { background:#FFF0EA; color:#B42318; }
.kpd-btn:disabled { opacity:.6; cursor:not-allowed; }
.kpd-f { display:flex; flex-direction:column; gap:6px; }
.kpd-f .lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; }
.kpd-f .opt { font-weight:500; color:#6B7891; }
.kpd-f .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.kpd-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; }
textarea.kpd-in { min-height:90px; resize:vertical; }
.kpd-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
.kpd-in:disabled { background:#F1F4F8; color:#9AA6BC; }
.kpd-hint { font-size:12.5px; color:#6B7891; line-height:1.5; margin:0; }
.kpd-sec { margin-top:14px; padding-top:12px; border-top:1px dashed #E2E8F0; font-size:14.5px; font-weight:800; color:#1B2A4A; display:flex; gap:8px; align-items:center; }
.kpd-sec i { color:#FF6B35; }
.kpd-2 { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.kpd-2 > div { display:flex; flex-direction:column; gap:6px; min-width:0; }
.kpd-slot { display:grid; grid-template-columns:1fr 44px; gap:8px; padding:10px; border-radius:14px; background:#F8FAFC; margin-bottom:8px; }
.kpd-slot .kpd-in { min-height:44px; }
.kpd-slot .sf-t12 { grid-column:auto; }
.kpd-slot .kpd-times { grid-column:1 / -1; display:flex; gap:8px; flex-wrap:wrap; }
.kpd-sdel { width:44px; height:44px; border:0; border-radius:12px; background:#FFF0EA; color:#B42318; cursor:pointer; }
.kpd-ghost { min-height:44px; padding:0 14px; border-radius:12px; border:1.5px dashed #FFB394; background:#FFF8F4; color:#C2410C; font:inherit; font-weight:700; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; align-self:flex-start; }
.kpd-specs { display:flex; flex-wrap:wrap; gap:6px; border-radius:14px; }
.kpd-specs.field-invalid { outline:2px solid #D14343; outline-offset:3px; }
.kpd-spec { position:relative; }
.kpd-spec input { position:absolute; opacity:0; inset:0; margin:0; }
.kpd-spec span { display:inline-flex; align-items:center; min-height:40px; padding:0 12px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; font-size:13.5px; font-weight:700; color:#1B2A4A; cursor:pointer; }
.kpd-spec input:checked + span { border-color:#FF6B35; background:#FFF1E8; color:#C2410C; }
.kpd-spec input:focus-visible + span { outline:2px solid #FF6B35; outline-offset:1px; }
.kpd-newspec { display:flex; flex-direction:column; gap:8px; padding:10px; border-radius:14px; background:#F8FAFC; }
.kpd-check { display:flex; align-items:center; gap:8px; min-height:44px; font-size:14px; color:#1B2A4A; cursor:pointer; }
.kpd-check input { width:20px; height:20px; accent-color:#FF6B35; }
.kpd-photo { display:flex; align-items:center; gap:12px; }
.kpd-photo .kpd-ph { width:72px; height:72px; flex-basis:72px; }
.kpd-photo input[type=file] { display:none; }
.kpd-res { display:flex; gap:12px; align-items:center; width:100%; min-height:64px; padding:8px 12px; border-radius:14px; border:1.5px solid #E2E8F0; background:#fff; font:inherit; color:#1B2A4A; text-align:left; cursor:pointer; margin-bottom:6px; }
.kpd-res:disabled { opacity:.55; cursor:not-allowed; }
.kpd-res .kpd-ph { width:44px; height:44px; flex-basis:44px; border-radius:12px; font-size:17px; }
.kpd-here { font-size:11.5px; font-weight:700; padding:1px 8px; border-radius:999px; background:#E7F6EC; color:#17703A; align-self:flex-start; }
.kpd-save { width:100%; min-height:50px; margin-top:14px; border-radius:16px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
`;

function injectStyle() {
  if (document.getElementById('kpdStyle')) return;
  const s = document.createElement('style');
  s.id = 'kpdStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
function ic(cls) {
  const i = h('i', 'fas ' + cls);
  i.setAttribute('aria-hidden', 'true');
  return i;
}
const nt = (e) => { e.setAttribute('data-no-i18n', ''); return e; };
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const num = (n) => (isEn() ? String(n) : bn(n));
const enDigits = (s) => String(s || '').replace(/[০-৯]/g, (c) => '০১২৩৪৫৬৭৮৯'.indexOf(c));
const toast = (m, t) => window.showToast && window.showToast(m, t || 'success');
const hhmm = (t) => String(t || '').slice(0, 5);
function fmtTime(t) {
  const [H, M] = hhmm(t).split(':').map(Number);
  if (Number.isNaN(H)) return '';
  const h12 = H % 12 === 0 ? 12 : H % 12;
  return num(h12) + ':' + num(String(M).padStart(2, '0')) + ' ' + (H < 12 ? 'AM' : 'PM');
}
function photo(url, cls) {
  const p = h('span', cls || 'kpd-ph');
  if (url) {
    const im = h('img');
    im.src = url;
    im.alt = '';
    im.loading = 'lazy';
    im.onerror = () => { im.remove(); p.appendChild(ic('fa-user-doctor')); };
    p.appendChild(im);
  } else p.appendChild(ic('fa-user-doctor'));
  return p;
}

const FILTERS = [
  ['all', 'সব'],
  ['noslots', 'সময় নেই'],
  ['nophone', 'ফোন নেই'],
  ['nofee', 'ফি নেই'],
  ['review', 'রিভিউতে'],
];
const hasSlots = (c) => (c.chamber_slots || []).length > 0;
const hasPhone = (c) => !!String(c.serial_phone || '').trim();
const hasFee = (c) => Number(c.fee) > 0;
const TEST = {
  all: () => true,
  noslots: (c) => !hasSlots(c),
  nophone: (c) => !hasPhone(c),
  nofee: (c) => !hasFee(c),
  review: (c) => c.doctors && c.doctors.status !== 'published',
};

// ctx: { clinic, userId, filter, onChange }
export function mountClinicDoctors(root, ctx) {
  injectStyle();
  const clinic = ctx.clinic;
  let items = null;
  let specs = null; // [{ slug, name_bn, name_en }]
  let filter = TEST[ctx.filter] ? ctx.filter : 'all';
  let q = '';
  let loadSeq = 0;
  let stopped = false;

  const specName = (slug) => {
    const s = (specs || []).find((x) => x.slug === slug);
    if (!s) return slug;
    return isEn() && s.name_en ? s.name_en : s.name_bn;
  };
  const specNames = (arr) => (arr || []).map(specName).join(', ');

  root.textContent = '';
  const wrap = h('div', 'kpd');
  const note = h('div', 'kpd-note');
  note.appendChild(ic('fa-circle-info'));
  note.appendChild(h('span', '', 'আপনার যোগ করা তথ্য সাথে সাথে পাবলিক পেজে দেখা যায়। ডাক্তার আগে থেকে সাইটে থাকলে নতুন করে না বানিয়ে খুঁজে বেছে নিন।'));
  wrap.appendChild(note);
  const top = h('div', 'kpd-top');
  const cnt = h('b', '', 'ক্লিনিকের ডাক্তার');
  top.appendChild(cnt);
  const add = h('button', 'kpd-add');
  add.type = 'button';
  add.appendChild(ic('fa-plus'));
  add.appendChild(h('span', '', 'ডাক্তার যোগ করুন'));
  add.addEventListener('click', () => searchSheet());
  top.appendChild(add);
  wrap.appendChild(top);
  const qb = h('label', 'kpd-q');
  qb.appendChild(ic('fa-magnifying-glass'));
  const qi = nt(h('input'));
  qi.type = 'search';
  qi.placeholder = 'নাম, BMDC বা স্পেশালিটি খুঁজুন';
  qi.setAttribute('aria-label', 'ডাক্তার খুঁজুন');
  qi.addEventListener('input', () => { q = qi.value; paint(); });
  qb.appendChild(qi);
  wrap.appendChild(qb);
  const chips = h('div', 'kpd-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'অবস্থা অনুযায়ী দেখুন');
  wrap.appendChild(chips);
  const list = h('div');
  list.setAttribute('aria-live', 'polite');
  wrap.appendChild(list);
  root.appendChild(wrap);

  function paintChips() {
    chips.textContent = '';
    FILTERS.forEach(([k, label]) => {
      const n = items ? items.filter(TEST[k]).length : null;
      if (k !== 'all' && k !== filter && items && !n) return; // ০ হলে চিপ লুকানো (বাছা থাকলে দেখায়)
      const b = h('button', 'kpd-chip' + (k !== 'all' && n ? ' warn' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(filter === k));
      b.appendChild(h('span', '', label));
      if (n !== null) b.appendChild(nt(h('span', 'n', num(n))));
      b.addEventListener('click', () => { filter = k; paintChips(); paint(); });
      chips.appendChild(b);
    });
  }

  function match(c) {
    const s = enDigits(q).trim().toLowerCase();
    if (!s) return true;
    const d = c.doctors || {};
    const hay = [d.name_bn, d.name_en, d.bmdc_no, d.degrees, specNames(d.specialties), (d.specialties || []).map((x) => { const o = (specs || []).find((y) => y.slug === x); return o ? (o.name_bn + ' ' + (o.name_en || '')) : x; }).join(' ')]
      .map((x) => enDigits(x).toLowerCase()).join(' ');
    return hay.includes(s);
  }

  function row(c) {
    const d = c.doctors;
    const b = h('button', 'kpd-row');
    b.type = 'button';
    b.appendChild(photo(d.photo_url));
    const tx = h('span', 'kpd-tx');
    tx.appendChild(nt(h('b', '', d.name_bn || '')));
    const sub = specNames(d.specialties);
    if (sub) tx.appendChild(nt(h('small', '', sub)));
    const days = h('span', 'kpd-days');
    const on = new Set((c.chamber_slots || []).map((s) => Number(s.weekday)));
    if (on.size) WD_ORDER.forEach((wd) => days.appendChild(nt(h('span', 'kpd-day' + (on.has(wd) ? ' on' : ''), wdShort(wd)))));
    else days.appendChild(h('span', 'kpd-flag', 'সময় নেই'));
    if (!hasPhone(c)) days.appendChild(h('span', 'kpd-flag', 'ফোন নেই'));
    if (d.status !== 'published') days.appendChild(h('span', 'kpd-flag info', 'রিভিউতে'));
    tx.appendChild(days);
    b.appendChild(tx);
    if (hasFee(c)) b.appendChild(nt(h('span', 'kpd-fee', '৳' + num(c.fee))));
    b.addEventListener('click', () => detail(c));
    return b;
  }

  function paint() {
    if (!items) return;
    cnt.textContent = '';
    cnt.appendChild(h('span', '', 'ক্লিনিকের ডাক্তার'));
    if (items.length) cnt.appendChild(nt(h('span', '', ' (' + num(items.length) + ')')));
    list.textContent = '';
    if (!items.length) {
      const e = h('div', 'kpd-empty');
      e.appendChild(ic('fa-user-doctor'));
      e.appendChild(h('span', '', 'এই ক্লিনিকে এখনো কোনো ডাক্তার যোগ হয়নি। উপরের বাটন চেপে প্রথম ডাক্তার যোগ করুন।'));
      list.appendChild(e);
      return;
    }
    const show = items.filter(TEST[filter]).filter(match);
    if (!show.length) {
      const e = h('div', 'kpd-empty');
      e.appendChild(ic(filter === 'all' ? 'fa-magnifying-glass' : 'fa-circle-check'));
      e.appendChild(h('span', '', q.trim() ? 'এই খোঁজায় কাউকে পাওয়া যায়নি' : 'এই তালিকায় কেউ নেই ✓'));
      list.appendChild(e);
      return;
    }
    const box = h('div', 'kpd-box');
    show.forEach((c) => box.appendChild(row(c)));
    list.appendChild(box);
  }

  async function loadSpecs() {
    if (specs) return;
    const { data } = await supabase.from('specialties').select('slug, name_bn, name_en').eq('is_active', true).order('sort_order');
    specs = data || [];
  }

  async function load() {
    if (stopped) return;
    const my = ++loadSeq;
    if (!items) { list.textContent = ''; if (window.SFLoader) list.insertAdjacentHTML('beforeend', window.SFLoader.block('লোড হচ্ছে…')); }
    await loadSpecs();
    const { data, error } = await supabase.from('doctor_chambers').select(COLS).eq('clinic_id', clinic.id);
    if (my !== loadSeq || stopped) return;
    if (error) {
      if (!items) {
        list.textContent = '';
        const e = h('div', 'kpd-empty');
        e.appendChild(ic('fa-triangle-exclamation'));
        e.appendChild(h('span', '', 'ডাক্তারের তালিকা লোড করা যায়নি। একটু পরে আবার চেষ্টা করুন।'));
        list.appendChild(e);
      }
      return;
    }
    items = (data || []).sort((a, b) => String(a.doctors.name_bn).localeCompare(String(b.doctors.name_bn), 'bn'));
    paintChips();
    paint();
  }

  async function changed(msg) {
    toast(msg);
    await load();
    if (ctx.onChange) ctx.onChange();
  }

  // ---------- ডিটেইল ----------
  function detail(c) {
    const d = c.doctors;
    const box = h('div', 'kpd-det');
    const dh = h('div', 'kpd-dh');
    dh.appendChild(photo(d.photo_url));
    const tx = h('span', 'kpd-tx');
    tx.appendChild(nt(h('b', '', d.name_bn || '')));
    const sub = [specNames(d.specialties), d.degrees].filter(Boolean).join(' · ');
    if (sub) { const s = nt(h('small', '', sub)); s.style.whiteSpace = 'normal'; tx.appendChild(s); }
    tx.appendChild(d.bmdc_no ? nt(h('small', '', 'BMDC: ' + d.bmdc_no)) : h('small', '', 'BMDC নম্বর নেই'));
    if (d.status !== 'published') tx.appendChild(h('span', 'kpd-flag info', 'অ্যাডমিন রিভিউয়ের অপেক্ষায়'));
    dh.appendChild(tx);
    box.appendChild(dh);

    // সময়সূচি
    const sch = h('div', 'kpd-kv');
    const slots = c.chamber_slots || [];
    WD_ORDER.forEach((wd) => {
      const ds = slots.filter((s) => Number(s.weekday) === wd).sort((a, b) => hhmm(a.start_time).localeCompare(hhmm(b.start_time)));
      if (!ds.length) return;
      const r = h('div');
      r.appendChild(nt(h('span', '', wdName(wd))));
      r.appendChild(nt(h('b', '', ds.map((s) => fmtTime(s.start_time) + ' – ' + fmtTime(s.end_time)).join(', '))));
      sch.appendChild(r);
    });
    if (!sch.firstChild) {
      const r = h('div');
      r.appendChild(h('span', '', 'বসার সময়'));
      r.appendChild(h('b', 'miss', 'দেওয়া নেই'));
      sch.appendChild(r);
    }
    box.appendChild(sch);

    const kv = h('div', 'kpd-kv');
    const line = (k, v, miss) => {
      const r = h('div');
      r.appendChild(h('span', '', k));
      r.appendChild(miss ? h('b', 'miss', miss) : nt(h('b', '', v)));
      kv.appendChild(r);
    };
    line('সিরিয়ালের ফোন', c.serial_phone, hasPhone(c) ? null : 'দেওয়া নেই');
    if (c.serial_whatsapp) line('WhatsApp', c.serial_whatsapp);
    line('ভিজিট ফি', hasFee(c) ? '৳' + num(c.fee) : '', hasFee(c) ? null : 'দেওয়া নেই');
    line('ঠিকানা', c.address || clinic.address || '—');
    if (c.upazila) line('উপজেলা', upName(c.upazila));
    if (c.note) line('নোট', c.note);
    box.appendChild(kv);

    const b1 = h('button', 'kpd-btn pri');
    b1.type = 'button';
    b1.appendChild(ic('fa-clock'));
    b1.appendChild(h('span', '', 'সময় ও নম্বর বদলান'));
    box.appendChild(b1);
    let b2 = null;
    if (d.created_by && d.created_by === ctx.userId) {
      b2 = h('button', 'kpd-btn soft');
      b2.type = 'button';
      b2.appendChild(ic('fa-pen'));
      b2.appendChild(h('span', '', 'ডাক্তারের তথ্য বদলান'));
      box.appendChild(b2);
    }
    const b3 = h('button', 'kpd-btn red');
    b3.type = 'button';
    b3.appendChild(ic('fa-trash'));
    b3.appendChild(h('span', '', 'ক্লিনিক থেকে সরান'));
    box.appendChild(b3);

    const sheet = openSheet({ title: 'ডাক্তারের চেম্বার', body: box });
    b1.addEventListener('click', () => { sheet.close(); chamberSheet(d, c); });
    if (b2) b2.addEventListener('click', () => { sheet.close(); doctorSheet(d); });
    b3.addEventListener('click', async () => {
      sheet.close();
      const ok = await proAsk({ title: 'ক্লিনিক থেকে সরাবেন?', msg: 'এই ডাক্তার আপনার ক্লিনিকের তালিকা থেকে সরে যাবেন। ডাক্তারের প্রোফাইল ও অন্য চেম্বার থাকবে।', yes: 'হ্যাঁ, সরান', no: 'থাক', danger: true });
      if (!ok) return;
      const { error } = await supabase.rpc('rep_remove_chamber', { p_clinic: clinic.id, p_doctor: d.id });
      if (error) { toast(errMsg(error), 'error'); return; }
      changed('ক্লিনিকের তালিকা থেকে সরানো হয়েছে');
    });
  }

  // ---------- ফর্মের ছোট হেল্পার ----------
  function field(f, label, input, opts) {
    const o = opts || {};
    const l = h('label', 'lb', label);
    if (input.id) l.htmlFor = input.id;
    if (o.req) l.appendChild(h('i', 'required-mark', '*'));
    if (o.opt) { l.appendChild(document.createTextNode(' ')); l.appendChild(h('span', 'opt', o.opt)); }
    const wrapEl = o.into || f;
    wrapEl.appendChild(l);
    wrapEl.appendChild(input);
    if (o.req) {
      const e = h('div', 'field-error-msg');
      e.dataset.errorFor = input.id;
      e.setAttribute('role', 'alert');
      e.appendChild(ic('fa-circle-exclamation'));
      e.appendChild(h('span', '', o.reqMsg || 'এই ঘরটা পূরণ করুন'));
      wrapEl.appendChild(e);
    }
    if (o.hint) wrapEl.appendChild(h('p', 'kpd-hint', o.hint));
    return input;
  }
  function inp(id, type, max, val, ph) {
    const i = nt(h('input', 'kpd-in'));
    i.id = id;
    i.type = type || 'text';
    if (max) i.maxLength = max;
    if (val !== undefined && val !== null) i.value = String(val);
    if (ph) i.placeholder = ph;
    return i;
  }
  function upSel(id, cur, firstLabel) {
    const s = h('select', 'kpd-in');
    s.id = id;
    const o0 = h('option', '', firstLabel);
    o0.value = '';
    s.appendChild(o0);
    UPAZILAS.forEach(([v]) => {
      const o = nt(h('option', '', upName(v)));
      o.value = v;
      if (cur === v) o.selected = true;
      s.appendChild(o);
    });
    return s;
  }

  // চেম্বার অংশ (চেম্বার শিট ও নতুন ডাক্তার শিট দুটোতেই) → { collect() }
  function chamberFields(f, uid, ch) {
    const sec = h('div', 'kpd-sec');
    sec.appendChild(ic('fa-hospital'));
    sec.appendChild(h('span', '', 'এই ক্লিনিকে বসার তথ্য'));
    f.appendChild(sec);
    const two = h('div', 'kpd-2');
    const c1 = h('div');
    const c2 = h('div');
    two.appendChild(c1);
    two.appendChild(c2);
    f.appendChild(two);
    const ph = inp(uid + 'ph', 'tel', 30, ch ? ch.serial_phone : '', '01XXXXXXXXX');
    ph.inputMode = 'tel';
    ph.required = true;
    field(f, 'সিরিয়ালের ফোন', ph, { req: true, reqMsg: 'সিরিয়ালের ফোন নম্বর লিখুন', into: c1 });
    const wa = inp(uid + 'wa', 'tel', 30, ch ? ch.serial_whatsapp : '', '01XXXXXXXXX');
    wa.inputMode = 'tel';
    field(f, 'WhatsApp', wa, { opt: '(ঐচ্ছিক)', into: c2 });
    const fee = inp(uid + 'fee', 'number', 0, ch && ch.fee != null ? ch.fee : '', 'যেমন: 500');
    fee.min = '0';
    fee.inputMode = 'numeric';
    field(f, 'এই চেম্বারের ভিজিট ফি', fee, { opt: '(টাকা)' });

    const sl = h('span', 'lb', 'বসার দিন ও সময়');
    sl.appendChild(document.createTextNode(' '));
    sl.appendChild(h('span', 'opt', '(একই দিনে একাধিক সময় দেওয়া যায়)'));
    f.appendChild(sl);
    const slotBox = h('div');
    f.appendChild(slotBox);
    const addSlot = (s) => {
      if (slotBox.children.length >= MAX_SLOTS) { toast('সর্বোচ্চ ২৮টা সময় দেওয়া যাবে।', 'error'); return; }
      const r = h('div', 'kpd-slot');
      const day = h('select', 'kpd-in kpd-sl-day');
      day.setAttribute('aria-label', 'বার বাছুন');
      WD_ORDER.forEach((wd) => {
        const o = nt(h('option', '', wdName(wd)));
        o.value = String(wd);
        if (s && Number(s.weekday) === wd) o.selected = true;
        day.appendChild(o);
      });
      r.appendChild(day);
      const del = h('button', 'kpd-sdel');
      del.type = 'button';
      del.setAttribute('aria-label', 'সময় মুছুন');
      del.appendChild(ic('fa-xmark'));
      del.addEventListener('click', () => r.remove());
      r.appendChild(del);
      const times = h('div', 'kpd-times');
      const st = h('input', 'kpd-in kpd-sl-start');
      st.type = 'time';
      st.setAttribute('data-t12-label', 'শুরু');
      st.setAttribute('aria-label', 'শুরু');
      st.value = s ? hhmm(s.start_time || s.start) : '';
      const en = h('input', 'kpd-in kpd-sl-end');
      en.type = 'time';
      en.setAttribute('data-t12-label', 'শেষ');
      en.setAttribute('aria-label', 'শেষ');
      en.value = s ? hhmm(s.end_time || s.end) : '';
      times.appendChild(st);
      times.appendChild(en);
      r.appendChild(times);
      slotBox.appendChild(r);
    };
    (ch && ch.chamber_slots ? ch.chamber_slots.slice() : [])
      .sort((a, b) => (WD_ORDER.indexOf(Number(a.weekday)) - WD_ORDER.indexOf(Number(b.weekday))) || hhmm(a.start_time).localeCompare(hhmm(b.start_time)))
      .forEach(addSlot);
    const ab = h('button', 'kpd-ghost');
    ab.type = 'button';
    ab.appendChild(ic('fa-plus'));
    ab.appendChild(h('span', '', 'সময় যোগ করুন'));
    ab.addEventListener('click', () => addSlot(null));
    f.appendChild(ab);
    f.appendChild(h('p', 'kpd-hint', 'সময় না জানা থাকলে খালি রাখুন, রোগীরা ফোন করে জেনে নেবেন।'));

    const addr = inp(uid + 'ad', 'text', 200, ch && ch.address && ch.address !== clinic.address ? ch.address : '', clinic.address || '');
    field(f, 'ঠিকানা', addr, { opt: '(ঐচ্ছিক)', hint: 'খালি রাখলে ক্লিনিকের ঠিকানা দেখাবে।' });
    const up = upSel(uid + 'up', ch ? ch.upazila : '', 'ক্লিনিকের উপজেলাই থাকুক');
    field(f, 'উপজেলা', up);
    const nn = inp(uid + 'nt', 'text', 300, ch ? ch.note : '', 'যেমন: আগে ফোনে সিরিয়াল নিয়ে আসবেন');
    field(f, 'নোট', nn, { opt: '(ঐচ্ছিক)' });

    return {
      collect() {
        if (!ph.value.trim()) return { error: 'সিরিয়ালের ফোন নম্বর দিন।', el: ph };
        const slots = [];
        for (const r of slotBox.querySelectorAll('.kpd-slot')) {
          const weekday = Number(r.querySelector('.kpd-sl-day').value);
          const start = r.querySelector('.kpd-sl-start').value;
          const end = r.querySelector('.kpd-sl-end').value;
          if (!start || !end) return { error: 'প্রতিটা সময়ের শুরু ও শেষ দিন, নয়তো সেই লাইন মুছে দিন।' };
          if (end <= start) return { error: isEn() ? 'End time must be after the start (' + wdName(weekday) + ').' : wdName(weekday) + '-এর শেষ সময় শুরুর পরে হতে হবে।' };
          slots.push({ weekday, start, end });
        }
        if (slots.length > MAX_SLOTS) return { error: 'সর্বোচ্চ ২৮টা সময় দেওয়া যাবে।' };
        const fr = enDigits(fee.value).trim();
        const feeN = fr === '' ? null : Number(fr);
        if (feeN !== null && (!Number.isFinite(feeN) || feeN < 0)) return { error: 'ফি ঠিকমতো লিখুন।', el: fee };
        return {
          chamber: {
            serial_phone: ph.value.trim(),
            serial_whatsapp: wa.value.trim() || null,
            fee: feeN,
            address: addr.value.trim() || null,
            upazila: up.value || null,
            note: nn.value.trim() || null,
            slots,
          },
        };
      },
    };
  }

  function pickedCard(d) {
    const p = h('div', 'kpd-dh');
    p.style.cssText = 'background:#F8FAFC;border-radius:16px;padding:10px;';
    p.appendChild(photo(d.photo_url));
    const tx = h('span', 'kpd-tx');
    tx.appendChild(nt(h('b', '', d.name_bn || '')));
    const s = specNames(d.specialties);
    if (s) tx.appendChild(nt(h('small', '', s)));
    tx.appendChild(d.bmdc_no ? nt(h('small', '', 'BMDC: ' + d.bmdc_no)) : h('small', '', 'BMDC নম্বর নেই'));
    p.appendChild(tx);
    return p;
  }

  async function submitWith(f, save, run) {
    const go = async () => { await run(); };
    if (window.SFLoading) await window.SFLoading.wrap(save, go, { label: 'সেভ হচ্ছে…' });
    else await go();
  }

  // ---------- চেম্বার শিট ----------
  function chamberSheet(d, ch) {
    const uid = 'kpc' + Date.now();
    const f = h('form', 'kpd-f');
    f.noValidate = true;
    f.appendChild(pickedCard(d));
    const cf = chamberFields(f, uid, ch);
    const save = h('button', 'kpd-save', 'সেভ করুন');
    save.type = 'submit';
    f.appendChild(save);
    const sheet = openSheet({ title: ch ? 'সময় ও নম্বর বদলান' : 'এই ক্লিনিকে চেম্বার যোগ করুন', body: f });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (window.SFValidateForm && !window.SFValidateForm(f)) { toast('লাল চিহ্নিত ঘরগুলো পূরণ করুন।', 'error'); return; }
      const c = cf.collect();
      if (c.error) { toast(c.error, 'error'); if (c.el) c.el.focus(); return; }
      await submitWith(f, save, async () => {
        const { error } = await supabase.rpc('rep_save_chamber', { p_clinic: clinic.id, p_doctor: d.id, p_chamber: c.chamber });
        if (error) { toast(errMsg(error), 'error'); return; }
        sheet.close();
        await changed('চেম্বারের তথ্য সেভ হয়েছে ✓');
      });
    });
  }

  // ---------- ডাক্তার শিট (নতুন / এডিট) ----------
  async function doctorSheet(d, prefill) {
    await loadSpecs();
    const editing = !!d;
    const uid = 'kpn' + Date.now();
    let photoUrl = d ? d.photo_url || null : null;
    const f = h('form', 'kpd-f');
    f.noValidate = true;

    // ছবি
    const pw = h('div', 'kpd-photo');
    let pv = photo(photoUrl);
    pw.appendChild(pv);
    const pr = h('div');
    pr.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
    const pl = h('label', 'kpd-ghost');
    const pf = h('input');
    pf.type = 'file';
    pf.accept = 'image/jpeg,image/png,image/webp';
    pf.id = uid + 'pf';
    pl.htmlFor = pf.id;
    pl.appendChild(ic('fa-camera'));
    pl.appendChild(h('span', '', 'ছবি বাছুন'));
    pr.appendChild(pl);
    pr.appendChild(pf);
    const phelp = h('p', 'kpd-hint', 'পরিষ্কার মুখের ছবি দিন (ঐচ্ছিক)।');
    pr.appendChild(phelp);
    pw.appendChild(pr);
    f.appendChild(pw);
    let uploading = false;
    pf.addEventListener('change', async () => {
      const file = pf.files && pf.files[0];
      if (!file) return;
      uploading = true;
      phelp.textContent = 'ছবি আপলোড হচ্ছে…';
      try {
        const out = await compressImage(file, { maxDimension: 900, quality: 0.82, skipIfSmallerThan: 250 * 1024 });
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[out.type];
        if (!ext) throw new Error('শুধু JPG, PNG বা WebP ছবি দিন।');
        if (out.size > 3 * 1024 * 1024) throw new Error('ছবি অনেক বড়। ছোট ছবি দিন।');
        const path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
        const { error } = await supabase.storage.from('doctor-photos').upload(path, out, { contentType: out.type, upsert: false });
        if (error) throw new Error('ছবি আপলোড হয়নি, আবার চেষ্টা করুন।');
        photoUrl = supabase.storage.from('doctor-photos').getPublicUrl(path).data.publicUrl;
        const np = photo(photoUrl);
        pv.replaceWith(np);
        pv = np;
        phelp.textContent = 'ছবি যোগ হয়েছে ✓';
      } catch (e) {
        phelp.textContent = (e && e.message) || 'ছবি আপলোড হয়নি।';
      } finally {
        uploading = false;
        pf.value = '';
      }
    });

    const nb = inp(uid + 'nb', 'text', 120, d ? d.name_bn : (prefill || ''), 'যেমন: ডা. মোহাম্মদ আলী');
    nb.required = true;
    field(f, 'ডাক্তারের নাম (বাংলা)', nb, { req: true, reqMsg: 'ডাক্তারের নাম লিখুন' });
    const ne = inp(uid + 'ne', 'text', 120, d ? d.name_en : '', 'Dr. Mohammad Ali');
    field(f, 'নাম (ইংরেজি)', ne, { opt: '(ঐচ্ছিক)' });

    // স্পেশালিটি
    const sl = h('span', 'lb', 'স্পেশালিটি');
    sl.appendChild(h('i', 'required-mark', '*'));
    sl.appendChild(document.createTextNode(' '));
    sl.appendChild(h('span', 'opt', '(একাধিক বাছা যায়)'));
    f.appendChild(sl);
    const sbox = h('div', 'kpd-specs');
    sbox.setAttribute('role', 'group');
    sbox.setAttribute('aria-label', 'স্পেশালিটি');
    const chosen = new Set(d ? d.specialties || [] : []);
    const addSpecChip = (s, on) => {
      const l = h('label', 'kpd-spec');
      const c = h('input');
      c.type = 'checkbox';
      c.value = s.slug;
      c.checked = !!on;
      c.addEventListener('change', () => sbox.classList.remove('field-invalid'));
      l.appendChild(c);
      l.appendChild(nt(h('span', '', isEn() && s.name_en ? s.name_en : s.name_bn)));
      sbox.appendChild(l);
      return c;
    };
    (specs || []).forEach((s) => addSpecChip(s, chosen.has(s.slug)));
    f.appendChild(sbox);
    const nsb = h('button', 'kpd-ghost');
    nsb.type = 'button';
    nsb.appendChild(ic('fa-plus'));
    nsb.appendChild(h('span', '', 'নতুন স্পেশালিটি'));
    f.appendChild(nsb);
    const nsBox = h('div', 'kpd-newspec');
    nsBox.hidden = true;
    const nsBn = inp(uid + 'sb', 'text', 40, '', 'স্পেশালিটির নাম (বাংলা)');
    const nsEn = inp(uid + 'se', 'text', 60, '', 'ইংরেজি নাম (ঐচ্ছিক)');
    nsBox.appendChild(nsBn);
    nsBox.appendChild(nsEn);
    nsBox.appendChild(h('p', 'kpd-hint', 'আগে থেকে একই নাম থাকলে সেটাই টিক হবে।'));
    const nsSave = h('button', 'kpd-btn soft', 'স্পেশালিটি যোগ করুন');
    nsSave.type = 'button';
    nsBox.appendChild(nsSave);
    f.appendChild(nsBox);
    nsb.addEventListener('click', () => { nsBox.hidden = !nsBox.hidden; if (!nsBox.hidden) nsBn.focus(); });
    nsSave.addEventListener('click', async () => {
      const nameBn = nsBn.value.trim();
      if (nameBn.length < 2) { toast('স্পেশালিটির নাম দিন।', 'error'); nsBn.focus(); return; }
      const run = async () => {
        const { data, error } = await supabase.rpc('add_specialty', { p_name_bn: nameBn, p_name_en: nsEn.value.trim() || null });
        if (error) {
          const m = String(error.message || '');
          if (m.includes('daily_limit')) toast('আজকের জন্য নতুন স্পেশালিটি যোগের সীমা (১০টা) শেষ।', 'error');
          else if (m.includes('invalid_name')) toast('নাম ২ থেকে ৪০ অক্ষরের মধ্যে হতে হবে।', 'error');
          else toast(errMsg(error), 'error');
          return;
        }
        if (!specs.find((x) => x.slug === data.slug)) specs.push({ slug: data.slug, name_bn: data.name_bn, name_en: data.name_en || null });
        let c = [...sbox.querySelectorAll('input')].find((x) => x.value === data.slug);
        if (!c) c = addSpecChip({ slug: data.slug, name_bn: data.name_bn, name_en: data.name_en }, true);
        c.checked = true;
        sbox.classList.remove('field-invalid');
        nsBn.value = '';
        nsEn.value = '';
        nsBox.hidden = true;
        toast(data.existing ? 'এই স্পেশালিটি আগে থেকেই আছে, টিক দেওয়া হয়েছে' : 'নতুন স্পেশালিটি যোগ হয়েছে');
      };
      if (window.SFLoading) await window.SFLoading.wrap(nsSave, run, { label: 'যোগ হচ্ছে…' });
      else await run();
    });

    const dg = inp(uid + 'dg', 'text', 200, d ? d.degrees : '', 'যেমন: MBBS, FCPS (Medicine)');
    field(f, 'ডিগ্রি', dg, { opt: '(ঐচ্ছিক)' });
    const noB = !!(d && d.no_bmdc && !d.bmdc_no);
    const bm = inp(uid + 'bm', 'text', 40, d ? d.bmdc_no : '', 'যেমন: A-12345');
    bm.disabled = noB;
    field(f, 'BMDC রেজিস্ট্রেশন নম্বর', bm);
    const nbl = h('label', 'kpd-check');
    const nbc = h('input');
    nbc.type = 'checkbox';
    nbc.checked = noB;
    nbc.addEventListener('change', () => { bm.disabled = nbc.checked; if (nbc.checked) bm.value = ''; });
    nbl.appendChild(nbc);
    nbl.appendChild(h('span', '', 'BMDC নম্বর নেই বা জানা নেই'));
    f.appendChild(nbl);
    const two = h('div', 'kpd-2');
    const c1 = h('div');
    const c2 = h('div');
    two.appendChild(c1);
    two.appendChild(c2);
    f.appendChild(two);
    const ex = inp(uid + 'ex', 'number', 0, d && d.experience_years != null ? d.experience_years : '');
    ex.min = '0';
    ex.inputMode = 'numeric';
    field(f, 'অভিজ্ঞতা (বছর)', ex, { into: c1 });
    const df = inp(uid + 'df', 'number', 0, d && d.default_fee != null ? d.default_fee : '');
    df.min = '0';
    df.inputMode = 'numeric';
    field(f, 'সাধারণ ফি (টাকা)', df, { into: c2 });
    const du = upSel(uid + 'du', d ? d.upazila : '', 'বাছুন (ঐচ্ছিক)');
    field(f, 'ডাক্তারের উপজেলা', du);
    const bio = nt(h('textarea', 'kpd-in'));
    bio.id = uid + 'bi';
    bio.maxLength = 1500;
    bio.placeholder = 'ডাক্তার সম্পর্কে ২-৩ লাইন';
    bio.value = d ? d.bio || '' : '';
    field(f, 'পরিচিতি', bio, { opt: '(ঐচ্ছিক)' });

    const cf = editing ? null : chamberFields(f, uid, null);
    if (!editing) f.appendChild(h('p', 'kpd-hint', 'দিনে সর্বোচ্চ ১৫ জন নতুন ডাক্তার যোগ করা যায়।'));
    const save = h('button', 'kpd-save', editing ? 'সেভ করুন' : 'ডাক্তার যোগ করুন');
    save.type = 'submit';
    f.appendChild(save);
    const sheet = openSheet({ title: editing ? 'ডাক্তারের তথ্য বদলান' : 'নতুন ডাক্তার যোগ করুন', body: f });

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (uploading) { toast('ছবি আপলোড শেষ হওয়া পর্যন্ত অপেক্ষা করুন', 'error'); return; }
      let ok = window.SFValidateForm ? window.SFValidateForm(f) : !!nb.value.trim();
      const sp = [...sbox.querySelectorAll('input:checked')].map((x) => x.value);
      if (!sp.length) { sbox.classList.add('field-invalid'); if (ok) toast('অন্তত একটা স্পেশালিটি বাছুন।', 'error'); ok = false; }
      if (!ok) { toast('লাল চিহ্নিত ঘরগুলো পূরণ করুন।', 'error'); return; }
      const bmdc = bm.value.trim();
      if (!bmdc && !nbc.checked) { toast('BMDC নম্বর দিন, অথবা "BMDC নম্বর নেই" টিক দিন।', 'error'); bm.focus(); return; }
      const nOf = (el) => { const v = enDigits(el.value).trim(); return v === '' ? null : Number(v); };
      const exp = nOf(ex);
      const dfee = nOf(df);
      if ((exp !== null && (!Number.isFinite(exp) || exp < 0)) || (dfee !== null && (!Number.isFinite(dfee) || dfee < 0))) { toast('অভিজ্ঞতা বা ফি ঠিকমতো লিখুন।', 'error'); return; }
      const doc = {
        name_bn: nb.value.trim(),
        name_en: ne.value.trim() || null,
        photo_url: photoUrl || null,
        specialties: sp,
        degrees: dg.value.trim() || null,
        bmdc_no: bmdc || null,
        no_bmdc: nbc.checked && !bmdc,
        bio: bio.value.trim() || null,
        experience_years: exp,
        default_fee: dfee,
        upazila: du.value || null,
      };
      let chamber = null;
      if (cf) {
        const c = cf.collect();
        if (c.error) { toast(c.error, 'error'); if (c.el) c.el.focus(); return; }
        chamber = c.chamber;
      }
      await submitWith(f, save, async () => {
        const { error } = editing
          ? await supabase.rpc('rep_update_doctor', { p_clinic: clinic.id, p_doctor: d.id, p_doc: doc })
          : await supabase.rpc('rep_add_doctor', { p_clinic: clinic.id, p_doc: doc, p_chamber: chamber });
        if (error) { toast(errMsg(error), 'error'); return; }
        sheet.close();
        await changed(editing ? 'ডাক্তারের তথ্য সেভ হয়েছে ✓' : 'ডাক্তার যোগ হয়েছে ✓');
      });
    });
  }

  // ---------- যোগ: আগে খোঁজা ----------
  async function searchSheet() {
    await loadSpecs();
    const box = h('div', 'kpd-f');
    const uid = 'kps' + Date.now();
    const si = inp(uid + 'q', 'search', 80, '', 'ডাক্তারের নাম বা BMDC নম্বর');
    si.autocomplete = 'off';
    field(box, 'আগে খুঁজে দেখুন ডাক্তার সাইটে আছেন কিনা', si, { hint: 'কমপক্ষে ২ অক্ষর লিখুন। বাংলা বা ইংরেজি, দুইভাবেই খোঁজা যায়।' });
    const res = h('div');
    res.setAttribute('aria-live', 'polite');
    res.style.marginTop = '8px';
    box.appendChild(res);
    const nb = h('button', 'kpd-btn soft');
    nb.type = 'button';
    nb.appendChild(ic('fa-user-plus'));
    nb.appendChild(h('span', '', 'তালিকায় নেই? নতুন ডাক্তার যোগ করুন'));
    box.appendChild(nb);
    box.appendChild(h('p', 'kpd-hint', 'দিনে সর্বোচ্চ ১৫ জন নতুন ডাক্তার যোগ করা যায়।'));
    const sheet = openSheet({ title: 'ডাক্তার যোগ করুন', body: box });

    let timer = null;
    let seq = 0;
    si.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const text = si.value.trim();
        const my = ++seq;
        res.textContent = '';
        if (text.length < 2) return;
        if (window.SFLoader) res.insertAdjacentHTML('beforeend', window.SFLoader.block('খোঁজা হচ্ছে…'));
        const { data, error } = await supabase.rpc('rep_search_doctors', { p_clinic: clinic.id, p_query: text, p_limit: 8 });
        if (my !== seq) return;
        res.textContent = '';
        if (error) { res.appendChild(h('p', 'kpd-hint', errMsg(error))); return; }
        const rows = data || [];
        if (!rows.length) { res.appendChild(h('p', 'kpd-hint', 'এই নামে কেউ পাওয়া যায়নি। নিচের বাটন চেপে নতুন ডাক্তার যোগ করুন।')); return; }
        rows.forEach((r) => {
          const pending = r.status !== 'published';
          const b = h('button', 'kpd-res');
          b.type = 'button';
          b.disabled = pending;
          b.appendChild(photo(r.photo_url));
          const tx = h('span', 'kpd-tx');
          tx.appendChild(nt(h('b', '', r.name_bn || '')));
          const s = specNames(r.specialties);
          if (s) tx.appendChild(nt(h('small', '', s)));
          tx.appendChild(r.bmdc_no ? nt(h('small', '', 'BMDC: ' + r.bmdc_no + (r.upazila ? ' · ' + upName(r.upazila) : ''))) : h('small', '', 'BMDC নম্বর নেই'));
          if (r.has_chamber_here) tx.appendChild(h('span', 'kpd-here', 'এই ক্লিনিকে আছেন'));
          if (pending) tx.appendChild(h('span', 'kpd-flag info', 'অ্যাডমিন রিভিউয়ের অপেক্ষায়'));
          b.appendChild(tx);
          b.addEventListener('click', () => {
            sheet.close();
            const existing = (items || []).find((c) => c.doctor_id === r.id);
            chamberSheet(r, existing || null);
          });
          res.appendChild(b);
        });
      }, 320);
    });
    nb.addEventListener('click', () => {
      const t = si.value.trim();
      sheet.close();
      // BMDC-র মতো (ইংরেজি/সংখ্যা) হলে নাম হিসেবে প্রিফিল নয়
      doctorSheet(null, /^[A-Za-z0-9\-\s]+$/.test(t) ? '' : t);
    });
  }

  paintChips();
  load();
  return {
    reload: load,
    setFilter: (f) => { if (TEST[f]) { filter = f; paintChips(); paint(); } },
    stop: () => { stopped = true; },
  };
}
