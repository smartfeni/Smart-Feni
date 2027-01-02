// path: src/lib/marketRider.js
// ============================================================
// কুইক ডেলিভারি — রাইডারের কার্ডের অংশ (delivery-hero ও pro/hero/delivery দুই জায়গায় একই)। ধাপ ৮।
// - marketBadge(req): ফিড/চলমান কার্ডের ব্যাজ (কুইক ডেলিভারি / অর্ডার এনিথিং / পাঠান)
// - marketRiderHtml(req, esc): অর্ডার এনিথিং ও পাঠানোর তথ্য + দাম পাঠানোর ফর্ম + টাকার হিসাব (HTML, সব লেখা esc করা)
// - bindMarketRider(card, req, supabase, onDone): ছবি (signed URL), দাম পাঠানো (rider_submit_purchase_price), রসিদ আপলোড
// ছবি/রসিদ: private bucket chat-images/<request_id>/... (কাস্টমার, অ্যাসাইন হওয়া রাইডার, অ্যাডমিন পড়ে)
// ============================================================
import { compressImage } from './imageCompress.js';

const BN = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const TK = (n) => '৳' + BN(Math.round(Number(n) || 0));

export function marketBadge(req) {
  const t = req.order_type === 'anything' ? ['fa-bag-shopping', 'অর্ডার এনিথিং'] : req.order_type === 'send' ? ['fa-box', 'পাঠান / এনে দাও'] : ['fa-bolt', 'কুইক ডেলিভারি'];
  return '<span style="display:inline-flex;align-items:center;gap:6px;margin-bottom:8px;padding:4px 11px;border-radius:999px;background:linear-gradient(135deg,#E8551C,#FF8A55);color:#fff;font-size:0.78rem;font-weight:800;letter-spacing:0.2px;"><i class="fas ' + t[0] + '"></i> ' + t[1] + '</span>';
}

function cleanDesc(req) {
  return String(req.description || '').replace(/^(যেকোনো কিছু|পাঠান)( · [^·]+)?? · /, '');
}

function telBtn(phone, label) {
  const p = String(phone || '').replace(/[^\d+]/g, '');
  if (!p) return '';
  return '<a href="tel:' + p + '" style="display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border-radius:12px;background:#1B2A4A;color:#fff;font-weight:700;text-decoration:none;font-size:0.9rem;"><i class="fas fa-phone"></i> ' + label + '</a>';
}

