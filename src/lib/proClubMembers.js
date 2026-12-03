// path: src/lib/proClubMembers.js
// ============================================================
// Pro ক্লাব ধাপ C: সদস্য ও কমিটি (/pro/club/members) এবং জয়েন রিকোয়েস্ট (/pro/club/joins)।
// মেইনের MembersCommitteeTab/JoinRequestsInbox-এর বদলে Pro-র নিজস্ব ভিউ (ওগুলো /my-club-এ অপরিবর্তিত)।
// সদস্য:
//   - খোঁজা, সব/কমিটি/সাধারণ চিপ, আজ ও সামনের ৭ দিনের জন্মদিন
//   - কমিটির ক্রম টেনে সাজানো (RPC club_reorder_members)
//   - সারিতে চাপলে এডিট শিট (জন্মতারিখও সেভ হয়; আগে এডিটে হতো না), শিট থেকেই মোছা
// জয়েন:
//   - অপেক্ষায়/গৃহীত/প্রত্যাখ্যাত চিপ; গ্রহণ = club_members-এ যোগ + status 'accepted'
//   - একই অ্যাকাউন্ট আগে থেকে সদস্য থাকলে আবার যোগ হয় না (শুধু status বদলায়)
//   - প্রত্যাখ্যানের আগে নিশ্চিতকরণ (ইউজার নোটিফিকেশন পান)
// অনুমতি: canManage = মালিক বা মডারেটরের manage_orders (DB-র RLS-ও একই)।
// জন্মতারিখ পাবলিক নয়: RPC club_member_dobs (মালিক/manage_orders)।
// সব ইউজারের লেখা textContent দিয়ে বসে (data-no-i18n)।
// ============================================================

import { supabase } from './supabase.js';
import { compressImage } from './imageCompress.js';
import { makeSortable } from './sortable.js';
import { openSheet, proAsk } from './proSheet.js';
import { uploadClubImage } from './proClubPosts.js';

const COLS = 'id, club_id, user_id, name, photo, position, position_order, is_committee, created_at';
const PAGE = 30;

