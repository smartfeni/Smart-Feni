// path: src/lib/consoleLocalRide.js
// ============================================================
// /console/local-rides — একটা রাইডের বিস্তারিত (যাত্রী/ড্রাইভার, অফার, টাইমলাইন) ও অ্যাডমিনের কাজ
// RPC (অনুমতি সার্ভারে চেক: local_ride.view দেখা, local_ride.manage কাজ):
//   admin_local_ride_get(p_key)                         বিস্তারিত (request_no বা id)
//   admin_local_ride_cancel(p_request_id, p_reason)     বাতিল (খোলা/কনফার্ম)
//   admin_local_ride_reopen(p_request_id, p_reason)     মার্কেটে ফেরত (কনফার্ম, যাত্রা শুরুর আগে)
//   admin_local_ride_complete(p_request_id, p_note)     আটকে থাকা কনফার্ম রাইড সম্পন্ন
//   admin_local_ride_note(p_request_id, p_note)         টাইমলাইনে নোট
// টাইমলাইন আসে local_ride_events থেকে (DB ট্রিগার private.local_ride_track লেখে)।
// শিট: consoleOrderActions.js-এর openSheet (স্টাইল .oa-* local-rides.astro-র is:global-এ)।
// সব লেখা textContent দিয়ে বসে।
// ============================================================
import { supabase } from './supabase.js';
import { openSheet, field, textArea } from './consoleOrderActions.js';

const BN = '০১২৩৪৫৬৭৮৯';
const bn = (n) => String(n).replace(/\d/g, (d) => BN[d]);
const tk = (n) => '৳' + bn(Math.round(Number(n) || 0));
const toast = (t, type = 'success') => window.showToast?.(t, type);

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
const safePhone = (p) => String(p || '').replace(/[^0-9+]/g, '');

export const WHO_BN = { customer: 'যাত্রী', driver: 'ড্রাইভার', admin: 'অ্যাডমিন', system: 'সিস্টেম' };
const STATUS_BN = { open: 'খোঁজা চলছে', confirmed: 'কনফার্ম', completed: 'সম্পন্ন', cancelled: 'বাতিল', expired: 'মেয়াদ শেষ' };
const REASON_BN = {
  reason_required: 'কারণ লিখুন (অন্তত ৩ অক্ষর)',
  reason_too_long: 'কারণ ৩০০ অক্ষরের মধ্যে লিখুন',
  note_required: 'নোট লিখুন',
  note_too_long: 'নোট ৫০০ অক্ষরের মধ্যে লিখুন',
  not_found: 'রাইড পাওয়া যায়নি',
  not_cancellable: 'এই অবস্থায় বাতিল করা যায় না',
  not_confirmed: 'রাইড এখন কনফার্ম অবস্থায় নেই',
  already_started: 'যাত্রা শুরু হয়ে গেছে, এখন মার্কেটে ফেরত দেওয়া যায় না',
};

