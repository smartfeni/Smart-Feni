// path: src/lib/proClinicSerials.js
// ============================================================
// Pro ক্লিনিক ধাপ B: সিরিয়াল রিকোয়েস্ট (/pro/clinic/serials)। প্রতিনিধির নিজের ক্লিনিকের ভিউ
// (কনসোলের সব-ক্লিনিক ভিউ: consoleSerials.js; জরুরি লক্ষণের তালিকা দুটোতে শেয়ার্ড: serialUrgent.js)।
// - চিপ: অপেক্ষায় / প্রসেসিং / সম্পন্ন (সংখ্যাসহ)
// - কার্ড: ডাক্তার, তারিখ, কতক্ষণ অপেক্ষা, ১২ ঘণ্টা পার হলে লাল, জরুরি লক্ষণে সতর্কতা, রোগীকে কল
// - অ্যাকশন একই RPC: serial_start_processing / serial_confirm / serial_close
//   "ডাক্তার সাজেশন প্রতিনিধি" (ctx.clinic.handlesGeneral) সাধারণ অনুরোধও দেখেন; কনফার্ম হাতে-লেখা: serial_confirm_general
//   কনফার্ম ও বাতিল বটম-শিটে; "ফোন ধরেনি" proAsk দিয়ে (নেটিভ confirm/prompt নেই)
// - পেজ দেখা গেলে প্রতি ৩০ সেকেন্ডে নীরবে রিফ্রেশ (ডেটা না বদলালে আবার আঁকে না)
// গোপনীয়তা: কল বাটন <a href="tel:"> নয়, JS দিয়ে ডায়াল — যাতে গ্লোবাল কল-ক্লিক অ্যানালিটিক্সে
// রোগীর কল গোনা না হয় (কনসোলেও একই নিয়ম)।
// ============================================================

import { isUrgentText } from './serialUrgent.js';
import { attachNameSuggest } from './serialNameSuggest.js';
import { supabase } from './supabase.js';
import { openSheet, proAsk } from './proSheet.js';
import { moreMenuButton } from './moreMenu.js';

const COLS = 'id, request_kind, clinic_name, doctor_name, requested_date, status, patient_name, patient_phone, problem, serial_no, serial_time, rep_note, created_at, processing_at, closed_at, handled_by';
const LATE_HRS = 12;
const POLL_MS = 30000;
const isEn = () => !!(window.SFLang && window.SFLang.get() === 'en');

// রোগী জরুরি লক্ষণ লিখে থাকলে সতর্ক করা: isUrgentText (serialUrgent.js, কনসোলের সাথে শেয়ার্ড)

const ERRORS = {
  not_allowed: 'আপনার এই অনুরোধ বদলানোর অনুমতি নেই',
  invalid_status: 'অনুরোধের অবস্থা এর মধ্যে বদলে গেছে, তালিকা নতুন করে আনা হলো',
  not_handler: 'এই অনুরোধ অন্য কেউ প্রসেস করছেন',
  serial_no_required: 'সিরিয়াল নম্বর লিখুন',
  not_found: 'অনুরোধটি পাওয়া যায়নি',
  doctor_required: 'ডাক্তারের নাম লিখুন',
  clinic_required: 'ক্লিনিকের নাম লিখুন',
  time_required: 'তারিখ ও সময় লিখুন',
  not_general: 'এটা ডাক্তার সাজেশনের অনুরোধ নয়',
};