const CSS = `
.cpm { display:flex; flex-direction:column; gap:12px; }
.cpm-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:44px; }
.cpm-top b { font-size:15px; color:#1B2A4A; }
.cpm-add { flex:none; min-height:44px; padding:0 14px; border-radius:14px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.cpm-search { width:100%; min-height:46px; padding:0 14px 0 40px; border-radius:14px; border:1.5px solid #E2E8F0; background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238A97AD' stroke-width='2.4' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E") no-repeat 13px center / 18px; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; }
.cpm-search:focus { outline:none; border-color:#FF6B35; }
.cpm-chips { display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:2px 0; }
.cpm-chips::-webkit-scrollbar { display:none; }
.cpm-chip { flex:none; min-height:40px; padding:0 14px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; }
.cpm-chip[aria-pressed="true"] { background:#1B2A4A; border-color:#1B2A4A; color:#fff; }
.cpm-bday { display:flex; gap:12px; align-items:flex-start; padding:12px 14px; border-radius:18px; background:linear-gradient(135deg,#FFF4EC,#FFE7D6); color:#1B2A4A; }
.cpm-bday > i { font-size:22px; color:#FF6B35; margin-top:2px; }
.cpm-bday b { font-size:14px; display:block; }
.cpm-bday span { font-size:13px; color:#5B6B86; display:block; line-height:1.5; }
.cpm-sec { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:4px 2px 0; }
.cpm-sec b { font-size:14px; color:#1B2A4A; }
.cpm-sec button { min-height:40px; padding:0 12px; border-radius:12px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.cpm-sec button.on { background:#1B2A4A; border-color:#1B2A4A; color:#fff; }
.cpm-hint { margin:-4px 2px 0; font-size:12.5px; color:#6B7891; }
.cpm-box { background:#fff; border-radius:18px; box-shadow:0 2px 12px rgba(27,42,74,.07); overflow:hidden; }
.cpm-row { display:flex; align-items:center; gap:12px; width:100%; min-height:64px; padding:10px 14px; border:0; border-top:1px solid #F1F4F8; background:#fff; color:#1B2A4A; font:inherit; text-align:left; }
.cpm-box > .cpm-row:first-child { border-top:0; }
button.cpm-row { cursor:pointer; }
.cpm-ph { width:44px; height:44px; flex:0 0 44px; border-radius:50%; overflow:hidden; background:#FFF1E8; color:#FF9A6B; display:flex; align-items:center; justify-content:center; font-size:17px; }
.cpm-ph img { width:100%; height:100%; object-fit:cover; }
.cpm-tx { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.cpm-tx b { font-size:14.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cpm-tx small { font-size:12.5px; color:#6B7891; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cpm-tag { flex:none; font-size:11.5px; font-weight:700; padding:2px 8px; border-radius:999px; background:#E7F6EC; color:#17703A; }
.cpm-tag.b { background:#FFF1E8; color:#C2410C; }
.cpm-grip { flex:none; width:44px; height:44px; display:flex; align-items:center; justify-content:center; color:#8A97AD; cursor:grab; touch-action:none; }
.cpm-more { min-height:44px; border:0; background:none; color:#C2410C; font:inherit; font-weight:700; font-size:14px; cursor:pointer; }
.cpm-empty { background:#fff; border-radius:18px; padding:26px 16px; text-align:center; color:#6B7891; display:flex; flex-direction:column; align-items:center; gap:10px; }
.cpm-empty i { font-size:28px; color:#C7D0DE; }
.cpm-f { display:flex; flex-direction:column; gap:6px; }
.cpm-f [hidden] { display:none !important; }
.cpm-f label.lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; }
.cpm-f .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.cpm-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; }
.cpm-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
.cpm-photo { align-self:center; position:relative; width:96px; height:96px; border-radius:50%; border:2px dashed #FFD3BC; background:#FFF8F3; color:#FF9A6B; display:flex; align-items:center; justify-content:center; font-size:26px; cursor:pointer; overflow:hidden; padding:0; }
.cpm-photo img { width:100%; height:100%; object-fit:cover; }
.cpm-photo-t { align-self:center; font-size:12.5px; color:#6B7891; }
.cpm-sw { display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:52px; margin-top:8px; padding:6px 12px; border-radius:14px; background:#F5F8FD; cursor:pointer; }
.cpm-sw span b { display:block; font-size:14px; }
.cpm-sw span small { font-size:12.5px; color:#6B7891; }
.cpm-sw input { width:22px; height:22px; accent-color:#FF6B35; flex:none; }
.cpm-save { width:100%; min-height:50px; margin-top:12px; border-radius:16px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
.cpm-del { width:100%; min-height:46px; margin-top:6px; border-radius:14px; border:0; background:#FFF0EA; color:#B42318; font:inherit; font-weight:700; font-size:14.5px; cursor:pointer; }
.cpj-card { background:#fff; border-radius:18px; padding:12px 14px; box-shadow:0 2px 12px rgba(27,42,74,.07); display:flex; flex-direction:column; gap:10px; }
.cpj-hd { display:flex; align-items:center; gap:12px; }
.cpj-msg { margin:0; padding:8px 12px; border-radius:12px; background:#F5F8FD; font-size:13.5px; color:#334155; line-height:1.5; overflow-wrap:anywhere; white-space:pre-wrap; }
.cpj-act { display:flex; gap:8px; }
.cpj-act button, .cpj-act a { flex:1; min-height:44px; border-radius:12px; border:0; font:inherit; font-weight:700; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; text-decoration:none; }
.cpj-ok { background:#FF6B35; color:#fff; }
.cpj-no { background:#F1F4F8; color:#1B2A4A; }
.cpj-call { flex:0 0 48px !important; background:#E7F6EC; color:#17703A; }
.cpj-st { font-size:12px; font-weight:700; padding:2px 8px; border-radius:999px; background:#E7F6EC; color:#17703A; flex:none; }
.cpj-st.no { background:#F1F4F8; color:#5B6B86; }
`;