function when(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return bn(d.toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Dhaka' }));
}

function eventText(ev) {
  const m = ev.meta || {};
  switch (ev.event_type) {
    case 'created': return 'রিকোয়েস্ট তৈরি' + (m.matched_drivers != null ? ' · ' + bn(m.matched_drivers) + ' জন ড্রাইভারকে জানানো হয়েছে' : '');
    case 'offer_made': return 'অফার: ' + (m.driver_name || 'ড্রাইভার') + ' ' + tk(m.price);
    case 'offer_withdrawn': return 'অফার তুলে নিয়েছেন: ' + (m.driver_name || 'ড্রাইভার');
    case 'fare_raised': return 'যাত্রী ভাড়া বাড়িয়েছেন ' + tk(m.old) + ' → ' + tk(m.new);
    case 'confirmed': return 'কনফার্ম: ' + (m.driver_name || 'ড্রাইভার') + ' ' + tk(m.price);
    case 'arrived': return 'ড্রাইভার পিকআপে পৌঁছেছেন';
    case 'started': return 'যাত্রা শুরু';
    case 'completed': return m.by === 'admin' ? 'অ্যাডমিন সম্পন্ন করেছেন' : 'ট্রিপ সম্পন্ন';
    case 'cancelled': return (WHO_BN[m.by] || '') + ' বাতিল করেছেন' + (m.from_status === 'confirmed' ? ' (কনফার্মের পর)' : '');
    case 'expired': return 'মেয়াদ শেষ, কেউ কনফার্ম হয়নি';
    case 'reopened': return m.by === 'driver'
      ? 'ড্রাইভার ' + (m.from_driver_name || '') + ' ট্রিপ ছেড়েছেন, আবার মার্কেটে'
      : 'অ্যাডমিন মার্কেটে ফেরত দিয়েছেন' + (m.from_driver_name ? ' (' + m.from_driver_name + '-এর কাছ থেকে)' : '');
    case 'admin_note': return 'অ্যাডমিনের নোট';
    default: return ev.event_type;
  }
}

function personRow(label, p, extra) {
  const d = el('div', 'lrd-person');
  d.appendChild(el('span', 'lrd-k', label));
  const v = el('span', 'lrd-v', (p && p.name) || 'নাম নেই');
  if (extra) v.appendChild(el('small', null, extra));
  d.appendChild(v);
  const ph = safePhone(p && p.phone);
  if (ph) { const a = el('a', 'lrd-call', 'কল'); a.href = 'tel:' + ph; d.appendChild(a); }
  return d;
}

async function runRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) return { error: /not_allowed|42501/.test(String(error.message || '')) ? 'এই কাজের অনুমতি নেই' : 'হয়নি, আবার চেষ্টা করুন।' };
  if (data && data.ok === false) return { error: REASON_BN[data.reason] || 'হয়নি, আবার চেষ্টা করুন।' };
  return { data };
}

// সাপোর্ট চ্যাটের রাইড রিপোর্ট থেকে রাইড বাতিল (খোলা/কনফার্ম; অনুমতি সার্ভারে চেক: local_ride.manage)
export function openRideCancelSheet(ride, reload) {
  const st = ride.status;
  reasonSheet({
    title: 'রাইড বাতিল করবেন?',
    line: (ride.request_no || '') + ' · ' + (STATUS_BN[st] || st),
    okText: 'বাতিল করুন', danger: true, rpc: 'admin_local_ride_cancel', argName: 'p_reason', ride,
    label: 'কারণ', hint: 'যাত্রী' + (st === 'confirmed' ? ' ও ড্রাইভার' : '') + ' কারণসহ নোটিফিকেশন পাবেন।',
    okMsg: 'রাইড বাতিল করা হয়েছে', after: reload,
  });
}

function reasonSheet({ title, line, label, hint, okText, danger, rpc, argName, ride, okMsg, after }) {
  openSheet({
    title,
    line,
    okText,
    danger,
    build: (b) => {
      if (hint) b.appendChild(el('p', 'oa-hint', hint));
      const t = textArea(rpc === 'admin_local_ride_note' ? 500 : 300);
      t.dataset.k = 'v';
      field(b, label, t, true);
    },
    submit: async (b) => {
      const v = b.querySelector('[data-k="v"]').value.trim();
      const min = rpc === 'admin_local_ride_note' ? 1 : 3;
      if (v.length < min) return { error: min > 1 ? 'অন্তত ৩ অক্ষর লিখুন' : 'নোট লিখুন' };
      const res = await runRpc(rpc, { p_request_id: ride.id, [argName]: v });
      if (res.error) return res;
      toast(okMsg);
      after();
      return undefined;
    },
  });
}