const CSS = `
.kps { display:flex; flex-direction:column; gap:12px; }
.kps-note { display:flex; gap:10px; align-items:flex-start; padding:10px 14px; border-radius:16px; background:#EEF4FF; color:#1D4FA8; font-size:13px; line-height:1.55; font-weight:600; }
.kps-note i { margin-top:3px; }
.kps-chips { display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:2px 0; }
.kps-chips::-webkit-scrollbar { display:none; }
.kps-chip { flex:none; min-height:44px; padding:0 14px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:14px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.kps-chip .n { min-width:22px; height:22px; padding:0 6px; border-radius:999px; background:#F1F4F8; font-size:12px; display:inline-flex; align-items:center; justify-content:center; }
.kps-chip[aria-pressed="true"] { background:#1B2A4A; border-color:#1B2A4A; color:#fff; }
.kps-chip[aria-pressed="true"] .n { background:rgba(255,255,255,.18); }
.kps-chip.hot .n { background:#E5484D; color:#fff; }
.kps-list { display:flex; flex-direction:column; gap:12px; }
.kps-card { background:#fff; border-radius:20px; padding:14px; box-shadow:0 2px 12px rgba(27,42,74,.07); border:1.5px solid transparent; display:flex; flex-direction:column; gap:10px; }
.kps-card.late { border-color:#F4A39B; }
.kps-top { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; }
.kps-doc { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.kps-doc b { font-size:15.5px; color:#1B2A4A; line-height:1.35; }
.kps-day { font-size:13.5px; font-weight:700; color:#C2410C; display:flex; gap:6px; align-items:center; }
.kps-ago { font-size:12.5px; color:#6B7891; display:flex; gap:5px; align-items:center; flex-wrap:wrap; }
.kps-st { flex:none; font-size:12px; font-weight:700; padding:3px 10px; border-radius:999px; white-space:nowrap; }
.kps-st.pending { background:#FFF4D6; color:#8A5A0B; }
.kps-st.processing { background:#EEF4FF; color:#1D4FA8; }
.kps-st.confirmed { background:#E7F6EC; color:#17703A; }
.kps-st.off { background:#F1F4F8; color:#4A5A75; }
.kps-late { background:#FEF1F0; color:#B42318; border-radius:12px; padding:8px 12px; font-size:13px; font-weight:700; display:flex; gap:8px; align-items:flex-start; }
.kps-late i { margin-top:3px; }
.kps-pat { background:#F8FAFC; border-radius:16px; padding:12px; display:flex; flex-direction:column; gap:8px; }
.kps-pn { font-size:14.5px; font-weight:700; color:#1B2A4A; display:flex; gap:8px; align-items:center; }
.kps-pn i { color:#FF6B35; }
.kps-prob { font-size:14px; color:#3A4A66; line-height:1.6; white-space:pre-line; overflow-wrap:anywhere; }
.kps-urg { background:#FEF1F0; border:1.5px solid #F4A39B; color:#7A1F17; border-radius:12px; padding:9px 12px; font-size:13px; font-weight:700; line-height:1.55; }
.kps-call { align-self:flex-start; min-height:44px; padding:0 16px; border-radius:14px; border:0; background:#E7F6EC; color:#17703A; font:inherit; font-weight:700; font-size:14.5px; cursor:pointer; display:inline-flex; align-items:center; gap:8px; }
.kps-ph { font-size:13px; color:#6B7891; }
.kps-meta { font-size:13px; color:#4A5A75; display:flex; gap:6px; flex-wrap:wrap; align-items:baseline; }
.kps-meta b { color:#1B2A4A; overflow-wrap:anywhere; }
.kps-act { display:flex; gap:8px; flex-wrap:wrap; }
.kps-btn { min-height:46px; padding:0 16px; border-radius:14px; border:0; font:inherit; font-weight:700; font-size:14.5px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:8px; }
.kps-btn.pri { background:#FF6B35; color:#fff; flex:1 1 180px; }
.kps-btn.ok { background:#17803D; color:#fff; flex:1 1 180px; }
.kps-btn.soft { background:#F1F4F8; color:#1B2A4A; flex:1 1 120px; }
.kps-btn.red { background:#FFF0EA; color:#B42318; flex:1 1 100px; }
.kps-btn:disabled { opacity:.6; cursor:not-allowed; }
.kps-empty { background:#fff; border-radius:18px; padding:28px 16px; text-align:center; color:#6B7891; display:flex; flex-direction:column; align-items:center; gap:10px; font-size:14px; }
.kps-empty i { font-size:28px; color:#B0BCCB; }
.kps-f { display:flex; flex-direction:column; gap:6px; }
.kps-f .lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; }
.kps-f .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.kps-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; }
textarea.kps-in { min-height:84px; resize:vertical; }
.kps-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
.kps-sum { background:#F8FAFC; border-radius:14px; padding:10px 12px; font-size:13.5px; color:#3A4A66; line-height:1.5; }
.kps-sum b { color:#1B2A4A; }
.kps-hint { font-size:12.5px; color:#6B7891; line-height:1.5; margin:2px 0 0; }
.kps-save { width:100%; min-height:50px; margin-top:12px; border-radius:16px; border:0; background:#17803D; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
.kps-save.dan { background:#B42318; }
`;

