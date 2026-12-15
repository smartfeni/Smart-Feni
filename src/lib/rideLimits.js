// path: src/lib/rideLimits.js
// ============================================================
// লোকাল রাইড লিমিট: ওয়ার্নিং বার্তা (সব লিমিট সার্ভারে; এখানে শুধু দেখানো)
// সংখ্যা site_settings.lr_limit_* থেকে, DB ফাংশনের রিটার্নে আসে:
//   used (কতবার হয়েছে), limit, remaining (আর কতবার), break_hours (পেরোলে কত ঘণ্টা বিরতি)
// RPC: local_ride_my_limits(), local_ride_fare_raises(id), local_ride_reoffer_state(id)
// বাতিল/ভাড়া বাড়ানো/ট্রিপ ছাড়ার RPC রিটার্নে `limits` আছে।
// লিমিট পেরোলে সার্ভার বাংলা exception টেক্সট দেয় (limitErrorText)।
// ============================================================
import { supabase } from './supabase.js';

const BN = '০১২৩৪৫৬৭৮৯';
const bn = (n) => String(n).replace(/\d/g, (d) => BN[d]);
const num = (v) => Number(v) || 0;

// সার্ভারের বাংলা লিমিট-এরর টেক্সট (কোড-মেসেজ নয়) হুবহু দেখানোর জন্য; না থাকলে ''
export function limitErrorText(error) {
  const m = String((error && error.message) || '').trim();
  return /[\u0980-\u09FF]/.test(m) ? m : '';
}

export async function myLimits() {
  try {
    const { data, error } = await supabase.rpc('local_ride_my_limits');
    return error ? null : data;
  } catch (_) { return null; }
}

const hrs = (s) => bn(num(s.break_hours)) + ' ঘণ্টা';

const TEXT = {
  cancel: (s, end) => end
    ? 'রাইড বাতিলের লিমিট শেষ (' + hrs(s) + 'য় ' + bn(s.limit) + '/' + bn(s.limit) + ')। ' + hrs(s) + ' নতুন রাইড নিতে পারবেন না।'
    : 'ওয়ার্নিং: ' + hrs(s) + 'য় ' + bn(s.used) + '/' + bn(s.limit) + 'টা রাইড বাতিল হয়েছে। আর ' + bn(s.remaining) + 'টা বাতিল করলে ' + hrs(s) + ' নতুন রাইড বন্ধ থাকবে।',
  cancel_confirmed: (s, end) => end
    ? 'কনফার্মের পর বাতিলের লিমিট শেষ (' + hrs(s) + 'য় ' + bn(s.limit) + '/' + bn(s.limit) + ')। ' + hrs(s) + ' নতুন রাইড নিতে পারবেন না।'
    : 'ওয়ার্নিং: কনফার্মের পর বাতিল ' + hrs(s) + 'য় ' + bn(s.used) + '/' + bn(s.limit) + '। আর ' + bn(s.remaining) + 'টা করলে ' + hrs(s) + ' নতুন রাইড বন্ধ।',
  fare_raise: (s, end) => end
    ? 'ভাড়া বাড়ানোর লিমিট শেষ (' + bn(s.limit) + '/' + bn(s.limit) + ')। এই রাইডে আর বাড়ানো যাবে না।'
    : 'ভাড়া বাড়ানো ' + bn(s.used) + '/' + bn(s.limit) + '। আর ' + bn(s.remaining) + ' বার বাড়াতে পারবেন।',
  offers: (s, end) => end
    ? 'অফারের লিমিট শেষ (এই ' + hrs(s) + 'য় ' + bn(s.limit) + '/' + bn(s.limit) + ')। ' + hrs(s) + ' নতুন অফার দিতে পারবেন না।'
    : 'ওয়ার্নিং: এই ' + hrs(s) + 'য় ' + bn(s.used) + '/' + bn(s.limit) + 'টা অফার দিয়েছেন। আর ' + bn(s.remaining) + 'টা দিলে ' + hrs(s) + ' অফার বন্ধ থাকবে।',
  pending: (s, end) => end
    ? 'একসাথে সর্বোচ্চ ' + bn(s.limit) + 'টা অফার চালু রাখা যায়। আগেরগুলো তুলে নিন বা উত্তরের অপেক্ষা করুন।'
    : 'চালু অফার ' + bn(s.used) + '/' + bn(s.limit) + '। আর ' + bn(s.remaining) + 'টা দেওয়া যাবে।',
  release: (s, end) => end
    ? 'ট্রিপ ছাড়ার লিমিট শেষ (' + hrs(s) + 'য় ' + bn(s.limit) + '/' + bn(s.limit) + ')। ' + hrs(s) + ' অফার ও রাইড নেওয়া বন্ধ।'
    : 'ওয়ার্নিং: ' + hrs(s) + 'য় ' + bn(s.used) + '/' + bn(s.limit) + ' বার ট্রিপ ছেড়েছেন। আর ' + bn(s.remaining) + ' বার ছাড়লে ' + hrs(s) + ' অফার ও রাইড নেওয়া বন্ধ।',
};

