// ============================================================
// কনসোল: সব ক্লিনিকের সিরিয়াল রিকোয়েস্ট এক তালিকায় (/console/doctors?tab=serials)
// আগে ক্লিনিক বেছে বেছে দেখতে হতো (শেয়ার্ড SerialsTab); এখন এক query-তে সব ক্লিনিক,
// উপরে স্ট্যাটাস চিপ (চলমান/দেরি/কনফার্মড/বাতিল/ফোন ধরেনি/সব), ক্লিনিক ও ডাক্তার ফিল্টার,
// সময়সীমা, সার্চ (রোগী/ফোন/ডাক্তার/ক্লিনিক)। দেরি হওয়াগুলো সবার উপরে লাল দাগে।
// কার্ডে টাইমলাইন: তৈরি → ক্লিনিককে জানানো → রিমাইন্ডার → অ্যাডমিনকে জানানো → প্রসেসিং → শেষ।
// অ্যাকশন (অ্যাডমিন = clinics.manage): RPC serial_start_processing / serial_confirm / serial_close।
// ডাটা: serial_requests (RLS is_serial_rep → অ্যাডমিন সব পড়ে), হ্যান্ডলারের নাম profiles থেকে।
// প্রতিনিধি নেই এমন ক্লিনিক/চেম্বারের রিকোয়েস্ট অ্যাডমিনের দায়িত্বে (ডিসে ২০২৬): কার্ডে ট্যাগ,
// আলাদা চিপ; DB-তে এগুলোর admin_notified_at শুরুতেই বসে, তাই "দেরি" শুধু সময় দেখে।
// কার্ডে চেম্বারের সিরিয়াল নেওয়ার ফোন/হোয়াটসঅ্যাপ (doctor_chambers, chamber_id দিয়ে) — অ্যাডমিন সেখানে কল করে সিরিয়াল নেন।
// রোগীর ফোনে কল <a href="tel:"> নয়, JS দিয়ে — যাতে কল-ক্লিক অ্যানালিটিক্সে না গোনে।
// ইউজারের লেখা সব textContent দিয়ে বসে।
// "ডাক্তার সাজেস্ট" অনুরোধ (request_kind='general', ডাক্তার ডিরেক্টরির ফর্ম): রোগী নির্দিষ্ট ডাক্তার না বেছে সমস্যা লেখেন।
// ডাক্তার/চেম্বার বাছাইয়ের অপশন নেই (ডিসে ২০২৬ বাদ)। অ্যাডমিন বা "ডাক্তার সাজেশন প্রতিনিধি" (Pro অ্যাপ) কল করে
// ডাক্তারের নাম, ক্লিনিক, সিরিয়াল নম্বর ও সময় হাতে লিখে কনফার্ম করেন (RPC serial_confirm_general)।
// ============================================================

import { supabase } from './supabase.js';
import { isUrgentText } from './serialUrgent.js';
import { attachNameSuggest } from './serialNameSuggest.js';

