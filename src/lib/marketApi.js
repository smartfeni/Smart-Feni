// path: src/lib/marketApi.js
// ============================================================
// মার্কেটপ্লেস (ব্রান্চ: marketplace) — ধাপ ২: শুধু পড়ার ফাংশন।
// - fetchMarketCategories(): সক্রিয় ক্যাটাগরি (delivery_market_categories)
// - fetchMarketShops(): delivery_shops থেকে কাস্টমারকে দেখানোর মতো দোকান
//   (RLS: সবাই শুধু is_active দেখে; delivery_shops.view পারমিশনওয়ালা স্টাফ টেস্ট শপও দেখে)
// - shopOpenState(): খোলা/বন্ধ/ব্যস্ত/ছুটি, সব হিসাব ঢাকার সময়ে (UTC+6)
// ============================================================
import { supabase } from './supabase.js';
import { proxyImg } from './imgProxy.js';

const DHAKA_MS = 6 * 60 * 60 * 1000;

export async function fetchMarketCategories() {
  const { data, error } = await supabase
    .from('delivery_market_categories')
    .select('id, slug, name, icon, sort_order, is_active')
    // RLS: সাধারণ ইউজার/গেস্ট শুধু চালু ক্যাটাগরি পায়, স্টাফ বন্ধগুলোও (টেস্টের জন্য)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function fetchMarketShops() {
  const { data, error } = await supabase
    .from('delivery_shops')
    .select('id, name, image_url, logo_url, description, delivery_kind, upazila, union_name, address, lat, lng, is_popular, is_open, busy_until, market_category_ids, prep_minutes, opens_at, closes_at, weekly_off, sort_order, is_test, is_active')
    .order('is_popular', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  // দেখানো হবে: সক্রিয় দোকান, অথবা (শুধু স্টাফ যা পায়) টেস্ট দোকান। ম্যাপ পিন ছাড়া দোকান দেখানো হবে না।
  return (data || [])
    .filter((s) => (s.is_active || s.is_test) && s.lat !== null && s.lng !== null)
    .map((s) => ({ ...s, image_url: proxyImg(s.image_url), logo_url: proxyImg(s.logo_url) }));
}

// সার্চ ও খাবারের ধরন ফিল্টারের জন্য আইটেমের নাম (দোকান পিছু)। ফেরত: { [shop_id]: 'নাম ট্যাগ ...' (ছোট হাতের) }
// - Supabase এক কোয়েরিতে ১০০০ সারির বেশি দেয় না, তাই পাতায় পাতায় আনা (আগে .limit(5000) চুপচাপ ১০০০-এ কাটত)
// - sessionStorage-এ ১০ মিনিট ক্যাশ: হোমে বারবার ফিরলে প্রতিবার সব আইটেম আনতে হয় না
const ITEM_IDX_KEY = 'smartfeni_market_item_idx';
const ITEM_IDX_TTL = 10 * 60 * 1000;
export async function fetchMarketItemIndex() {
  try {
    const c = JSON.parse(sessionStorage.getItem(ITEM_IDX_KEY) || 'null');
    if (c && c.at && Date.now() - c.at < ITEM_IDX_TTL && c.idx) return c.idx;
  } catch (_) { /* ক্যাশ ছাড়া চলবে */ }
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from('delivery_shop_items')
      .select('shop_id, name, tags')
      .eq('is_available', true)
      .order('id', { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const idx = {};
  rows.forEach((it) => {
    const t = [it.name || ''].concat(Array.isArray(it.tags) ? it.tags : []).join(' ').toLowerCase();
    idx[it.shop_id] = (idx[it.shop_id] ? idx[it.shop_id] + ' ' : '') + t;
  });
  try { sessionStorage.setItem(ITEM_IDX_KEY, JSON.stringify({ at: Date.now(), idx })); } catch (_) { /* জায়গা নেই: ক্যাশ ছাড়া */ }
  return idx;
}

// দুই বিন্দুর দূরত্ব (কিমি)। কোনো একটা না থাকলে null।
export function distanceKm(aLat, aLng, bLat, bLng) {
  const n = [aLat, aLng, bLat, bLng].map(Number);
  if (n.some((x) => !isFinite(x)) || aLat === null || bLat === null) return null;
  const R = 6371;
  const dLat = ((n[2] - n[0]) * Math.PI) / 180;
  const dLng = ((n[3] - n[1]) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((n[0] * Math.PI) / 180) * Math.cos((n[2] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// দোকানের লোকেশন আসল কিনা: lat/lng নেই বা ম্যাপের শুরুর বিন্দুতেই (ফেনী সেন্টার, পিন সরানো হয়নি) → false।
// তখন দূরত্ব দেখানো হয় না, "কাছে" সাজানোয় শেষে যায়।
const MAP_START = [23.0159, 91.3976];
export function hasShopLocation(s) {
  if (!s || s.lat === null || s.lng === null || s.lat === undefined || s.lng === undefined) return false;
  const d = distanceKm(s.lat, s.lng, MAP_START[0], MAP_START[1]);
  return d !== null && d > 0.15;
}

// ছবি লোড ব্যর্থ হলে ভাঙা আইকনের বদলে onFail() (একবারই)। img DOM-এ বসানোর আগে ডাকো।
export function onImgFail(img, onFail) {
  img.addEventListener('error', () => { try { onFail(img); } catch (_) { /* নীরবে */ } }, { once: true });
  return img;
}

// ইংরেজি/বাংলিশ/বাংলা — যেকোনোভাবে লিখলে মিলবে (একই গ্রুপের সব শব্দে খোঁজে)
const SYN = [
  ['pizza', 'piza', 'pizza', 'পিৎজা', 'পিজ্জা', 'পিজা'],
  ['kacchi', 'kacci', 'kachchi', 'kachi', 'kaachi', 'কাচ্চি'],
  ['biryani', 'biriyani', 'biriani', 'biryany', 'বিরিয়ানি', 'বিরিয়ানী', 'বিরানি'],
  ['tehari', 'tehri', 'তেহারি', 'তেহারী'],
  ['burger', 'barger', 'বার্গার'],
  ['chicken', 'chiken', 'murgi', 'murgir', 'চিকেন', 'মুরগি', 'মুরগী'],
  ['beef', 'gorur', 'goru', 'বিফ', 'গরু', 'গরুর'],
  ['mutton', 'khasi', 'মাটন', 'খাসি'],
  ['fry', 'fried', 'ফ্রাই', 'ফ্রায়েড'],
  ['fries', 'french', 'ফ্রেঞ্চ'],
  ['sandwich', 'sandwitch', 'স্যান্ডউইচ'],
  ['shawarma', 'shorma', 'sharma', 'শর্মা', 'শাওয়ারমা'],
  ['noodles', 'noodle', 'nudols', 'নুডলস'],
  ['chowmein', 'chowmin', 'chaumin', 'চাউমিন'],
  ['pasta', 'পাস্তা'],
  ['soup', 'sup', 'স্যুপ', 'সুপ'],
  ['coffee', 'kofi', 'cofee', 'কফি'],
  ['tea', 'cha', 'chaa', 'চা'],
  ['cake', 'kek', 'কেক'],
  ['juice', 'jus', 'জুস'],
  ['lassi', 'লাচ্ছি', 'লাস্সি'],
  ['borhani', 'বোরহানি'],
  ['kabab', 'kebab', 'kabob', 'কাবাব'],
  ['rice', 'bhat', 'vat', 'ভাত', 'রাইস'],
  ['polao', 'pulao', 'পোলাও'],
  ['icecream', 'ice cream', 'আইসক্রিম'],
  ['set menu', 'set', 'সেট'],
];
export function searchNeedles(raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (!t) return [];
  const out = [t];
  SYN.forEach((g) => {
    if (g.some((w) => w === t || (t.length >= 3 && (w.startsWith(t) || t.startsWith(w) && w.length >= 3)))) {
      g.forEach((w) => { if (out.indexOf(w) === -1) out.push(w); });
    }
  });
  return out;
}

// কুইক ডেলিভারি সুইচ: site_settings.marketplace_enabled ('true' | 'false')।
// বন্ধ থাকলে শুধু স্টাফ (delivery_shops.view) ঢুকতে পারে, টেস্টের জন্য।
// ফেরত: { enabled, staff, allowed, failed } — failed = নেটওয়ার্কে আনা যায়নি ("শীঘ্রই আসছে" নয়)
export async function marketAccess() {
  let enabled = false;
  let staff = false;
  let failed = false;
  try {
    const { data, error } = await supabase.from('site_settings').select('value').eq('key', 'marketplace_enabled').maybeSingle();
    if (error) failed = true;
    enabled = !!(data && String(data.value).toLowerCase() === 'true');
  } catch (_) { enabled = false; failed = true; }
  if (!enabled) {
    try {
      const { data } = await supabase.rpc('has_permission', { p_key: 'delivery_shops.view' });
      staff = data === true;
    } catch (_) { staff = false; }
  }
  const allowed = enabled || staff;
  return { enabled, staff, allowed, failed: failed && !allowed };
}

// marketAccess ব্যর্থ বা বন্ধ হলে দেখানোর লেখা
export function marketBlockedText(access) {
  return access && access.failed ? 'লোড করা যায়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।' : 'কুইক ডেলিভারি শীঘ্রই আসছে।';
}

// "আবার চেষ্টা করুন" বাটন (পেজ রিলোড)
export function marketRetryBtn() {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = 'আবার চেষ্টা করুন';
  b.style.cssText = 'min-height:48px;margin-top:14px;padding:0 22px;border:0;border-radius:14px;background:#FF6B35;color:#fff;font-size:16px;font-weight:700;font-family:inherit;cursor:pointer;';
  b.addEventListener('click', () => location.reload());
  return b;
}

function minutesOf(t) {
  // 'HH:MM' বা 'HH:MM:SS' → দিনের মিনিট
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
}

// ফেরত: { open: boolean, label: string }
export function shopOpenState(shop, now = new Date()) {
  if (!shop.is_open) return { open: false, label: 'বন্ধ' };
  if (shop.busy_until && new Date(shop.busy_until).getTime() > now.getTime()) {
    return { open: false, label: 'ব্যস্ত' };
  }
  const dh = new Date(now.getTime() + DHAKA_MS); // getUTC* এখানে ঢাকার ঘড়ি দেয়
  if (shop.weekly_off !== null && shop.weekly_off !== undefined && shop.weekly_off === dh.getUTCDay()) {
    return { open: false, label: 'আজ ছুটি' };
  }
  const o = minutesOf(shop.opens_at);
  const c = minutesOf(shop.closes_at);
  if (o !== null && c !== null && o !== c) {
    const cur = dh.getUTCHours() * 60 + dh.getUTCMinutes();
    const inside = o < c ? cur >= o && cur < c : cur >= o || cur < c; // রাত পেরোনো সময়ও ধরা
    if (!inside) return { open: false, label: 'বন্ধ' };
  }
  return { open: true, label: 'খোলা' };
}

export function bnNum(n) {
  return String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
}

// ---------- শপ পেজ (ধাপ ৩) ----------
const SHOP_COLS = 'id, name, image_url, logo_url, phone, description, delivery_kind, upazila, union_name, address, lat, lng, is_popular, is_open, busy_until, market_category_ids, prep_minutes, opens_at, closes_at, weekly_off, sort_order, is_test, is_active, free_delivery, free_delivery_min, free_delivery_area';

// একটা দোকান। RLS: সাধারণ ইউজার শুধু is_active, স্টাফ টেস্ট শপও পায়। না পেলে null।
export async function fetchMarketShop(id) {
  const { data, error } = await supabase.from('delivery_shops').select(SHOP_COLS).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data || (!data.is_active && !data.is_test)) return null;
  return { ...data, image_url: proxyImg(data.image_url), logo_url: proxyImg(data.logo_url) };
}

// মেনু: { cats: [{id,name}], items: [...] } — সাজানো sort_order অনুযায়ী
export async function fetchShopMenu(shopId) {
  const [c, i] = await Promise.all([
    supabase.from('delivery_shop_categories').select('id, name, sort_order').eq('shop_id', shopId).order('sort_order', { ascending: true }),
    supabase.from('delivery_shop_items').select('id, name, price, old_price, image_url, is_available, description, category_id, tags, sort_order, price_unit').eq('shop_id', shopId).order('sort_order', { ascending: true }).order('name', { ascending: true }),
  ]);
  if (c.error) throw c.error;
  if (i.error) throw i.error;
  return { cats: c.data || [], items: (i.data || []).map((it) => ({ ...it, image_url: proxyImg(it.image_url) })) };
}

// আনুমানিক ডেলিভারি সময় ('২৫–৩৫ মিনিট')
export function etaLabel(shop, km) {
  const prep = Number(shop.prep_minutes) || 15;
  const lo = Math.round((prep + 8 + (km !== null && km !== undefined ? km * 4 : 10)) / 5) * 5;
  return bnNum(lo) + '–' + bnNum(lo + 10) + ' মিনিট';
}

// 'HH:MM' → '১০:৩০ সকাল' ধরনের
export function bnTime(t) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  if (!m) return '';
  let h = parseInt(m[1], 10);
  const part = h < 5 ? 'রাত' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকেল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
  h = h % 12 || 12;
  return part + ' ' + bnNum(h) + ':' + bnNum(m[2]);
}

// ---------- ধাপ ১০: রেটিং, প্রিয়, আগের অর্ডার ----------
// সব শপের গড় রেটিং: { shopId: { avg, count } }
export async function fetchShopRatings() {
  const { data, error } = await supabase.rpc('market_shop_ratings');
  if (error) return {};
  const m = {};
  (data || []).forEach((r) => { m[r.shop_id] = { avg: Number(r.avg_rating), count: r.review_count }; });
  return m;
}

export async function fetchShopReviews(shopId) {
  const { data, error } = await supabase.rpc('market_shop_recent_reviews', { p_shop_id: shopId });
  if (error) return [];
  return data || [];
}

export function ratingText(r) {
  if (!r || !r.count) return '';
  return '★ ' + bnNum(r.avg.toFixed(1)) + ' (' + bnNum(r.count) + ')';
}

// প্রিয় শপ id-র Set (লগইন না থাকলে খালি)
export async function fetchFavoriteIds() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return new Set();
  const { data } = await supabase.from('market_favorites').select('shop_id').eq('profile_id', session.user.id);
  return new Set((data || []).map((r) => r.shop_id));
}

// on=true হলে যোগ, false হলে বাদ। সফল হলে true।
export async function setFavorite(shopId, on) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;
  const q = on
    ? supabase.from('market_favorites').insert({ profile_id: session.user.id, shop_id: shopId })
    : supabase.from('market_favorites').delete().eq('profile_id', session.user.id).eq('shop_id', shopId);
  const { error } = await q;
  return !error || error.code === '23505';
}

// আগের সম্পন্ন শপ অর্ডারের শপ id (নতুনটা আগে, ডুপ্লিকেট বাদ)
export async function fetchPastShopIds(uid) {
  const { data } = await supabase.from('delivery_requests')
    .select('order_items, created_at')
    .eq('customer_profile_id', uid).eq('is_market', true).eq('order_type', 'shop_order').eq('status', 'completed')
    .order('created_at', { ascending: false }).limit(20);
  const seen = [];
  (data || []).forEach((r) => {
    const sid = Array.isArray(r.order_items) && r.order_items[0] && r.order_items[0].shop_id;
    if (sid && seen.indexOf(sid) === -1) seen.push(sid);
  });
  return seen;
}
