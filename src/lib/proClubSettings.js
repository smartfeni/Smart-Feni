// path: src/lib/proClubSettings.js
// ============================================================
// Pro ক্লাব ধাপ F: সেটিংস (/pro/club/settings)। মেইনের ProfileEditTab / ModeratorsTab /my-club-এ অপরিবর্তিত।
// - পাবলিকে দেখান (clubs.is_published): লোগো+কভার না থাকলে কী বাকি তা দেখায় (DB guard_club_publish-ও একই নিয়ম)
// - ছবি: কভার+লোগো প্রিভিউ; বাছলেই ছোট করে আপলোড (প্রগ্রেস+অটো রিট্রাই) ও সাথে সাথে সেভ
// - তথ্য ভাগে ভাগে (প্রতিটা আলাদা শিটে, শুধু নিজের ঘর সেভ):
//     পরিচিতি (ট্যাগলাইন, বিবরণ, প্রতিষ্ঠার সাল) · যোগাযোগ (ফোন, ফেসবুক) · ঠিকানা ও ম্যাপ লিংক
// - মডারেটর (শুধু মালিক): তালিকা, শিটে অনুমতির সুইচ (সাথে সাথে সেভ), সরানো;
//   পুরো ১১ সংখ্যার নম্বরে খুঁজে যোগ (owner_find_user_by_phone, আংশিক মিল নয়)
// ============================================================

import { supabase } from './supabase.js';
import { openSheet, proAsk } from './proSheet.js';
import { compressImage } from './imageCompress.js';
import { uploadWithRetry } from './uploadWithRetry.js';
import { authHeader } from './authToken.js';
import { isMapUrl } from './mapLinks.js';

const CSS = `
.cs { display:flex; flex-direction:column; gap:12px; }
.cs-card { background:#fff; border-radius:18px; box-shadow:0 2px 12px rgba(27,42,74,.07); overflow:hidden; }
.cs-sec { font-size:12.5px; font-weight:800; color:#6B7891; letter-spacing:.02em; margin:6px 4px -4px; }
.cs-pub { display:flex; align-items:center; gap:12px; padding:12px 14px; cursor:pointer; }
.cs-pub > span:first-child { flex:1; min-width:0; }
.cs-pub b { display:block; font-size:14.5px; color:#1B2A4A; }
.cs-pub small { display:block; font-size:12.5px; color:#6B7891; line-height:1.45; margin-top:2px; }
.cs-miss { margin:0 14px 12px; padding:9px 12px; border-radius:12px; background:#FFF7E6; color:#92400E; font-size:12.5px; font-weight:600; line-height:1.5; }
.cs-sw { position:relative; width:52px; height:30px; flex:none; }
.cs-sw input { position:absolute; inset:0; opacity:0; margin:0; cursor:pointer; }
.cs-sw i { position:absolute; inset:0; border-radius:99px; background:#CBD5E1; transition:background .2s; pointer-events:none; }
.cs-sw i::after { content:''; position:absolute; top:3px; left:3px; width:24px; height:24px; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(15,23,42,.25); transition:transform .2s; }
.cs-sw input:checked + i { background:#16A34A; }
.cs-sw input:checked + i::after { transform:translateX(22px); }
.cs-sw input:disabled + i { opacity:.55; }
.cs-sw input:focus-visible + i { outline:2px solid #FF6B35; outline-offset:2px; }
.cs-cover { position:relative; height:150px; background:linear-gradient(135deg,#1B2A4A,#34507F); }
.cs-cover img { width:100%; height:100%; object-fit:cover; display:block; }
.cs-cover .ph { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:#AFC0DA; font-size:13px; font-weight:600; gap:8px; }
.cs-logo { position:absolute; left:14px; bottom:-34px; width:76px; height:76px; border-radius:20px; background:#fff; border:3px solid #fff; box-shadow:0 4px 14px rgba(15,23,42,.18); overflow:hidden; display:flex; align-items:center; justify-content:center; color:#FF6B35; font-size:26px; }
.cs-logo img { width:100%; height:100%; object-fit:cover; }
.cs-imgacts { display:flex; justify-content:flex-end; gap:8px; padding:10px 12px 12px 100px; flex-wrap:wrap; }
.cs-imgacts button { min-height:42px; padding:0 12px; border-radius:12px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-weight:700; font-size:13px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.cs-name { padding:2px 14px 12px; }
.cs-name b { display:block; font-size:16px; color:#1B2A4A; }
.cs-name small { font-size:12px; color:#94A3B8; }
.cs-row { width:100%; display:flex; align-items:center; gap:12px; min-height:64px; padding:10px 14px; border:0; border-top:1px solid #F1F4F8; background:#fff; font:inherit; color:#1B2A4A; text-align:left; cursor:pointer; }
.cs-card > .cs-row:first-child { border-top:0; }
.cs-ic { width:40px; height:40px; flex:0 0 40px; border-radius:12px; background:#FFF0EA; color:#FF6B35; display:flex; align-items:center; justify-content:center; overflow:hidden; }
.cs-ic img { width:100%; height:100%; object-fit:cover; }
.cs-ic.round { border-radius:50%; }
.cs-tx { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.cs-tx b { font-size:14.5px; }
.cs-tx small { font-size:12.5px; color:#6B7891; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cs-tx small.miss { color:#B45309; }
.cs-chev { color:#B0BCCB; font-size:13px; }
.cs-add { width:100%; min-height:52px; border:0; border-top:1px solid #F1F4F8; background:#fff; color:#FF6B35; font:inherit; font-weight:700; font-size:14.5px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; }
.cs-empty { padding:16px 14px; color:#6B7891; font-size:13.5px; text-align:center; }
.cs-f { display:flex; flex-direction:column; gap:6px; }
.cs-lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; display:flex; justify-content:space-between; gap:8px; }
.cs-lb small { font-weight:600; color:#94A3B8; }
.cs-lb .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.cs-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; resize:vertical; }
.cs-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
.cs-hint { margin:0; font-size:12.5px; color:#6B7891; line-height:1.5; }
.cs-save { width:100%; min-height:50px; margin-top:12px; border-radius:16px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
.cs-del { width:100%; min-height:46px; margin-top:6px; border-radius:14px; border:0; background:#FFF0EA; color:#B42318; font:inherit; font-weight:700; font-size:14.5px; cursor:pointer; }
.cs-perm { display:flex; align-items:center; gap:12px; min-height:56px; padding:6px 0; border-top:1px solid #F1F4F8; cursor:pointer; }
.cs-perm > span:first-child { flex:1; min-width:0; }
.cs-perm b { display:block; font-size:14px; color:#1B2A4A; }
.cs-perm small { display:block; font-size:12.5px; color:#6B7891; line-height:1.4; }
.cs-who { display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:14px; background:#F8FAFC; }
.cs-srch { display:flex; gap:8px; }
.cs-srch .cs-in { flex:1; }
.cs-srch button { flex:none; min-height:48px; padding:0 16px; border-radius:14px; border:0; background:#1B2A4A; color:#fff; font:inherit; font-weight:700; cursor:pointer; }
`;