const BN = '০১২৩৪৫৬৭৮৯';
const bn = (v) => String(v).replace(/\d/g, (d) => BN[Number(d)]);
const LATE_HRS = 12;
const OPEN = ['pending', 'processing'];
const STATUS_LABEL = {
  pending: 'অপেক্ষায়', processing: 'প্রসেসিং চলছে', confirmed: 'কনফার্মড',
  cancelled: 'বাতিল', unreachable: 'ফোন ধরেনি', expired: 'মেয়াদ শেষ',
};
const CHIPS = [
  { k: 'open', l: 'চলমান' },
  { k: 'late', l: 'দেরি হচ্ছে' },
  { k: 'mine', l: 'অ্যাডমিনের দায়িত্বে' },
  { k: 'confirmed', l: 'কনফার্মড' },
  { k: 'cancelled', l: 'বাতিল' },
  { k: 'unreachable', l: 'ফোন ধরেনি' },
  { k: 'all', l: 'সব' },
];
const ERRORS = {
  not_allowed: 'এই অনুরোধ বদলানোর অনুমতি নেই',
  invalid_status: 'অনুরোধের অবস্থা এর মধ্যে বদলে গেছে, তালিকা রিফ্রেশ হচ্ছে',
  not_handler: 'এই অনুরোধ অন্য কেউ প্রসেস করছে',
  serial_no_required: 'সিরিয়াল নম্বর লিখুন',
  not_found: 'অনুরোধটি পাওয়া যায়নি',
  doctor_required: 'ডাক্তারের নাম লিখুন',
  clinic_required: 'ক্লিনিকের নাম লিখুন',
  time_required: 'তারিখ ও সময় লিখুন',
  not_general: 'এটা ডাক্তার সাজেশনের অনুরোধ নয়',
  not_a_general_rep: 'এই ব্যক্তি এখন ডাক্তার সাজেশন প্রতিনিধি নন',
  chamber_not_found: 'এই চেম্বার এখন প্রকাশিত নেই, অন্যটা বেছে নিন',
  invalid_date: 'দিনটি আজ থেকে ১৪ দিনের মধ্যে হতে হবে',
};
const isHelp = (r) => r.request_kind === 'general';
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function hoursSince(iso) { return iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : 0; }
function fmt(iso) {
  if (!iso) return '';
  return bn(new Date(iso).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }));
}
function dayLabel(d) {
  if (!d) return '';
  try { return bn(new Date(d + 'T00:00:00+06:00').toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short' })); } catch (_) { return d; }
}
function ago(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return bn(m) + ' মিনিট আগে';
  const h = Math.round(m / 60);
  if (h < 24) return bn(h) + ' ঘণ্টা আগে';
  return bn(Math.round(h / 24)) + ' দিন আগে';
}
const isOpen = (r) => OPEN.includes(r.status);
// যেসব ক্লিনিকে সক্রিয় "সিরিয়াল পাবেন" প্রতিনিধি আছে (লোডের সময় ভরে)
let repClinics = new Set();
let hasGeneralRep = false; // সক্রিয় "ডাক্তার সাজেশন প্রতিনিধি" আছেন কিনা
let generalReps = []; // [{ user_id, name }] এসাইন করার তালিকা
const isAdminOwned = (r) => (isHelp(r) && !r.clinic_id ? !hasGeneralRep : !(r.clinic_id && repClinics.has(r.clinic_id)));
function isLate(r) {
  if (!isOpen(r)) return false;
  if (r.admin_notified_at && !isAdminOwned(r)) return true;
  return hoursSince(r.status === 'processing' ? (r.processing_at || r.created_at) : r.created_at) >= LATE_HRS;
}

export function mountConsoleSerials(root, opts = {}) {
  const state = { chip: 'open', clinic: '', doctor: '', days: 30, q: '', rows: [], names: {}, chambers: {}, track: {} };
  const busy = new Set();
  let seq = 0;
  let timer = null;

  root.replaceChildren();
  const search = el('div', 'csr-search');
  search.appendChild(el('i', 'fas fa-magnifying-glass'));
  const q = el('input');
  q.type = 'search';
  q.placeholder = 'রোগী, ফোন, ডাক্তার বা ক্লিনিক';
  q.autocomplete = 'off';
  search.appendChild(q);
  const chips = el('div', 'csr-chips');
  chips.setAttribute('role', 'tablist');
  const filters = el('div', 'csr-filters');
  const clinicSel = el('select');
  clinicSel.setAttribute('aria-label', 'ক্লিনিক');
  const doctorSel = el('select');
  doctorSel.setAttribute('aria-label', 'ডাক্তার');
  const daysSel = el('select');
  daysSel.setAttribute('aria-label', 'সময়সীমা');
  [[7, 'শেষ ৭ দিন'], [30, 'শেষ ৩০ দিন'], [90, 'শেষ ৯০ দিন']].forEach(([v, l]) => {
    const o = el('option', '', l); o.value = String(v); daysSel.appendChild(o);
  });
  daysSel.value = '30';
  filters.append(clinicSel, doctorSel, daysSel);
  const list = el('div', 'csr-list');
  root.append(search, chips, filters, list);

  // ---------- লোড ----------
  async function load(silent) {
    const my = ++seq;
    if (!silent) { list.replaceChildren(); if (window.SFLoader) list.insertAdjacentHTML('beforeend', window.SFLoader.block('লোড হচ্ছে…')); }
    const since = new Date(Date.now() - state.days * 86400000).toISOString();
    // চলমানগুলো সময়সীমার বাইরে হলেও আসবে
    const [{ data, error }, reps] = await Promise.all([supabase
      .from('serial_requests')
      .select('id, request_kind, doctor_id, chamber_id, clinic_id, doctor_name, clinic_name, requested_date, status, patient_name, patient_phone, problem, serial_no, serial_time, rep_note, handled_by, created_at, first_notified_at, last_reminder_at, reminder_count, admin_notified_at, processing_at, closed_at, scrubbed_at')
      .or('created_at.gte.' + since + ',status.in.(pending,processing)')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase.from('clinic_reps').select('clinic_id, user_id, receives_serials, handles_general_serials, profiles!user_id(full_name)').eq('is_active', true).or('receives_serials.eq.true,handles_general_serials.eq.true')]);
    if (my !== seq) return;
    if (!reps.error) {
      repClinics = new Set((reps.data || []).filter((x) => x.receives_serials).map((x) => x.clinic_id));
      hasGeneralRep = (reps.data || []).some((x) => x.handles_general_serials);
      const seen = new Set();
      generalReps = (reps.data || [])
        .filter((x) => x.handles_general_serials && !seen.has(x.user_id) && seen.add(x.user_id))
        .map((x) => ({ user_id: x.user_id, name: (x.profiles && x.profiles.full_name) || 'নাম নেই' }));
    }
    if (error) {
      list.replaceChildren(el('div', 'csr-empty', 'লোড করা যায়নি। একটু পরে আবার চেষ্টা করুন।'));
      return;
    }
    state.rows = data || [];
    const ids = [...new Set(state.rows.map((r) => r.handled_by).filter((id) => id && !state.names[id]))];
    if (ids.length) {
      const { data: ps } = await supabase.from('profiles').select('id, full_name').in('id', ids);
      (ps || []).forEach((p) => { state.names[p.id] = p.full_name || 'নাম নেই'; });
      if (my !== seq) return;
    }
    const chIds = [...new Set(state.rows.map((r) => r.chamber_id).filter((id) => id && !(id in state.chambers)))];
    if (chIds.length) {
      const { data: chs } = await supabase.from('doctor_chambers').select('id, place_name, serial_phone, serial_whatsapp').in('id', chIds);
      chIds.forEach((id) => { state.chambers[id] = null; });
      (chs || []).forEach((x) => { state.chambers[x.id] = x; });
      if (my !== seq) return;
    }
    // খোলা অনুরোধ: কার কার কাছে গেছে, কে দেখেছে, কে প্রসেস করছে (admin_serial_tracking)
    const openIds = state.rows.filter(isOpen).map((r) => r.id).slice(0, 200);
    if (openIds.length) {
      const { data: tr } = await supabase.rpc('admin_serial_tracking', { p_ids: openIds });
      if (my !== seq) return;
      state.track = tr || {};
    } else state.track = {};
    if (typeof opts.onCount === 'function') opts.onCount(state.rows.filter(isOpen).length);
    fillSelects();
    render();
  }

  function fillSelects() {
    const openBy = (key) => {
      const m = {};
      state.rows.forEach((r) => { const k = r[key] || ''; m[k] = m[k] || { n: 0, open: 0, late: 0, name: '' }; m[k].n++; if (isOpen(r)) m[k].open++; if (isLate(r)) m[k].late++; });
      return m;
    };
    const fill = (sel, key, nameKey, allLabel, cur) => {
      const m = openBy(key);
      state.rows.forEach((r) => { if (m[r[key] || '']) m[r[key] || ''].name = r[nameKey] || '—'; });
      const ids = Object.keys(m).filter(Boolean).sort((a, b) => (m[b].late - m[a].late) || (m[b].open - m[a].open) || String(m[a].name).localeCompare(String(m[b].name), 'bn'));
      sel.replaceChildren();
      const all = el('option', '', allLabel); all.value = ''; sel.appendChild(all);
      ids.forEach((id) => {
        const x = m[id];
        const o = el('option', '', (x.late ? 'দেরি · ' : '') + x.name + (x.open ? ' (' + bn(x.open) + ' চলমান)' : ''));
        o.value = id;
        sel.appendChild(o);
      });
      sel.value = ids.includes(cur) ? cur : '';
      return sel.value;
    };
    state.clinic = fill(clinicSel, 'clinic_id', 'clinic_name', 'সব ক্লিনিক', state.clinic);
    state.doctor = fill(doctorSel, 'doctor_id', 'doctor_name', 'সব ডাক্তার', state.doctor);
  }

  function baseRows() {
    const s = state.q.trim().toLowerCase();
    const sd = s.replace(/[^\d]/g, '');
    return state.rows.filter((r) => {
      if (state.clinic && r.clinic_id !== state.clinic) return false;
      if (state.doctor && r.doctor_id !== state.doctor) return false;
      if (s) {
        const text = [r.patient_name, r.doctor_name, r.clinic_name, r.serial_no].map((x) => String(x || '').toLowerCase()).join(' ');
        const phone = String(r.patient_phone || '').replace(/[^\d]/g, '');
        if (!text.includes(s) && !(sd && phone.includes(sd))) return false;
      }
      return true;
    });
  }
  const chipMatch = (k, r) => (k === 'all' ? true : k === 'open' ? isOpen(r) : k === 'late' ? isLate(r) : k === 'mine' ? isOpen(r) && isAdminOwned(r) : r.status === k);

  function render() {
    // ইনপুটে লেখার সময় অটো-রিফ্রেশে কার্ড বদলাবে না
    const a = document.activeElement;
    if (a && list.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT')) return;

    const base = baseRows();
    chips.replaceChildren();
    CHIPS.forEach((c) => {
      const n = base.filter((r) => chipMatch(c.k, r)).length;
      const b = el('button', 'csr-chip' + (state.chip === c.k ? ' on' : '') + (c.k === 'late' && n ? ' warn' : ''), c.l + ' ' + bn(n));
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(state.chip === c.k));
      b.addEventListener('click', () => { state.chip = c.k; render(); });
      chips.appendChild(b);
    });
    clinicSel.classList.toggle('on', !!state.clinic);
    doctorSel.classList.toggle('on', !!state.doctor);

    const rows = base.filter((r) => chipMatch(state.chip, r)).sort((x, y) => {
      const lx = isLate(x) ? 1 : 0; const ly = isLate(y) ? 1 : 0;
      if (lx !== ly) return ly - lx;
      return new Date(y.created_at) - new Date(x.created_at); // নতুন আগে
    });
    list.replaceChildren();
    if (!rows.length) {
      list.appendChild(el('div', 'csr-empty', state.chip === 'open' ? 'এখন কোনো চলমান সিরিয়াল রিকোয়েস্ট নেই' : 'এই ফিল্টারে কোনো রিকোয়েস্ট নেই'));
      return;
    }
    rows.forEach((r) => list.appendChild(card(r)));
  }

  // ---------- কার্ড ----------
  function card(r) {
    const late = isLate(r);
    const c = el('div', 'csr-card' + (late ? ' late' : ''));
    c.dataset.focusId = r.id;
    const top = el('div', 'csr-top');
    const main = el('div', 'csr-main');
    const helpOpen = isHelp(r) && r.status !== 'confirmed';
    main.appendChild(el('div', 'csr-doc', helpOpen ? 'ডাক্তার ঠিক করে দিন (সাজেশন)' : (r.doctor_name || 'ডাক্তার')));
    main.appendChild(el('div', 'csr-sub', (helpOpen ? '' : (r.clinic_name || '—') + ' · ') + dayLabel(r.requested_date)));
    top.appendChild(main);
    top.appendChild(el('span', 'csr-st ' + r.status, STATUS_LABEL[r.status] || r.status));
    c.appendChild(top);

    if (late) {
      c.appendChild(el('div', 'csr-late', r.status === 'pending'
        ? (isAdminOwned(r) ? '১২ ঘণ্টার বেশি হয়ে গেছে, এখনো প্রসেসিং শুরু হয়নি' : '১২ ঘণ্টার বেশি হয়ে গেছে, ক্লিনিক এখনো প্রসেসিং শুরু করেনি')
        : '১২ ঘণ্টার বেশি প্রসেসিং চলছে, কনফার্ম হয়নি'));
    }

    const pt = el('div', 'csr-patient');
    if (r.patient_name || r.patient_phone) {
      const line = el('div', 'csr-pline');
      line.appendChild(el('b', '', r.patient_name || 'রোগী'));
      if (r.patient_phone && r.status === 'pending') {
        // প্রসেসিং শুরু না করা পর্যন্ত রোগীর নম্বর দেখানো হয় না
        line.appendChild(el('span', 'csr-pill', 'নম্বর দেখতে আগে "প্রসেসিং শুরু করুন" চাপুন'));
      } else if (r.patient_phone) {
        const call = el('button', 'csr-call');
        call.type = 'button';
        call.appendChild(el('i', 'fas fa-phone'));
        call.appendChild(document.createTextNode(String(r.patient_phone)));
        call.addEventListener('click', () => { window.location.href = 'tel:' + String(r.patient_phone).replace(/[^\d+]/g, ''); });
        line.appendChild(call);
      }
      pt.appendChild(line);
      if (r.problem) pt.appendChild(el('div', 'csr-problem', r.problem));
      if (isUrgentText(r.problem)) pt.appendChild(el('div', 'csr-urgent', 'রোগী জরুরি লক্ষণের কথা লিখেছেন। আগে কল করে অবস্থা জানুন; দরকার হলে ৯৯৯ বা হাসপাতালে যেতে বলুন।'));
    } else {
      pt.appendChild(el('div', 'csr-problem', '৩০ দিন পার হওয়ায় রোগীর তথ্য মুছে গেছে'));
    }
    c.appendChild(pt);
    if (isOpen(r) && !isHelp(r)) c.appendChild(chamberBox(r));
    if (isOpen(r) && state.track[r.id]) c.appendChild(trackBox(r, state.track[r.id]));

    const info = el('div', 'csr-info');
    if (isHelp(r)) info.appendChild(el('span', 'csr-pill help', 'ডাক্তার সাজেস্ট চাই'));
    else if (isAdminOwned(r)) info.appendChild(el('span', 'csr-pill adm', 'অ্যাডমিনের দায়িত্বে (প্রতিনিধি নেই)'));
    if (r.serial_no) info.appendChild(el('span', 'csr-pill ok', 'সিরিয়াল নং ' + bn(r.serial_no)));
    if (r.serial_time) info.appendChild(el('span', 'csr-pill ok', 'সময়: ' + r.serial_time));
    if (r.handled_by) info.appendChild(el('span', 'csr-pill', 'হ্যান্ডেল: ' + (state.names[r.handled_by] || '…')));
    if (n(r.reminder_count)) info.appendChild(el('span', 'csr-pill warn', 'রিমাইন্ডার ' + bn(n(r.reminder_count)) + ' বার'));
    info.appendChild(el('span', 'csr-pill', ago(r.created_at)));
    c.appendChild(info);
    if (r.rep_note) c.appendChild(el('div', 'csr-note', 'নোট: ' + r.rep_note));

    // টাইমলাইন (ভাঁজ করা)
    const tlBtn = el('button', 'csr-tl-btn');
    tlBtn.type = 'button';
    tlBtn.setAttribute('aria-expanded', 'false');
    tlBtn.appendChild(el('span', '', 'টাইমলাইন'));
    tlBtn.appendChild(el('i', 'fas fa-chevron-down'));
    const tl = el('ol', 'csr-tl');
    tl.hidden = true;
    [
      ['অনুরোধ এসেছে', r.created_at],
      [isAdminOwned(r) ? 'অ্যাডমিনকে জানানো' : (isHelp(r) ? 'সাজেশন প্রতিনিধিকে জানানো' : 'ক্লিনিককে জানানো'), r.first_notified_at],
      [n(r.reminder_count) ? 'শেষ রিমাইন্ডার (' + bn(n(r.reminder_count)) + ' বার)' : null, r.last_reminder_at],
      [isAdminOwned(r) && r.admin_notified_at === r.first_notified_at ? null : 'দেরি: অ্যাডমিনকে জানানো', r.admin_notified_at],
      ['প্রসেসিং শুরু' + (r.handled_by && state.names[r.handled_by] ? ' — ' + state.names[r.handled_by] : ''), r.processing_at],
      [(STATUS_LABEL[r.status] || 'শেষ'), isOpen(r) ? null : r.closed_at],
    ].forEach(([label, at]) => {
      if (!label || !at) return;
      const li = el('li');
      li.appendChild(el('b', '', label));
      li.appendChild(el('span', '', fmt(at)));
      tl.appendChild(li);
    });
    tlBtn.addEventListener('click', () => {
      const open = tlBtn.getAttribute('aria-expanded') !== 'true';
      tlBtn.setAttribute('aria-expanded', String(open));
      tl.hidden = !open;
    });
    c.append(tlBtn, tl);

    if (isOpen(r) && opts.canAct) c.appendChild(actions(r));
    return c;
  }
  const n = (v) => Number(v) || 0;

  // কতজন প্রতিনিধির কাছে গেছে / কে দেখেছে / কে প্রসেস করছে
  function trackBox(r, t) {
    const reps = Array.isArray(t.reps) ? t.reps : [];
    const seen = reps.filter((x) => x.seen_at).length;
    const proc = r.status === 'processing' ? 1 : 0;
    const box = el('div', 'csr-track');
    box.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-top:10px;';
    const grid = el('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;text-align:center;';
    const stat = (v, l, tone) => {
      const b = el('div');
      const bg = tone === 'bad' ? '#FFF1E8' : tone === 'blue' ? '#EAF2FF' : '#F7F5F2';
      const fg = tone === 'bad' ? '#B23A0B' : tone === 'blue' ? '#1D4FA8' : '#1B2A4A';
      b.style.cssText = 'background:' + bg + ';border-radius:10px;padding:6px 0;display:flex;flex-direction:column;color:' + fg + ';';
      const bb = el('b', '', bn(v)); bb.style.fontSize = '17px';
      const sm = el('small', '', l); sm.style.fontSize = '11.5px';
      b.append(bb, sm);
      return b;
    };
    grid.append(
      stat(reps.length, 'জনের কাছে গেছে', reps.length ? '' : 'bad'),
      stat(seen, 'জন দেখেছে', reps.length && !seen ? 'bad' : ''),
      stat(proc, 'প্রসেস করছে', proc ? 'blue' : ''),
    );
    box.appendChild(grid);
    if (!reps.length) {
      const w = el('div', '', isHelp(r) ? 'কোনো সক্রিয় সাজেশন প্রতিনিধি নেই — অ্যাডমিনকেই দেখতে হবে' : 'এই ক্লিনিকে সিরিয়াল পাওয়া সক্রিয় প্রতিনিধি নেই');
      w.style.cssText = 'font-size:12.5px;color:#B23A0B;';
      box.appendChild(w);
      return box;
    }
    reps.forEach((x) => {
      const row = el('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:13px;';
      const av = el('span', '', String(x.name || '?').trim().charAt(0) || '?');
      av.style.cssText = 'width:26px;height:26px;border-radius:13px;flex:none;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;background:' + (x.handling ? '#EAF2FF;color:#1D4FA8' : '#F0ECE6;color:#1B2A4A') + ';';
      const nm = el('span', '', (x.name || 'নামহীন') + (x.clinic ? ' · ' + x.clinic : ''));
      nm.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      const stt = el('span', '', x.handling && r.status === 'processing' ? 'প্রসেসিং' + (r.processing_at ? ' · ' + ago(r.processing_at) : '') : x.seen_at ? 'দেখেছে · ' + ago(x.seen_at) : 'দেখেনি');
      stt.style.cssText = 'flex:none;font-weight:600;color:' + (x.handling && r.status === 'processing' ? '#1D4FA8' : x.seen_at ? '#5F6B7E' : '#B23A0B') + ';';
      row.append(av, nm, stt);
      box.appendChild(row);
    });
    return box;
  }

  // চেম্বারে সিরিয়াল নেওয়ার নম্বর (রোগীর নম্বর থেকে আলাদা রঙ/লেখা)
  function chamberBox(r) {
    const ch = r.chamber_id ? state.chambers[r.chamber_id] : null;
    const box = el('div', 'csr-chamber');
    const head = el('div', 'csr-ch-head');
    head.appendChild(el('i', 'fas fa-hospital'));
    head.appendChild(el('span', '', 'সিরিয়াল নিতে চেম্বারে কল: ' + ((ch && ch.place_name) || r.clinic_name || 'চেম্বার')));
    box.appendChild(head);
    const phone = ch && String(ch.serial_phone || '').trim();
    const wa = ch && String(ch.serial_whatsapp || '').trim();
    if (!phone && !wa) {
      box.appendChild(el('div', 'csr-ch-none', 'চেম্বারে সিরিয়ালের ফোন নম্বর নেই'));
      return box;
    }
    const row = el('div', 'csr-ch-btns');
    if (phone) {
      const b = el('button', 'csr-ch-call');
      b.type = 'button';
      b.appendChild(el('i', 'fas fa-phone'));
      b.appendChild(document.createTextNode(phone));
      b.addEventListener('click', () => { window.location.href = 'tel:' + phone.replace(/[^\d+]/g, ''); });
      row.appendChild(b);
    }
    if (wa) {
      let d = wa.replace(/[^\d]/g, '');
      if (d.startsWith('0')) d = '88' + d;
      const b = el('button', 'csr-ch-wa');
      b.type = 'button';
      b.appendChild(el('i', 'fab fa-whatsapp'));
      b.appendChild(document.createTextNode('হোয়াটসঅ্যাপ'));
      b.addEventListener('click', () => { window.open('https://wa.me/' + d, '_blank', 'noopener'); });
      row.appendChild(b);
    }
    box.appendChild(row);
    return box;
  }

  function actions(r) {
    const box = el('div', 'csr-act');
    const row = el('div', 'csr-btns');
    const btn = (label, cls, fn) => {
      const b = el('button', 'csr-btn ' + cls, label);
      b.type = 'button';
      b.addEventListener('click', () => fn(b));
      row.appendChild(b);
      return b;
    };
    if (r.status === 'pending') {
      btn('প্রসেসিং শুরু করুন', 'primary', (b) => run(b, r, 'start', supabase.rpc('serial_start_processing', { p_id: r.id })));
    } else if (isHelp(r)) {
      const f = el('div', 'csr-form');
      const field = (label, ph, max, req) => {
        const l = el('label', '', label);
        if (req) l.appendChild(el('span', 'required-mark', '*'));
        const i = el('input'); i.type = 'text'; i.maxLength = max; i.required = !!req; i.placeholder = ph;
        f.append(l, i);
        return i;
      };
      const doc = field('ডাক্তারের নাম', 'যেমন: ডা. রহিম উদ্দিন', 80, true);
      const cli = field('ক্লিনিক / হাসপাতাল', 'যেমন: ফেনী মেডিকেল সেন্টার', 80, true);
      attachNameSuggest({ doctorInput: doc, clinicInput: cli }); // নাম মিললে সাজেশন
      const no = field('সিরিয়াল নম্বর', 'যেমন: ১২', 20, true);
      const tm = field('তারিখ ও সময়', 'যেমন: বুধবার, বিকাল ৪:৩০', 40, true);
      const note = field('রোগীর জন্য নোট (ঐচ্ছিক)', 'যেমন: ১৫ মিনিট আগে আসুন', 200, false);
      box.appendChild(f);
      btn('কনফার্ম করুন', 'green', (b) => {
        const first = [doc, cli, no, tm].find((x) => !x.value.trim());
        if ((window.SFValidateForm && !window.SFValidateForm(f)) || first) { if (window.showToast) window.showToast('* দেওয়া সব ঘর পূরণ করুন', 'error'); (first || doc).focus(); return; }
        run(b, r, 'confirm', supabase.rpc('serial_confirm_general', {
          p_id: r.id, p_doctor_name: doc.value.trim(), p_clinic_name: cli.value.trim(),
          p_serial_no: no.value.trim(), p_serial_time: tm.value.trim(), p_note: note.value.trim() || null,
        }));
      });
      btn('ফোন ধরেনি', 'soft', (b) => {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'নিশ্চিত? আবার চাপুন'; return; }
        run(b, r, 'unreachable', supabase.rpc('serial_close', { p_id: r.id, p_status: 'unreachable', p_note: null }));
      });
    } else {
      const f = el('div', 'csr-form');
      const l1 = el('label', '', 'সিরিয়াল নম্বর');
      l1.appendChild(el('span', 'required-mark', '*'));
      const no = el('input'); no.type = 'text'; no.maxLength = 20; no.required = true; no.placeholder = 'যেমন: ১২';
      const l2 = el('label', '', 'রোগীর জন্য নোট (ঐচ্ছিক)');
      const note = el('input'); note.type = 'text'; note.maxLength = 200; note.placeholder = 'যেমন: সকাল ১০টার মধ্যে আসুন';
      f.append(l1, no, l2, note);
      box.appendChild(f);
      btn('কনফার্ম করুন', 'green', (b) => {
        if ((window.SFValidateForm && !window.SFValidateForm(f)) || !no.value.trim()) { if (window.showToast) window.showToast('সিরিয়াল নম্বর লিখুন', 'error'); no.focus(); return; }
        run(b, r, 'confirm', supabase.rpc('serial_confirm', { p_id: r.id, p_serial_no: no.value.trim(), p_note: note.value.trim() || null }));
      });
      btn('ফোন ধরেনি', 'soft', (b) => {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'নিশ্চিত? আবার চাপুন'; return; }
        run(b, r, 'unreachable', supabase.rpc('serial_close', { p_id: r.id, p_status: 'unreachable', p_note: null }));
      });
    }
    // ডাক্তার সাজেশন অনুরোধ: অ্যাডমিন চাইলে মার্কেটে ফেরত দিতে বা নির্দিষ্ট প্রতিনিধিকে এসাইন করতে পারেন
    if (isHelp(r)) {
      const cands = generalReps.filter((g) => g.user_id !== r.handled_by);
      if (cands.length) {
        const as = el('div', 'csr-form');
        as.appendChild(el('label', '', r.status === 'processing' ? 'অন্য প্রতিনিধিকে দিন' : 'নির্দিষ্ট প্রতিনিধিকে দিন'));
        const sel = el('select');
        sel.style.cssText = 'width:100%;min-height:44px;border-radius:12px;border:1.5px solid #E1E8F2;padding:0 10px;font:inherit;background:#fff;';
        const o0 = el('option', '', 'প্রতিনিধি বেছে নিন'); o0.value = ''; sel.appendChild(o0);
        cands.forEach((g) => { const o = el('option', '', g.name); o.value = g.user_id; sel.appendChild(o); });
        as.appendChild(sel);
        box.appendChild(as);
        btn('এসাইন করুন', 'soft', (b) => {
          if (!sel.value) { if (window.showToast) window.showToast('আগে প্রতিনিধি বেছে নিন', 'error'); sel.focus(); return; }
          run(b, r, 'assign', supabase.rpc('serial_assign_to', { p_id: r.id, p_user: sel.value }));
        });
      }
      if (r.status === 'processing') {
        btn('মার্কেটে ফেরত', 'soft', (b) => {
          if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'নিশ্চিত? আবার চাপুন'; return; }
          run(b, r, 'release', supabase.rpc('serial_release', { p_id: r.id }));
        });
      }
    }
    // বাতিল: কারণ লেখার ঘর খুলে, তারপর নিশ্চিত
    const cancelWrap = el('div', 'csr-form');
    cancelWrap.hidden = true;
    const cl = el('label', '', 'রোগীকে কারণ জানান (ঐচ্ছিক)');
    const reason = el('input'); reason.type = 'text'; reason.maxLength = 200; reason.placeholder = 'যেমন: ওই দিনের সিরিয়াল শেষ';
    cancelWrap.append(cl, reason);
    btn('বাতিল', 'red', (b) => {
      if (cancelWrap.hidden) { cancelWrap.hidden = false; b.textContent = 'বাতিল নিশ্চিত করুন'; reason.focus(); return; }
      run(b, r, 'cancel', supabase.rpc('serial_close', { p_id: r.id, p_status: 'cancelled', p_note: reason.value.trim() || null }));
    });
    box.append(cancelWrap, row);
    return box;
  }

  async function run(b, r, act, call) {
    if (busy.has(r.id)) return;
    busy.add(r.id);
    b.disabled = true;
    const go = async () => {
      const { error } = await call;
      busy.delete(r.id);
      if (error) {
        const key = Object.keys(ERRORS).find((k) => (error.message || '').includes(k));
        if (window.showToast) window.showToast(key ? ERRORS[key] : 'হয়নি, আবার চেষ্টা করুন', 'error');
        b.disabled = false;
        load(true);
        return;
      }
      const msgs = { start: 'প্রসেসিং শুরু হয়েছে, রোগী জানতে পেরেছেন', confirm: 'সিরিয়াল কনফার্ম হয়েছে', unreachable: 'অনুরোধ বন্ধ করা হয়েছে', cancel: 'অনুরোধ বাতিল করা হয়েছে', assign: 'প্রতিনিধিকে দেওয়া হয়েছে', release: 'মার্কেটে ফেরত দেওয়া হয়েছে, সব প্রতিনিধি জানবেন' };
      if (window.showToast) window.showToast(msgs[act], 'success');
      if (document.activeElement && list.contains(document.activeElement)) document.activeElement.blur();
      load(true);
    };
    if (window.SFLoading) await window.SFLoading.wrap(b, go, { label: 'হচ্ছে…' });
    else await go();
  }

  // ---------- ইভেন্ট ----------
  let t = null;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { state.q = q.value; render(); }, 200); });
  clinicSel.addEventListener('change', () => { state.clinic = clinicSel.value; render(); });
  doctorSel.addEventListener('change', () => { state.doctor = doctorSel.value; render(); });
  daysSel.addEventListener('change', () => { state.days = Number(daysSel.value) || 30; load(); });

  const wanted = new URLSearchParams(window.location.search).get('clinic');
  if (wanted) { state.clinic = wanted; state.chip = 'all'; }

  return {
    show() {
      load();
      clearInterval(timer);
      timer = setInterval(() => { if (document.visibilityState === 'visible' && root.offsetParent !== null) load(true); }, 30000);
    },
    hide() { clearInterval(timer); timer = null; },
  };
}