function injectStyle() {
  if (document.getElementById('kpsStyle')) return;
  const s = document.createElement('style');
  s.id = 'kpsStyle';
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
const toast = (m, t) => window.showToast && window.showToast(m, t || 'success');
const hoursSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : 0);

function dayLabel(d) {
  const [y, m, dd] = String(d || '').split('-').map(Number);
  if (!y) return String(d || '');
  try {
    return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString(isEn() ? 'en-GB' : 'bn-BD', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  } catch (e) { return String(d); }
}
function ago(iso) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'এইমাত্র';
  if (mins < 60) return bn(mins) + ' মিনিট আগে';
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return bn(hrs) + ' ঘণ্টা আগে';
  return bn(Math.floor(hrs / 24)) + ' দিন আগে';
}

const STATUS = {
  pending: ['pending', 'অপেক্ষায়'],
  processing: ['processing', 'প্রসেসিং চলছে'],
  confirmed: ['confirmed', 'কনফার্মড'],
  unreachable: ['off', 'ফোন ধরেনি'],
  cancelled: ['off', 'বাতিল হয়েছে'],
  expired: ['off', 'মেয়াদ শেষ'],
};

// ctx: { clinic }
export function mountClinicSerials(root, ctx) {
  injectStyle();
  const clinic = ctx.clinic;
  let rows = null;
  let sig = '';
  let tab = null; // 'pending' | 'processing' | 'done'
  let loadSeq = 0;
  let stopped = false;
  const busy = new Set();

  root.textContent = '';
  const wrap = h('div', 'kps');
  const note = h('div', 'kps-note');
  note.appendChild(ic('fa-clock'));
  note.appendChild(h('span', '', 'প্রসেসিং শুরু করলে রোগী নোটিফিকেশন পান, তাই কল করার আগেই চাপুন। রিমাইন্ডার ও অ্যাডমিন সতর্কতা সকাল ৯টা থেকে রাত ৯টা পর্যন্ত।'));
  wrap.appendChild(note);
  const chips = h('div', 'kps-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'অবস্থা অনুযায়ী দেখুন');
  wrap.appendChild(chips);
  const list = h('div', 'kps-list');
  list.setAttribute('aria-live', 'polite');
  wrap.appendChild(list);
  root.appendChild(wrap);

  function skeleton() {
    list.textContent = '';
    if (window.SFLoader) list.insertAdjacentHTML('beforeend', window.SFLoader.block('লোড হচ্ছে…'));
  }

  const groups = () => {
    const r = rows || [];
    const pending = r.filter((x) => x.status === 'pending').sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const processing = r.filter((x) => x.status === 'processing').sort((a, b) => new Date(a.processing_at || a.created_at) - new Date(b.processing_at || b.created_at));
    const done = r.filter((x) => x.status !== 'pending' && x.status !== 'processing').sort((a, b) => new Date(b.closed_at || b.created_at) - new Date(a.closed_at || a.created_at));
    return { pending, processing, done };
  };
  const isLate = (r) => (r.status === 'pending' && hoursSince(r.created_at) >= LATE_HRS)
    || (r.status === 'processing' && hoursSince(r.processing_at || r.created_at) >= LATE_HRS);

  function paintChips() {
    const g = groups();
    if (!tab) tab = g.pending.length ? 'pending' : (g.processing.length ? 'processing' : 'pending');
    chips.textContent = '';
    [['pending', 'অপেক্ষায়', g.pending], ['processing', 'প্রসেসিং', g.processing], ['done', 'সম্পন্ন', g.done]].forEach(([k, label, arr]) => {
      const b = h('button', 'kps-chip' + (k !== 'done' && arr.some(isLate) ? ' hot' : ''));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(tab === k));
      b.appendChild(h('span', '', label));
      if (rows) b.appendChild(nt(h('span', 'n', num(arr.length))));
      b.addEventListener('click', () => { tab = k; paintChips(); paint(); });
      chips.appendChild(b);
    });
  }

  function card(r) {
    const late = isLate(r);
    const c = h('div', 'kps-card' + (late ? ' late' : ''));
    const top = h('div', 'kps-top');
    const doc = h('div', 'kps-doc');
    const helpOpen = r.request_kind === 'general' && r.status !== 'confirmed';
    doc.appendChild(nt(h('b', '', helpOpen ? 'ডাক্তার ঠিক করে দিন (সাজেশন)' : (r.doctor_name || ''))));
    if (r.request_kind === 'general' && r.status === 'confirmed' && r.clinic_name) doc.appendChild(nt(h('span', 'kps-ph', r.clinic_name)));
    const day = h('span', 'kps-day');
    day.appendChild(ic('fa-calendar-day'));
    day.appendChild(nt(h('span', '', (r.request_kind === 'general' && r.status === 'confirmed' && r.serial_time) ? r.serial_time : dayLabel(r.requested_date))));
    doc.appendChild(day);
    const ag = h('span', 'kps-ago');
    ag.appendChild(ic('fa-clock'));
    ag.appendChild(h('span', '', r.status === 'processing' ? 'প্রসেসিং শুরু' : 'অনুরোধ এসেছে'));
    ag.appendChild(h('span', '', ago(r.status === 'processing' ? (r.processing_at || r.created_at) : r.created_at)));
    doc.appendChild(ag);
    top.appendChild(doc);
    const st = STATUS[r.status] || ['off', r.status];
    top.appendChild(h('span', 'kps-st ' + st[0], st[1]));
    c.appendChild(top);

    if (late) {
      const l = h('div', 'kps-late');
      l.appendChild(ic('fa-triangle-exclamation'));
      l.appendChild(h('span', '', r.status === 'pending' ? '১২ ঘণ্টার বেশি হয়ে গেছে, এখনো প্রসেসিং শুরু হয়নি' : '১২ ঘণ্টার বেশি প্রসেসিং চলছে, কনফার্ম হয়নি'));
      c.appendChild(l);
    }

    const open = r.status === 'pending' || r.status === 'processing';
    if (r.patient_name || r.patient_phone) {
      const p = h('div', 'kps-pat');
      const pn = h('div', 'kps-pn');
      pn.appendChild(ic('fa-user'));
      pn.appendChild(nt(h('span', '', r.patient_name || '')));
      p.appendChild(pn);
      if (r.problem) p.appendChild(nt(h('div', 'kps-prob', r.problem)));
      if (isUrgentText(r.problem)) p.appendChild(h('div', 'kps-urg', '⚠️ রোগী জরুরি লক্ষণের কথা লিখেছেন। আগে কল করে অবস্থা জানুন; জরুরি মনে হলে ৯৯৯-এ কল করতে বা এখনই হাসপাতালে যেতে বলুন।'));
      if (r.patient_phone && r.status === 'pending') {
        // প্রসেসিং শুরু না করা পর্যন্ত রোগীর নম্বর দেখানো হয় না
        p.appendChild(h('div', 'kps-hint', 'রোগীর নম্বর দেখতে আগে "প্রসেসিং শুরু করুন" চাপুন'));
      } else if (r.patient_phone) {
        if (open) {
          const cb = h('button', 'kps-call');
          cb.type = 'button';
          cb.setAttribute('aria-label', 'রোগীকে কল করুন');
          cb.appendChild(ic('fa-phone'));
          cb.appendChild(nt(h('span', '', r.patient_phone)));
          cb.addEventListener('click', () => { window.location.href = 'tel:' + String(r.patient_phone).replace(/[^\d+]/g, ''); });
          p.appendChild(cb);
        } else p.appendChild(nt(h('span', 'kps-ph', r.patient_phone)));
      }
      c.appendChild(p);
    } else c.appendChild(h('p', 'kps-hint', '৩০ দিন পার হওয়ায় রোগীর তথ্য মুছে গেছে'));

    if (r.status === 'confirmed' && r.serial_no) {
      const m = h('div', 'kps-meta');
      m.appendChild(h('span', '', 'সিরিয়াল নম্বর'));
      m.appendChild(nt(h('b', '', r.serial_no)));
      c.appendChild(m);
    }
    if (r.rep_note) {
      const m = h('div', 'kps-meta');
      m.appendChild(h('span', '', 'নোট'));
      m.appendChild(nt(h('b', '', r.rep_note)));
      c.appendChild(m);
    }

    if (open) {
      const act = h('div', 'kps-act');
      const btn = (cls, icon, text, fn) => {
        const b = h('button', 'kps-btn ' + cls);
        b.type = 'button';
        if (icon) b.appendChild(ic(icon));
        b.appendChild(h('span', '', text));
        b.addEventListener('click', () => fn(b));
        act.appendChild(b);
        return b;
      };
      if (r.status === 'pending') {
        btn('pri', 'fa-play', 'প্রসেসিং শুরু করুন', (b) => run(r, b, supabase.rpc.bind(supabase, 'serial_start_processing', { p_id: r.id }), 'প্রসেসিং শুরু হয়েছে, রোগী জানতে পেরেছেন ✓'));
        act.appendChild(moreMenuButton([{ label: 'বাতিল', sub: 'অনুরোধ বন্ধ হবে, রোগী নোটিফিকেশন পাবেন', danger: true, onClick: () => cancelSheet(r) }], 'আরও অপশন'));
      } else {
        btn('ok', 'fa-check', 'কনফার্ম করুন', () => (r.request_kind === 'general' ? confirmGeneralSheet(r) : confirmSheet(r)));
        // বন্ধ করা/ছাড়া/বাতিল চোখের সামনে নয়, ⋮ মেনুতে (SF সিদ্ধান্ত ১৫ ডিসে ২০২৬)
        const moreItems = [{
          label: 'ফোন ধরেনি',
          sub: 'অনুরোধ বন্ধ হবে, রোগী নোটিফিকেশন পাবেন',
          onClick: async () => {
            const ok = await proAsk({ title: 'রোগী ফোন ধরেননি?', msg: 'অনুরোধটি বন্ধ হবে, রোগী নোটিফিকেশন পাবেন।', yes: 'হ্যাঁ, বন্ধ করুন', no: 'থাক' });
            if (!ok) return;
            run(r, null, supabase.rpc.bind(supabase, 'serial_close', { p_id: r.id, p_status: 'unreachable', p_note: null }), 'অনুরোধ বন্ধ করা হয়েছে');
          },
        }];
        if (r.request_kind === 'general') {
          moreItems.push({
            label: 'আমি আর পারছি না',
            sub: 'অনুরোধ আবার সব প্রতিনিধির জন্য খুলে যাবে',
            onClick: async () => {
              const ok = await proAsk({ title: 'অনুরোধটি ছেড়ে দেবেন?', msg: 'অনুরোধটি আবার সব প্রতিনিধির জন্য খুলে যাবে। রোগীকে আর কল করবেন না।', yes: 'হ্যাঁ, ছেড়ে দিন', no: 'থাক' });
              if (!ok) return;
              run(r, null, supabase.rpc.bind(supabase, 'serial_release', { p_id: r.id }), 'অনুরোধ আবার সবার জন্য খুলে দেওয়া হয়েছে');
            },
          });
        }
        moreItems.push({ label: 'বাতিল', sub: 'অনুরোধ বন্ধ হবে, রোগী নোটিফিকেশন পাবেন', danger: true, onClick: () => cancelSheet(r) });
        act.appendChild(moreMenuButton(moreItems, 'আরও অপশন'));
      }
      c.appendChild(act);
    }
    return c;
  }

  function paint() {
    if (!rows) return;
    const g = groups();
    const show = g[tab] || [];
    list.textContent = '';
    if (!show.length) {
      const e = h('div', 'kps-empty');
      e.appendChild(ic(tab === 'done' ? 'fa-inbox' : 'fa-mug-hot'));
      e.appendChild(h('span', '', tab === 'pending' ? 'নতুন কোনো সিরিয়াল রিকোয়েস্ট নেই' : tab === 'processing' ? 'প্রসেসিং-এ কোনো অনুরোধ নেই' : 'গত ৩০ দিনে কোনো সম্পন্ন অনুরোধ নেই'));
      list.appendChild(e);
      return;
    }
    show.forEach((r) => list.appendChild(card(r)));
  }

  // RPC চালানো: fnCall() → { error }
  async function run(r, btn, fnCall, okMsg) {
    if (busy.has(r.id)) return false;
    busy.add(r.id);
    let ok = false;
    const go = async () => {
      const { error } = await fnCall();
      if (error) {
        const key = Object.keys(ERRORS).find((k) => String(error.message || '').includes(k));
        toast(key ? ERRORS[key] : 'হয়নি: ' + (error.message || 'আবার চেষ্টা করুন'), 'error');
        return;
      }
      ok = true;
      toast(okMsg);
    };
    try {
      if (btn && window.SFLoading) await window.SFLoading.wrap(btn, go, { label: 'হচ্ছে…' });
      else await go();
    } finally {
      busy.delete(r.id);
    }
    load(true);
    return ok;
  }

  function summary(r) {
    const s = h('div', 'kps-sum');
    const b = nt(h('b', '', (r.patient_name || '') + (r.patient_name ? ' · ' : '') + (r.request_kind === 'general' && r.status !== 'confirmed' ? 'ডাক্তার সাজেশন' : (r.doctor_name || ''))));
    s.appendChild(b);
    s.appendChild(h('br'));
    s.appendChild(nt(h('span', '', dayLabel(r.requested_date))));
    return s;
  }

  function confirmSheet(r) {
    const uid = 'kps' + Date.now();
    const f = h('form', 'kps-f');
    f.noValidate = true;
    f.appendChild(summary(r));
    const l1 = h('label', 'lb', 'সিরিয়াল নম্বর');
    l1.appendChild(h('i', 'required-mark', '*'));
    const no = nt(h('input', 'kps-in'));
    no.id = uid + 'n';
    l1.htmlFor = no.id;
    no.maxLength = 20;
    no.required = true;
    no.placeholder = 'যেমন: ১২';
    f.appendChild(l1);
    f.appendChild(no);
    const err = h('div', 'field-error-msg');
    err.dataset.errorFor = no.id;
    err.setAttribute('role', 'alert');
    err.appendChild(ic('fa-circle-exclamation'));
    err.appendChild(h('span', '', 'সিরিয়াল নম্বর লিখুন'));
    f.appendChild(err);
    const l2 = h('label', 'lb', 'রোগীর জন্য নোট (ঐচ্ছিক)');
    const nn = nt(h('input', 'kps-in'));
    nn.id = uid + 'o';
    l2.htmlFor = nn.id;
    nn.maxLength = 200;
    nn.placeholder = 'যেমন: সকাল ১০টার মধ্যে আসুন';
    f.appendChild(l2);
    f.appendChild(nn);
    f.appendChild(h('p', 'kps-hint', 'কনফার্ম করলে রোগী সিরিয়াল নম্বরসহ নোটিফিকেশন পাবেন, অনুরোধ বন্ধ হবে।'));
    const save = h('button', 'kps-save', 'কনফার্ম করুন');
    save.type = 'submit';
    f.appendChild(save);
    const sheet = openSheet({ title: 'সিরিয়াল কনফার্ম', body: f });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = window.SFValidateForm ? window.SFValidateForm(f) : !!no.value.trim();
      if (!ok || !no.value.trim()) { toast('সিরিয়াল নম্বর লিখুন', 'error'); no.focus(); return; }
      const done = await run(r, save, () => supabase.rpc('serial_confirm', { p_id: r.id, p_serial_no: no.value.trim(), p_note: nn.value.trim() || null }), 'সিরিয়াল কনফার্ম হয়েছে, অনুরোধ বন্ধ ✓');
      if (done) sheet.close();
    });
  }

  // ডাক্তার সাজেশন অনুরোধ: ডাক্তারের নাম, ক্লিনিক, সিরিয়াল নম্বর ও সময় হাতে লিখে কনফার্ম
  function confirmGeneralSheet(r) {
    const uid = 'kpg' + Date.now();
    const f = h('form', 'kps-f');
    f.noValidate = true;
    f.appendChild(summary(r));
    const field = (key, label, ph, max, req) => {
      const l = h('label', 'lb', label);
      if (req) l.appendChild(h('i', 'required-mark', '*'));
      const inp = nt(h('input', 'kps-in'));
      inp.id = uid + key;
      l.htmlFor = inp.id;
      inp.maxLength = max;
      inp.required = !!req;
      inp.placeholder = ph;
      f.appendChild(l);
      f.appendChild(inp);
      if (req) {
        const err = h('div', 'field-error-msg');
        err.dataset.errorFor = inp.id;
        err.setAttribute('role', 'alert');
        err.appendChild(ic('fa-circle-exclamation'));
        err.appendChild(h('span', '', label + ' লিখুন'));
        f.appendChild(err);
      }
      return inp;
    };
    const doc = field('d', 'ডাক্তারের নাম', 'যেমন: ডা. রহিম উদ্দিন', 80, true);
    const cli = field('c', 'ক্লিনিক / হাসপাতাল', 'যেমন: ফেনী মেডিকেল সেন্টার', 80, true);
    attachNameSuggest({ doctorInput: doc, clinicInput: cli }); // নাম মিললে সাজেশন
    const no = field('n', 'সিরিয়াল নম্বর', 'যেমন: ১২', 20, true);
    const tm = field('t', 'তারিখ ও সময়', 'যেমন: বুধবার, বিকাল ৪:৩০', 40, true);
    const nn = field('o', 'রোগীর জন্য নোট (ঐচ্ছিক)', 'যেমন: ১৫ মিনিট আগে আসুন', 200, false);
    f.appendChild(h('p', 'kps-hint', 'কনফার্ম করলে রোগী এই তথ্যসহ নোটিফিকেশন পাবেন, অনুরোধ বন্ধ হবে।'));
    const save = h('button', 'kps-save', 'কনফার্ম করুন');
    save.type = 'submit';
    f.appendChild(save);
    const sheet = openSheet({ title: 'সিরিয়াল কনফার্ম', body: f });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = window.SFValidateForm ? window.SFValidateForm(f) : true;
      const first = [doc, cli, no, tm].find((x) => !x.value.trim());
      if (!ok || first) { toast('* দেওয়া সব ঘর পূরণ করুন', 'error'); (first || doc).focus(); return; }
      const done = await run(r, save, () => supabase.rpc('serial_confirm_general', {
        p_id: r.id, p_doctor_name: doc.value.trim(), p_clinic_name: cli.value.trim(),
        p_serial_no: no.value.trim(), p_serial_time: tm.value.trim(), p_note: nn.value.trim() || null,
      }), 'সিরিয়াল কনফার্ম হয়েছে, রোগী জানতে পেরেছেন ✓');
      if (done) sheet.close();
    });
  }

  function cancelSheet(r) {
    const uid = 'kpc' + Date.now();
    const f = h('form', 'kps-f');
    f.noValidate = true;
    f.appendChild(summary(r));
    const l = h('label', 'lb', 'রোগীকে কারণ জানান (ঐচ্ছিক)');
    const t = nt(h('textarea', 'kps-in'));
    t.id = uid + 'r';
    l.htmlFor = t.id;
    t.maxLength = 200;
    t.placeholder = 'যেমন: ওই দিনের সিরিয়াল শেষ';
    f.appendChild(l);
    f.appendChild(t);
    f.appendChild(h('p', 'kps-hint', 'বাতিল করলে রোগী নোটিফিকেশন পাবেন। এটা ফেরানো যাবে না।'));
    const save = h('button', 'kps-save dan', 'হ্যাঁ, বাতিল করুন');
    save.type = 'submit';
    f.appendChild(save);
    const sheet = openSheet({ title: 'অনুরোধ বাতিল করবেন?', body: f });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const done = await run(r, save, () => supabase.rpc('serial_close', { p_id: r.id, p_status: 'cancelled', p_note: t.value.trim() || null }), 'অনুরোধ বাতিল করা হয়েছে');
      if (done) sheet.close();
    });
  }

  const seenSent = new Set();
  async function load(silent) {
    if (stopped) return;
    const my = ++loadSeq;
    if (!silent && !rows) skeleton();
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    // নিজের ক্লিনিকের + (ডাক্তার সাজেশন প্রতিনিধি হলে) সাধারণ অনুরোধ
    let query = supabase
      .from('serial_requests')
      .select(COLS)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(300);
    if (clinic.isReceiver && clinic.handlesGeneral) query = query.or('clinic_id.eq.' + clinic.id + ',request_kind.eq.general');
    else if (clinic.handlesGeneral) query = query.eq('request_kind', 'general');
    else query = query.eq('clinic_id', clinic.id);
    const { data, error } = await query;
    if (my !== loadSeq || stopped) return;
    if (error) {
      if (!rows) {
        list.textContent = '';
        const e = h('div', 'kps-empty');
        e.appendChild(ic('fa-triangle-exclamation'));
        e.appendChild(h('span', '', 'লোড করা যায়নি। একটু পরে আবার চেষ্টা করুন।'));
        list.appendChild(e);
      }
      return;
    }
    const next = data || [];
    // কনসোলে "কে দেখেছে" — খোলা অনুরোধ প্রতিনিধির তালিকায় এলে একবার জানানো
    const unseen = next.filter((r) => (r.status === 'pending' || r.status === 'processing') && !seenSent.has(r.id)).map((r) => r.id);
    if (unseen.length) {
      unseen.forEach((id) => seenSent.add(id));
      supabase.rpc('serial_mark_seen', { p_ids: unseen }).then(() => {}, () => {});
    }
    const s = JSON.stringify(next) + '|' + Math.floor(Date.now() / 600000); // ১০ মিনিটে একবার "কতক্ষণ আগে" নতুন করে
    if (s === sig && rows) return;
    sig = s;
    rows = next;
    paintChips();
    paint();
  }

  const timer = setInterval(() => {
    if (document.visibilityState === 'visible' && root.offsetParent !== null) load(true);
  }, POLL_MS);
  const onVis = () => { if (document.visibilityState === 'visible' && root.offsetParent !== null) load(true); };
  document.addEventListener('visibilitychange', onVis);

  paintChips();
  load();
  return {
    reload: () => load(true),
    stop: () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); },
  };
}
