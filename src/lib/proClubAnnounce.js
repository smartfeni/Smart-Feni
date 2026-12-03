// path: src/lib/proClubAnnounce.js
// ============================================================
// Pro ক্লাব ধাপ E: ঘোষণা (/pro/club/announce) ও ইনবক্স (/pro/club/inbox)।
// মেইনের MemberAnnounceTab / NotificationsInbox /my-club-এ অপরিবর্তিত।
//
// ঘোষণা:
// - হেডলাইন → club_posts (type='announcement') → ক্লাব পেজের চলমান ঘোষণা-বার (সব ঘোষণা দেখায়, মুছলে সরে)
// - ঐচ্ছিক সদস্য-নোটিফিকেশন: RPC club_send_announcement (সার্ভারে ২৪ ঘণ্টায় ৫টা, ৩০০ অক্ষর)
// - নোটিফিকেশন কেমন দেখাবে তার প্রিভিউ, কতজন পাবে, আজ আর কতটা বাকি (club_announcements থেকে)
// - চিপ: ক্লাব পেজে চলছে / পাঠানো নোটিফিকেশন (ইতিহাস)
// অনুমতি: ঘোষণা = মালিক বা edit_listings, নোটিফিকেশন = মালিক বা edit_settings, মোছা = মালিক বা delete_listings
//
// ইনবক্স: অন্য ক্লাবের ইভেন্ট-আমন্ত্রণ (club_notifications)। সব/নতুন চিপ, সব পড়া, শিটে বিস্তারিত
// (ছবি জুম, কল, পোস্ট দেখুন)। খুললেই পড়া হয়। অনুমতি: মালিক বা manage_orders (RLS-ও একই)।
// ============================================================

import { supabase } from './supabase.js';
import { openSheet, proAsk } from './proSheet.js';