export function marketRiderHtml(req, esc) {
  const isSend = req.order_type === 'send';
  const verified = !!req.advance_verified;
  const pickupDone = !!req.pickup_done_at;
  // শুধু চার্জ অগ্রিম দেওয়া থাকলে (পুরো টাকা বা COD নয়) পিকআপের আগে কিনে দাম পাঠানো যায়
  const fare = Number(req.final_price) || 0;
  const chargeOnly = verified && !req.is_cod && (Number(req.advance_verified_amount) || 0) <= fare;
  const canQuote = !isSend && req.status === 'confirmed' && !pickupDone && (!verified || chargeOnly);
  const lines = Array.isArray(req.purchase_lines) ? req.purchase_lines : [];
  const photos = Array.isArray(req.item_photo_paths) ? req.item_photo_paths : [];
  const SIZE = { small: 'ছোট', medium: 'মাঝারি', large: 'বড়' };

  let h = '<div style="margin:10px 0;padding:14px;border-radius:18px;background:#FFF8F3;border:1.5px solid #FFD9C4;">';
  h += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;"><img src="/market/icons/' + (isSend ? 'scooter' : 'bags') + '.webp" alt="" aria-hidden="true" style="width:28px;height:28px;object-fit:contain;" /><b style="flex:1;color:#1B2A4A;font-size:1rem;">' + (isSend ? 'কী নিতে হবে' : 'কী কিনবেন') + '</b>' + (isSend && req.parcel_size ? '<span style="font-size:0.78rem;font-weight:800;color:#9A3412;background:#FFE3D1;padding:3px 9px;border-radius:999px;">সাইজ: ' + (SIZE[req.parcel_size] || '') + '</span>' : '') + '</div>';
  h += '<p style="margin:0 0 8px;font-size:0.98rem;line-height:1.6;color:#1B2A4A;white-space:pre-line;font-weight:600;">' + esc(cleanDesc(req)) + '</p>';
  if (photos.length) {
    h += '<div data-qd-photos style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' + photos.map((p) => '<img loading="lazy" decoding="async" data-qd-path="' + esc(p) + '" alt="অর্ডারের ছবি" style="width:78px;height:78px;object-fit:cover;border-radius:12px;background:#F3F5F9;cursor:zoom-in;" />').join('') + '</div>';
  }
  if (isSend) {
    h += '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0;">' + telBtn(req.pickup_contact_phone, 'পিকআপে কল') + (req.drop_contact_phone ? telBtn(req.drop_contact_phone, 'প্রাপককে কল' + (req.drop_contact_name ? ' (' + esc(req.drop_contact_name) + ')' : '')) : '') + '</div>';
  }

  if (!isSend) {
    if (lines.length) {
      h += '<div style="margin-top:6px;padding:10px 12px;border-radius:12px;background:#fff;border:1px solid #F0E4DA;">';
      lines.forEach((l, i) => { h += '<div style="display:flex;justify-content:space-between;padding:3px 0;font-weight:600;color:#33415C;"><span>' + esc(l.label || ('দাম ' + BN(i + 1))) + '</span><b style="color:#1B2A4A;">' + TK(l.amount) + '</b></div>'; });
      h += '<div style="display:flex;justify-content:space-between;padding-top:6px;margin-top:4px;border-top:1.5px dashed #E2E7EF;font-weight:800;color:#1B2A4A;"><span>পাঠানো মোট</span><span>' + TK(req.purchase_total) + '</span></div></div>';
    }
    if (canQuote) {
      const rows = (lines.length ? lines : [{ label: '', amount: '' }]).map((l) => qRow(esc(l.label || ''), l.amount === '' ? '' : String(Math.round(Number(l.amount) || 0)))).join('');
      h += '<div data-qd-quote style="margin-top:10px;padding:12px;border-radius:14px;background:#fff;border:1.5px solid #FFD9C4;">'
        + '<b style="display:block;color:#1B2A4A;margin-bottom:4px;">দোকানে দাম জেনে পাঠান</b>'
        + '<p style="margin:0 0 8px;font-size:0.82rem;color:#5A6B85;font-weight:600;">' + (verified ? 'কিনে দাম পাঠান। কাস্টমারের কাছে নেওয়ার টাকা নিজে হিসাব হবে।' : 'কাস্টমার দাম দেখে অগ্রিম দেবেন। অগ্রিম যাচাইয়ের আগে কিনবেন না।') + '</p>'
        + '<div data-qd-rows>' + rows + '</div>'
        + '<button type="button" data-qd-addrow style="min-height:44px;border:0;background:none;color:#C2410C;font-weight:800;font-family:inherit;cursor:pointer;padding:0 4px;">+ আরেকটা দাম</button>'
        // ব্রাউজারের ইংরেজি "Choose file"-এর বদলে বাংলা বাটন (ইনপুট লুকানো, লেবেল চাপলে খোলে)
        + '<span style="display:block;margin-top:8px;font-size:0.82rem;font-weight:700;color:#4A5568;">রসিদের ছবি (ঐচ্ছিক)</span>'
        + '<label style="display:flex;align-items:center;gap:10px;margin-top:4px;cursor:pointer;">'
        + '<input type="file" accept="image/*" data-qd-receipt style="position:absolute;width:1px;height:1px;opacity:0;" />'
        + '<span style="display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:12px;border:1.5px solid #D5DCE8;background:#F8FAFC;color:#1B2A4A;font-weight:700;font-size:0.9rem;"><i class="fas fa-camera" aria-hidden="true"></i> ছবি বেছে নিন</span>'
        + '<span data-qd-fname data-no-i18n style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.85rem;color:#5A6B85;font-weight:600;"></span>'
        + '</label>'
        + '<p data-qd-err style="display:none;margin:8px 0 0;color:#B42318;font-weight:700;font-size:0.88rem;"></p>'
        + '<button type="button" data-qd-send style="display:block;width:100%;margin-top:10px;min-height:50px;border:0;border-radius:14px;background:#FF6B35;color:#fff;font-weight:800;font-size:1rem;font-family:inherit;cursor:pointer;">' + (lines.length ? 'দাম আবার পাঠান' : 'দাম পাঠান') + '</button>'
        + '</div>';
    }
  }

  // টাকার হিসাব
  if (verified) {
    const due = Number(req.cod_due);
    if (req.shop_fee != null && !pickupDone) {
      h += '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:#FDECEA;color:#A3261B;font-weight:700;font-size:0.88rem;">ফ্রি ডেলিভারি অর্ডার: দোকানে দেবেন ' + TK(Math.max(0, Number(req.items_total) - Number(req.shop_fee))) + ' (চার্জ ' + TK(req.shop_fee) + ' কেটে)</div>';
    } else if (!isSend && !pickupDone) {
h += '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:#FDECEA;color:#A3261B;font-weight:700;font-size:0.88rem;"><i class="fas fa-wallet"></i> ' + (req.purchase_total == null ? 'দোকানে কিনে উপরে দাম পাঠান (রসিদ থাকলে রাখুন)।' : 'দোকানে ' + TK(req.purchase_total) + ' দিয়ে কিনুন (রসিদ থাকলে রাখুন)।') + '</div>';
    }
    h += req.is_cod
      ? '<div style="display:flex;justify-content:space-between;padding:8px 0 4px;font-weight:600;color:#33415C;"><span>ক্যাশ অন ডেলিভারি</span><b style="color:#C2410C;">অগ্রিম নেই</b></div>'
      : '<div style="display:flex;justify-content:space-between;padding:8px 0 4px;font-weight:600;color:#33415C;"><span>অগ্রিম পাওয়া গেছে</span><b style="color:#17663F;">' + TK(req.advance_verified_amount) + '</b></div>';
    h += '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;padding:12px 14px;border-radius:14px;background:#1B2A4A;color:#fff;"><span style="font-weight:700;">কাস্টমারের কাছে নেবেন</span><b style="font-size:1.45rem;">' + TK(isFinite(due) ? due : 0) + '</b></div>';
  } else if (req.status === 'confirmed') {
    h += '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:#FFF7ED;color:#9A3412;font-weight:700;font-size:0.88rem;">' + (isSend ? 'কাস্টমার চার্জ অগ্রিম দেবেন। যাচাই হলেই নিতে যান।' : 'অগ্রিম যাচাইয়ের পর এখানে কাস্টমারের কাছে নেওয়ার টাকা দেখাবে।') + '</div>';
    h += phoneCodHtml(req);
  }
  h += '</div>';
  return h;
}

