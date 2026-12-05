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
// অ্যাডমিন কল করে ডাক্তার ঠিক করেন (RPC serial_assign_chamber, দরকারে দিনও বদলায়), তারপর বাকিটা আগের মতো।
// ডাক্তার ঠিক না হলে কনফার্ম বন্ধ (DB-তেও doctor_required)।
// ============================================================

import { supabase } from './supabase.js';
import { isUrgentText } from './serialUrgent.js';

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
  doctor_required: 'আগে ডাক্তার ঠিক করুন',
  chamber_not_found: 'এই চেম্বার এখন প্রকাশিত নেই, অন্যটা বেছে নিন',
  invalid_date: 'দিনটি আজ থেকে ১৪ দিনের মধ্যে হতে হবে',
};
const isHelp = (r) => r.request_kind === 'general';
const needsDoctor = (r) => isHelp(r) && !r.chamber_id;
// ডাক্তার বাছাইয়ের তালিকা (প্রকাশিত চেম্বার + ডাক্তার + স্পেশালিটির নাম), একবারই লোড
let chamberListP = null;
function loadChamberList() {
  if (!chamberListP) {
    chamberListP = Promise.all([
      supabase.from('doctor_chambers').select('id, place_name, upazila, doctors!inner(name_bn, specialties, status)').eq('status', 'published').eq('doctors.status', 'published').limit(2000),
      supabase.from('specialties').select('slug, name_bn'),
    ]).then(([c, sp]) => {
      if (c.error) throw c.error;
      const spName = {};
      (sp.data || []).forEach((x) => { spName[x.slug] = x.name_bn; });
      return (c.data || []).map((x) => {
        const specs = ((x.doctors && x.doctors.specialties) || []).map((k) => spName[k] || '').filter(Boolean).join(', ');
        const label = (x.doctors ? x.doctors.name_bn : 'ডাক্তার') + (specs ? ' (' + specs + ')' : '') + ' — ' + (x.place_name || '');
        return { id: x.id, label, key: label.toLowerCase() };
      }).sort((a, b) => a.label.localeCompare(b.label, 'bn'));
    }).catch((e) => { chamberListP = null; throw e; });
  }
  return chamberListP;
}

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
const isAdminOwned = (r) => !(r.clinic_id && repClinics.has(r.clinic_id));
function isLate(r) {
  if (!isOpen(r)) return false;
  if (r.admin_notified_at && !isAdminOwned(r)) return true;
  return hoursSince(r.status === 'processing' ? (r.processing_at || r.created_at) : r.created_at) >= LATE_HRS;
}