const CSS = `
.ca { display:flex; flex-direction:column; gap:12px; }
.ca-card { background:#fff; border-radius:18px; box-shadow:0 2px 12px rgba(27,42,74,.07); padding:14px; display:flex; flex-direction:column; gap:6px; }
.ca-card > b { font-size:15.5px; color:#1B2A4A; display:flex; align-items:center; gap:8px; }
.ca-card > b i { color:#FF6B35; }
.ca-help { margin:0; font-size:12.5px; color:#6B7891; line-height:1.5; }
.ca-lb { font-size:13.5px; font-weight:700; color:#1B2A4A; margin-top:8px; display:flex; justify-content:space-between; gap:8px; }
.ca-lb small { font-weight:600; color:#94A3B8; }
.ca-lb .required-mark { color:#D14343; font-style:normal; margin-left:2px; }
.ca-in { width:100%; min-height:48px; padding:10px 14px; border-radius:14px; border:1.5px solid #E2E8F0; background:#FBFCFE; font:inherit; font-size:15px; color:#1B2A4A; box-sizing:border-box; resize:vertical; }
.ca-in:focus { outline:none; border-color:#FF6B35; background:#fff; }
.ca-opt { display:flex; align-items:center; gap:12px; min-height:52px; padding:6px 0; border-top:1px solid #F1F4F8; cursor:pointer; }
.ca-opt:first-of-type { margin-top:6px; }
.ca-opt > span:first-child { flex:1; min-width:0; }
.ca-opt b { display:block; font-size:14px; color:#1B2A4A; }
.ca-opt small { display:block; font-size:12.5px; color:#6B7891; line-height:1.45; }
.ca-sw { position:relative; width:52px; height:30px; flex:none; }
.ca-sw input { position:absolute; inset:0; opacity:0; margin:0; cursor:pointer; }
.ca-sw i { position:absolute; inset:0; border-radius:99px; background:#CBD5E1; transition:background .2s; pointer-events:none; }
.ca-sw i::after { content:''; position:absolute; top:3px; left:3px; width:24px; height:24px; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(15,23,42,.25); transition:transform .2s; }
.ca-sw input:checked + i { background:#FF6B35; }
.ca-sw input:checked + i::after { transform:translateX(22px); }
.ca-sw input:disabled + i { opacity:.5; }
.ca-sw input:focus-visible + i { outline:2px solid #1B2A4A; outline-offset:2px; }
.ca-aud { font-size:12.5px; font-weight:600; color:#5A6E85; background:#F4F7FC; border-radius:12px; padding:9px 12px; line-height:1.5; }
.ca-prev { display:flex; gap:10px; align-items:flex-start; background:#1B2A4A; color:#fff; border-radius:14px; padding:10px 12px; }
.ca-prev > i { color:#FFB38F; margin-top:3px; }
.ca-prev small { display:block; font-size:11.5px; color:#AFC0DA; }
.ca-prev span { font-size:13.5px; line-height:1.5; word-break:break-word; }
.ca-prev.urgent { background:#B42318; }
.ca-send { width:100%; min-height:50px; margin-top:8px; border-radius:16px; border:0; background:#FF6B35; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:8px; }
.ca-chips { display:flex; gap:6px; overflow-x:auto; scrollbar-width:none; padding:2px 0; }
.ca-chips::-webkit-scrollbar { display:none; }
.ca-chip { flex:none; min-height:40px; padding:0 14px; border-radius:999px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-size:13.5px; font-weight:700; cursor:pointer; }
.ca-chip[aria-pressed="true"] { background:#1B2A4A; border-color:#1B2A4A; color:#fff; }
.ca-box { background:#fff; border-radius:18px; box-shadow:0 2px 12px rgba(27,42,74,.07); overflow:hidden; }
.ca-row { display:flex; align-items:flex-start; gap:12px; padding:12px 10px 12px 14px; border-top:1px solid #F1F4F8; }
.ca-box > .ca-row:first-child { border-top:0; }
.ca-ic { width:40px; height:40px; flex:0 0 40px; border-radius:12px; background:#FFF0EA; color:#FF6B35; display:flex; align-items:center; justify-content:center; }
.ca-ic.urg { background:#FDECEC; color:#B42318; }
.ca-tx { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
.ca-tx b { font-size:14.5px; color:#1B2A4A; word-break:break-word; }
.ca-tx p { margin:0; font-size:13px; color:#475569; line-height:1.5; word-break:break-word; white-space:pre-line; }
.ca-tx small { font-size:12px; color:#6B7891; }
.ca-del { width:44px; height:44px; flex:none; border-radius:14px; border:0; background:#FFF0EA; color:#B42318; font-size:15px; cursor:pointer; }
.ca-tag { display:inline-block; font-size:11.5px; font-weight:700; padding:1px 8px; border-radius:999px; background:#FDECEC; color:#B42318; margin-left:6px; vertical-align:1px; }
.ca-empty { background:#fff; border-radius:18px; padding:26px 16px; text-align:center; color:#6B7891; display:flex; flex-direction:column; align-items:center; gap:10px; }
.ca-empty i { font-size:28px; color:#CBD5E1; }
.ci-top { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:44px; }
.ci-top b { font-size:15px; color:#1B2A4A; }
.ci-all { flex:none; min-height:44px; padding:0 12px; border-radius:14px; border:1.5px solid #E2E8F0; background:#fff; color:#1B2A4A; font:inherit; font-weight:700; font-size:13.5px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
.ci-row { width:100%; display:flex; align-items:center; gap:12px; min-height:68px; padding:10px 12px 10px 14px; border:0; border-top:1px solid #F1F4F8; background:#fff; font:inherit; color:#1B2A4A; text-align:left; cursor:pointer; }
.ca-box > .ci-row:first-child { border-top:0; }
.ci-row.new { background:#FFF8F4; }
.ci-logo { width:46px; height:46px; flex:0 0 46px; border-radius:14px; background:#F4F7FC; color:#FF6B35; display:flex; align-items:center; justify-content:center; overflow:hidden; font-weight:800; }
.ci-logo img { width:100%; height:100%; object-fit:cover; }
.ci-dot { width:10px; height:10px; flex:none; border-radius:50%; background:#FF6B35; }
.ci-when { font-size:11.5px; font-weight:700; padding:1px 8px; border-radius:999px; background:#E7F6EC; color:#17703A; margin-left:6px; }
.ci-when.past { background:#F1F4F8; color:#5B6B86; }
.ci-d { display:flex; flex-direction:column; gap:12px; }
.ci-snd { display:flex; align-items:center; gap:12px; }
.ci-snd small { display:block; font-size:12.5px; color:#6B7891; }
.ci-img { width:100%; max-height:240px; object-fit:cover; border-radius:16px; cursor:zoom-in; background:#F4F7FC; }
.ci-post { background:#F8FAFC; border-radius:16px; padding:14px 16px; display:flex; flex-direction:column; gap:6px; }
.ci-post b { font-size:16px; }
.ci-post .dt { font-size:13px; color:#FF6B35; font-weight:700; }
.ci-post p { margin:0; font-size:14px; color:#3A4A60; line-height:1.65; white-space:pre-line; word-break:break-word; }
.ci-acts { display:flex; gap:8px; }
.ci-acts a { flex:1; min-height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center; gap:8px; font-weight:700; font-size:14.5px; text-decoration:none; }
.ci-call { background:#FF6B35; color:#fff; }
.ci-see { background:#F1F4F8; color:#1B2A4A; }
`;

