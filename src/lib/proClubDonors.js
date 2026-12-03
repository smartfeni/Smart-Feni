// path: src/lib/proClubDonors.js
// ============================================================
// Pro ক্লাব ধাপ D: ব্লাড ডোনার (/pro/club/donors)। মেইনের DonorTab-এর বদলে Pro-র নিজস্ব ভিউ
// (DonorTab /my-club-এ অপরিবর্তিত)।
// - ক্লাব পেজে পাবলিক তালিকা সুইচ (clubs.show_blood_donors; চালুর আগে সম্মতির নিশ্চিতকরণ)
// - গ্রুপ-চিপ (সংখ্যাসহ), খোঁজা (নাম/ফোন/উপজেলা), এক চাপে কল
// - নতুন/এডিট বটম-শিটে; ফোন 01XXXXXXXXX করে সেভ (বাংলা অঙ্ক/+৮৮ চলবে)
// - একই নম্বর নিজের তালিকায় থাকলে আগেই থামে; অন্য ক্লাব/তালিকায় থাকলে (phone unique) পরিষ্কার বার্তা
//   (মেইনের upsert-এর বদলে insert: অন্যের এন্ট্রি বদলানোর চেষ্টা নেই)
// - status 'disabled' = অভিযোগে এডমিনের বন্ধ (submit_content_report); এখানে শুধু চিহ্ন দেখায়, বদলায় না
// - PDF/ছবি/Excel ডাউনলোড (donorExport.js, দেখানো তালিকা)
// অনুমতি: মালিক বা মডারেটরের manage_orders (RLS-ও একই)। সুইচ: মালিক বা can_edit_settings।
// ============================================================

import { supabase } from './supabase.js';
import { openSheet, proAsk } from './proSheet.js';
import { downloadDonorList } from './donorExport.js';

const GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const UPAZILAS = ['ফেনী সদর', 'ছাগলনাইয়া', 'দাগনভূঞা', 'পরশুরাম', 'ফুলগাজী', 'সোনাগাজী'];
const UPAZILA_BY_SLUG = { 'feni-sadar': 'ফেনী সদর', chhagalnaiya: 'ছাগলনাইয়া', daganbhuiyan: 'দাগনভূঞা', parshuram: 'পরশুরাম', fulgazi: 'ফুলগাজী', sonagazi: 'সোনাগাজী' };
const UPAZILA_EN = { 'ফেনী সদর': 'Feni Sadar', 'ছাগলনাইয়া': 'Chhagalnaiya', 'দাগনভূঞা': 'Daganbhuiyan', 'পরশুরাম': 'Parshuram', 'ফুলগাজী': 'Fulgazi', 'সোনাগাজী': 'Sonagazi' };
const isEn = () => !!(window.SFLang && window.SFLang.get() === 'en');
const COLS = 'id, name, phone, blood_group, upazila, club_id, status, created_at, disabled_at';