// ============================================================
// ফোনে কনফার্ম (অগ্রিম ছাড়া): অগ্রিম না আসা অর্ডারে রাইডার কাস্টমারকে কল করে কথা বলে নিলে
// অর্ডারটা ক্যাশ অন ডেলিভারি হয়ে যায় (RPC rider_phone_confirm_cod: শুধু এই অর্ডারের রাইডার)।
// অর্ডার এনিথিং-এ দোকানের দাম পাঠানোর পরেই (নাহলে কাস্টমারকে মোট টাকা বলা যায় না)।
// ভুল চাপ ঠেকাতে দুইবার চাপতে হয়।
// ============================================================
function phoneCodHtml(req) {
  if (req.order_type === 'anything' && req.purchase_total == null) return '';
  const fare = Number(req.final_price) || 0;
  const total = (Number(req.purchase_total != null ? req.purchase_total : req.items_total) || 0) + (req.shop_fee != null ? 0 : fare);
  const cust = req.profiles || {};
  return '<div data-qd-phonecod style="margin:10px 0;padding:14px;border-radius:16px;background:#fff;border:1.5px solid #FFD9C4;">'
    + '<b style="display:block;color:#1B2A4A;margin-bottom:4px;">অগ্রিম আসেনি? কাস্টমারকে কল করুন</b>'
    + '<p style="margin:0 0 10px;font-size:0.84rem;color:#5A6B85;font-weight:600;line-height:1.55;">কথা বলে নিশ্চিত হলে অগ্রিম ছাড়াই কনফার্ম করতে পারেন। তখন পুরো ' + TK(total) + ' ডেলিভারির সময় কাস্টমারের কাছে নেবেন। কাস্টমার পরে না নিলে দায় আপনার।</p>'
    + '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + telBtn(cust.phone, 'কাস্টমারকে কল')
    + '<button type="button" data-qd-phonecod-btn style="flex:1;min-width:170px;min-height:44px;border:1.5px solid #FF6B35;border-radius:12px;background:#FFF4EC;color:#C2410C;font-weight:800;font-size:0.9rem;font-family:inherit;cursor:pointer;padding:0 12px;">ফোনে কথা হয়েছে, কনফার্ম</button></div>'
    + '</div>';
}