function injectStyle() {
  if (document.getElementById('cpmStyle')) return;
  const s = document.createElement('style');
  s.id = 'cpmStyle';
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
const isEn = () => !!(window.SFLang && window.SFLang.get() === 'en');
const LOC = () => (isEn() ? 'en-GB' : 'bn-BD');
const toast = (m, t) => window.showToast && window.showToast(m, t || 'success');
const fmtDate = (d, opt) => {
  if (!d) return '';
  const x = new Date(String(d).length === 10 ? d + 'T00:00:00' : d);
  return isNaN(x) ? '' : x.toLocaleDateString(LOC(), opt || { day: 'numeric', month: 'short', year: 'numeric' });
};
const errText = (e) => (e && e.code === '42501' ? 'অনুমতি নেই' : (e && e.message) || 'আবার চেষ্টা করুন');

function avatar(url) {
  const w = h('span', 'cpm-ph');
  const ph = () => { w.textContent = ''; w.appendChild(h('i', 'fas fa-user')); };
  if (url) {
    const i = h('img');
    i.src = url;
    i.alt = '';
    i.loading = 'lazy';
    i.onerror = ph;
    w.appendChild(i);
  } else ph();
  return w;
}

// ঢাকার আজ থেকে কত দিন পরে জন্মদিন (০ = আজ), dob না থাকলে null
function daysToBirthday(dob) {
  if (!dob) return null;
  const now = new Date(Date.now() + 6 * 3600000);
  const y = now.getUTCFullYear();
  const t0 = Date.UTC(y, now.getUTCMonth(), now.getUTCDate());
  const mm = Number(dob.slice(5, 7)) - 1;
  const dd = Number(dob.slice(8, 10));
  let t = Date.UTC(y, mm, dd);
  if (t < t0) t = Date.UTC(y + 1, mm, dd);
  return Math.round((t - t0) / 86400000);
}

async function fetchMembers(clubId) {
  const [cr, rr, dr] = await Promise.all([
    supabase.from('club_members').select(COLS).eq('club_id', clubId).eq('is_committee', true).order('position_order', { ascending: true }).order('created_at', { ascending: true }),
    supabase.from('club_members').select(COLS).eq('club_id', clubId).eq('is_committee', false).order('created_at', { ascending: true }),
    supabase.rpc('club_member_dobs', { p_club_id: clubId }).then((r) => r, () => ({ data: [] })),
  ]);
  if (cr.error || rr.error) return null;
  const dob = {};
  (dr && !dr.error && Array.isArray(dr.data) ? dr.data : []).forEach((r) => { dob[r.id] = r.dob; });
  return (cr.data || []).concat(rr.data || []).map((m) => ({ ...m, dob: dob[m.id] || null }));
}

// ======================================================================
// সদস্য ও কমিটি
// ctx: { club, canManage, onChange }
// ======================================================================
export function mountClubMembers(root, ctx) {
  injectStyle();
  const club = ctx.club;
  let members = null;
  let seg = 'all';
  let q = '';
  let reorder = false;
  let limit = PAGE;
  let stopSort = null;

  root.textContent = '';
  const wrap = h('div', 'cpm');
  const top = h('div', 'cpm-top');
  const total = h('b');
  top.appendChild(total);
  if (ctx.canManage) {
    const add = h('button', 'cpm-add');
    add.type = 'button';
    add.appendChild(h('i', 'fas fa-user-plus'));
    add.appendChild(document.createTextNode(' নতুন সদস্য'));
    add.addEventListener('click', () => openForm(null));
    top.appendChild(add);
  }
  wrap.appendChild(top);
  const bday = h('div');
  wrap.appendChild(bday);
  const search = h('input', 'cpm-search');
  search.type = 'search';
  search.placeholder = 'নাম বা পদবি দিয়ে খুঁজুন';
  search.setAttribute('aria-label', 'সদস্য খুঁজুন');
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); reorder = false; limit = PAGE; paint(); });
  wrap.appendChild(search);
  const chips = h('div', 'cpm-chips');
  chips.setAttribute('role', 'group');
  wrap.appendChild(chips);
  const list = h('div', 'cpm');
  wrap.appendChild(list);
  root.appendChild(wrap);

  function paintChips() {
    chips.textContent = '';
    const all = members || [];
    [['all', 'সব', all.length], ['c', 'কমিটি', all.filter((m) => m.is_committee).length], ['r', 'সাধারণ', all.filter((m) => !m.is_committee).length]].forEach(([k, l, n]) => {
      const b = h('button', 'cpm-chip', members ? l + ' ' + bn(n) : l);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(seg === k));
      b.addEventListener('click', () => { seg = k; reorder = false; limit = PAGE; paintChips(); paint(); });
      chips.appendChild(b);
    });
    total.textContent = members ? 'মোট ' + bn(all.length) + ' জন সদস্য' : '';
  }

  function paintBday() {
    bday.textContent = '';
    const soon = (members || [])
      .map((m) => ({ m, d: daysToBirthday(m.dob) }))
      .filter((x) => x.d !== null && x.d <= 7)
      .sort((a, b) => a.d - b.d);
    if (!soon.length) return;
    const c = h('div', 'cpm-bday');
    c.appendChild(h('i', 'fas fa-cake-candles'));
    const tx = h('div');
    const today = soon.filter((x) => x.d === 0);
    const later = soon.filter((x) => x.d > 0);
    if (today.length) {
      tx.appendChild(h('b', '', 'আজ জন্মদিন'));
      tx.appendChild(nt(h('span', '', today.map((x) => x.m.name).join(', '))));
    }
    if (later.length) {
      tx.appendChild(h('b', '', 'সামনের ৭ দিনে'));
      const s = h('span');
      later.forEach((x, i) => {
        if (i) s.appendChild(document.createTextNode(', '));
        s.appendChild(nt(h('span', '', x.m.name))).style.display = 'inline';
        s.appendChild(document.createTextNode(' (' + fmtDate(x.m.dob, { day: 'numeric', month: 'short' }) + ')'));
      });
      tx.appendChild(s);
    }
    c.appendChild(tx);
    bday.appendChild(c);
  }

  function row(m, grip) {
    const r = h(ctx.canManage && !grip ? 'button' : 'div', 'cpm-row');
    if (r.tagName === 'BUTTON') { r.type = 'button'; r.addEventListener('click', () => openForm(m)); }
    r.dataset.id = m.id;
    r.appendChild(avatar(m.photo));
    const tx = h('span', 'cpm-tx');
    tx.appendChild(nt(h('b', '', m.name || '')));
    if (m.is_committee) tx.appendChild(nt(h('small', '', m.position || '')));
    else tx.appendChild(h('small', '', 'সাধারণ সদস্য'));
    r.appendChild(tx);
    if (daysToBirthday(m.dob) === 0) r.appendChild(h('span', 'cpm-tag b', 'জন্মদিন'));
    else if (m.user_id && !grip) r.appendChild(h('span', 'cpm-tag', 'অ্যাপে আছেন'));
    if (grip) {
      const g = h('span', 'cpm-grip');
      g.setAttribute('data-sort-handle', '1');
      g.setAttribute('aria-hidden', 'true');
      g.appendChild(h('i', 'fas fa-grip-vertical'));
      r.appendChild(g);
    } else if (ctx.canManage) {
      const ch = h('i', 'fas fa-chevron-right');
      ch.style.cssText = 'color:#9AA6BC;font-size:13px;flex:none;';
      r.appendChild(ch);
    }
    return r;
  }

  async function saveOrder(ids) {
    const { data, error } = await supabase.rpc('club_reorder_members', { p_club_id: club.id, p_ids: ids });
    if (error || !data || !data.ok) { toast('ক্রম সেভ হয়নি, আবার চেষ্টা করুন', 'error'); await load(); return; }
    ids.forEach((id, i) => { const m = members.find((x) => x.id === id); if (m) m.position_order = i + 1; });
    members = members.filter((m) => m.is_committee).sort((a, b) => a.position_order - b.position_order).concat(members.filter((m) => !m.is_committee));
    toast('ক্রম সেভ হয়েছে ✓');
  }

  function paint() {
    if (stopSort) { stopSort(); stopSort = null; }
    list.textContent = '';
    if (!members) { list.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : ''); return; }
    if (!members.length) {
      const e = h('div', 'cpm-empty');
      e.appendChild(h('i', 'fas fa-user-group'));
      e.appendChild(h('span', '', 'এখনো কোনো সদস্য যোগ করা হয়নি'));
      list.appendChild(e);
      return;
    }
    const match = (m) => !q || String(m.name || '').toLowerCase().includes(q) || String(m.position || '').toLowerCase().includes(q);
    const com = members.filter((m) => m.is_committee && match(m));
    const reg = members.filter((m) => !m.is_committee && match(m));
    let shown = 0;
    if (seg !== 'r' && (com.length || reorder)) {
      const sec = h('div', 'cpm-sec');
      sec.appendChild(h('b', '', 'কমিটি · ' + bn(com.length) + ' জন'));
      if (ctx.canManage && !q && com.length > 1) {
        const rb = h('button', reorder ? 'on' : '');
        rb.type = 'button';
        rb.appendChild(h('i', 'fas ' + (reorder ? 'fa-check' : 'fa-arrows-up-down')));
        rb.appendChild(document.createTextNode(reorder ? ' ক্রম ঠিক আছে' : ' ক্রম বদলান'));
        rb.addEventListener('click', () => { reorder = !reorder; paint(); });
        sec.appendChild(rb);
      }
      list.appendChild(sec);
      if (reorder) list.appendChild(h('p', 'cpm-hint', 'ডান পাশের দাগ ধরে ওপর-নিচে টেনে ক্রম সাজান। ক্লাব পেজে এই ক্রমেই দেখাবে।'));
      const box = h('div', 'cpm-box');
      com.forEach((m) => box.appendChild(row(m, reorder)));
      list.appendChild(box);
      shown += com.length;
      if (reorder) { stopSort = makeSortable(box, { itemSelector: '.cpm-row', handle: '.cpm-grip', onChange: saveOrder }); return; }
    }
    if (seg !== 'c' && reg.length) {
      const sec = h('div', 'cpm-sec');
      sec.appendChild(h('b', '', 'সাধারণ সদস্য · ' + bn(reg.length) + ' জন'));
      list.appendChild(sec);
      const box = h('div', 'cpm-box');
      const part = q ? reg : reg.slice(0, limit);
      part.forEach((m) => box.appendChild(row(m, false)));
      list.appendChild(box);
      shown += part.length;
      if (part.length < reg.length) {
        const more = h('button', 'cpm-more', 'আরও দেখুন (' + bn(reg.length - part.length) + ')');
        more.type = 'button';
        more.addEventListener('click', () => { limit += PAGE; paint(); });
        list.appendChild(more);
      }
    }
    if (!shown) {
      const e = h('div', 'cpm-empty');
      e.appendChild(h('i', 'fas fa-magnifying-glass'));
      e.appendChild(h('span', '', q ? 'কোনো সদস্য মেলেনি' : 'এই ভাগে কেউ নেই'));
      list.appendChild(e);
    }
  }

  async function load() {
    const m = await fetchMembers(club.id);
    if (!m) { members = members || []; toast('সদস্য তালিকা আনা যায়নি, আবার চেষ্টা করুন', 'error'); }
    else members = m;
    paintChips();
    paintBday();
    paint();
  }

  function nextOrder() {
    return (members || []).reduce((mx, m) => (m.is_committee && (m.position_order || 0) > mx ? m.position_order : mx), 0) + 1;
  }

  // ---------- নতুন/এডিট শিট ----------
  function openForm(m) {
    const isNew = !m;
    const uid = 'cpm' + Date.now();
    let file = null;
    let prevUrl = null;
    const f = h('form', 'cpm-f');
    f.noValidate = true;

    const pb = h('button', 'cpm-photo');
    pb.type = 'button';
    pb.setAttribute('aria-label', 'ছবি বাছুন');
    const fi = h('input');
    fi.type = 'file';
    fi.accept = 'image/*';
    fi.hidden = true;
    const paintPhoto = () => {
      pb.textContent = '';
      const src = file ? (prevUrl = URL.createObjectURL(file)) : (m && m.photo);
      if (src) { const i = h('img'); i.src = src; i.alt = ''; pb.appendChild(i); } else pb.appendChild(h('i', 'fas fa-camera'));
    };
    pb.addEventListener('click', () => fi.click());
    fi.addEventListener('change', async () => {
      const raw = fi.files && fi.files[0];
      fi.value = '';
      if (!raw) return;
      try { file = await compressImage(raw, { maxDimension: 1000 }); } catch (e) { file = raw; }
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      paintPhoto();
    });
    f.appendChild(pb);
    f.appendChild(fi);
    f.appendChild(h('span', 'cpm-photo-t', 'ছবিতে চেপে বাছুন (ঐচ্ছিক)'));

    const field = (label, input, req, err) => {
      const lb = h('label', 'lb', label);
      lb.htmlFor = input.id;
      if (req) { lb.appendChild(h('i', 'required-mark', '*')); input.required = true; }
      f.appendChild(lb);
      f.appendChild(input);
      if (err) {
        const e = h('div', 'field-error-msg');
        e.dataset.errorFor = input.id;
        e.setAttribute('role', 'alert');
        e.appendChild(h('i', 'fas fa-circle-exclamation'));
        e.appendChild(h('span', '', err));
        f.appendChild(e);
      }
      return lb;
    };
    const nm = nt(h('input', 'cpm-in'));
    nm.id = uid + 'n';
    nm.maxLength = 80;
    nm.value = m ? m.name || '' : '';
    field('নাম', nm, true, 'নাম দিন');

    const db = h('input', 'cpm-in');
    db.id = uid + 'd';
    db.type = 'date';
    db.max = new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
    db.value = m && m.dob ? m.dob : '';
    field('জন্মতারিখ', db, false);

    const sw = h('label', 'cpm-sw');
    const swt = h('span');
    swt.appendChild(h('b', '', 'কমিটির সদস্য'));
    swt.appendChild(h('small', '', 'চালু করলে পদবি দিতে হবে'));
    sw.appendChild(swt);
    const ck = h('input');
    ck.type = 'checkbox';
    ck.checked = !!(m && m.is_committee);
    sw.appendChild(ck);
    f.appendChild(sw);

    const po = nt(h('input', 'cpm-in'));
    po.id = uid + 'p';
    po.maxLength = 60;
    po.placeholder = 'যেমন: সভাপতি, সাধারণ সম্পাদক';
    po.value = m && m.position ? m.position : '';
    const poLb = field('পদবি', po, true, 'পদবি দিন');
    const poErr = f.lastChild;
    const paintCom = () => {
      po.hidden = !ck.checked;
      poLb.hidden = !ck.checked;
      po.required = ck.checked;
      if (!ck.checked) { po.classList.remove('field-invalid'); poErr.classList.remove('show'); }
    };
    ck.addEventListener('change', paintCom);
    paintCom();
    paintPhoto();

    const save = h('button', 'cpm-save', isNew ? 'সদস্য যোগ করুন' : 'পরিবর্তন সেভ করুন');
    save.type = 'submit';
    f.appendChild(save);
    let delBtn = null;
    if (!isNew) {
      delBtn = h('button', 'cpm-del', 'এই সদস্যকে মুছুন');
      delBtn.type = 'button';
      f.appendChild(delBtn);
    }

    const sheet = openSheet({ title: isNew ? 'নতুন সদস্য' : 'সদস্যের তথ্য', body: f, onClose: () => { if (prevUrl) URL.revokeObjectURL(prevUrl); } });

    if (delBtn) delBtn.addEventListener('click', async () => {
      sheet.close();
      const ok = await proAsk({ title: 'সদস্য মুছবেন?', msg: (m.name || '') + ' ক্লাবের সদস্য তালিকা থেকে বাদ যাবেন।', yes: 'মুছে ফেলুন', no: 'থাক', danger: true });
      if (!ok) return;
      const { error } = await supabase.from('club_members').delete().eq('id', m.id);
      if (error) { toast('মোছা যায়নি: ' + errText(error), 'error'); return; }
      // অ্যাপ থেকে আসা সদস্য হলে তার গৃহীত রিকোয়েস্ট 'rejected' (আবার আবেদন করতে পারবেন); ব্যর্থ হলেও মূল কাজ হয়ে গেছে
      if (m.user_id) {
        await supabase.from('club_join_requests').update({ status: 'rejected' }).eq('club_id', club.id).eq('user_id', m.user_id).eq('status', 'accepted').then(() => {}, () => {});
      }
      members = members.filter((x) => x.id !== m.id);
      paintChips(); paintBday(); paint();
      toast('সদস্য মুছে ফেলা হয়েছে');
      if (ctx.onChange) ctx.onChange();
    });

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = window.SFValidateForm ? window.SFValidateForm(f) : !!nm.value.trim();
      if (!ok) { toast('লাল চিহ্নিত ঘরগুলো ঠিক করুন', 'error'); return; }
      const run = async () => {
        let photo;
        if (file) {
          photo = await uploadClubImage(file, 'club-members', club.id);
          if (!photo) { toast('ছবি আপলোড হয়নি, আবার চেষ্টা করুন', 'error'); return; }
        }
        const com = ck.checked;
        const order = com ? (m && m.is_committee ? m.position_order || 0 : nextOrder()) : 0;
        const rowData = { name: nm.value.trim(), dob: db.value || null, is_committee: com, position: com ? po.value.trim() : null, position_order: order };
        if (photo) rowData.photo = photo;
        const qy = isNew
          ? supabase.from('club_members').insert({ club_id: club.id, photo: photo || null, ...rowData }).select(COLS).single()
          : supabase.from('club_members').update(rowData).eq('id', m.id).select(COLS).single();
        const { data, error } = await qy;
        if (error || !data) { toast('সেভ হয়নি: ' + errText(error), 'error'); return; }
        const fresh = { ...data, dob: rowData.dob };
        if (isNew) members = (members || []).concat([fresh]);
        else members = members.map((x) => (x.id === fresh.id ? fresh : x));
        members = members.filter((x) => x.is_committee).sort((a, b) => (a.position_order || 0) - (b.position_order || 0)).concat(members.filter((x) => !x.is_committee));
        paintChips(); paintBday(); paint();
        sheet.close();
        toast(isNew ? 'সদস্য যোগ হয়েছে ✓' : 'পরিবর্তন সেভ হয়েছে ✓');
        if (ctx.onChange) ctx.onChange();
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

// ======================================================================
// জয়েন রিকোয়েস্ট
// ctx: { club, onChange }
// ======================================================================
export function mountClubJoins(root, ctx) {
  injectStyle();
  const club = ctx.club;
  let reqs = null;
  let seg = 'pending';

  root.textContent = '';
  const wrap = h('div', 'cpm');
  const chips = h('div', 'cpm-chips');
  chips.setAttribute('role', 'group');
  wrap.appendChild(chips);
  const list = h('div', 'cpm');
  wrap.appendChild(list);
  root.appendChild(wrap);

  const SEGS = [['pending', 'অপেক্ষায়'], ['accepted', 'গৃহীত'], ['rejected', 'প্রত্যাখ্যাত']];

  function paintChips() {
    chips.textContent = '';
    SEGS.forEach(([k, l]) => {
      const n = (reqs || []).filter((r) => r.status === k).length;
      const b = h('button', 'cpm-chip', reqs ? l + ' ' + bn(n) : l);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(seg === k));
      b.addEventListener('click', () => { seg = k; paintChips(); paint(); });
      chips.appendChild(b);
    });
  }

  function card(r) {
    const c = h('div', 'cpj-card');
    const hd = h('div', 'cpj-hd');
    hd.appendChild(avatar(r.photo));
    const tx = h('span', 'cpm-tx');
    tx.appendChild(nt(h('b', '', r.applicant_name || '')));
    const sub = h('small');
    sub.appendChild(nt(h('span', '', r.phone || ''))).style.display = 'inline';
    sub.appendChild(document.createTextNode(' · ' + fmtDate(r.created_at, { day: 'numeric', month: 'short' })));
    tx.appendChild(sub);
    if (r.dob) tx.appendChild(h('small', '', 'জন্মতারিখ: ' + fmtDate(r.dob)));
    hd.appendChild(tx);
    if (r.status !== 'pending') hd.appendChild(h('span', 'cpj-st' + (r.status === 'accepted' ? '' : ' no'), r.status === 'accepted' ? 'গৃহীত' : 'প্রত্যাখ্যাত'));
    c.appendChild(hd);
    if (r.message) c.appendChild(nt(h('p', 'cpj-msg', r.message)));
    const act = h('div', 'cpj-act');
    if (r.phone) {
      const call = h('a', 'cpj-call');
      call.href = 'tel:' + String(r.phone).replace(/[^\d+]/g, '');
      call.setAttribute('aria-label', 'কল করুন');
      call.appendChild(h('i', 'fas fa-phone'));
      act.appendChild(call);
    }
    if (r.status !== 'accepted') {
      const ok = h('button', 'cpj-ok');
      ok.type = 'button';
      ok.appendChild(h('i', 'fas fa-check'));
      ok.appendChild(document.createTextNode(r.status === 'rejected' ? ' এখন গ্রহণ করুন' : ' গ্রহণ করুন'));
      ok.addEventListener('click', () => (window.SFLoading ? window.SFLoading.wrap(ok, () => accept(r), { label: 'অপেক্ষা করুন…' }) : accept(r)));
      act.appendChild(ok);
    }
    if (r.status === 'pending') {
      const no = h('button', 'cpj-no', 'প্রত্যাখ্যান');
      no.type = 'button';
      no.addEventListener('click', () => reject(r));
      act.appendChild(no);
    }
    if (act.childNodes.length) c.appendChild(act);
    return c;
  }

  function paint() {
    list.textContent = '';
    if (!reqs) { list.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : ''); return; }
    const rows = reqs.filter((r) => r.status === seg);
    if (!rows.length) {
      const e = h('div', 'cpm-empty');
      e.appendChild(h('i', 'fas fa-user-plus'));
      e.appendChild(h('span', '', seg === 'pending' ? 'নতুন কোনো আবেদন নেই' : 'এখানে কিছু নেই'));
      list.appendChild(e);
      return;
    }
    rows.forEach((r) => list.appendChild(card(r)));
  }

  async function load() {
    const { data, error } = await supabase.from('club_join_requests').select('id, club_id, user_id, applicant_name, phone, message, photo, dob, status, created_at').eq('club_id', club.id).order('created_at', { ascending: false });
    if (error) { reqs = reqs || []; toast('আবেদন আনা যায়নি, আবার চেষ্টা করুন', 'error'); }
    else reqs = data || [];
    paintChips();
    paint();
  }

  async function setStatus(r, status) {
    const { error } = await supabase.from('club_join_requests').update({ status }).eq('id', r.id);
    if (error) { toast('আপডেট হয়নি: ' + errText(error), 'error'); return false; }
    r.status = status;
    return true;
  }

  async function accept(r) {
    // একই অ্যাকাউন্ট আগে থেকে সদস্য? তাহলে আবার যোগ নয়
    let exists = false;
    if (r.user_id) {
      const { data } = await supabase.from('club_members').select('id').eq('club_id', club.id).eq('user_id', r.user_id).limit(1);
      exists = !!(data && data.length);
    }
    if (!exists) {
      const { error } = await supabase.from('club_members').insert({
        club_id: club.id, user_id: r.user_id || null, name: r.applicant_name, photo: r.photo || null, dob: r.dob || null,
        is_committee: false, position: null, position_order: 0,
      });
      if (error) { toast('সদস্য হিসেবে যোগ হয়নি: ' + errText(error), 'error'); return; }
    }
    if (!(await setStatus(r, 'accepted'))) return;
    paintChips();
    paint();
    toast(exists ? 'আগে থেকেই সদস্য ছিলেন, আবেদন গৃহীত ✓' : 'গৃহীত, সদস্য তালিকায় যোগ হয়েছে ✓');
    if (ctx.onChange) ctx.onChange();
  }

  async function reject(r) {
    const ok = await proAsk({ title: 'আবেদন প্রত্যাখ্যান করবেন?', msg: (r.applicant_name || '') + ' নোটিফিকেশন পাবেন যে আবেদন গৃহীত হয়নি।', yes: 'প্রত্যাখ্যান করুন', no: 'থাক', danger: true });
    if (!ok) return;
    if (!(await setStatus(r, 'rejected'))) return;
    paintChips();
    paint();
    toast('আবেদন প্রত্যাখ্যান করা হয়েছে');
    if (ctx.onChange) ctx.onChange();
  }

  paintChips();
  paint();
  load();
  return { reload: load };
}