function injectStyle() {
  if (document.getElementById('caStyle')) return;
  const s = document.createElement('style');
  s.id = 'caStyle';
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
const LOC = () => (isEn() ? 'en-GB' : 'bn-BD');
function fmtWhen(iso) {
  try { return new Date(iso).toLocaleString(LOC(), { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; }
}
function fmtDate(d, long) {
  try { return new Date(d + 'T00:00:00+06:00').toLocaleDateString(LOC(), { timeZone: 'Asia/Dhaka', day: 'numeric', month: long ? 'long' : 'short', year: 'numeric' }); } catch (e) { return ''; }
}
const todayDhaka = () => new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);
function sw(labelText) {
  const s = h('span', 'ca-sw');
  const i = h('input');
  i.type = 'checkbox';
  i.setAttribute('role', 'switch');
  i.setAttribute('aria-label', labelText);
  s.appendChild(i);
  s.appendChild(h('i'));
  return [s, i];
}
function empty(icon, text) {
  const e = h('div', 'ca-empty');
  e.appendChild(h('i', 'fas ' + icon));
  e.appendChild(h('span', '', text));
  return e;
}
const DAILY = 5;

// ============ ঘোষণা ============
// ctx: { club, canNotify, canDelete, myId }
export function mountClubAnnounce(root, ctx) {
  injectStyle();
  const club = ctx.club;
  let posts = null;
  let sent = null; // club_announcements (পড়া না গেলে [])
  let audience = null; // { total, reach }
  let tab = 'live';

  root.textContent = '';
  const wrap = h('div', 'ca');

  // ---- লেখার কার্ড ----
  const card = h('form', 'ca-card');
  card.noValidate = true;
  const ttl = h('b');
  ttl.appendChild(h('i', 'fas fa-bullhorn'));
  ttl.appendChild(document.createTextNode(' নতুন ঘোষণা'));
  card.appendChild(ttl);
  card.appendChild(h('p', 'ca-help', 'হেডলাইন ক্লাব পেজের উপরের চলমান ঘোষণা-বারে দেখাবে।'));

  const tIn = h('input', 'ca-in');
  tIn.id = 'caTitle';
  tIn.maxLength = 100;
  tIn.required = true;
  tIn.placeholder = 'যেমন: আগামীকাল বিকাল ৫টায় জরুরি সভা';
  const tl = h('label', 'ca-lb');
  tl.htmlFor = tIn.id;
  const tls = h('span', '', 'হেডলাইন');
  tls.appendChild(h('i', 'required-mark', '*'));
  tl.appendChild(tls);
  const tCnt = nt(h('small', '', '0/100'));
  tl.appendChild(tCnt);
  card.appendChild(tl);
  card.appendChild(tIn);
  const tErr = h('div', 'field-error-msg');
  tErr.dataset.errorFor = tIn.id;
  tErr.setAttribute('role', 'alert');
  tErr.appendChild(h('i', 'fas fa-circle-exclamation'));
  tErr.appendChild(h('span', '', 'হেডলাইন দিন'));
  card.appendChild(tErr);

  const dIn = h('textarea', 'ca-in');
  dIn.id = 'caDesc';
  dIn.rows = 3;
  dIn.maxLength = 190;
  dIn.placeholder = 'নোটিফিকেশনে হেডলাইনের সাথে যাবে';
  const dl = h('label', 'ca-lb');
  dl.htmlFor = dIn.id;
  dl.appendChild(h('span', '', 'বিস্তারিত (ঐচ্ছিক)'));
  const dCnt = nt(h('small', '', '0/190'));
  dl.appendChild(dCnt);
  card.appendChild(dl);
  card.appendChild(dIn);

  let notifyIn = null;
  let urgentIn = null;
  let urgentRow = null;
  let aud = null;
  let prev = null;
  let prevTx = null;
  if (ctx.canNotify) {
    const o1 = h('label', 'ca-opt');
    const t1 = h('span');
    t1.appendChild(h('b', '', 'সদস্যদের নোটিফিকেশন পাঠান'));
    t1.appendChild(h('small', '', 'অ্যাপে জয়েন করা সদস্যরা বেল, ইনবক্স ও পুশে পাবেন'));
    o1.appendChild(t1);
    const [s1, i1] = sw('সদস্যদের নোটিফিকেশন পাঠান');
    notifyIn = i1;
    notifyIn.checked = true;
    o1.appendChild(s1);
    card.appendChild(o1);

    urgentRow = h('label', 'ca-opt');
    const t2 = h('span');
    t2.appendChild(h('b', '', 'জরুরি'));
    t2.appendChild(h('small', '', 'উচ্চ গুরুত্বের নোটিফিকেশন হিসেবে যাবে'));
    urgentRow.appendChild(t2);
    const [s2, i2] = sw('জরুরি');
    urgentIn = i2;
    urgentRow.appendChild(s2);
    card.appendChild(urgentRow);

    aud = h('div', 'ca-aud', 'সদস্য সংখ্যা লোড হচ্ছে…');
    card.appendChild(aud);
    prev = h('div', 'ca-prev');
    prev.appendChild(h('i', 'fas fa-bell'));
    const pv = h('div');
    pv.appendChild(h('small', '', 'সদস্যরা এভাবে দেখবেন'));
    prevTx = nt(h('span'));
    pv.appendChild(prevTx);
    prev.appendChild(pv);
    card.appendChild(prev);
  }

  const send = h('button', 'ca-send');
  send.type = 'submit';
  send.appendChild(h('i', 'fas fa-paper-plane'));
  const sendTx = h('span', '', 'ঘোষণা দিন');
  send.appendChild(sendTx);
  card.appendChild(send);
  wrap.appendChild(card);

  const chips = h('div', 'ca-chips');
  chips.setAttribute('role', 'group');
  wrap.appendChild(chips);
  const list = h('div', 'ca');
  wrap.appendChild(list);
  root.appendChild(wrap);

  const notifyMsg = () => {
    const t = tIn.value.trim();
    const d = dIn.value.trim();
    return (d ? t + ' — ' + d : t).slice(0, 300);
  };
  const remaining = () => (sent === null || sent === undefined || sent.err ? null : Math.max(0, DAILY - sent.filter((a) => Date.now() - new Date(a.created_at).getTime() < 86400000).length));
  const wantNotify = () => !!(notifyIn && notifyIn.checked && audience && audience.reach > 0 && remaining() !== 0);

  function syncForm() {
    tCnt.textContent = tIn.value.length + '/100';
    dCnt.textContent = dIn.value.length + '/190';
    if (!notifyIn) return;
    const on = notifyIn.checked;
    urgentRow.hidden = !on;
    aud.hidden = !on;
    prev.hidden = !on || !tIn.value.trim();
    prev.classList.toggle('urgent', !!urgentIn.checked);
    prevTx.textContent = '📢 ' + (club.name || '') + ': ' + notifyMsg();
    if (!audience) aud.textContent = 'সদস্য সংখ্যা লোড হচ্ছে…';
    else if (audience.reach === 0) aud.textContent = 'নোটিফিকেশন কারো কাছে যাবে না: কোনো সদস্যের অ্যাপ অ্যাকাউন্ট লিংক করা নেই। অ্যাপে জয়েন করা সদস্যরাই নোটিফিকেশন পান। ঘোষণা শুধু ক্লাব পেজে দেখাবে।';
    else if (remaining() === 0) aud.textContent = 'গত ২৪ ঘণ্টায় ৫টা নোটিফিকেশন পাঠানো হয়ে গেছে। ঘোষণা শুধু ক্লাব পেজে দেখাবে।';
    else {
      const r = remaining();
      aud.textContent = 'নোটিফিকেশন যাবে ' + bn(audience.reach) + ' জনের কাছে (মোট ' + bn(audience.total) + ' জন সদস্য)।' + (r === null ? '' : ' আজ আর ' + bn(r) + 'টা পাঠানো যাবে।');
    }
    sendTx.textContent = wantNotify() ? 'ঘোষণা দিন ও নোটিফিকেশন পাঠান' : 'ঘোষণা দিন';
  }
  tIn.addEventListener('input', syncForm);
  dIn.addEventListener('input', syncForm);
  if (notifyIn) {
    notifyIn.addEventListener('change', syncForm);
    urgentIn.addEventListener('change', syncForm);
  }

  function paintChips() {
    chips.textContent = '';
    const opts = [['live', 'ক্লাব পেজে চলছে', posts]];
    if (ctx.canNotify) opts.push(['sent', 'পাঠানো নোটিফিকেশন', sent && !sent.err ? sent : null]);
    if (opts.length < 2) return;
    opts.forEach(([k, l, arr]) => {
      const b = h('button', 'ca-chip', arr ? l + ' ' + bn(arr.length) : l);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(tab === k));
      b.addEventListener('click', () => { tab = k; paintChips(); paint(); });
      chips.appendChild(b);
    });
  }

  function postRow(p) {
    const r = h('div', 'ca-row');
    const ic = h('span', 'ca-ic');
    ic.appendChild(h('i', 'fas fa-bullhorn'));
    r.appendChild(ic);
    const tx = h('span', 'ca-tx');
    tx.appendChild(nt(h('b', '', p.title || '')));
    if (p.description) tx.appendChild(nt(h('p', '', p.description)));
    tx.appendChild(nt(h('small', '', fmtWhen(p.created_at))));
    r.appendChild(tx);
    if (ctx.canDelete) {
      const del = h('button', 'ca-del');
      del.type = 'button';
      del.setAttribute('aria-label', 'মুছুন');
      del.appendChild(h('i', 'fas fa-trash'));
      del.addEventListener('click', async () => {
        const ok = await proAsk({ title: 'ঘোষণা মুছবেন?', msg: 'ক্লাব পেজের ঘোষণা-বার থেকে সরে যাবে। পাঠানো নোটিফিকেশন ফেরত আসবে না।', yes: 'মুছে ফেলুন', no: 'থাক', danger: true });
        if (!ok) return;
        const { error } = await supabase.from('club_posts').delete().eq('id', p.id);
        if (error) { toast('মোছা যায়নি: ' + (error.code === '42501' ? 'অনুমতি নেই' : error.message), 'error'); return; }
        posts = posts.filter((x) => x.id !== p.id);
        paintChips();
        paint();
        toast('ঘোষণা মুছে ফেলা হয়েছে');
      });
      r.appendChild(del);
    }
    return r;
  }
  function sentRow(a) {
    const r = h('div', 'ca-row');
    const ic = h('span', 'ca-ic' + (a.is_urgent ? ' urg' : ''));
    ic.appendChild(h('i', 'fas fa-bell'));
    r.appendChild(ic);
    const tx = h('span', 'ca-tx');
    const b = h('b');
    b.appendChild(nt(h('span', '', a.message || '')));
    if (a.is_urgent) b.appendChild(h('span', 'ca-tag', 'জরুরি'));
    tx.appendChild(b);
    tx.appendChild(h('small', '', bn(a.recipient_count || 0) + ' জনের কাছে গেছে · ' + fmtWhen(a.created_at)));
    r.appendChild(tx);
    return r;
  }

  function paint() {
    list.textContent = '';
    const arr = tab === 'sent' ? sent : posts;
    if (!arr) { list.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : ''); return; }
    if (arr.err) { list.appendChild(empty('fa-lock', 'ইতিহাস দেখা যাচ্ছে না')); return; }
    if (!arr.length) {
      list.appendChild(tab === 'sent' ? empty('fa-bell-slash', 'এখনো কোনো নোটিফিকেশন পাঠানো হয়নি') : empty('fa-bullhorn', 'এখন ক্লাব পেজে কোনো ঘোষণা নেই'));
      return;
    }
    const box = h('div', 'ca-box');
    arr.forEach((x) => box.appendChild(tab === 'sent' ? sentRow(x) : postRow(x)));
    list.appendChild(box);
  }

  async function loadPosts() {
    const { data, error } = await supabase.from('club_posts').select('id, title, description, created_at').eq('club_id', club.id).eq('type', 'announcement').order('created_at', { ascending: false });
    posts = error ? [] : data || [];
    if (error) toast('ঘোষণা আনা যায়নি, আবার চেষ্টা করুন', 'error');
  }
  async function loadSent() {
    if (!ctx.canNotify) return;
    const { data, error } = await supabase.from('club_announcements').select('id, message, is_urgent, recipient_count, created_at').eq('club_id', club.id).order('created_at', { ascending: false }).limit(50);
    sent = error ? Object.assign([], { err: true }) : data || [];
  }
  async function loadAudience() {
    if (!ctx.canNotify) return;
    const head = { count: 'exact', head: true };
    let q = supabase.from('club_members').select('user_id', head).eq('club_id', club.id).not('user_id', 'is', null);
    if (ctx.myId) q = q.neq('user_id', ctx.myId);
    const [t, r] = await Promise.all([supabase.from('club_members').select('id', head).eq('club_id', club.id), q]);
    audience = { total: (t && t.count) || 0, reach: (r && r.count) || 0 };
  }
  async function load() {
    await Promise.all([loadPosts(), loadSent(), loadAudience()]);
    syncForm();
    paintChips();
    paint();
  }

  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (window.SFValidateForm && !window.SFValidateForm(card)) { toast('হেডলাইন দিন', 'error'); return; }
    const title = tIn.value.trim();
    if (!title) return;
    const desc = dIn.value.trim();
    const notify = wantNotify();
    const urgent = notify && !!urgentIn.checked;
    if (notify) {
      const ok = await proAsk({
        title: urgent ? 'জরুরি নোটিফিকেশন পাঠাবেন?' : 'নোটিফিকেশন পাঠাবেন?',
        msg: 'ঘোষণাটি ক্লাব পেজে দেখাবে এবং ' + bn(audience.reach) + ' জন সদস্যের কাছে নোটিফিকেশন যাবে। পাঠানোর পর নোটিফিকেশন ফেরত নেওয়া যাবে না।',
        yes: 'হ্যাঁ, পাঠান', no: 'থাক',
      });
      if (!ok) return;
    }
    const run = async () => {
      const { data: post, error: pe } = await supabase.from('club_posts').insert({ club_id: club.id, type: 'announcement', title, description: desc || null }).select('id, title, description, created_at').single();
      if (pe || !post) { toast('ঘোষণা দেওয়া যায়নি: ' + (pe && pe.code === '42501' ? 'অনুমতি নেই' : (pe ? pe.message : 'আবার চেষ্টা করুন')), 'error'); return; }
      posts = [post].concat(posts || []);
      tIn.value = '';
      dIn.value = '';
      if (urgentIn) urgentIn.checked = false;
      if (!notify) { toast('ঘোষণা ক্লাব পেজে দেওয়া হয়েছে ✓'); return; }
      const { data, error } = await supabase.rpc('club_send_announcement', { p_club_id: club.id, p_message: (desc ? title + ' — ' + desc : title).slice(0, 300), p_urgent: urgent });
      if (error) { toast('ঘোষণা ক্লাব পেজে দেওয়া হয়েছে, কিন্তু নোটিফিকেশন যায়নি: ' + error.message, 'error'); return; }
      const n = data && typeof data.recipient_count === 'number' ? data.recipient_count : audience.reach;
      toast('ঘোষণা দেওয়া হয়েছে, ' + bn(n) + ' জনের কাছে নোটিফিকেশন গেছে ✓');
      await loadSent();
    };
    if (window.SFLoading) await window.SFLoading.wrap(send, run, { label: 'পাঠানো হচ্ছে…' });
    else await run();
    syncForm();
    paintChips();
    paint();
  });

  syncForm();
  paintChips();
  paint();
  load();
  return { reload: load };
}