// ============================================================
// রাইডারের চলমান কার্ড সাজানো: যে ধাপে রাইডারের যা করার (দাম পাঠানো, অগ্রিম "পেয়েছি/মেলেনি",
// পিকআপ, ডেলিভারি সম্পন্ন) সেটা সবার উপরে আলাদা বক্সে খোলা; বাকি সব ভাঁজে (ট্যাপে খোলে)।
// card.innerHTML বসানোর পর, ইভেন্ট বাঁধার আগে ডাকতে হয়। কিছু না মিললে কার্ড যেমন ছিল তেমনই থাকে।
// খোলা/বন্ধ অবস্থা রিফ্রেশেও মনে থাকে (অর্ডার আইডি ধরে)।
// ============================================================
const _foldState = {};

export function foldRiderCard(card, req) {
  const kids = Array.from(card.children);
  const iDesc = kids.findIndex((e) => e.classList.contains('dh-req-desc'));
  const iPrice = kids.findIndex((e) => e.classList.contains('dh-active-price'));
  if (iDesc < 0 || iPrice < iDesc) return;

  const quote = card.querySelector('[data-qd-quote]');
  const isTop = (e) => e.matches('.dh-stage-box, .dh-pk-badge, [data-adv-verify], .btn-confirm-delivery');
  const head = kids.slice(0, iDesc);
  const mid = kids.slice(iDesc, iPrice + 1).filter((e) => !isTop(e));
  const rest = kids.slice(iPrice + 1).filter((e) => !isTop(e));
  const topKids = kids.filter(isTop);

  const topNodes = [];
  if (quote) topNodes.push(quote);
  const phoneCod = card.querySelector('[data-qd-phonecod]');
  if (phoneCod) topNodes.push(phoneCod);
  topKids.forEach((e) => {
    if (e.matches('.btn-confirm-delivery') && req.is_market && req.advance_verified && req.pickup_done_at) {
      const due = document.createElement('div');
      due.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin:8px 0;padding:12px 14px;border-radius:14px;background:#1B2A4A;color:#fff;';
      const l = document.createElement('span'); l.style.fontWeight = '700'; l.textContent = 'কাস্টমারের কাছে নেবেন';
      const v = document.createElement('b'); v.style.fontSize = '1.45rem'; v.textContent = TK(isFinite(Number(req.cod_due)) ? Number(req.cod_due) : 0);
      due.appendChild(l); due.appendChild(v);
      topNodes.push(due);
    }
    topNodes.push(e);
  });

  const mkFold = (key, title, nodes, defOpen) => {
    if (!nodes.length) return null;
    const d = document.createElement('details');
    d.style.cssText = 'margin:10px 0;border:1.5px solid #E5EAF0;border-radius:16px;background:#fff;padding:0 12px;';
    const s = document.createElement('summary');
    s.style.cssText = 'display:flex;align-items:center;gap:8px;min-height:48px;cursor:pointer;font-weight:800;color:#1B2A4A;font-size:0.95rem;';
    const t = document.createElement('span'); t.style.flex = '1'; t.textContent = title;
    const a = document.createElement('span'); a.style.cssText = 'font-size:0.8rem;font-weight:700;color:#E8551C;';
    s.appendChild(t); s.appendChild(a); d.appendChild(s);
    const body = document.createElement('div'); body.style.paddingBottom = '12px';
    nodes.forEach((n) => body.appendChild(n));
    d.appendChild(body);
    const k = String(req.id) + ':' + key;
    d.open = k in _foldState ? _foldState[k] : !!defOpen;
    const sync = () => { a.textContent = d.open ? 'বন্ধ ▴' : 'দেখুন ▾'; };
    sync();
    d.addEventListener('toggle', () => { _foldState[k] = d.open; sync(); });
    return d;
  };

  const out = [];
  head.forEach((e) => out.push(e));
  if (topNodes.length) {
    const box = document.createElement('div');
    box.style.cssText = 'margin:10px 0;padding:8px;border-radius:20px;background:#FFF8F3;border:2px solid #FF6B35;';
    topNodes.forEach((n) => box.appendChild(n));
    out.push(box);
  }
  // দাম পাঠানোর ফর্ম থাকলে (অর্ডার এনিথিং) কী কিনবেন তা আগে দেখা দরকার, তাই বিবরণ খোলা
  const f1 = mkFold('d', 'অর্ডারের বিবরণ', mid, !!quote);
  if (f1) out.push(f1);
  const f2 = mkFold('c', 'কাস্টমার ও অন্যান্য', rest, false);
  if (f2) out.push(f2);

  card.textContent = '';
  out.forEach((e) => card.appendChild(e));
}

