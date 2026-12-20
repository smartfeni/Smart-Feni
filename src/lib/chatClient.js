// ============================================================
// ডেলিভারি/রাইড হিরো ইন-অ্যাপ চ্যাট — কাস্টমার ও accepted হিরোর
// মধ্যে (WhatsApp-এর বিকল্প)
//
// RLS নিজেই নিশ্চিত করে শুধু ওই রিকোয়েস্টের কাস্টমার আর accepted
// রাইডারই পড়তে/লিখতে পারবে (is_delivery_chat_participant()) —
// তাই এখানে সরাসরি `supabase` (client-side, RLS-scoped) ব্যবহার
// করা হচ্ছে, কোনো API endpoint বা admin client লাগছে না।
//
// নতুন মেসেজ insert হলে DB ট্রিগার (trg_notify_chat_message) অটো
// user_notifications এ ইনসার্ট করে দেয়, যেটা আবার push notification
// ট্রিগার (trg_notify_push_on_insert) চালু করে দেয় — তাই এখানে
// আলাদা করে নোটিফিকেশন পাঠানোর কোনো কোড লাগে না।
//
// chat-images bucket এখন PRIVATE। DB-তে image_url আগের মতোই সেভ হয়
// (পুরনো public URL ফরম্যাট), কিন্তু দেখানোর সময় এই ফাইল signed URL
// বানিয়ে দেয় (storageSigned.js) — তাই UI কম্পোনেন্টে কিছু বদলাতে হয় না।
// ============================================================

import { supabase } from './supabase.js';
import { getSignedUrl } from './storageSigned.js';

const CHAT_BUCKET = 'chat-images';

// কোন চ্যাট: 'delivery' (ডিফল্ট) | 'local_ride' (যাত্রী↔ড্রাইভার; টেবিল local_ride_messages, চ্যানেল ভাগ নেই)
const TABLE = { delivery: 'delivery_chat_messages', local_ride: 'local_ride_messages' };
const tableOf = (kind) => TABLE[kind] || TABLE.delivery;
function lrSendError(error) {
  const m = String((error && (error.message || error.code)) || '');
  if (/RATE_LIMIT/.test(m)) return 'একটু ধীরে লিখুন, এক মিনিট পর আবার পাঠান';
  if (/row-level security|42501/.test(m)) return 'এই রাইডের চ্যাট এখন বন্ধ';
  return 'পাঠানো যায়নি, আবার চেষ্টা করুন';
}

// মেসেজ row-এর image_url কে signed URL দিয়ে বদলে দেয় (ছবি না থাকলে যেমন আছে তেমন)
async function withSignedImage(row) {
  if (!row || !row.image_url) return row;
  const signed = await getSignedUrl(supabase, CHAT_BUCKET, row.image_url);
  return { ...row, image_url: signed };
}

// একটা রিকোয়েস্টের সব মেসেজ আনা (পুরনো থেকে নতুন, সময়ক্রমে)
export async function getChatMessages(requestId, channel = 'rider', kind = 'delivery') {
  let query = supabase
    .from(tableOf(kind))
    .select(kind === 'local_ride'
      ? 'id, request_id, sender_id, message, image_url, is_read, created_at'
      : 'id, request_id, sender_id, message, image_url, is_read, created_at, channel')
    .eq('request_id', requestId);
  // channel: 'rider' (ডিফল্ট, হিরো চ্যাট) | 'admin' (অ্যাডমিন ডিল চ্যাট) | 'all' (এডমিন রিভিউ)
  if (kind !== 'local_ride' && channel !== 'all') query = query.eq('channel', channel);
  const { data, error } = await query.order('created_at', { ascending: true });

  if (error) {
    return { data: [], error: error.message };
  }

  const signed = await Promise.all((data || []).map(withSignedImage));
  return { data: signed, error: null };
}

// নতুন মেসেজ পাঠানো — টেক্সট, ছবি, বা দুটোই একসাথে হতে পারে
// (কমপক্ষে একটা থাকতে হবে — DB constraint দিয়ে নিশ্চিত করা)
export async function sendChatMessage(requestId, message, imageUrl = null, channel = 'rider', kind = 'delivery') {
  const trimmed = (message || '').trim();
  if (!trimmed && !imageUrl) {
    return { error: 'মেসেজ বা ছবি — অন্তত একটা দিতে হবে' };
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return { error: 'লগইন করা নেই' };
  }

  if (kind === 'local_ride' && trimmed.length > 500) {
    return { error: 'মেসেজ ৫০০ অক্ষরের মধ্যে লিখুন' };
  }
  const row = { request_id: requestId, sender_id: user.id, message: trimmed || null, image_url: imageUrl };
  if (kind !== 'local_ride') row.channel = channel;
  const { error } = await supabase.from(tableOf(kind)).insert(row);
  if (error && kind === 'local_ride') return { error: lrSendError(error) };

  if (error) {
    return { error: error.message };
  }

  return { error: null };
}