// ============ ইনবক্স ============
// ctx: { club }
export function mountClubInbox(root, ctx) {
  injectStyle();
  const club = ctx.club;
  let items = null;
  let tab = 'all';

  root.textContent = '';
  const wrap = h('div', 'ca');
  wrap.appendChild(h('p', 'ca-help', 'অন্য ক্লাব তাদের ইভেন্টে আপনার ক্লাবকে আমন্ত্রণ জানালে এখানে আসে।'));
  const top = h('div', 'ci-top');
  const total = h('b');
  top.appendChild(total);
  const allBtn = h('button', 'ci-all');
  allBtn.type = 'button';
  allBtn.appendChild(h('i', 'fas fa-check-double'));
  allBtn.appendChild(document.createTextNode(' সব পড়া হয়েছে'));
  top.appendChild(allBtn);
  wrap.appendChild(top);
  const chips = h('div', 'ca-chips');
  chips.setAttribute('role', 'group');
  wrap.appendChild(chips);
  const list = h('div', 'ca');
  wrap.appendChild(list);
  root.appendChild(wrap);

  const unread = () => (items || []).filter((n) => !n.is_read);

  allBtn.addEventListener('click', async () => {
    if (!unread().length) return;
    const run = async () => {
      const { error } = await supabase.from('club_notifications').update({ is_read: true }).eq('receiver_club_id', club.id).eq('is_read', false);
      if (error) { toast('বদলানো যায়নি: ' + (error.code === '42501' ? 'অনুমতি নেই' : error.message), 'error'); return; }
      items.forEach((n) => { n.is_read = true; });
      repaint();
      toast('সব পড়া হয়েছে ✓');
    };
    if (window.SFLoading) await window.SFLoading.wrap(allBtn, run, { label: 'অপেক্ষা করুন…' });
    else await run();
  });

  function paintTop() {
    const u = unread().length;
    total.textContent = items ? (u ? bn(u) + 'টি নতুন আমন্ত্রণ' : 'নতুন কিছু নেই') : '';
    allBtn.hidden = !u;
    chips.textContent = '';
    [['all', 'সব', (items || []).length], ['new', 'নতুন', u]].forEach(([k, l, n]) => {
      const b = h('button', 'ca-chip', items ? l + ' ' + bn(n) : l);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(tab === k));
      b.addEventListener('click', () => { tab = k; paintTop(); paint(); });
      chips.appendChild(b);
    });
  }

  function logo(sender, cls) {
    const lg = h('span', cls || 'ci-logo');
    if (sender && sender.logo_image) {
      const im = h('img');
      im.src = sender.logo_image;
      im.alt = '';
      im.loading = 'lazy';
      im.onerror = () => { im.remove(); lg.appendChild(h('i', 'fas fa-users')); };
      lg.appendChild(im);
    } else lg.appendChild(h('i', 'fas fa-users'));
    return lg;
  }
  function whenTag(post) {
    if (!post || !post.event_date) return null;
    const past = post.event_date < todayDhaka();
    const today = post.event_date === todayDhaka();
    return h('span', 'ci-when' + (past ? ' past' : ''), past ? 'শেষ' : today ? 'আজ' : 'আসন্ন');
  }

  function row(n) {
    const r = h('button', 'ci-row' + (n.is_read ? '' : ' new'));
    r.type = 'button';
    r.appendChild(logo(n.sender));
    const tx = h('span', 'ca-tx');
    const b = h('b');
    b.appendChild(nt(h('span', '', (n.sender && n.sender.name) || 'অজানা ক্লাব')));
    if (!(n.sender && n.sender.name)) b.firstChild.removeAttribute('data-no-i18n');
    tx.appendChild(b);
    const sm = h('small');
    sm.appendChild(nt(h('span', '', (n.post && n.post.title) || 'পোস্টটি মুছে ফেলা হয়েছে')));
    if (!(n.post && n.post.title)) sm.firstChild.removeAttribute('data-no-i18n');
    if (n.post && n.post.event_date) sm.appendChild(nt(h('span', '', ' · ' + fmtDate(n.post.event_date))));
    const w = whenTag(n.post);
    if (w) sm.appendChild(w);
    tx.appendChild(sm);
    r.appendChild(tx);
    if (!n.is_read) { const d = h('span', 'ci-dot'); d.setAttribute('aria-label', 'নতুন'); r.appendChild(d); }
    r.addEventListener('click', () => openDetail(n));
    return r;
  }

  function paint() {
    list.textContent = '';
    if (!items) { list.insertAdjacentHTML('beforeend', window.SFLoader ? window.SFLoader.block('লোড হচ্ছে…') : ''); return; }
    const arr = tab === 'new' ? unread() : items;
    if (!arr.length) { list.appendChild(empty('fa-inbox', tab === 'new' ? 'নতুন কোনো আমন্ত্রণ নেই' : 'এখনো কোনো আমন্ত্রণ আসেনি')); return; }
    const box = h('div', 'ca-box');
    arr.forEach((n) => box.appendChild(row(n)));
    list.appendChild(box);
  }
  function repaint() { paintTop(); paint(); }

  async function markRead(n) {
    const { error } = await supabase.from('club_notifications').update({ is_read: true }).eq('id', n.id);
    if (!error) { n.is_read = true; repaint(); }
  }

  function openDetail(n) {
    const box = h('div', 'ci-d');
    const s = h('div', 'ci-snd');
    s.appendChild(logo(n.sender));
    const st = h('span');
    const sn = nt(h('b', '', (n.sender && n.sender.name) || 'অজানা ক্লাব'));
    st.appendChild(sn);
    st.appendChild(h('small', '', 'আপনার ক্লাবকে একটি ইভেন্টে আমন্ত্রণ জানিয়েছে'));
    s.appendChild(st);
    box.appendChild(s);
    const p = n.post;
    if (p && p.image) {
      const im = h('img', 'ci-img');
      im.src = p.image;
      im.alt = '';
      im.addEventListener('click', () => window.openImageLightbox && window.openImageLightbox(p.image));
      box.appendChild(im);
    }
    const pb = h('div', 'ci-post');
    if (p) {
      pb.appendChild(nt(h('b', '', p.title || '')));
      if (p.event_date) {
        const dt = h('span', 'dt');
        dt.appendChild(nt(h('span', '', fmtDate(p.event_date, true))));
        const w = whenTag(p);
        if (w) dt.appendChild(w);
        pb.appendChild(dt);
      }
      if (p.description) pb.appendChild(nt(h('p', '', p.description)));
    } else pb.appendChild(h('p', '', 'পোস্টটি মুছে ফেলা হয়েছে'));
    pb.appendChild(nt(h('small', '', fmtWhen(n.created_at))));
    box.appendChild(pb);
    const acts = h('div', 'ci-acts');
    if (p && p.contact_phone) {
      const c = h('a', 'ci-call');
      c.href = 'tel:' + String(p.contact_phone).replace(/[^\d+]/g, '');
      c.appendChild(h('i', 'fas fa-phone'));
      c.appendChild(document.createTextNode(' কল করুন'));
      acts.appendChild(c);
    }
    if (p && n.sender && n.sender.slug && n.source_post_id) {
      const a = h('a', 'ci-see');
      a.href = '/' + encodeURIComponent(n.sender.slug) + '/post/' + encodeURIComponent(n.source_post_id);
      a.appendChild(h('i', 'fas fa-arrow-up-right-from-square'));
      a.appendChild(document.createTextNode(' পোস্ট দেখুন'));
      acts.appendChild(a);
    }
    if (acts.firstChild) box.appendChild(acts);
    openSheet({ title: 'আমন্ত্রণ', body: box });
    if (!n.is_read) markRead(n);
  }

  async function load() {
    const { data, error } = await supabase
      .from('club_notifications')
      .select('id, is_read, created_at, source_post_id, sender:clubs!sender_club_id(name, logo_image, slug), post:club_posts!source_post_id(title, description, event_date, image, contact_phone)')
      .eq('receiver_club_id', club.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) { items = items || []; toast('ইনবক্স আনা যায়নি, আবার চেষ্টা করুন', 'error'); }
    else items = data || [];
    repaint();
  }

  repaint();
  load();
  return { reload: load };
}