function injectStyle() {
  if (document.getElementById('csStyle')) return;
  const s = document.createElement('style');
  s.id = 'csStyle';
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
const isEn = () => !!(window.SFLang && window.SFLang.get() === 'en');
const bn = (n) => (isEn() ? String(n) : String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]));
const toast = (m, t) => window.showToast && window.showToast(m, t || 'success');
const enDigits = (v) => String(v || '').replace(/[০-৯]/g, (c) => '০১২৩৪৫৬৭৮৯'.indexOf(c));
const errText = (e) => (e && e.code === '42501' ? 'অনুমতি নেই' : (e && e.message) || 'আবার চেষ্টা করুন');

// টেক্সট থেকে প্রথম লিংক; গুগল ম্যাপের না হলে null (মেইনের নিয়মই)
function pickMapLink(raw) {
  const m = (raw || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  const url = m[0].replace(/[)\].,;!?।]+$/u, '');
  return isMapUrl(url) ? url : null;
}
function pickFacebook(raw) {
  let v = String(raw || '').trim();
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  try {
    const host = new URL(v).hostname.replace(/^www\.|^m\.|^web\./, '');
    return /^(facebook\.com|fb\.com|fb\.me)$/.test(host) ? v : null;
  } catch (e) { return null; }
}

function sw(labelText, checked) {
  const s = h('span', 'cs-sw');
  const i = h('input');
  i.type = 'checkbox';
  i.setAttribute('role', 'switch');
  i.setAttribute('aria-label', labelText);
  i.checked = !!checked;
  s.appendChild(i);
  s.appendChild(h('i'));
  return [s, i];
}
function avatar(url, cls, icon) {
  const a = h('span', cls);
  if (url) {
    const im = h('img');
    im.src = url;
    im.alt = '';
    im.loading = 'lazy';
    im.onerror = () => { im.remove(); a.appendChild(h('i', 'fas ' + icon)); };
    a.appendChild(im);
  } else a.appendChild(h('i', 'fas ' + icon));
  return a;
}