function qRow(label, amount) {
  return '<div data-qd-row style="display:flex;gap:8px;margin-bottom:8px;">'
    + '<input data-qd-lbl maxlength="80" placeholder="কী (যেমন: চাল ২ কেজি)" value="' + label + '" style="flex:1;min-width:0;height:46px;border:1.5px solid #E2E7EF;border-radius:12px;padding:0 10px;font-size:15px;font-family:inherit;" />'
    + '<input data-qd-amt type="number" inputmode="numeric" min="1" placeholder="৳" value="' + amount + '" style="width:88px;height:46px;border:1.5px solid #E2E7EF;border-radius:12px;padding:0 10px;font-size:16px;font-family:inherit;" />'
    + '<button type="button" data-qd-del aria-label="সারি সরান" style="flex:none;width:44px;height:46px;border:0;border-radius:12px;background:#FDECEA;color:#B42318;font-size:1rem;cursor:pointer;"><i class="fas fa-xmark" aria-hidden="true"></i></button>'
    + '</div>';
}

export function bindMarketRider(card, req, supabase, onDone) {
  // ছবি
  card.querySelectorAll('img[data-qd-path]').forEach(async (im) => {
    try {
      const { data } = await supabase.storage.from('chat-images').createSignedUrl(im.dataset.qdPath, 3600);
      if (data && data.signedUrl) im.src = data.signedUrl;
    } catch (_) { /* ছবি না এলেও চলবে */ }
    im.addEventListener('click', () => { if (im.src) window.open(im.src, '_blank', 'noopener'); });
  });

  bindPhoneCod(card, req, supabase, onDone);

  const box = card.querySelector('[data-qd-quote]');
  if (!box) return;
  box.querySelector('[data-qd-addrow]').addEventListener('click', () => {
    const rows = box.querySelector('[data-qd-rows]');
    if (rows.children.length >= 15) return;
    rows.insertAdjacentHTML('beforeend', qRow('', ''));
  });
  // ভুল সারি মোছা (শেষ সারি থাকলে শুধু খালি করে)
  box.querySelector('[data-qd-rows]').addEventListener('click', (e) => {
    const del = e.target.closest('[data-qd-del]');
    if (!del) return;
    const rows = box.querySelector('[data-qd-rows]');
    const row = del.closest('[data-qd-row]');
    if (rows.children.length > 1) row.remove();
    else row.querySelectorAll('input').forEach((i) => { i.value = ''; });
  });
  const recIn = box.querySelector('[data-qd-receipt]');
  const recName = box.querySelector('[data-qd-fname]');
  const paintName = () => { const f = recIn.files && recIn.files[0]; recName.textContent = f ? f.name : 'কোনো ছবি বাছা হয়নি'; recName.toggleAttribute('data-no-i18n', !!f); };
  recIn.addEventListener('change', paintName);
  paintName();
  const err = (m) => { const e = box.querySelector('[data-qd-err]'); e.textContent = m; e.style.display = m ? 'block' : 'none'; };
  const btn = box.querySelector('[data-qd-send]');
  btn.addEventListener('click', async () => {
    const lines = [];
    box.querySelectorAll('[data-qd-row]').forEach((r) => {
      const a = Number(r.querySelector('[data-qd-amt]').value);
      const l = r.querySelector('[data-qd-lbl]').value.trim();
      if (a > 0) lines.push({ label: l, amount: a });
    });
    if (!lines.length) { err('অন্তত একটা দাম লিখুন'); return; }
    err('');
    btn.disabled = true;
    const old = btn.textContent;
    btn.textContent = 'পাঠানো হচ্ছে…';
    try {
      let receipt = null;
      const f = box.querySelector('[data-qd-receipt]').files && box.querySelector('[data-qd-receipt]').files[0];
      if (f) {
        let blob = f;
        try { blob = await compressImage(f); } catch (_) { blob = f; }
        const path = req.id + '/receipt-' + Date.now() + '.jpg';
        const up = await supabase.storage.from('chat-images').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
        if (!up.error) receipt = path;
      }
      const { error } = await supabase.rpc('rider_submit_purchase_price', { p_request_id: req.id, p_lines: lines, p_receipt: receipt });
      // সার্ভারের নিজের বার্তা বাংলায়; ইংরেজি (নেটওয়ার্ক/সিস্টেম) হলে সাধারণ বাংলা বার্তা
      if (error) { err(/[ঀ-৿]/.test(error.message || '') ? error.message : 'পাঠানো যায়নি, আবার চেষ্টা করুন'); btn.disabled = false; btn.textContent = old; return; }
      if (window.showToast) window.showToast(req.advance_verified ? 'দাম পাঠানো হয়েছে, কাস্টমারকে জানানো হয়েছে' : 'দাম পাঠানো হয়েছে, কাস্টমার অগ্রিম দিলে জানানো হবে', 'success');
      if (typeof onDone === 'function') onDone();
    } catch (_) {
      err('ইন্টারনেটে সমস্যা, আবার চেষ্টা করুন');
      btn.disabled = false; btn.textContent = old;
    }
  });
}