// রাইডের যাত্রী↔ড্রাইভার চ্যাট, শুধু পড়ার মোডে (ChatModal kind=local_ride, readOnly)।
// ChatModal পেজে বসানো থাকতে হবে। ড্রাইভার পরে বদলে গেলে আগের ড্রাইভারের মেসেজ "অজানা" দেখাতে পারে।
export async function openRideChat(rideId) {
  if (!window.openChatModal) { toast('চ্যাট খোলা যায়নি', 'error'); return; }
  const { data: rq } = await supabase.from('local_ride_requests').select('customer_id, accepted_driver_id, request_no').eq('id', rideId).maybeSingle();
  let driverUser = null;
  if (rq && rq.accepted_driver_id) {
    const { data: d } = await supabase.from('local_ride_drivers').select('user_id').eq('id', rq.accepted_driver_id).maybeSingle();
    driverUser = (d && d.user_id) || null;
  }
  const ids = [rq && rq.customer_id, driverUser].filter(Boolean);
  const names = {};
  if (ids.length) {
    const { data: ps } = await supabase.from('profiles').select('id, full_name').in('id', ids);
    (ps || []).forEach((p) => { names[p.id] = p.full_name; });
  }
  window.openChatModal({
    requestId: rideId,
    otherPartyName: 'রাইড ' + ((rq && rq.request_no) || '') + ' · চ্যাট',
    readOnly: true,
    kind: 'local_ride',
    customerId: rq ? rq.customer_id : null,
    customerName: (rq && names[rq.customer_id]) || '',
    riderId: driverUser,
    riderName: (driverUser && names[driverUser]) || '',
    customerLabel: 'যাত্রী',
    riderLabel: 'ড্রাইভার',
  });
}