const CSS = `
.cpd { display:flex; flex-direction:column; gap:12px; }
.cpd-pub { display:flex; align-items:center; gap:12px; padding:12px 14px; border-radius:18px; background:#fff; box-shadow:0 2px 12px rgba(27,42,74,.07); cursor:pointer; }
.cpd-pub > span:first-child { flex:1; min-width:0; }
.cpd-pub b { display:block; font-size:14.5px; color:#1B2A4A; }
.cpd-pub small { display:block; font-size:12.5px; color:#6B7891; line-height:1.45; margin-top:2px; }
.cpd-sw { position:relative; width:52px; height:30px; flex:none; }
.cpd-sw input { position:absolute; inset:0; opacity:0; margin:0; cursor:pointer; }
.cpd-sw i { position:absolute; inset:0; border-radius:99px; background:#CBD5E1; transition:background .2s; pointer-events:none; }
.cpd-sw i::after { content:''; position:absolute; top:3px; left:3px; width:24px; height:24px; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(15,23,42,.25); transition:transform .2s; }
.cpd-sw input:checked + i { background:#16A34A; }
.cpd-sw input:checked + i::after { transform:translateX(22px); }
.cpd-sw input:disabled + i { opacity:.55; }
.cpd-sw input:focus-visible + i { outline:2px solid #FF6B35; outline-offset:2px; }
.cpd-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:44px; }
.cpd-top b { font-size:15px; color:#1B2A4A; }
.cpd-add { flex:none; min-height:44px; padding:0 14px; border-radius:14px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.cpd-chips { display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:2px 0; }
.cpd-chips::-webkit-scrollbar { display:none; }
.cpd-chip { flex:none; min-height:40px; padding:0 12px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; }
.cpd-chip[aria-pressed="true"] { background:#B42318; border-color:#B42318; color:#fff; }
.cpd-exp { display:flex; gap:6px; flex-wrap:wrap; }
.cpd-exp button { min-height:40px; padding:0 12px; border-radius:12px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.cpd-box { background:#fff; border-radius:18px; box-shadow:0 2px 12px rgba(27,42,74,.07); overflow:hidden; }
.cpd-row { display:flex; align-items:center; gap:10px; min-height:64px; padding:8px 10px 8px 14px; border-top:1px solid #F1F4F8; }
.cpd-box > .cpd-row:first-child { border-top:0; }
.cpd-main { flex:1; min-width:0; display:flex; align-items:center; gap:12px; border:0; background:none; padding:0; font:inherit; color:#1B2A4A; text-align:left; min-height:48px; }
button.cpd-main { cursor:pointer; }
.cpd-g { width:44px; height:44px; flex:0 0 44px; border-radius:50%; background:#FDECEC; color:#B42318; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:14px; }
.cpd-tx { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.cpd-tx b { font-size:14.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cpd-tx small { font-size:12.5px; color:#6B7891; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cpd-off { flex:none; font-size:11.5px; font-weight:700; padding:2px 8px; border-radius:999px; background:#F1F4F8; color:#5B6B86; }
.cpd-call { width:44px; height:44px; flex:none; border-radius:14px; background:#E7F6EC; color:#17703A; display:flex; align-items:center; justify-content:center; text-decoration:none; font-size:16px; }
.cpd-empty { background:#fff; border-radius:18px; padding:26px 16px; text-align:center; color:#6B7891; display:flex; flex-direction:column; align-items:center; gap:10px; }
.cpd-empty i { font-size:28px; color:#E7A3A3; }
.cpd-f { display:flex; flex-direction:column; gap:6px; }
.cpd-f label.lb, .cpd-f .lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; }
.cpd-f .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.cpd-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; }
.cpd-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
.cpd-gg { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; border-radius:14px; }
.cpd-gg.field-invalid { outline:2px solid #D14343; outline-offset:2px; }
.cpd-gg label { position:relative; }
.cpd-gg input { position:absolute; opacity:0; inset:0; margin:0; }
.cpd-gg span { display:flex; align-items:center; justify-content:center; min-height:46px; border-radius:12px; border:1.5px solid #E2E8F0; background:#fff; font-weight:800; font-size:15px; color:#1B2A4A; cursor:pointer; }
.cpd-gg input:checked + span { border-color:#B42318; background:#FDECEC; color:#B42318; }
.cpd-gg input:focus-visible + span { outline:2px solid #FF6B35; outline-offset:1px; }
.cpd-save { width:100%; min-height:50px; margin-top:12px; border-radius:16px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
.cpd-del { width:100%; min-height:46px; margin-top:6px; border-radius:14px; border:0; background:#FFF0EA; color:#B42318; font:inherit; font-weight:700; font-size:14.5px; cursor:pointer; }
.cpd-note { margin:6px 0 0; font-size:12.5px; color:#6B7891; line-height:1.5; }
`;