// ============================================================
// রাইডারের "আজকের হিসাব" কার্ড (কুইক ডেলিভারি, ঢাকার আজকের দিন)। ধাপ ৯।
// কলাম rider_cod_collected / rider_purchase_paid / rider_earning ট্রিগার market_on_complete বসায়।
// ============================================================
export async function renderRiderToday(supabase, riderId, anchorEl) {
  if (!riderId || !anchorEl || !anchorEl.parentNode) return;
  let box = document.getElementById('qdRiderToday');
  try {
    const DH = 6 * 3600 * 1000;
    const day = new Date(Date.now() + DH).toISOString().slice(0, 10);
    const from = new Date(Date.parse(day + 'T00:00:00Z') - DH).toISOString();
    const { data } = await supabase
      .from('delivery_requests')
      .select('rider_cod_collected, rider_purchase_paid, rider_earning, rider_settled_at')
      .eq('accepted_rider_id', riderId)
      .eq('is_market', true)
      .eq('status', 'completed')
      .gte('market_completed_at', from);
    const list = data || [];
    if (!list.length) { if (box) box.remove(); return; }
    const sum = (k) => list.reduce((a, o) => a + Number(o[k] || 0), 0);
    const pend = list.filter((o) => !o.rider_settled_at).reduce((a, o) => a + Number(o.rider_cod_collected || 0) - Number(o.rider_purchase_paid || 0) - Number(o.rider_earning || 0), 0);
    if (!box) {
      box = document.createElement('section');
      box.id = 'qdRiderToday';
      box.setAttribute('aria-label', 'আজকের কুইক ডেলিভারি হিসাব');
      anchorEl.parentNode.insertBefore(box, anchorEl);
    }
    box.style.cssText = 'margin:12px 0;padding:16px;border-radius:20px;background:linear-gradient(135deg,#1B2A4A,#2C4372);color:#fff;font-family:inherit;';
    const cell = (label, val) => '<div style="background:rgba(255,255,255,.1);border-radius:14px;padding:10px 12px;"><small style="display:block;font-size:0.72rem;font-weight:600;opacity:.8;">' + label + '</small><b style="font-size:1.15rem;">' + TK(val) + '</b></div>';
    box.innerHTML = '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;"><i class="fas fa-bolt" style="color:#FFB48F;"></i><b style="flex:1;font-size:1rem;">আজকের হিসাব · কুইক ডেলিভারি</b><span style="font-size:0.78rem;opacity:.8;">' + BN(list.length) + 'টি অর্ডার</span></div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">' + cell('COD আদায়', sum('rider_cod_collected')) + cell('দোকানে দিয়েছি', sum('rider_purchase_paid')) + cell('আমার আয়', sum('rider_earning')) + '</div>'
      + '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding:12px 14px;border-radius:14px;background:' + (pend > 0 ? '#FF6B35' : '#1F8A5B') + ';"><span style="font-weight:700;">' + (pend > 0 ? 'অফিসে জমা দিতে হবে' : pend < 0 ? 'অফিস আপনাকে দেবে' : 'হিসাব শেষ ✓') + '</span><b style="font-size:1.3rem;">' + TK(Math.abs(pend)) + '</b></div>';
  } catch (_) { /* কার্ড না এলেও চলবে */ }
}

