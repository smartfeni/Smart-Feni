// path: src/lib/proClubPosts.js
// ============================================================
// Pro ক্লাব ধাপ B: পোস্ট (/pro/club/posts)। মেইনের PostsTab-এর বদলে Pro-র নিজস্ব ভিউ।
// - ধরন-চিপ (সব/অর্জন/ইভেন্ট/গ্যালারি, সংখ্যাসহ), ছবিসহ কার্ড, আসন্ন ইভেন্ট চিহ্ন
// - নতুন/এডিট বটম-শিটে (ধরন অনুযায়ী ফিল্ড; ছবি ছোট করে /api/upload-image)
// - ইভেন্টে: যোগাযোগ নম্বর, খেলাধুলা বিভাগে পাবলিশ (listings, এডমিন অনুমোদন), অন্য ক্লাবে আমন্ত্রণ
// - মডারেটর: canEdit (নতুন/এডিট/আমন্ত্রণ) ও canDelete। DB-তেও RLS একই নিয়ম মানে।
// ঘোষণা (type='announcement') এখানে নয়, "ঘোষণা" অংশে।
// সব ইউজারের লেখা textContent দিয়ে বসে (data-no-i18n)।
// ============================================================

import { supabase } from './supabase.js';
import { compressImage } from './imageCompress.js';
import { authFetch } from './authToken.js';
import { openSheet, proAsk } from './proSheet.js';

const TYPES = [
  ['achievement', 'অর্জন', 'fa-trophy'],
  ['event', 'ইভেন্ট', 'fa-calendar-day'],
  ['gallery', 'গ্যালারি', 'fa-images'],
];
const TYPE_NAME = { achievement: 'অর্জন', event: 'ইভেন্ট', gallery: 'গ্যালারি' };
// ধরনের নাম: en.js-এ "ইভেন্ট"→"event" (বাক্যের মাঝে ব্যবহারের জন্য) আছে, তাই এখানে নিজেরাই ভাষা বাছি
const TYPE_EN = { achievement: 'Achievement', event: 'Event', gallery: 'Gallery' };
const isEn = () => !!(window.SFLang && window.SFLang.get() === 'en');
function typeLabel(k) {
  const s = document.createElement('span');
  s.textContent = (isEn() ? TYPE_EN : TYPE_NAME)[k] || k;
  s.setAttribute('data-no-i18n', '');
  return s;
}
const TYPE_ICON = { achievement: 'fa-trophy', event: 'fa-calendar-day', gallery: 'fa-images' };
const COLS = 'id, type, title, description, image, event_date, created_at, contact_phone';