function injectStyle() {
  if (document.getElementById('cpdStyle')) return;
  const s = document.createElement('style');
  s.id = 'cpdStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
const nt = (e) => { e.setAttribute('data-no-i18n', ''); return e; };
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const toast = (m, t) => window.showToast && window.showToast(m, t || 'success');
function normPhone(v) {
  const d = String(v || '').replace(/[০-৯]/g, (c) => '০১২৩৪৫৬৭৮৯'.indexOf(c)).replace(/\D/g, '');
  return d.length >= 11 ? d.slice(-11) : d;
}
const okPhone = (p) => /^01[3-9]\d{8}$/.test(p);

// ctx: { club, canToggle }
export function mountClubDonors(root, ctx) {
  injectStyle();
  const club = ctx.club;
  const clubUpazila = UPAZILA_BY_SLUG[club.upajila] || null;
  let donors = null;
  let group = 'all';
  let q = '';

  root.textContent = '';
  const wrap = h('div', 'cpd');

  // ---- পাবলিক সুইচ ----
  const pub = h('label', 'cpd-pub');
  const pt = h('span');
  pt.appendChild(h('b', '', 'ক্লাব পেজে ডোনার তালিকা দেখান'));
  pt.appendChild(h('small', '', 'চালু থাকলে সবাই (লগইন ছাড়াও) নাম, গ্রুপ, উপজেলা ও ফোন নম্বর দেখবে এবং কল করতে পারবে।'));
  pub.appendChild(pt);
  const sw = h('span', 'cpd-sw');
  const swIn = h('input');
  swIn.type = 'checkbox';
  swIn.setAttribute('role', 'switch');
  swIn.setAttribute('aria-label', 'ক্লাব পেজে ডোনার তালিকা দেখান');
  swIn.checked = !!club.show_blood_donors;
  swIn.disabled = !ctx.canToggle;
  sw.appendChild(swIn);
  sw.appendChild(h('i'));
  pub.appendChild(sw);
  wrap.appendChild(pub);
  swIn.addEventListener('change', async () => {
    const want = swIn.checked;
    if (want) {
      swIn.checked = false;
      const ok = await proAsk({ title: 'ডোনার তালিকা পাবলিক করবেন?', msg: 'ক্লাব পেজে লগইন ছাড়া সবাই ডোনারদের নাম, গ্রুপ, উপজেলা ও ফোন নম্বর দেখবে। ডোনারদের সম্মতি নিয়েছেন তো?', yes: 'হ্যাঁ, চালু করুন', no: 'থাক' });
      if (!ok) return;
      swIn.checked = true;
    }
    swIn.disabled = true;
    const { data, error } = await supabase.from('clubs').update({ show_blood_donors: want }).eq('id', club.id).select('id');
    swIn.disabled = !ctx.canToggle;
    if (error || !data || !data.length) {
      swIn.checked = !want;
      toast('বদলানো যায়নি: ' + (error && error.code !== '42501' ? error.message : 'অনুমতি নেই'), 'error');
      return;
    }
    club.show_blood_donors = want;
    toast(want ? 'ক্লাব পেজে ডোনার তালিকা চালু ✓' : 'ক্লাব পেজে ডোনার তালিকা বন্ধ ✓');
  });

  const top = h('div', 'cpd-top');
  const total = h('b');
  top.appendChild(total);
  const add = h('button', 'cpd-add');
  add.type = 'button';
  add.appendChild(h('i', 'fas fa-plus'));
  add.appendChild(document.createTextNode(' নতুন ডোনার'));
  add.addEventListener('click', () => openForm(null));
  top.appendChild(add);
  wrap.appendChild(top);

  const search = h('input', 'cpd-in');
  search.type = 'search';
  search.placeholder = 'নাম, নম্বর বা উপজেলা দিয়ে খুঁজুন';
  search.setAttribute('aria-label', 'ডোনার খুঁজুন');
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); paint(); });
  wrap.appendChild(search);
  const chips = h('div', 'cpd-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'রক্তের গ্রুপ');
  wrap.appendChild(chips);
  const exp = h('div', 'cpd-exp');
  wrap.appendChild(exp);
  const list = h('div', 'cpd');
  wrap.appendChild(list);
  root.appendChild(wrap);

  const visible = () => {
    const qd = normPhone(q);
    return (donors || []).filter((d) => (group === 'all' || d.blood_group === group) && (!q
      || String(d.name || '').toLowerCase().includes(q)
      || (qd.length >= 3 && String(d.phone || '').replace(/\D/g, '').includes(qd))
      || String(d.upazila || '').toLowerCase().includes(q)));
  };

  function paintChips() {
    chips.textContent = '';
    const all = donors || [];
    total.textContent = donors ? 'মোট ' + bn(all.length) + ' জন ডোনার' : '';
    [['all', 'সব']].concat(GROUPS.map((g) => [g, g])).forEach(([k, l]) => {
      const n = k === 'all' ? all.length : all.filter((d) => d.blood_group === k).length;
      if (k !== 'all' && !n && group !== k) return;
      // গ্রুপ-চিপ অনুবাদের বাইরে, তাই সংখ্যা ভাষা দেখে বসে
      const b = h('button', 'cpd-chip', donors ? l + ' ' + (k !== 'all' && isEn() ? n : bn(n)) : l);
      if (k !== 'all') b.setAttribute('data-no-i18n', '');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(group === k));
      b.addEventListener('click', () => { group = k; paintChips(); paint(); });
      chips.appendChild(b);
    });
  }

  function paintExport() {
    exp.textContent = '';
    if (!donors || !donors.length) return;
    [['pdf', 'fa-file-pdf', 'PDF'], ['png', 'fa-image', 'ছবি'], ['xlsx', 'fa-file-excel', 'Excel']].forEach(([fmt, ic, l]) => {
      const b = h('button');
      b.type = 'button';
      b.appendChild(h('i', 'fas ' + ic));
      b.appendChild(document.createTextNode(' ' + l));
      b.addEventListener('click', async () => {
        const rows = visible().filter((d) => d.status === 'active');
        if (!rows.length) { toast('ডাউনলোডের মতো কেউ নেই', 'error'); return; }
        const run = async () => {
          try {
            const r = await downloadDonorList(fmt, rows, club.name || '');
            toast(r && r.where === 'native' ? 'ফাইল সেভ হয়েছে: Documents/SmartFeni/' + r.filename : 'ডাউনলোড শুরু হয়েছে ✓');
          } catch (e) {
            toast('ডাউনলোড হয়নি: ' + ((e && e.message) || 'আবার চেষ্টা করুন'), 'error');
          }
        };
        if (window.SFLoading) await window.SFLoading.wrap(b, run, { label: 'তৈরি হচ্ছে…' });
        else await run();
      });
      exp.appendChild(b);
    });
  }

  function row(d) {
    const r = h('div', 'cpd-row');
    const main = h('button', 'cpd-main');
    main.type = 'button';
    main.addEventListener('click', () => openForm(d));
    main.appendChild(nt(h('span', 'cpd-g', d.blood_group || '?')));
    const tx = h('span', 'cpd-tx');
    tx.appendChild(nt(h('b', '', d.name || '')));
    tx.appendChild(nt(h('small', '', [d.phone, d.upazila].filter(Boolean).join(' · '))));
    main.appendChild(tx);
    if (d.status !== 'active') main.appendChild(h('span', 'cpd-off', 'অভিযোগে বন্ধ'));
    r.appendChild(main);
    if (d.phone) {
      const c = h('a', 'cpd-call');
      c.href = 'tel:' + String(d.phone).replace(/[^\d+]/g, '');
      c.setAttribute('aria-label', 'কল করুন');
      c.appendChild(h('i', 'fas fa-phone'));
      r.appendChild(c);
    }
    return r;
  }

  function paint() {
    list.textContent = '';
    if (!donors) { list.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : ''); return; }
    const rows = visible();
    if (!rows.length) {
      const e = h('div', 'cpd-empty');
      e.appendChild(h('i', 'fas fa-droplet'));
      e.appendChild(h('span', '', donors.length ? 'কোনো ডোনার মেলেনি' : 'এখনো কোনো ডোনার যোগ করা হয়নি'));
      list.appendChild(e);
      return;
    }
    const box = h('div', 'cpd-box');
    rows.forEach((d) => box.appendChild(row(d)));
    list.appendChild(box);
  }

  function sortList() {
    donors.sort((a, b) => GROUPS.indexOf(a.blood_group) - GROUPS.indexOf(b.blood_group) || String(a.name || '').localeCompare(String(b.name || ''), 'bn'));
  }

  async function load() {
    const { data, error } = await supabase.from('manual_blood_donors').select(COLS).eq('club_id', club.id);
    if (error) { donors = donors || []; toast('ডোনার তালিকা আনা যায়নি, আবার চেষ্টা করুন', 'error'); }
    else donors = data || [];
    sortList();
    paintChips();
    paintExport();
    paint();
  }

  function repaintAll() { sortList(); paintChips(); paintExport(); paint(); }

  // ---------- নতুন/এডিট শিট ----------
  function openForm(d) {
    const isNew = !d;
    const uid = 'cpd' + Date.now();
    const f = h('form', 'cpd-f');
    f.noValidate = true;
    const errBox = (id, text) => {
      const e = h('div', 'field-error-msg');
      e.dataset.errorFor = id;
      e.setAttribute('role', 'alert');
      e.appendChild(h('i', 'fas fa-circle-exclamation'));
      e.appendChild(h('span', '', text));
      return e;
    };
    const label = (text, forId, req) => {
      const l = h('label', 'lb', text);
      if (forId) l.htmlFor = forId;
      if (req) l.appendChild(h('i', 'required-mark', '*'));
      f.appendChild(l);
    };

    const nm = nt(h('input', 'cpd-in'));
    nm.id = uid + 'n';
    nm.maxLength = 80;
    nm.required = true;
    nm.value = d ? d.name || '' : '';
    label('ডোনারের নাম', nm.id, true);
    f.appendChild(nm);
    f.appendChild(errBox(nm.id, 'নাম দিন'));

    const ph = h('input', 'cpd-in');
    ph.id = uid + 'p';
    ph.type = 'tel';
    ph.inputMode = 'numeric';
    ph.maxLength = 20;
    ph.placeholder = '01XXXXXXXXX';
    ph.required = true;
    ph.value = d ? d.phone || '' : '';
    label('ফোন নম্বর', ph.id, true);
    f.appendChild(ph);
    const phErr = errBox(ph.id, 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)');
    f.appendChild(phErr);

    const gl = h('span', 'lb', 'রক্তের গ্রুপ');
    gl.id = uid + 'gl';
    gl.appendChild(h('i', 'required-mark', '*'));
    f.appendChild(gl);
    const gg = h('div', 'cpd-gg');
    gg.setAttribute('role', 'radiogroup');
    gg.setAttribute('aria-labelledby', gl.id);
    GROUPS.forEach((g) => {
      const l = h('label');
      const r = h('input');
      r.type = 'radio';
      r.name = uid + 'g';
      r.value = g;
      r.checked = !!(d && d.blood_group === g);
      r.addEventListener('change', () => { gg.classList.remove('field-invalid'); gErr.classList.remove('show'); });
      l.appendChild(r);
      l.appendChild(nt(h('span', '', g)));
      gg.appendChild(l);
    });
    f.appendChild(gg);
    const gErr = errBox(uid + 'gx', 'রক্তের গ্রুপ বাছুন');
    f.appendChild(gErr);

    const up = h('select', 'cpd-in');
    up.id = uid + 'u';
    // উপজেলার নাম ধরা টেমপ্লেট নয়: ভাষা দেখে নিজেই লেখা বাছে
    const o0 = clubUpazila
      ? nt(h('option', '', isEn() ? "Club's upazila (" + (UPAZILA_EN[clubUpazila] || clubUpazila) + ')' : 'ক্লাবের উপজেলা (' + clubUpazila + ')'))
      : h('option', '', 'উপজেলা বাছুন');
    o0.value = '';
    up.appendChild(o0);
    UPAZILAS.forEach((u) => { const o = h('option', '', u); o.value = u; up.appendChild(o); });
    if (d && d.upazila) {
      if (!UPAZILAS.includes(d.upazila)) { const o = nt(h('option', '', d.upazila)); o.value = d.upazila; up.appendChild(o); }
      up.value = d.upazila;
    }
    label('উপজেলা', up.id, false);
    f.appendChild(up);

    if (d && d.status !== 'active') f.appendChild(h('p', 'cpd-note', 'অভিযোগের কারণে এডমিন এই ডোনারকে তালিকা থেকে সাময়িক সরিয়েছেন। আবার চালু করতে হেল্পলাইনে যোগাযোগ করুন।'));

    const save = h('button', 'cpd-save', isNew ? 'ডোনার যোগ করুন' : 'পরিবর্তন সেভ করুন');
    save.type = 'submit';
    f.appendChild(save);
    let del = null;
    if (!isNew) {
      del = h('button', 'cpd-del', 'এই ডোনারকে মুছুন');
      del.type = 'button';
      f.appendChild(del);
    }
    const sheet = openSheet({ title: isNew ? 'নতুন ডোনার' : 'ডোনারের তথ্য', body: f });

    if (del) del.addEventListener('click', async () => {
      sheet.close();
      const ok = await proAsk({ title: 'ডোনার মুছবেন?', msg: (d.name || '') + ' আপনার ক্লাবের ডোনার তালিকা থেকে বাদ যাবেন।', yes: 'মুছে ফেলুন', no: 'থাক', danger: true });
      if (!ok) return;
      const { error } = await supabase.from('manual_blood_donors').delete().eq('id', d.id);
      if (error) { toast('মোছা যায়নি: ' + (error.code === '42501' ? 'অনুমতি নেই' : error.message), 'error'); return; }
      donors = donors.filter((x) => x.id !== d.id);
      repaintAll();
      toast('ডোনার মুছে ফেলা হয়েছে');
    });

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      let ok = window.SFValidateForm ? window.SFValidateForm(f) : true;
      const phone = normPhone(ph.value);
      if (ph.value.trim() && !okPhone(phone)) {
        ph.classList.add('field-invalid');
        phErr.classList.add('show');
        if (ok) ph.focus();
        ok = false;
      }
      const g = (f.querySelector('input[type=radio]:checked') || {}).value;
      if (!g) {
        gg.classList.add('field-invalid');
        gErr.classList.add('show');
        if (ok) gg.querySelector('input').focus();
        ok = false;
      }
      if (!ok) { toast('লাল চিহ্নিত ঘরগুলো ঠিক করুন', 'error'); return; }
      const dup = (donors || []).find((x) => x.id !== (d && d.id) && normPhone(x.phone) === phone);
      if (dup) {
        ph.classList.add('field-invalid');
        toast('এই নম্বর আপনার তালিকায় আগেই আছে (' + (dup.name || '') + ')', 'error');
        ph.focus();
        return;
      }
      const run = async () => {
        const rowData = { name: nm.value.trim(), phone, blood_group: g, upazila: up.value || clubUpazila };
        const qy = isNew
          ? supabase.from('manual_blood_donors').insert({ ...rowData, club_id: club.id, status: 'active', source: 'club-owner' }).select(COLS).single()
          : supabase.from('manual_blood_donors').update(rowData).eq('id', d.id).select(COLS).single();
        const { data, error } = await qy;
        if (error || !data) {
          if (error && error.code === '23505') {
            ph.classList.add('field-invalid');
            toast('এই নম্বর আগে থেকেই স্মার্ট ফেনীর ডোনার তালিকায় আছে (অন্য ক্লাব বা নিজে নিবন্ধিত)', 'error');
          } else toast('সেভ হয়নি: ' + (error && error.code === '42501' ? 'অনুমতি নেই' : (error ? error.message : 'আবার চেষ্টা করুন')), 'error');
          return;
        }
        if (isNew) donors.push(data);
        else donors = donors.map((x) => (x.id === data.id ? data : x));
        repaintAll();
        sheet.close();
        toast(isNew ? 'ডোনার যোগ হয়েছে ✓' : 'পরিবর্তন সেভ হয়েছে ✓');
      };
      if (window.SFLoading) await window.SFLoading.wrap(save, run, { label: 'সেভ হচ্ছে…' });
      else await run();
    });
  }

  paintChips();
  paint();
  load();
  return { reload: load };
}