function bindPhoneCod(card, req, supabase, onDone) {
  const btn = card.querySelector('[data-qd-phonecod-btn]');
  if (!btn) return;
  const label = btn.textContent;
  let armT = null;
  btn.addEventListener('click', async () => {
    if (!btn.dataset.armed) {
      btn.dataset.armed = '1';
      btn.textContent = 'নিশ্চিত? আবার চাপুন';
      btn.style.background = '#FF6B35'; btn.style.color = '#fff';
      armT = setTimeout(() => { delete btn.dataset.armed; btn.textContent = label; btn.style.background = '#FFF4EC'; btn.style.color = '#C2410C'; }, 4000);
      return;
    }
    clearTimeout(armT);
    btn.disabled = true;
    btn.textContent = 'কনফার্ম হচ্ছে…';
    try {
      const { error } = await supabase.rpc('rider_phone_confirm_cod', { p_request_id: req.id });
      if (error) {
        if (window.showToast) window.showToast(/[ঀ-৿]/.test(error.message || '') ? error.message : 'কনফার্ম করা যায়নি, আবার চেষ্টা করুন', 'error');
        delete btn.dataset.armed; btn.disabled = false; btn.textContent = label; btn.style.background = '#FFF4EC'; btn.style.color = '#C2410C';
        return;
      }
      if (window.showToast) window.showToast('কনফার্ম হয়েছে। ডেলিভারিতে পুরো টাকা নেবেন', 'success');
      if (typeof onDone === 'function') onDone();
    } catch (_) {
      if (window.showToast) window.showToast('ইন্টারনেটে সমস্যা, আবার চেষ্টা করুন', 'error');
      delete btn.dataset.armed; btn.disabled = false; btn.textContent = label; btn.style.background = '#FFF4EC'; btn.style.color = '#C2410C';
    }
  });
}