const CSS = `
.cpo { display:flex; flex-direction:column; gap:12px; }
.cpo-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:44px; }
.cpo-top b { font-size:15px; color:#1B2A4A; }
.cpo-chips { display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:2px 0; }
.cpo-chips::-webkit-scrollbar { display:none; }
.cpo-chip { flex:none; min-height:40px; padding:0 14px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; }
.cpo-chip[aria-pressed="true"] { background:#1B2A4A; border-color:#1B2A4A; color:#fff; }
.cpo-add { flex:none; min-height:44px; padding:0 14px; border-radius:14px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:14px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.cpo-list { display:flex; flex-direction:column; gap:10px; }
.cpo-card { display:flex; gap:12px; background:#fff; border-radius:18px; padding:10px; box-shadow:0 2px 12px rgba(27,42,74,.07); }
.cpo-img { width:92px; height:92px; flex:0 0 92px; border-radius:14px; overflow:hidden; background:#FFF1E8; color:#FF6B35; display:flex; align-items:center; justify-content:center; font-size:26px; border:0; padding:0; cursor:pointer; }
.cpo-img:disabled { cursor:default; }
.cpo-img img { width:100%; height:100%; object-fit:cover; }
.cpo-bd { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.cpo-meta { display:flex; flex-wrap:wrap; align-items:center; gap:6px; font-size:12px; color:#6B7891; }
.cpo-tag { font-weight:700; padding:1px 8px; border-radius:999px; background:#F1F4F8; color:#1B2A4A; }
.cpo-tag.soon { background:#E7F6EC; color:#17703A; }
.cpo-bd b { font-size:15px; line-height:1.35; overflow-wrap:anywhere; }
.cpo-desc { margin:0; font-size:13px; color:#475569; line-height:1.45; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.cpo-act { display:flex; flex-wrap:wrap; gap:6px; margin-top:auto; padding-top:4px; }
.cpo-act button { min-height:36px; padding:0 12px; border-radius:10px; border:0; background:#F1F4F8; color:#1B2A4A; font:inherit; font-size:12.5px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:5px; }
.cpo-act button.del { background:#FFF0EA; color:#B42318; }
.cpo-empty { background:#fff; border-radius:18px; padding:26px 16px; text-align:center; color:#6B7891; display:flex; flex-direction:column; align-items:center; gap:10px; }
.cpo-empty i { font-size:28px; color:#C7D0DE; }
.cpo-f { display:flex; flex-direction:column; gap:6px; }
.cpo-f label.lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; }
.cpo-f .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.cpo-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; }
.cpo-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
textarea.cpo-in { resize:vertical; min-height:96px; }
.cpo-cnt { align-self:flex-end; font-size:12px; color:#8A97AD; }
.cpo-seg { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
.cpo-seg button { min-height:48px; border-radius:14px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; }
.cpo-seg button[aria-pressed="true"] { border-color:#FF6B35; background:#FFF4EC; color:#C2410C; }
.cpo-pick { display:flex; align-items:center; gap:12px; padding:10px; border-radius:14px; border:1.5px dashed #FFD3BC; background:#FFF8F3; }
.cpo-pick.field-invalid { border-color:#D14343; }
.cpo-prev { width:72px; height:72px; flex:none; border-radius:12px; overflow:hidden; background:#FFF1E8; color:#FF9A6B; display:flex; align-items:center; justify-content:center; font-size:22px; }
.cpo-prev img { width:100%; height:100%; object-fit:cover; }
.cpo-pick-b { display:flex; flex-wrap:wrap; gap:6px; }
.cpo-pick-b button { min-height:40px; padding:0 12px; border-radius:12px; border:0; background:#fff; color:#1B2A4A; font:inherit; font-size:13px; font-weight:700; cursor:pointer; box-shadow:0 1px 4px rgba(27,42,74,.08); }
.cpo-chk { display:flex; align-items:flex-start; gap:10px; min-height:44px; padding:8px 2px; font-size:14px; color:#334155; cursor:pointer; }
.cpo-chk input { width:20px; height:20px; margin-top:2px; flex:none; accent-color:#FF6B35; }
.cpo-ev { display:flex; flex-direction:column; gap:6px; padding:10px 12px; border-radius:14px; background:#F5F8FD; margin-top:6px; }
.cpo-ev[hidden], .cpo-f [hidden] { display:none !important; }
.cpo-save { width:100%; min-height:50px; margin-top:12px; border-radius:16px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
.cpo-save:disabled { opacity:.6; }
`;

