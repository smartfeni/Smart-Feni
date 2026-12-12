// src/lib/userRealtime.js
// ============================================================
// ইউজারের নিজের প্রাইভেট লাইভ চ্যানেল (Supabase Realtime Broadcast) — ডিসে ২০২৬।
//
// কেন: আগে নোটিফিকেশন/চ্যাট লাইভ আসত postgres_changes দিয়ে। তাতে প্রতিটা নতুন সারির জন্য
// ডাটাবেসকে খোলা থাকা প্রত্যেক ইউজারের RLS যাচাই করতে হতো — ব্লাড রিকোয়েস্টে একসাথে
// শত শত নোটিফিকেশন গেলে CPU ভরে ডাটাবেস আটকে যেত (১২ ডিসে ২০২৬-এর বিভ্রাট)।
// এখন DB ট্রিগার সরাসরি ইউজারের টপিকে পাঠায় (realtime.send):
//   টপিক  notif:<user_id>   (প্রাইভেট; realtime.messages policy: sf_realtime_can_read)
//   ইভেন্ট 'insert' → payload = নতুন user_notifications সারি
//   ইভেন্ট 'chat'   → payload = { request_id, sender_id, channel } (চ্যাট ব্যাজের জন্য)
//
// এক পেজে কয়েকটা জায়গা (বেল, চ্যাট ব্যাজ, Pro ইনবক্স) একই টপিক শোনে, তাই চ্যানেল একটাই রাখা হয়
// আর সবাইকে লিসেনার হিসেবে জানানো হয় (একই টপিকে দুবার channel() + .on() করলে এরর হতো)।
// ============================================================
import { supabase } from './supabase.js';

const listeners = new Set();
let channel = null;
let channelUid = null;

function closeChannel() {
  if (channel) {
    try { supabase.removeChannel(channel); } catch (_) { /* উপেক্ষা */ }
  }
  channel = null;
  channelUid = null;
}

// fn(event, payload) — event: 'insert' | 'chat'। ফেরত দেয় বন্ধ করার ফাংশন।
export function onUserRealtime(userId, fn) {
  if (!userId || typeof fn !== 'function') return () => {};
  if (channel && channelUid !== userId) closeChannel(); // অন্য অ্যাকাউন্টে লগইন হলে
  listeners.add(fn);
  if (!channel) {
    channelUid = userId;
    try {
      channel = supabase
        .channel('notif:' + userId, { config: { private: true } })
        .on('broadcast', { event: '*' }, (msg) => {
          const ev = msg && msg.event;
          const payload = msg && msg.payload;
          listeners.forEach((f) => {
            try { f(ev, payload); } catch (_) { /* একটা লিসেনারের ভুলে বাকিরা থামবে না */ }
          });
        })
        .subscribe();
    } catch (_) {
      channel = null;
      channelUid = null;
    }
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) closeChannel();
  };
}