export function mountConsoleSerials(root, opts = {}) {
  const state = { chip: 'open', clinic: '', doctor: '', days: 30, q: '', rows: [], names: {}, chambers: {} };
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
      .select('id, request_kind, doctor_id, chamber_id, clinic_id, doctor_name, clinic_name, requested_date, status, patient_name, patient_phone, problem, serial_no, rep_note, handled_by, created_at, first_notified_at, last_reminder_at, reminder_count, admin_notified_at, processing_at, closed_at, scrubbed_at')
      .or('created_at.gte.' + since + ',status.in.(pending,processing)')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase.from('clinic_reps').select('clinic_id').eq('is_active', true).eq('receives_serials', true)]);
    if (my !== seq) return;
    if (!reps.error) repClinics = new Set((reps.data || []).map((x) => x.clinic_id));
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
        const o = el('option', '', (x.late ? '⚠ ' : '') + x.name + (x.open ? ' (' + bn(x.open) + ' চলমান)' : ''));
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
    if (a && list.contains(a) && a.tagName === 'INPUT') return;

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
      if (isOpen(x) && isOpen(y)) return new Date(x.created_at) - new Date(y.created_at); // চলমান: পুরনো আগে
      return new Date(y.created_at) - new Date(x.created_at);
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
    main.appendChild(el('div', 'csr-doc', needsDoctor(r) ? 'ডাক্তার এখনো ঠিক হয়নি' : (r.doctor_name || 'ডাক্তার')));
    main.appendChild(el('div', 'csr-sub', (r.clinic_name || '—') + ' · ' + dayLabel(r.requested_date)));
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
      if (r.patient_phone) {
        const call = el('button', 'csr-call');
        call.type = 'button';
        call.appendChild(el('i', 'fas fa-phone'));
        call.appendChild(document.createTextNode(bn(r.patient_phone)));
        call.addEventListener('click', () => { window.location.href = 'tel:' + String(r.patient_phone).replace(/[^\d+]/g, ''); });
        line.appendChild(call);
      }
      pt.appendChild(line);
      if (r.problem) pt.appendChild(el('div', 'csr-problem', r.problem));
      if (isUrgentText(r.problem)) pt.appendChild(el('div', 'csr-urgent', '⚠️ রোগী জরুরি লক্ষণের কথা লিখেছেন। আগে কল করে অবস্থা জানুন; দরকার হলে ৯৯৯ বা হাসপাতালে যেতে বলুন।'));
    } else {
      pt.appendChild(el('div', 'csr-problem', '৩০ দিন পার হওয়ায় রোগীর তথ্য মুছে গেছে'));
    }
    c.appendChild(pt);
    if (isOpen(r) && needsDoctor(r)) c.appendChild(assignBox(r, false));
    else if (isOpen(r)) {
      c.appendChild(chamberBox(r));
      if (isHelp(r) && opts.canAct) c.appendChild(assignBox(r, true));
    }

    const info = el('div', 'csr-info');
    if (isHelp(r)) info.appendChild(el('span', 'csr-pill help', 'ডাক্তার সাজেস্ট চাই'));
    else if (isAdminOwned(r)) info.appendChild(el('span', 'csr-pill adm', 'অ্যাডমিনের দায়িত্বে (প্রতিনিধি নেই)'));
    if (r.serial_no) info.appendChild(el('span', 'csr-pill ok', 'সিরিয়াল নং ' + bn(r.serial_no)));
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
      [isAdminOwned(r) ? 'অ্যাডমিনকে জানানো' : 'ক্লিনিককে জানানো', r.first_notified_at],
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
      b.appendChild(document.createTextNode(bn(phone)));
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

  // ডাক্তার সাজেস্ট অনুরোধে ডাক্তার/চেম্বার বাছাই (সার্চ করে), দরকারে দিনও বদলানো যায়
  function assignBox(r, change) {
    const box = el('div', 'csr-assign');
    if (!opts.canAct) { box.appendChild(el('div', 'csr-ch-none', 'ডাক্তার এখনো ঠিক হয়নি')); return box; }
    const body = el('div', 'csr-form');
    if (change) {
      const t = el('button', 'csr-tl-btn');
      t.type = 'button';
      t.setAttribute('aria-expanded', 'false');
      t.appendChild(el('span', '', 'অন্য ডাক্তার বাছাই করুন'));
      t.appendChild(el('i', 'fas fa-chevron-down'));
      body.hidden = true;
      t.addEventListener('click', () => { const o = body.hidden; body.hidden = !o; t.setAttribute('aria-expanded', String(o)); if (o) fill(); });
      box.appendChild(t);
    } else {
      box.appendChild(el('div', 'csr-ch-head', '🩺 রোগীর সমস্যা শুনে ডাক্তার ঠিক করুন'));
    }
    const l1 = el('label', '', 'ডাক্তার খুঁজুন (নাম, স্পেশালিটি বা চেম্বার)');
    const qi = el('input'); qi.type = 'search'; qi.placeholder = 'যেমন: মেডিসিন, শিশু, ম্যাক্স';
    const sel = el('select'); sel.size = 6; sel.className = 'csr-assign-list';
    const l2 = el('label', '', 'দিন');
    const ds = el('select');
    const keep = el('option', '', 'রোগীর চাওয়া দিন: ' + dayLabel(r.requested_date)); keep.value = ''; ds.appendChild(keep);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    const base = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
    for (let i = 0; i < 15; i++) {
      const v = new Date(base + i * 86400000).toISOString().slice(0, 10);
      if (v === r.requested_date) continue;
      const o = el('option', '', dayLabel(v)); o.value = v; ds.appendChild(o);
    }
    body.append(l1, qi, sel, l2, ds);
    const go = el('button', 'csr-btn primary', 'এই ডাক্তার ঠিক করুন');
    go.type = 'button';
    body.appendChild(go);
    box.appendChild(body);

    let all = [];
    let loaded = false;
    const paint = () => {
      const k = qi.value.trim().toLowerCase();
      const rows = (k ? all.filter((x) => x.key.includes(k)) : all).slice(0, 80);
      sel.replaceChildren(...rows.map((x) => { const o = el('option', '', x.label); o.value = x.id; return o; }));
      if (!rows.length) { const o = el('option', '', 'কিছু মেলেনি'); o.disabled = true; sel.appendChild(o); }
    };
    async function fill() {
      if (loaded) return;
      loaded = true;
      sel.replaceChildren(el('option', '', 'লোড হচ্ছে…'));
      try { all = await loadChamberList(); paint(); } catch (_) { loaded = false; sel.replaceChildren(el('option', '', 'লোড করা যায়নি, আবার খুলুন')); }
    }
    let t = null;
    qi.addEventListener('input', () => { clearTimeout(t); t = setTimeout(paint, 150); });
    go.addEventListener('click', () => {
      if (!sel.value) { if (window.showToast) window.showToast('তালিকা থেকে একজন ডাক্তার বেছে নিন', 'error'); sel.focus(); return; }
      run(go, r, 'assign', supabase.rpc('serial_assign_chamber', { p_id: r.id, p_chamber: sel.value, p_date: ds.value || null }));
    });
    if (!change) fill();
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
    } else if (needsDoctor(r)) {
      box.appendChild(el('div', 'csr-ch-none', 'রোগীর সাথে কথা বলে উপরে ডাক্তার ঠিক করুন, তারপর সিরিয়াল কনফার্ম করা যাবে'));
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
      const msgs = { assign: 'ডাক্তার ঠিক করা হয়েছে। এখন চেম্বারে কল করে সিরিয়াল নিন', start: 'প্রসেসিং শুরু হয়েছে, রোগী জানতে পেরেছেন', confirm: 'সিরিয়াল কনফার্ম হয়েছে', unreachable: 'অনুরোধ বন্ধ করা হয়েছে', cancel: 'অনুরোধ বাতিল করা হয়েছে' };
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