function injectStyle() {
  if (document.getElementById('cpoStyle')) return;
  const s = document.createElement('style');
  s.id = 'cpoStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const LOC = () => (isEn() ? 'en-GB' : 'bn-BD');
const dhakaToday = () => new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
const fmtDate = (d) => {
  if (!d) return '';
  const x = new Date(String(d).length === 10 ? d + 'T00:00:00' : d);
  return isNaN(x) ? '' : x.toLocaleDateString(LOC(), { day: 'numeric', month: 'short', year: 'numeric' });
};
// বাংলা অঙ্ক/+৮৮ সহ নম্বর → 01XXXXXXXXX
function normPhone(v) {
  const d = String(v || '').replace(/[০-৯]/g, (c) => '০১২৩৪৫৬৭৮৯'.indexOf(c)).replace(/\D/g, '');
  return d.length >= 11 ? d.slice(-11) : d;
}
const toast = (m, t) => window.showToast && window.showToast(m, t || 'success');

// ক্লাবের ছবি আপলোড (/api/upload-image, সার্ভিস রোলে)। folder: 'club-posts' | 'club-members'
export async function uploadClubImage(file, folder, clubId) {
  const ext = (file.name && file.name.split('.').pop()) || 'jpg';
  const fd = new FormData();
  fd.append('file', file);
  fd.append('path', folder + '/' + clubId + '-' + Date.now() + '.' + ext);
  const res = await authFetch('/api/upload-image', { method: 'POST', body: fd });
  let out = {};
  try { out = await res.json(); } catch (e) { /* খালি উত্তর */ }
  if (!res.ok || !out.url) {
    window.SFReportError && window.SFReportError({ kind: 'api_fail', action: folder === 'club-members' ? 'club_member_photo_upload' : 'club_post_image_upload', title: 'ক্লাবের ছবি আপলোড ব্যর্থ (' + folder + ')', message: String(out.error || res.status) });
    return null;
  }
  return out.url;
}

// ctx: { club, canEdit, canDelete }
export function mountClubPosts(root, ctx) {
  injectStyle();
  const club = ctx.club;
  let posts = null;
  let filter = 'all';

  root.textContent = '';
  const wrap = h('div', 'cpo');
  const top = h('div', 'cpo-top');
  const total = h('b', '', '');
  top.appendChild(total);
  const chips = h('div', 'cpo-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'পোস্টের ধরন');
  if (ctx.canEdit) {
    const add = h('button', 'cpo-add');
    add.type = 'button';
    add.appendChild(h('i', 'fas fa-plus'));
    add.appendChild(document.createTextNode(' নতুন পোস্ট'));
    add.addEventListener('click', () => openForm(null));
    top.appendChild(add);
  }
  wrap.appendChild(top);
  wrap.appendChild(chips);
  const list = h('div', 'cpo-list');
  wrap.appendChild(list);
  root.appendChild(wrap);

  function paintChips() {
    chips.textContent = '';
    const all = posts || [];
    total.textContent = posts ? 'মোট ' + bn(all.length) + 'টি পোস্ট' : '';
    [['all', 'সব']].concat(TYPES.map((t) => [t[0], t[1]])).forEach(([k, l]) => {
      const n = k === 'all' ? all.length : all.filter((p) => p.type === k).length;
      const b = h('button', 'cpo-chip', posts ? l + ' ' + bn(n) : l);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(filter === k));
      b.addEventListener('click', () => { filter = k; paintChips(); paintList(); });
      chips.appendChild(b);
    });
  }

  function card(p) {
    const c = h('article', 'cpo-card');
    const im = h('button', 'cpo-img');
    im.type = 'button';
    if (p.image) {
      const i = h('img');
      i.src = p.image;
      i.alt = '';
      i.loading = 'lazy';
      i.decoding = 'async';
      i.onerror = () => { i.remove(); im.appendChild(h('i', 'fas ' + (TYPE_ICON[p.type] || 'fa-file'))); im.disabled = true; };
      im.appendChild(i);
      im.setAttribute('aria-label', 'ছবি বড় করে দেখুন');
      im.addEventListener('click', () => window.openImageLightbox && window.openImageLightbox(p.image));
    } else {
      im.disabled = true;
      im.setAttribute('aria-hidden', 'true');
      im.appendChild(h('i', 'fas ' + (TYPE_ICON[p.type] || 'fa-file')));
    }
    c.appendChild(im);
    const bd = h('div', 'cpo-bd');
    const meta = h('div', 'cpo-meta');
    const tag = typeLabel(p.type);
    tag.className = 'cpo-tag';
    meta.appendChild(tag);
    if (p.type === 'event' && p.event_date && p.event_date >= dhakaToday()) meta.appendChild(h('span', 'cpo-tag soon', p.event_date === dhakaToday() ? 'আজ' : 'আসন্ন'));
    meta.appendChild(h('span', '', fmtDate(p.event_date || p.created_at)));
    bd.appendChild(meta);
    const t = h('b', '', p.title || '');
    t.setAttribute('data-no-i18n', '');
    bd.appendChild(t);
    if (p.description) {
      const d = h('p', 'cpo-desc', p.description);
      d.setAttribute('data-no-i18n', '');
      bd.appendChild(d);
    }
    const act = h('div', 'cpo-act');
    const btn = (icon, label, cls, fn) => {
      const b = h('button', cls || '');
      b.type = 'button';
      b.appendChild(h('i', 'fas ' + icon));
      b.appendChild(document.createTextNode(' ' + label));
      b.addEventListener('click', fn);
      act.appendChild(b);
    };
    if (ctx.canEdit) btn('fa-pen', 'এডিট', '', () => openForm(p));
    if (ctx.canEdit && p.type === 'event') btn('fa-paper-plane', 'আমন্ত্রণ', '', () => window.openBroadcastModal && window.openBroadcastModal(p.id, p.title, club.id, club.name));
    if (ctx.canDelete) btn('fa-trash', 'মুছুন', 'del', () => del(p));
    if (act.firstChild) bd.appendChild(act);
    c.appendChild(bd);
    return c;
  }

  function paintList() {
    list.textContent = '';
    if (!posts) {
      list.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : '');
      return;
    }
    const rows = filter === 'all' ? posts : posts.filter((p) => p.type === filter);
    if (!rows.length) {
      const e = h('div', 'cpo-empty');
      e.appendChild(h('i', 'fas fa-newspaper'));
      e.appendChild(h('span', '', filter === 'all' ? 'এখনো কোনো পোস্ট নেই' : 'এই ধরনের কোনো পোস্ট নেই'));
      if (ctx.canEdit) {
        const b = h('button', 'cpo-add');
        b.type = 'button';
        b.appendChild(h('i', 'fas fa-plus'));
        b.appendChild(document.createTextNode(' নতুন পোস্ট'));
        b.addEventListener('click', () => openForm(null));
        e.appendChild(b);
      }
      list.appendChild(e);
      return;
    }
    rows.forEach((p) => list.appendChild(card(p)));
  }

  async function load() {
    const { data, error } = await supabase.from('club_posts').select(COLS).eq('club_id', club.id).neq('type', 'announcement').order('created_at', { ascending: false });
    if (error) {
      posts = posts || [];
      toast('পোস্ট আনা যায়নি, আবার চেষ্টা করুন', 'error');
    } else posts = data || [];
    paintChips();
    paintList();
  }

  async function del(p) {
    const ok = await proAsk({ title: 'পোস্ট মুছবেন?', msg: 'মুছে ফেললে ক্লাব পেজ থেকেও চলে যাবে। ফেরত আনা যাবে না।', yes: 'মুছে ফেলুন', no: 'থাক', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('club_posts').delete().eq('id', p.id);
    if (error) { toast('মোছা যায়নি: ' + (error.code === '42501' ? 'অনুমতি নেই' : error.message), 'error'); return; }
    posts = posts.filter((x) => x.id !== p.id);
    paintChips();
    paintList();
    toast('পোস্ট মুছে ফেলা হয়েছে');
  }

  // ---------- নতুন/এডিট শিট ----------
  function openForm(p) {
    const isNew = !p;
    let type = p ? p.type : (filter !== 'all' ? filter : 'achievement');
    if (!TYPE_NAME[type]) type = 'achievement';
    let file = null;            // নতুন বাছা (ছোট করা) ছবি
    let keepUrl = p ? p.image : null; // আগের ছবি (সরালে null)
    const uid = 'cpo' + Date.now();

    const f = h('form', 'cpo-f');
    f.noValidate = true;

    f.appendChild(h('label', 'lb', 'পোস্টের ধরন'));
    const seg = h('div', 'cpo-seg');
    TYPES.forEach(([k, l, ic]) => {
      const b = h('button');
      b.type = 'button';
      b.dataset.t = k;
      b.appendChild(h('i', 'fas ' + ic));
      b.appendChild(typeLabel(k));
      b.addEventListener('click', () => { type = k; paintType(); });
      seg.appendChild(b);
    });
    f.appendChild(seg);

    const field = (label, input, req, errText) => {
      const lb = h('label', 'lb', label);
      lb.htmlFor = input.id;
      if (req) { const m = h('i', 'required-mark', '*'); lb.appendChild(m); input.required = true; }
      f.appendChild(lb);
      f.appendChild(input);
      if (errText) {
        const er = h('div', 'field-error-msg');
        er.dataset.errorFor = input.id;
        er.setAttribute('role', 'alert');
        er.appendChild(h('i', 'fas fa-circle-exclamation'));
        er.appendChild(h('span', '', errText));
        f.appendChild(er);
        input.setAttribute('aria-describedby', uid + input.id);
        er.id = uid + input.id;
      }
      return lb;
    };

    const ti = h('input', 'cpo-in');
    ti.id = uid + 't';
    ti.maxLength = 120;
    ti.value = p ? p.title || '' : '';
    ti.setAttribute('data-no-i18n', '');
    field('শিরোনাম', ti, true, 'শিরোনাম দিন');

    const de = h('textarea', 'cpo-in');
    de.id = uid + 'd';
    de.maxLength = 1000;
    de.rows = 4;
    de.value = p ? p.description || '' : '';
    de.setAttribute('data-no-i18n', '');
    field('বিবরণ', de, false);
    const cnt = h('small', 'cpo-cnt');
    const paintCnt = () => { cnt.textContent = bn(de.value.length) + '/১০০০'; };
    de.addEventListener('input', paintCnt);
    f.appendChild(cnt);

    const da = h('input', 'cpo-in');
    da.id = uid + 'dt';
    da.type = 'date';
    da.value = p && p.event_date ? p.event_date : '';
    const daLb = field('তারিখ', da, false);

    // ছবি
    const imLb = h('label', 'lb', 'ছবি');
    f.appendChild(imLb);
    const pick = h('div', 'cpo-pick');
    const prev = h('span', 'cpo-prev');
    const pb = h('div', 'cpo-pick-b');
    const fi = h('input');
    fi.type = 'file';
    fi.accept = 'image/*';
    fi.hidden = true;
    const choose = h('button', '', 'ছবি বাছুন');
    choose.type = 'button';
    const rm = h('button', '', 'ছবি সরান');
    rm.type = 'button';
    pb.appendChild(choose);
    pb.appendChild(rm);
    pick.appendChild(prev);
    pick.appendChild(pb);
    pick.appendChild(fi);
    f.appendChild(pick);
    const imErr = h('div', 'field-error-msg');
    imErr.setAttribute('role', 'alert');
    imErr.appendChild(h('i', 'fas fa-circle-exclamation'));
    imErr.appendChild(h('span', '', 'গ্যালারি পোস্টে ছবি দিন'));
    f.appendChild(imErr);
    let prevUrl = null;
    const paintPrev = () => {
      prev.textContent = '';
      if (prevUrl) { URL.revokeObjectURL(prevUrl); prevUrl = null; }
      const src = file ? (prevUrl = URL.createObjectURL(file)) : keepUrl;
      if (src) { const i = h('img'); i.src = src; i.alt = ''; prev.appendChild(i); } else prev.appendChild(h('i', 'fas fa-image'));
      choose.textContent = src ? 'ছবি বদলান' : 'ছবি বাছুন';
      rm.hidden = !src;
    };
    choose.addEventListener('click', () => fi.click());
    fi.addEventListener('change', async () => {
      const raw = fi.files && fi.files[0];
      fi.value = '';
      if (!raw) return;
      choose.disabled = true;
      try { file = await compressImage(raw); } catch (e) { file = raw; }
      choose.disabled = false;
      pick.classList.remove('field-invalid');
      imErr.classList.remove('show');
      paintPrev();
    });
    rm.addEventListener('click', () => { file = null; keepUrl = null; paintPrev(); });

    // ইভেন্টের অপশন
    const ev = h('div', 'cpo-ev');
    const ph = h('input', 'cpo-in');
    ph.id = uid + 'ph';
    ph.type = 'tel';
    ph.inputMode = 'numeric';
    ph.maxLength = 14;
    ph.placeholder = '01XXXXXXXXX';
    ph.value = p && p.contact_phone ? p.contact_phone : (isNew && club.phone ? club.phone : '');
    const phLb = h('label', 'lb', 'যোগাযোগ নম্বর (কল বাটনের জন্য)');
    phLb.htmlFor = ph.id;
    const phMark = h('i', 'required-mark', '*');
    ev.appendChild(phLb);
    ev.appendChild(ph);
    const phErr = h('div', 'field-error-msg');
    phErr.dataset.errorFor = ph.id;
    phErr.setAttribute('role', 'alert');
    phErr.appendChild(h('i', 'fas fa-circle-exclamation'));
    phErr.appendChild(h('span', '', 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)'));
    ev.appendChild(phErr);
    const chk = (text) => {
      const l = h('label', 'cpo-chk');
      const c = h('input');
      c.type = 'checkbox';
      l.appendChild(c);
      l.appendChild(h('span', '', text));
      ev.appendChild(l);
      return c;
    };
    const sports = isNew ? chk('খেলাধুলা ও ইভেন্টস বিভাগেও দেখান (এডমিন অনুমোদনের পর সবাই দেখবে)') : null;
    const bcast = isNew ? chk('পোস্টের পর অন্য ক্লাবে আমন্ত্রণ পাঠান') : null;
    f.appendChild(ev);
    const paintPhoneReq = () => {
      const need = !!(sports && sports.checked);
      ph.required = need;
      if (need && !phMark.isConnected) phLb.appendChild(phMark);
      if (!need && phMark.isConnected) phMark.remove();
    };
    if (sports) sports.addEventListener('change', paintPhoneReq);

    const save = h('button', 'cpo-save', isNew ? 'পোস্ট করুন' : 'পরিবর্তন সেভ করুন');
    save.type = 'submit';
    f.appendChild(save);

    function paintType() {
      seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === type)));
      const dated = type === 'achievement' || type === 'event';
      da.hidden = !dated;
      daLb.hidden = !dated;
      daLb.firstChild.textContent = type === 'event' ? 'ইভেন্টের তারিখ' : 'অর্জনের তারিখ';
      ev.hidden = type !== 'event';
      imLb.textContent = '';
      imLb.appendChild(document.createTextNode('ছবি'));
      if (type === 'gallery') imLb.appendChild(h('i', 'required-mark', '*'));
      if (type !== 'event') { ph.required = false; ph.classList.remove('field-invalid'); phErr.classList.remove('show'); }
      else paintPhoneReq();
      if (type !== 'gallery') { pick.classList.remove('field-invalid'); imErr.classList.remove('show'); }
    }
    paintType();
    paintPrev();
    paintCnt();

    const sheet = openSheet({ title: isNew ? 'নতুন পোস্ট' : 'পোস্ট এডিট', body: f, onClose: () => { if (prevUrl) URL.revokeObjectURL(prevUrl); } });

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      // ফোন required না হলেও ভুল নম্বরে লাল হয়; আগের লাল দাগ আগে মুছি
      ph.classList.remove('field-invalid');
      phErr.classList.remove('show');
      let ok = window.SFValidateForm ? window.SFValidateForm(f) : !!ti.value.trim();
      const phone = normPhone(ph.value);
      if (type === 'event' && (ph.required || ph.value.trim()) && !/^01[3-9]\d{8}$/.test(phone)) {
        ph.classList.add('field-invalid');
        phErr.classList.add('show');
        if (ok) ph.focus();
        ok = false;
      }
      if (type === 'gallery' && !file && !keepUrl) {
        pick.classList.add('field-invalid');
        imErr.classList.add('show');
        if (ok) choose.focus();
        ok = false;
      }
      if (!ok) { toast('লাল চিহ্নিত ঘরগুলো ঠিক করুন', 'error'); return; }

      const run = async () => {
        let image = keepUrl || null;
        if (file) {
          image = await uploadClubImage(file, 'club-posts', club.id);
          if (!image) { toast('ছবি আপলোড হয়নি, আবার চেষ্টা করুন', 'error'); return; }
        }
        const dated = type === 'achievement' || type === 'event';
        const row = {
          type,
          title: ti.value.trim(),
          description: de.value.trim() || null,
          image,
          event_date: dated ? (da.value || null) : null,
          contact_phone: type === 'event' && phone ? phone : null,
        };
        const q = isNew
          ? supabase.from('club_posts').insert({ club_id: club.id, ...row }).select(COLS).single()
          : supabase.from('club_posts').update(row).eq('id', p.id).select(COLS).single();
        const { data, error } = await q;
        if (error || !data) {
          toast('সেভ হয়নি: ' + (error && error.code === '42501' ? 'অনুমতি নেই' : (error ? error.message : 'আবার চেষ্টা করুন')), 'error');
          return;
        }
        // খেলাধুলা বিভাগ (মেইন PostsTab-এর মতোই listings-এ; এডমিন অনুমোদনের পর দেখায়)
        if (isNew && type === 'event' && sports && sports.checked) {
          const { data: { session } } = await supabase.auth.getSession();
          if (session) {
            const { error: le } = await supabase.from('listings').insert({
              user_id: session.user.id, category: 'sports', type: 'sports', title: row.title, description: row.description,
              upazila: club.upajila || null, images: image ? [image] : [], contact_phone: phone,
            });
            if (le) toast('খেলাধুলা বিভাগে পাঠানো যায়নি', 'error');
          }
        }
        if (isNew) posts = [data].concat(posts || []);
        else posts = (posts || []).map((x) => (x.id === data.id ? data : x));
        if (filter !== 'all' && filter !== data.type) filter = 'all';
        paintChips();
        paintList();
        sheet.close();
        toast(isNew ? 'পোস্ট হয়েছে ✓' : 'পরিবর্তন সেভ হয়েছে ✓');
        if (isNew && type === 'event' && bcast && bcast.checked) window.openBroadcastModal && window.openBroadcastModal(data.id, data.title, club.id, club.name);
      };
      if (window.SFLoading) await window.SFLoading.wrap(save, run, { label: 'সেভ হচ্ছে…' });
      else { save.disabled = true; try { await run(); } finally { save.disabled = false; } }
    });
  }

  paintChips();
  paintList();
  load();
  return { reload: load };
}