// box: যেখানে বিস্তারিত আঁকা হবে। key: request_no বা id। reload(): তালিকা ও বিস্তারিত নতুন করে।
export async function renderRideDetail(box, key, reload) {
  box.textContent = '';
  box.appendChild(el('p', 'lrd-loading', 'লোড হচ্ছে…'));
  const { data, error } = await supabase.rpc('admin_local_ride_get', { p_key: key });
  box.textContent = '';
  if (error || !data || data.ok === false) {
    box.appendChild(el('p', 'lrd-loading', error ? 'লোড করা যায়নি' : 'রাইড পাওয়া যায়নি'));
    return null;
  }
  const r = data.ride || {};
  const st = r.live_status || r.status;
  const line = (r.request_no || '') + ' · ' + (STATUS_BN[st] || st) + ' · ' + tk(r.final_price != null ? r.final_price : r.fare);

  const people = el('div', 'lrd-sec');
  people.appendChild(personRow('যাত্রী', data.customer));
  if (data.driver) people.appendChild(personRow('ড্রাইভার', data.driver, [data.driver.vehicle_type, data.driver.vehicle_number].filter(Boolean).join(' · ')));
  if (r.note) people.appendChild(el('p', 'lrd-note', 'যাত্রীর নোট: ' + r.note));
  if (r.status === 'cancelled') {
    people.appendChild(el('p', 'lrd-note warn', (WHO_BN[r.cancelled_by] || '') + ' বাতিল করেছেন' + (r.cancel_reason ? '। কারণ: ' + r.cancel_reason : '')));
  }
  if (Number(data.reports) > 0) people.appendChild(el('p', 'lrd-note warn', 'এই রাইডে ' + bn(data.reports) + 'টা রিপোর্ট আছে (রিপোর্ট ট্যাবে দেখুন)'));
  box.appendChild(people);

  // চ্যাট দেখুন (শুধু দেখা; অ্যাডমিন লিখতে পারে না)
  if (data.driver || st === 'completed') {
    const cw = el('div', 'lrd-acts');
    const cb = el('button', 'lrd-btn line', 'চ্যাট দেখুন');
    cb.type = 'button';
    cb.addEventListener('click', () => openRideChat(r.id));
    cw.appendChild(cb);
    box.appendChild(cw);
  }

  // কাজ
  if (data.can_manage) {
    const acts = el('div', 'lrd-acts');
    const done = () => reload && reload();
    const btn = (text, cls, fn) => { const b = el('button', 'lrd-btn ' + cls, text); b.type = 'button'; b.addEventListener('click', fn); acts.appendChild(b); };
    if (st === 'confirmed' && !r.started_at) {
      btn('মার্কেটে ফেরত', 'navy', () => reasonSheet({
        title: 'মার্কেটে ফেরত দেবেন?', line, okText: 'ফেরত দিন', rpc: 'admin_local_ride_reopen', argName: 'p_reason', ride: r,
        label: 'কারণ', hint: 'ড্রাইভার সরে যাবেন, রাইড আবার ৩০ মিনিটের জন্য খুলবে, মিলে যাওয়া অনলাইন ড্রাইভাররা নোটিফিকেশন পাবেন। যাত্রী ও পুরনো ড্রাইভারকে জানানো হবে।',
        okMsg: 'রাইড আবার মার্কেটে খোলা হয়েছে', after: done,
      }));
    }
    if (st === 'confirmed') {
      btn('সম্পন্ন করুন', 'green', () => reasonSheet({
        title: 'রাইড সম্পন্ন হিসেবে বন্ধ করবেন?', line, okText: 'সম্পন্ন করুন', rpc: 'admin_local_ride_complete', argName: 'p_note', ride: r,
        label: 'কেন (টাইমলাইনে থাকবে)', hint: 'ড্রাইভার "ট্রিপ শেষ" চাপতে ভুলে গেলে বা আটকে থাকলে ব্যবহার করুন।',
        okMsg: 'রাইড সম্পন্ন করা হয়েছে', after: done,
      }));
    }
    if (st === 'open' || st === 'confirmed') {
      btn('বাতিল', 'red', () => reasonSheet({
        title: 'রাইড বাতিল করবেন?', line, okText: 'বাতিল করুন', danger: true, rpc: 'admin_local_ride_cancel', argName: 'p_reason', ride: r,
        label: 'কারণ', hint: 'যাত্রী' + (st === 'confirmed' ? ' ও ড্রাইভার' : '') + ' কারণসহ নোটিফিকেশন পাবেন।',
        okMsg: 'রাইড বাতিল করা হয়েছে', after: done,
      }));
    }
    btn('নোট', 'line', () => reasonSheet({
      title: 'নোট যোগ করুন', line, okText: 'যোগ করুন', rpc: 'admin_local_ride_note', argName: 'p_note', ride: r,
      label: 'নোট', hint: 'শুধু অ্যাডমিনরা টাইমলাইনে দেখবেন।', okMsg: 'নোট যোগ হয়েছে', after: done,
    }));
    box.appendChild(acts);
  }

  // অফার
  const offers = data.offers || [];
  if (offers.length) {
    const sec = el('div', 'lrd-sec');
    sec.appendChild(el('b', 'lrd-h', 'অফার (' + bn(offers.length) + ')'));
    const OST = { active: 'চালু', accepted: 'গৃহীত', withdrawn: 'তুলে নেওয়া', closed_by_other: 'অন্যজন পেয়েছেন' };
    offers.forEach((o) => {
      const row = el('div', 'lrd-offer');
      row.appendChild(el('span', null, (o.driver_name || 'ড্রাইভার')));
      row.appendChild(el('span', 'lrd-ost', OST[o.status] || o.status));
      row.appendChild(el('b', null, tk(o.price)));
      sec.appendChild(row);
    });
    box.appendChild(sec);
  }

  // টাইমলাইন
  const events = data.events || [];
  const tl = el('div', 'lrd-sec');
  tl.appendChild(el('b', 'lrd-h', 'টাইমলাইন'));
  if (!events.length) tl.appendChild(el('p', 'lrd-note', 'এই রাইডের ইভেন্ট লগ নেই (লগ চালুর আগের রাইড)।'));
  const ol = el('ol', 'lrd-tl');
  events.forEach((ev) => {
    const li = el('li');
    li.appendChild(el('span', 'lrd-ev', eventText(ev)));
    li.appendChild(el('small', null, [when(ev.created_at), ev.actor_name].filter(Boolean).join(' · ')));
    if (ev.note) li.appendChild(el('p', 'lrd-evnote', ev.note));
    ol.appendChild(li);
  });
  tl.appendChild(ol);
  box.appendChild(tl);
  return data;
}