const PERMS = [
  ['can_edit_listings', 'পোস্ট ও ঘোষণা দিতে/এডিট করতে পারবে', 'পোস্ট এডিট'],
  ['can_delete_listings', 'পোস্ট ও ঘোষণা মুছতে পারবে', 'পোস্ট মোছা'],
  ['can_manage_orders', 'সদস্য, জয়েন রিকোয়েস্ট, ডোনার ও ইনবক্স দেখবে', 'সদস্য ম্যানেজ'],
  ['can_edit_settings', 'ক্লাবের তথ্য, ছবি ও সদস্য-নোটিফিকেশন', 'সেটিংস'],
];

// ctx: { club, isOwner, myId, onChange(club) }
export function mountClubSettings(root, ctx) {
  injectStyle();
  const club = ctx.club;
  let mods = null;
  let profs = new Map();

  root.textContent = '';
  const wrap = h('div', 'cs');
  root.appendChild(wrap);
  const changed = () => ctx.onChange && ctx.onChange(club);

  async function saveClub(patch) {
    // ডিসে ২০২৬: আইডি না থাকলে "undefined" দিয়ে আপডেট নয় (ClubPro ensureClubId/ctx.clubId থেকে আবার নেওয়া)
    if (!club.id && ctx.getClubId) club.id = ctx.getClubId();
    if (!club.id) return { message: 'ক্লাব খুঁজে পাওয়া যায়নি, পেজটা একবার রিফ্রেশ করুন' };
    const { data, error } = await supabase.from('clubs').update(patch).eq('id', club.id).select('id');
    if (error || !data || !data.length) return error || { code: '42501' };
    Object.assign(club, patch);
    changed();
    return null;
  }

  // ---------- পাবলিক ----------
  const pubCard = h('div', 'cs-card');
  const pub = h('label', 'cs-pub');
  const pt = h('span');
  pt.appendChild(h('b', '', 'ক্লাব পাবলিকে দেখান'));
  const pubSt = h('small');
  pt.appendChild(pubSt);
  pub.appendChild(pt);
  const [pubSw, pubIn] = sw('ক্লাব পাবলিকে দেখান', club.is_published);
  pub.appendChild(pubSw);
  pubCard.appendChild(pub);
  const miss = nt(h('p', 'cs-miss'));
  pubCard.appendChild(miss);
  const missingList = () => [[!club.logo_image, 'লোগো'], [!club.cover_image, 'কভার ছবি']].filter((x) => x[0]).map((x) => x[1]);
  function paintPub() {
    pubIn.checked = !!club.is_published;
    pubSt.textContent = club.is_published ? 'এখন সবাই ক্লাব পেজ দেখতে পাচ্ছে ✓' : 'এখন পাবলিকে লুকানো';
    const m = missingList();
    miss.hidden = !!club.is_published || !m.length;
    // আইটেমের নাম জোড়া লেখা: টেমপ্লেট নয়, ভাষা দেখে নিজেই লেখে
    miss.textContent = isEn()
      ? 'Add before publishing: ' + m.map((x) => (x === 'লোগো' ? 'logo' : 'cover photo')).join(', ')
      : 'পাবলিক করতে আগে যোগ করুন: ' + m.join(', ');
  }
  pubIn.addEventListener('change', async () => {
    const want = pubIn.checked;
    if (want && missingList().length) { pubIn.checked = false; paintPub(); miss.hidden = false; toast('আগে লোগো ও কভার ছবি দিন', 'error'); return; }
    if (!want) {
      pubIn.checked = true;
      const ok = await proAsk({ title: 'ক্লাব লুকাবেন?', msg: 'ক্লাব পেজ, পোস্ট ও ডোনার তালিকা সাধারণ ইউজাররা আর দেখবে না।', yes: 'হ্যাঁ, লুকান', no: 'থাক', danger: true });
      if (!ok) return;
      pubIn.checked = false;
    }
    pubIn.disabled = true;
    const err = await saveClub({ is_published: want });
    pubIn.disabled = false;
    if (err) {
      const m = /PUBLISH_INCOMPLETE/.test(err.message || '');
      toast(m ? 'আগে লোগো ও কভার ছবি দিন' : 'বদলানো যায়নি: ' + errText(err), 'error');
    } else toast(want ? 'ক্লাব এখন পাবলিকে দেখা যাবে ✓' : 'ক্লাব পাবলিক থেকে লুকানো হলো');
    paintPub();
  });
  wrap.appendChild(pubCard);

  // ---------- ছবি ----------
  wrap.appendChild(h('p', 'cs-sec', 'লোগো ও কভার'));
  const imgCard = h('div', 'cs-card');
  const cover = h('div', 'cs-cover');
  const logo = h('div', 'cs-logo');
  const nameBox = h('div', 'cs-name');
  nameBox.appendChild(nt(h('b', '', club.name || '')));
  nameBox.appendChild(h('small', '', 'নাম শুধু এডমিন বদলাতে পারবেন'));
  function paintImgs() {
    cover.textContent = '';
    if (club.cover_image) { const im = h('img'); im.src = club.cover_image; im.alt = ''; cover.appendChild(im); }
    else { const ph = h('span', 'ph'); ph.appendChild(h('i', 'fas fa-image')); ph.appendChild(h('span', '', 'কভার ছবি নেই')); cover.appendChild(ph); }
    logo.textContent = '';
    if (club.logo_image) { const im = h('img'); im.src = club.logo_image; im.alt = ''; logo.appendChild(im); }
    else logo.appendChild(h('i', 'fas fa-people-group'));
    cover.appendChild(logo);
  }
  imgCard.appendChild(cover);
  const acts = h('div', 'cs-imgacts');
  const pick = (kind) => {
    const b = h('button');
    b.type = 'button';
    b.appendChild(h('i', 'fas fa-camera'));
    b.appendChild(document.createTextNode(kind === 'logo' ? ' লোগো বদলান' : ' কভার বদলান'));
    const inp = h('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.hidden = true;
    b.addEventListener('click', () => inp.click());
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0];
      inp.value = '';
      if (f) await uploadAndSave(kind, f, b);
    });
    acts.appendChild(b);
    acts.appendChild(inp);
  };
  pick('logo');
  pick('cover');
  imgCard.appendChild(acts);
  imgCard.appendChild(nameBox);
  wrap.appendChild(imgCard);

  async function uploadAndSave(kind, file, btn) {
    const label = kind === 'logo' ? 'লোগো' : 'কভার';
    const run = async () => {
      let small;
      try {
        // লোগো PNG হলে PNG-ই (স্বচ্ছ ব্যাকগ্রাউন্ড বাঁচে)
        small = kind === 'logo'
          ? await compressImage(file, { maxDimension: 512, mimeType: file.type === 'image/png' ? 'image/png' : 'image/jpeg', quality: 0.72, skipIfSmallerThan: 100 * 1024 })
          : await compressImage(file, { maxDimension: 1024, quality: 0.72, skipIfSmallerThan: 100 * 1024 });
      } catch (e) { toast('ছবিটা পড়া যায়নি, অন্য ছবি দিন', 'error'); return; }
      const nameExt = small.name && small.name.includes('.') ? small.name.split('.').pop().toLowerCase() : '';
      const ext = nameExt || (small.type === 'image/png' ? 'png' : 'jpg');
      if (!club.id && ctx.getClubId) club.id = ctx.getClubId();
      if (!club.id) { toast('ক্লাব খুঁজে পাওয়া যায়নি, পেজটা একবার রিফ্রেশ করুন', 'error'); return; }
      const path = 'clubs/' + club.id + '-' + kind + '-' + Date.now() + '.' + ext;
      const txt = btn.querySelector('.sf-btn-busy-content > span:last-child'); // SFLoading-এর লেখায় % বসে
      let res;
      try {
        res = await uploadWithRetry('/api/upload-image', {
          getAuthHeader: authHeader,
          makeFormData: () => { const fd = new FormData(); fd.append('file', small); fd.append('path', path); return fd; },
          onProgress: (p) => { if (txt) txt.textContent = label + ' ' + bn(p) + '%'; },
        });
      } catch (e) { res = null; }
      if (!res || !(res.status >= 200 && res.status < 300) || !res.data || !res.data.url) {
        const why = (res && res.data && res.data.error) || (res ? 'সার্ভার এরর (' + res.status + ')' : 'নেট খুব ধীর বা বন্ধ');
        window.SFReportError && window.SFReportError({ kind: 'api_fail', action: 'club_profile_image_upload', title: 'ক্লাব প্রোফাইল ছবি আপলোড ব্যর্থ', message: kind + ': ' + why });
        toast((kind === 'logo' ? 'লোগো আপলোড হয়নি: ' : 'কভার আপলোড হয়নি: ') + why, 'error');
        return;
      }
      const err = await saveClub(kind === 'logo' ? { logo_image: res.data.url } : { cover_image: res.data.url });
      if (err) { toast('সেভ হয়নি: ' + errText(err), 'error'); return; }
      paintImgs();
      paintPub();
      toast(kind === 'logo' ? 'লোগো বদলানো হয়েছে ✓' : 'কভার ছবি বদলানো হয়েছে ✓');
    };
    if (window.SFLoading) await window.SFLoading.wrap(btn, run, { label: 'আপলোড হচ্ছে…' });
    else await run();
  }

  // ---------- তথ্য ----------
  wrap.appendChild(h('p', 'cs-sec', 'ক্লাবের তথ্য'));
  const infoCard = h('div', 'cs-card');
  wrap.appendChild(infoCard);
  const SECTIONS = [
    // সারাংশে ইউজারের লেখা আছে (অনুবাদের বাইরে), তাই নিজের শব্দগুলো ভাষা দেখে বসে
    { key: 'about', icon: 'fa-id-card', title: 'পরিচিতি', sum: () => [club.tagline, club.established_year ? (isEn() ? 'Est. ' : 'প্রতিষ্ঠা ') + bn(club.established_year) : ''].filter(Boolean).join(' · '), empty: 'ট্যাগলাইন ও বিবরণ লিখুন' },
    { key: 'contact', icon: 'fa-phone', title: 'যোগাযোগ', sum: () => [club.phone, club.facebook_link ? (isEn() ? 'Facebook ✓' : 'ফেসবুক ✓') : ''].filter(Boolean).join(' · '), empty: 'ফোন নম্বর দিন' },
    { key: 'place', icon: 'fa-location-dot', title: 'ঠিকানা ও ম্যাপ', sum: () => [club.address, (club.map_link || (club.latitude && club.longitude)) ? (isEn() ? 'Map ✓' : 'ম্যাপ ✓') : ''].filter(Boolean).join(' · '), empty: 'ঠিকানা বা ম্যাপ লিংক দিন' },
  ];
  function paintInfo() {
    infoCard.textContent = '';
    SECTIONS.forEach((s) => {
      const r = h('button', 'cs-row');
      r.type = 'button';
      const ic = h('span', 'cs-ic');
      ic.appendChild(h('i', 'fas ' + s.icon));
      r.appendChild(ic);
      const tx = h('span', 'cs-tx');
      tx.appendChild(h('b', '', s.title));
      const v = s.sum();
      tx.appendChild(v ? nt(h('small', '', v)) : h('small', 'miss', s.empty));
      r.appendChild(tx);
      r.appendChild(h('i', 'fas fa-chevron-right cs-chev'));
      r.addEventListener('click', () => openSection(s));
      infoCard.appendChild(r);
    });
  }

  function field(f, { id, label, value, max, type, area, ph, hint, req, mode }) {
    const lb = h('label', 'cs-lb');
    lb.htmlFor = id;
    const ls = h('span', '', label);
    if (req) ls.appendChild(h('i', 'required-mark', '*'));
    lb.appendChild(ls);
    const el = h(area ? 'textarea' : 'input', 'cs-in');
    el.id = id;
    if (area) el.rows = 4; else el.type = type || 'text';
    if (mode) el.inputMode = mode;
    if (max) {
      el.maxLength = max;
      const c = nt(h('small', '', String(value || '').length + '/' + max));
      lb.appendChild(c);
      el.addEventListener('input', () => { c.textContent = el.value.length + '/' + max; });
    }
    if (ph) el.placeholder = ph;
    el.value = value == null ? '' : String(value);
    if (req) el.required = true;
    f.appendChild(lb);
    f.appendChild(el);
    const err = h('div', 'field-error-msg');
    err.dataset.errorFor = id;
    err.setAttribute('role', 'alert');
    err.appendChild(h('i', 'fas fa-circle-exclamation'));
    const et = h('span', '', 'সঠিকভাবে লিখুন');
    err.appendChild(et);
    f.appendChild(err);
    if (hint) f.appendChild(h('p', 'cs-hint', hint));
    const bad = (msg) => { el.classList.add('field-invalid'); et.textContent = msg; err.classList.add('show'); };
    const ok = () => { el.classList.remove('field-invalid'); err.classList.remove('show'); };
    el.addEventListener('input', ok);
    return { el, bad, ok };
  }

  function openSection(s) {
    const f = h('form', 'cs-f');
    f.noValidate = true;
    const u = 'cs' + Date.now();
    let collect;
    if (s.key === 'about') {
      const tg = field(f, { id: u + 't', label: 'ট্যাগলাইন', value: club.tagline, max: 120, ph: 'এক লাইনের মটো' });
      const ds = field(f, { id: u + 'd', label: 'বিস্তারিত বিবরণ', value: club.description, max: 1500, area: true, hint: 'ক্লাব কী করে, কবে শুরু, কী কাজ করে সংক্ষেপে লিখলে মানুষ সহজে চিনবে' });
      const yr = field(f, { id: u + 'y', label: 'প্রতিষ্ঠার সাল', value: club.established_year, type: 'text', mode: 'numeric', ph: 'যেমন: 2015' });
      [tg, ds].forEach((x) => x.el.setAttribute('data-no-i18n', ''));
      ds.el.placeholder = '';
      collect = () => {
        const y = enDigits(yr.el.value).trim();
        const max = new Date().getFullYear();
        if (y && (!/^\d{4}$/.test(y) || +y < 1900 || +y > max)) { yr.bad('১৯০০ থেকে এ বছরের মধ্যে সাল দিন'); yr.el.focus(); return null; }
        return { tagline: tg.el.value.trim(), description: ds.el.value.trim(), established_year: y ? parseInt(y, 10) : null };
      };
    } else if (s.key === 'contact') {
      const ph = field(f, { id: u + 'p', label: 'ফোন নম্বর', value: club.phone, type: 'tel', mode: 'tel', max: 20, ph: '01XXXXXXXXX', hint: 'ক্লাব পেজে "কল করুন" বাটনে এই নম্বর যায়' });
      const fb = field(f, { id: u + 'f', label: 'ফেসবুক পেজ লিংক', value: club.facebook_link, mode: 'url', ph: 'https://facebook.com/...' });
      collect = () => {
        const p = enDigits(ph.el.value).trim();
        if (p && p.replace(/\D/g, '').length < 6) { ph.bad('সঠিক ফোন নম্বর দিন'); ph.el.focus(); return null; }
        const link = pickFacebook(fb.el.value);
        if (link === null) { fb.bad('ফেসবুকের লিংক দিন (facebook.com/...)'); fb.el.focus(); return null; }
        return { phone: p, facebook_link: link };
      };
    } else {
      const ad = field(f, { id: u + 'a', label: 'ঠিকানা', value: club.address, max: 200 });
      ad.el.setAttribute('data-no-i18n', '');
      const cur = club.map_link || ((club.latitude && club.longitude) ? 'https://www.google.com/maps?q=' + club.latitude + ',' + club.longitude : '');
      const mp = field(f, { id: u + 'm', label: 'গুগল ম্যাপ লিংক', value: cur, mode: 'url', ph: 'https://maps.app.goo.gl/...', hint: 'গুগল ম্যাপে ক্লাবের জায়গা খুলে "শেয়ার" চেপে লিংক কপি করে এখানে দিন' });
      collect = () => {
        const raw = mp.el.value.trim();
        const link = raw ? pickMapLink(raw) : null;
        if (raw && !link) { mp.bad('গুগল ম্যাপ থেকে "শেয়ার" করে লিংক দিন'); mp.el.focus(); return null; }
        // পুরনো পিন আর ফর্মে নেই; লিংক খালি করলে পুরনো পিন যেন ফিরে না আসে (মেইনের নিয়ম)
        return { address: ad.el.value.trim(), map_link: link, latitude: null, longitude: null };
      };
    }
    const save = h('button', 'cs-save', 'সেভ করুন');
    save.type = 'submit';
    f.appendChild(save);
    const sheet = openSheet({ title: s.title, body: f });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patch = collect();
      if (!patch) { toast('লাল চিহ্নিত ঘরটা ঠিক করুন', 'error'); return; }
      const run = async () => {
        const err = await saveClub(patch);
        if (err) { toast('সেভ হয়নি: ' + errText(err), 'error'); return; }
        paintInfo();
        sheet.close();
        toast('সেভ হয়েছে ✓');
      };
      if (window.SFLoading) await window.SFLoading.wrap(save, run, { label: 'সেভ হচ্ছে…' });
      else await run();
    });
  }

  // ---------- মডারেটর (শুধু মালিক) ----------
  const modCard = h('div', 'cs-card');
  if (ctx.isOwner) {
    wrap.appendChild(h('p', 'cs-sec', 'মডারেটর'));
    wrap.appendChild(modCard);
  }
  const PERM_EN = { can_edit_listings: 'Edit posts', can_delete_listings: 'Delete posts', can_manage_orders: 'Manage members', can_edit_settings: 'Settings' };
  const permSummary = (m) => {
    const on = PERMS.filter((p) => m[p[0]]).map((p) => (isEn() ? PERM_EN[p[0]] : p[2]));
    return on.length ? on.join(', ') : (isEn() ? 'No permissions' : 'কোনো অনুমতি নেই');
  };
  function paintMods() {
    modCard.textContent = '';
    if (!mods) { modCard.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : ''); return; }
    if (!mods.length) modCard.appendChild(h('p', 'cs-empty', 'এখনো কোনো মডারেটর নেই। বিশ্বস্ত কাউকে যোগ করলে তিনি নির্দিষ্ট কাজগুলো করতে পারবেন।'));
    mods.forEach((m) => {
      const p = profs.get(m.profile_id) || {};
      const r = h('button', 'cs-row');
      r.type = 'button';
      r.appendChild(avatar(p.avatar_url, 'cs-ic round', 'fa-user'));
      const tx = h('span', 'cs-tx');
      const b = h('b', '', p.full_name || 'নাম নেই');
      if (p.full_name) b.setAttribute('data-no-i18n', '');
      tx.appendChild(b);
      tx.appendChild(nt(h('small', '', permSummary(m))));
      r.appendChild(tx);
      r.appendChild(h('i', 'fas fa-chevron-right cs-chev'));
      r.addEventListener('click', () => openMod(m));
      modCard.appendChild(r);
    });
    const add = h('button', 'cs-add');
    add.type = 'button';
    add.appendChild(h('i', 'fas fa-user-plus'));
    add.appendChild(document.createTextNode(' মডারেটর যোগ করুন'));
    add.addEventListener('click', openAddMod);
    modCard.appendChild(add);
  }
  async function loadMods() {
    const [{ data, error }, pr] = await Promise.all([
      supabase.from('moderators').select('id, profile_id, can_edit_listings, can_delete_listings, can_manage_orders, can_edit_settings, created_at').eq('entity_type', 'club').eq('entity_id', club.id).order('created_at', { ascending: false }),
      supabase.rpc('owner_get_moderator_profiles', { p_entity_type: 'club', p_entity_id: club.id }),
    ]);
    if (error) toast('মডারেটর তালিকা আনা যায়নি', 'error');
    mods = data || [];
    profs = new Map(((pr && pr.data) || []).map((p) => [p.id, p]));
    paintMods();
  }

  function whoBox(p) {
    const w = h('div', 'cs-who');
    w.appendChild(avatar(p.avatar_url, 'cs-ic round', 'fa-user'));
    const t = h('span', 'cs-tx');
    const b = h('b', '', p.full_name || 'নাম নেই');
    if (p.full_name) b.setAttribute('data-no-i18n', '');
    t.appendChild(b);
    if (p.phone) t.appendChild(nt(h('small', '', p.phone)));
    w.appendChild(t);
    return w;
  }
  function permRow(box, key, label, sub, checked, onChange) {
    const r = h('label', 'cs-perm');
    const t = h('span');
    t.appendChild(h('b', '', label));
    t.appendChild(h('small', '', sub));
    r.appendChild(t);
    const [s, i] = sw(label, checked);
    i.dataset.perm = key;
    if (onChange) i.addEventListener('change', () => onChange(i));
    r.appendChild(s);
    box.appendChild(r);
    return i;
  }
  const PERM_SUB = { can_edit_listings: 'পোস্ট এডিট', can_delete_listings: 'পোস্ট মোছা', can_manage_orders: 'সদস্য ম্যানেজ', can_edit_settings: 'সেটিংস' };

  function openMod(m) {
    const box = h('div', 'cs-f');
    box.appendChild(whoBox(profs.get(m.profile_id) || {}));
    box.appendChild(h('p', 'cs-hint', 'সুইচ বদলালেই সেভ হয়।'));
    PERMS.forEach(([key, sub]) => {
      permRow(box, key, PERM_SUB[key], sub, m[key], async (i) => {
        const want = i.checked;
        i.disabled = true;
        const { data, error } = await supabase.from('moderators').update({ [key]: want }).eq('id', m.id).select('id');
        i.disabled = false;
        if (error || !data || !data.length) { i.checked = !want; toast('বদলানো যায়নি: ' + errText(error || { code: '42501' }), 'error'); return; }
        m[key] = want;
        paintMods();
        toast('অনুমতি সেভ হয়েছে ✓');
      });
    });
    const del = h('button', 'cs-del', 'মডারেটর থেকে সরান');
    del.type = 'button';
    box.appendChild(del);
    const sheet = openSheet({ title: 'মডারেটরের অনুমতি', body: box });
    del.addEventListener('click', async () => {
      sheet.close();
      const p = profs.get(m.profile_id) || {};
      const ok = await proAsk({ title: 'মডারেটর সরাবেন?', msg: (p.full_name || 'এই ইউজার') + ' আর ক্লাবের কোনো কাজ করতে পারবেন না।', yes: 'সরিয়ে দিন', no: 'থাক', danger: true });
      if (!ok) return;
      const { error } = await supabase.from('moderators').delete().eq('id', m.id);
      if (error) { toast('সরানো যায়নি: ' + errText(error), 'error'); return; }
      mods = mods.filter((x) => x.id !== m.id);
      paintMods();
      toast('মডারেটর সরানো হয়েছে');
    });
  }

  function openAddMod() {
    const f = h('form', 'cs-f');
    f.noValidate = true;
    const u = 'csm' + Date.now();
    const lb = h('label', 'cs-lb');
    lb.htmlFor = u;
    const ls = h('span', '', 'মোবাইল নম্বর (পুরো ১১ সংখ্যা)');
    ls.appendChild(h('i', 'required-mark', '*'));
    lb.appendChild(ls);
    f.appendChild(lb);
    const row = h('div', 'cs-srch');
    const ph = h('input', 'cs-in');
    ph.id = u;
    ph.type = 'tel';
    ph.inputMode = 'numeric';
    ph.maxLength = 14;
    ph.placeholder = '01XXXXXXXXX';
    ph.required = true;
    row.appendChild(ph);
    const go = h('button', '', 'খুঁজুন');
    go.type = 'submit';
    row.appendChild(go);
    f.appendChild(row);
    const err = h('div', 'field-error-msg');
    err.dataset.errorFor = u;
    err.setAttribute('role', 'alert');
    err.appendChild(h('i', 'fas fa-circle-exclamation'));
    err.appendChild(h('span', '', 'পুরো ১১ সংখ্যার মোবাইল নম্বর দিন'));
    f.appendChild(err);
    f.appendChild(h('p', 'cs-hint', 'যাকে যোগ করবেন তাঁর স্মার্ট ফেনী অ্যাকাউন্ট থাকতে হবে। গোপনীয়তার জন্য পুরো নম্বর মিললেই শুধু পাওয়া যায়।'));
    const found = h('div', 'cs-f');
    f.appendChild(found);
    const sheet = openSheet({ title: 'মডারেটর যোগ করুন', body: f });
    let user = null;

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      found.textContent = '';
      user = null;
      const d = enDigits(ph.value).replace(/\D/g, '');
      const digits = d.length > 11 ? d.slice(-11) : d;
      if (!/^01[3-9]\d{8}$/.test(digits)) { ph.classList.add('field-invalid'); err.classList.add('show'); ph.focus(); return; }
      ph.classList.remove('field-invalid');
      err.classList.remove('show');
      const run = async () => {
        const { data, error } = await supabase.rpc('owner_find_user_by_phone', { p_entity_type: 'club', p_entity_id: club.id, p_phone: digits });
        const p = Array.isArray(data) ? data[0] : null;
        if (error || !p) { toast('এই নম্বরে কোনো ইউজার পাওয়া যায়নি', 'error'); return; }
        if (p.id === ctx.myId) { toast('নিজেকে মডারেটর বানানো যাবে না', 'error'); return; }
        if ((mods || []).some((m) => m.profile_id === p.id)) { toast('ইনি আগে থেকেই মডারেটর', 'error'); return; }
        user = p;
        found.appendChild(whoBox(p));
        found.appendChild(h('p', 'cs-lb', 'কী কী করতে পারবেন'));
        const ins = PERMS.map(([key, sub]) => permRow(found, key, PERM_SUB[key], sub, key === 'can_edit_listings', null));
        const add = h('button', 'cs-save', 'মডারেটর যোগ করুন');
        add.type = 'button';
        found.appendChild(add);
        add.addEventListener('click', async () => {
          const row = { entity_type: 'club', entity_id: club.id, profile_id: user.id, added_by: ctx.myId || null };
          ins.forEach((i) => { row[i.dataset.perm] = i.checked; });
          const doAdd = async () => {
            const { error: ie } = await supabase.from('moderators').insert(row);
            if (ie) { toast(ie.code === '23505' ? 'ইনি আগে থেকেই মডারেটর' : 'যোগ করা যায়নি: ' + errText(ie), 'error'); return; }
            sheet.close();
            toast('মডারেটর যোগ হয়েছে ✓');
            loadMods();
          };
          if (window.SFLoading) await window.SFLoading.wrap(add, doAdd, { label: 'যোগ হচ্ছে…' });
          else await doAdd();
        });
      };
      if (window.SFLoading) await window.SFLoading.wrap(go, run, { label: 'খোঁজা হচ্ছে…' });
      else await run();
    });
  }

  paintPub();
  paintImgs();
  paintInfo();
  if (ctx.isOwner) { paintMods(); loadMods(); }
  return {};
}