// limits = RPC-র `limits` (বা my_limits().customer / .driver)। keys দিলে শুধু ওই কী-গুলো দেখে।
// সবচেয়ে জরুরিটা (শেষ হয়ে যাওয়া আগে, তারপর সবচেয়ে কম বাকি) → { text, level } বা null
export function limitWarning(limits, keys) {
  if (!limits || typeof limits !== 'object') return null;
  const names = Array.isArray(keys) && keys.length ? keys : Object.keys(TEXT);
  const c = [];
  names.forEach((k) => {
    const s = limits[k];
    if (!s || typeof s !== 'object' || !TEXT[k] || s.limit == null) return;
    if (num(s.used) <= 0) return;
    if (k === 'pending' && num(s.remaining) > 1) return;
    c.push({ k, s, end: num(s.remaining) <= 0 });
  });
  if (!c.length) return null;
  c.sort((a, b) => (b.end - a.end) || (num(a.s.remaining) - num(b.s.remaining)));
  const x = c[0];
  return { text: TEXT[x.k](x.s, x.end), level: num(x.s.remaining) <= 1 ? 'error' : 'warning' };
}

// local_ride_reoffer_state(): { used, limit, remaining } → ওয়ার্নিং
export function reofferWarning(s) {
  if (!s || s.limit == null || num(s.used) <= 0) return null;
  const end = num(s.remaining) <= 0;
  return {
    text: end
      ? 'এই রাইডে আবার অফারের লিমিট শেষ, আর অফার দেওয়া যাবে না।'
      : 'এই রাইডে আবার অফার ' + bn(s.used) + '/' + bn(s.limit) + '। আর ' + bn(s.remaining) + ' বার দিতে পারবেন।',
    level: num(s.remaining) <= 1 ? 'error' : 'warning',
  };
}

// বাতিলের আগের সতর্কতা (কনফার্ম ডায়ালগের লেখায় জোড়া হয়)। lm = myLimits()
export function cancelPreNote(lm, confirmedFlow) {
  const c = lm && lm.customer;
  if (!c || !c.cancel) return '';
  const list = [c.cancel].concat(confirmedFlow && c.cancel_confirmed ? [c.cancel_confirmed] : []);
  list.sort((a, b) => num(a.remaining) - num(b.remaining));
  const s = list[0];
  if (num(s.remaining) <= 1) return 'সতর্কতা: এটা বাতিল করলে ' + hrs(s) + ' নতুন রাইড নিতে পারবেন না।';
  if (num(s.used) > 0) return hrs(s) + 'য় ' + bn(s.used) + '/' + bn(s.limit) + 'টা বাতিল হয়েছে।';
  return '';
}

// ট্রিপ ছাড়ার আগের সতর্কতা। d = myLimits().driver
export function releasePreNote(d) {
  const s = d && d.release;
  if (!s) return '';
  if (num(s.remaining) <= 1) return 'সতর্কতা: এটা ছাড়লে ' + hrs(s) + ' অফার ও রাইড নেওয়া বন্ধ থাকবে।';
  if (num(s.used) > 0) return hrs(s) + 'য় ' + bn(s.used) + '/' + bn(s.limit) + ' বার ট্রিপ ছেড়েছেন।';
  return '';
}