// চ্যাট ছবি Supabase Storage-এ আপলোড করা (compressImage দিয়ে আগে
// থেকেই কম্প্রেস করা ফাইল আসবে বলে ধরে নেওয়া হচ্ছে — কলিং কোডে
// imageCompress.js ব্যবহার করা উচিত, payment-proof আপলোডের প্যাটার্নে)
//
// রিটার্ন:
//   url        → DB-তে সেভ করার মান (sendChatMessage-এ এটাই দেবে)
//   previewUrl → সাথে সাথে স্ক্রিনে দেখানোর signed URL (bucket private বলে
//                url সরাসরি <img>-এ কাজ করবে না)
export async function uploadChatImage(requestId, file) {
  const fileName = `${requestId}/${Date.now()}-${file.name}`;
  const { data: uploadData, error: uploadError } = await supabase.storage
    .from(CHAT_BUCKET)
    .upload(fileName, file);

  if (uploadError) {
    return { url: null, previewUrl: null, error: uploadError.message };
  }

  const { data: urlData } = supabase.storage.from(CHAT_BUCKET).getPublicUrl(uploadData.path);
  const previewUrl = await getSignedUrl(supabase, CHAT_BUCKET, uploadData.path);
  return { url: urlData.publicUrl, previewUrl, error: null };
}

// অন্য পক্ষের পাঠানো মেসেজগুলো "পড়া হয়েছে" মার্ক করা (চ্যাট খোলার সময় কল হবে)
export async function markMessagesRead(requestId, channel = 'rider', kind = 'delivery') {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'লগইন করা নেই' };

  let upd = supabase.from(tableOf(kind)).update({ is_read: true }).eq('request_id', requestId);
  if (kind !== 'local_ride') upd = upd.eq('channel', channel);
  const { error } = await upd.neq('sender_id', user.id).eq('is_read', false);

  if (error) {
    return { error: error.message };
  }

  return { error: null };
}

// একটা রিকোয়েস্টে অন্য পক্ষের কতগুলো মেসেজ এখনো "পড়া হয়নি" —
// চ্যাট বাটনে আনরিড ব্যাজ দেখানোর জন্য
export async function getUnreadCount(requestId, kind = 'delivery') {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return 0;

  const { count } = await supabase
    .from(tableOf(kind))
    .select('id', { count: 'exact', head: true })
    .eq('request_id', requestId)
    .neq('sender_id', user.id)
    .eq('is_read', false);

  return count || 0;
}

// একটা রিকোয়েস্টের চ্যাটে রিয়েলটাইম সাবস্ক্রাইব করা — নতুন মেসেজ এলে
// onInsert(row) কল হবে (row.image_url আগে থেকেই signed করা)। রিটার্ন হওয়া
// channel টা caller-কেই পরে supabase.removeChannel(channel) দিয়ে ক্লিন-আপ
// করতে হবে (মডাল বন্ধ হওয়ার সময়), নাহলে মেমরি লিক হবে।
// ডিসে ২০২৬: postgres_changes বাদ — প্রাইভেট Broadcast টপিক chat:<request_id>:<rider|admin>
// (DB ট্রিগার sf_broadcast_chat_message পাঠায়; কে শুনতে পারবে: sf_realtime_can_read)।
// msgChannel 'all' হলে দুই টপিকের চ্যানেল একটা অ্যারেতে ফেরত আসে — removeChannel প্রতিটায় করতে হবে।
export function subscribeToChatMessages(requestId, onInsert, msgChannel = 'rider', kind = 'delivery') {
  // লোকাল রাইড: একটাই প্রাইভেট টপিক lrchat:<request_id> (ট্রিগার sf_broadcast_local_ride_message)
  if (kind === 'local_ride') {
    return supabase
      .channel(`lrchat:${requestId}`, { config: { private: true } })
      .on('broadcast', { event: 'insert' }, async (msg) => {
        const rowIn = msg && msg.payload;
        if (!rowIn || !rowIn.id) return;
        onInsert(await withSignedImage(rowIn));
      })
      .subscribe();
  }
  const topics = msgChannel === 'all' ? ['rider', 'admin'] : [msgChannel === 'admin' ? 'admin' : 'rider'];
  const channels = topics.map((ch) => supabase
    .channel(`chat:${requestId}:${ch}`, { config: { private: true } })
    .on('broadcast', { event: 'insert' }, async (msg) => {
      const rowIn = msg && msg.payload;
      if (!rowIn || !rowIn.id) return;
      const row = await withSignedImage(rowIn);
      onInsert(row);
    })
    .subscribe());

  return msgChannel === 'all' ? channels : channels[0];
}