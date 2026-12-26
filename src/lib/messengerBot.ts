// path: src/lib/messengerBot.ts
// ============================================================
// ফেসবুক পেজের Messenger অর্ডার বট (ধাপ ১)।
// ব্যবহার: api/messenger/webhook.ts (ইভেন্ট), api/messenger/reply.ts (কনসোল থেকে উত্তর)।
//
// নিয়ম:
// - অর্ডারের সব উত্তর এই ফাইলের টেমপ্লেট (T) থেকে। AI (lib/orderExtract.ts) শুধু তথ্য বের করে।
// - অর্ডার ছাড়া অন্য মেসেজ (প্রশ্ন, দোকানদার, রাইডার হতে চান, ছোট কথা): lib/messengerBrain.ts ধরন ঠিক করে;
//   প্রশ্নের উত্তর শুধু জানা তথ্য (সাইট, নিয়ম, ইউনিয়ন চার্জ, bot_faq) থেকে, নিশ্চিত না হলে অ্যাডমিন।
// - মানুষের কাছে যায় (status 'human'): "মানুষ/অ্যাডমিন/কল" লিখলে, অভিযোগে, দ্বিতীয়বার COD চাইলে,
//   দ্বিতীয়বার ভয়েস/ছবি দিলে, পরপর ৩ বার না বুঝলে, AI কাজ না করলে। তখন কনসোলে নোটিফিকেশন যায়।
// - পেজ থেকে কেউ নিজে উত্তর দিলে (echo) বট ওই কথোপকথনে ৬ ঘণ্টা চুপ।
// - চার্জ (ধাপ ২ক, lib/messengerFare.ts + DB bot_quote_fare): ম্যাপ/লোকেশন দিলে দূরত্ব অনুযায়ী, না হলে ইউনিয়ন রেট
//   (messenger_union_fares)। ইউনিয়ন বাটন নেই: পিন → ঠিকানার গ্রাম থেকে লোকেশন (messengerPlace) → লেখায় ইউনিয়ন → একবার লোকেশন চাওয়া।
// - কনফার্ম হলে (SF ১৮ ডিসে থেকে) অ্যাপে অর্ডার নয়: forwardOrder → "অর্ডার কনফার্ম" লেবেল + প্রতিনিধির কাছে। আগের নিয়ম (createOrder, এখন অব্যবহৃত): manual_orders-এ অর্ডার (source 'messenger')। চার্জ ঠিক আর দোকান শহরে হলে bot_publish_manual_order
//   দিয়ে নিজে প্রকাশ (রাইডার পান চার্জের messenger_rider_pay_pct %); না হলে খসড়া, কনসোল থেকে প্রকাশ।
// - site_settings.messenger_bot_enabled = 'true' না হলে বট উত্তর দেয় না, শুধু মেসেজ জমা রাখে।
// DB: messenger_conversations / messenger_messages (লেখা শুধু service role)।
// ============================================================

import { extractOrderFields, cleanPhone, toAsciiDigits, type OrderFields } from './orderExtract';
import { reportServerError } from './serverErrorReporter.js';
import { routeMessage, buildKnowledge, findMenu, humanizeReply, decideTurn, type BrainOut, type HistoryItem } from './messengerBrain';
import { understandMedia, mediaKindOf } from './messengerMedia';
import { findPlace, confirmPlace } from './messengerPlace';
import { addLabel, RE_KHEJUR, RE_PRICE } from './messengerLabels';
import { detectArea, pickupOutsideTown, coordsFromLink, mapLink, parseAreaPayload, UPAZILA_NAMES } from './messengerFare';

export const GRAPH_URL = 'https://graph.facebook.com/v21.0';
export const ROUTE = '/api/messenger/webhook';
const AI_TIMEOUT_MS = 6000;
const ECHO_PAUSE_HOURS = 0.5; // পেজ থেকে কেউ নিজে উত্তর দিলে বট ৩০ মিনিট চুপ
const MAX_ACTIVE_ORDERS = 3;
// আগের মেসেজের এত ঘণ্টা পর অর্ধেক নেওয়া অর্ডারের খসড়া বাতিল (পুরনো কথা নতুন মেসেজে টানবে না)
const STALE_DRAFT_HOURS = 6;
// নতুন অর্ডারের তথ্য নেওয়ার ধাপ (এর বাইরে থাকলে আগে চালু অর্ডার দেখা হয়)
const COLLECT_STEPS = ['collect', 'confirm', 'pick_upazila', 'pick_union', 'ask_area'];
const MAX_TEXTS = 12;
const MAX_JOINED = 3500;

// ---------- কাস্টমারের কাছে যাওয়া লেখা (সব এখানে) ----------
// SOFT_MARK দিয়ে শুরু = কথোপকথনের বার্তা: পাঠানোর আগে AI (humanizeReply) প্রসঙ্গ মিলিয়ে মানুষের মতো করে লেখে;
// AI না পারলে এই লেখাই যায়। দাম/নম্বর/বিকাশ/অর্ডারের সারাংশ (SOFT_MARK ছাড়া) হুবহু যায়।
export const SOFT_MARK = '\u2063';
const soft = (s: string) => SOFT_MARK + s;
const bnJoin = (a: string[]) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' এবং ' + a[a.length - 1]);

// ---------- কাস্টমারের কাছে যাওয়া লেখা (সব এখানে) — ভদ্র, পেশাদার, মানুষের মতো ----------
export const T = {
  greet: soft('আসসালামু আলাইকুম, স্মার্ট ফেনীতে স্বাগতম। কী লাগবে বলুন?'),
  notUnderstood: soft('দুঃখিত, বিষয়টি ঠিক বুঝতে পারিনি। একটু বিস্তারিত জানাবেন?'),
  ask: (missing: string[]) => soft((missing[0] || 'বাকি তথ্য') + ' জানাবেন?'), // ধাপে ধাপে: একবারে একটা (SF ১৮ ডিসে)
  summary: (f: OrderFields, night: boolean, fee?: number | null, free?: boolean) =>
    // ছোট সারাংশ (SF ১৮ ডিসে): রাত/রাইডার/অগ্রিমের কথা নয়
    'অর্ডারটি মিলিয়ে নিন:\n'
    + (f.pickup_name ? 'দোকান: ' + f.pickup_name + '\n' : '')
    + 'পণ্য: ' + f.details + '\n'
    + 'ঠিকানা: ' + f.drop_address + '\n'
    + 'মোবাইল: ' + f.customer_phone + '\n'
    + (f.is_asap || !(f.delivery_date || f.delivery_time) ? '' : 'সময়: ' + [f.delivery_date, f.delivery_time].filter(Boolean).join(' ') + '\n')
    + (free ? 'ডেলিভারি চার্জ: ফ্রি\n' : fee ? 'ডেলিভারি চার্জ: ৳' + fee + '\n' : 'ডেলিভারি চার্জ আমাদের প্রতিনিধি জানাবেন।\n')
    + '\nঠিক থাকলে "কনফার্ম" চাপুন।',
  confirmed: (no: string) => 'ধন্যবাদ, আপনার অর্ডার #' + no + ' গ্রহণ করা হয়েছে। আমাদের প্রতিনিধি ডেলিভারি চার্জ নিশ্চিত করে রাইডার ঠিক করবেন, এরপর অগ্রিম পাঠানোর বিকাশ নম্বর আপনাকে জানানো হবে।',
  published: (no: string) => 'ধন্যবাদ, আপনার অর্ডার #' + no + ' গ্রহণ করা হয়েছে এবং রাইডারদের কাছে পাঠানো হয়েছে। একজন রাইডার অর্ডারটি নিলেই অগ্রিম পাঠানোর বিকাশ নম্বর আপনাকে জানিয়ে দেব।',
  queued: (no: string) => 'ধন্যবাদ, আপনার অর্ডার #' + no + ' গ্রহণ করা হয়েছে। কিছুক্ষণের মধ্যেই অর্ডারটি রাইডারদের কাছে পাঠানো হবে। একজন রাইডার অর্ডারটি নিলেই অগ্রিম পাঠানোর বিকাশ নম্বর আপনাকে জানিয়ে দেব।',
  askUpazila: 'ডেলিভারি চার্জ হিসাব করতে জানতে চাইছি, ঠিকানাটি কোন উপজেলায়? নিচ থেকে বেছে নিন।',
  askUnion: (up: string) => up + '-এর কোন ইউনিয়ন বা পৌরসভায়? নিচ থেকে বেছে নিন।',
  unknown: 'জানি না',
  locationOk: soft('ধন্যবাদ, আপনার লোকেশন পেয়েছি।'),
  askArea: soft('ঠিকানাটা আরেকটু বিস্তারিত বলবেন? গ্রাম, ইউনিয়ন বা লোকেশন পাঠাতে পারেন।'),
  advanceGot: 'ধন্যবাদ, অগ্রিমের তথ্য পেয়েছি এবং রাইডারকে জানিয়ে দিয়েছি। যাচাই হলেই তিনি রওনা দেবেন।',
  advanceHow: (bkash: string) => 'অগ্রিম পাঠাতে এই বিকাশ নম্বরে Send Money করুন: ' + bkash + '\nপাঠানোর পর TrxID (যেমন BJK7A1B2C3) অথবা যে নম্বর থেকে পাঠিয়েছেন তার শেষ ৪ সংখ্যা লিখে জানান।',
  editAsk: soft('অবশ্যই। কোন তথ্যটি বদলাতে চান, লিখে জানান।'),
  codExplain: soft('দুঃখিত, আমাদের এখানে ক্যাশ অন ডেলিভারির সুবিধা নেই। রাইডার নিজের টাকায় দোকান থেকে পণ্য কিনে আনেন, তাই অর্ডার নিশ্চিত করতে অগ্রিম নেওয়া হয়। শুধু ডেলিভারি চার্জটি অগ্রিম দিলেই চলবে, পণ্যের দাম হাতে পেয়ে পরিশোধ করতে পারবেন।'),
  codOk: soft('ধন্যবাদ।'),
  mediaAsk: soft('দুঃখিত, ছবি বা ভয়েসটি পরিষ্কার বুঝতে পারিনি। একটু লিখে জানাবেন?'),
  cancelled: soft('ঠিক আছে, অর্ডারটি বাতিল করা হলো। পরে কিছু প্রয়োজন হলে জানাবেন।'),
  noActive: soft('এই মুহূর্তে আপনার কোনো চলমান অর্ডার নেই। নতুন কিছু অর্ডার করতে চাইলে কী প্রয়োজন, ঠিকানা আর মোবাইল নম্বর জানালেই হবে।'),
  handoff: soft('আপনার বার্তাটি আমাদের একজন প্রতিনিধির কাছে পাঠিয়েছি। তিনি কিছুক্ষণের মধ্যেই আপনার সাথে যোগাযোগ করবেন।'),
  afterOrder: (no: string) => soft('আপনার অর্ডার #' + no + ' প্রক্রিয়াধীন আছে। আপনার বার্তাটি প্রতিনিধির কাছে পাঠিয়েছি, তিনি শিগগিরই উত্তর দেবেন।'),
  activeAsk: (nos: string) => soft('আপনার অর্ডার #' + nos + ' এখন প্রক্রিয়াধীন। নতুন আরেকটি অর্ডার দিতে চান, নাকি চলমান অর্ডারটি নিয়ে কিছু জানতে চান?'),
  advanceMissing: (no: string, bkash: string) => 'অর্ডার #' + no + '-এর অগ্রিম এখনো আমাদের কাছে পৌঁছায়নি। অনুগ্রহ করে এই বিকাশ নম্বরে Send Money করুন: ' + bkash + '\nএরপর TrxID অথবা যে নম্বর থেকে পাঠিয়েছেন তার শেষ ৪ সংখ্যা জানান।',
  whichOrder: 'কোন অর্ডারের অগ্রিম পাঠিয়েছেন, নিচ থেকে বেছে নিন।',
  newOrderAsk: soft('অবশ্যই। নতুন অর্ডারে কী কী প্রয়োজন, কোথায় পৌঁছে দিতে হবে এবং আপনার মোবাইল নম্বর জানান।'),
  menuHint: 'বাটন না দেখলে নম্বর লিখুন:',
  smalltalk: soft('আপনাকেও ধন্যবাদ। কিছু প্রয়োজন হলে জানাবেন।'),
  partnerReply: soft('যোগাযোগের জন্য ধন্যবাদ। আমাদের একজন প্রতিনিধি শিগগিরই আপনার সাথে কথা বলবেন।'),
  menuAfter: (name: string) => soft('উপরে ' + name + '-এর মেনু দেওয়া হলো। মেনু থেকে কী কী নিতে চান, সাথে ঠিকানা ও মোবাইল নম্বর জানালে অর্ডারটি নিয়ে নিচ্ছি।'),
};

// ইংরেজি (কাস্টমার শুধু ইংরেজিতে লিখলে; Meta-র রিভিউয়াররাও ইংরেজিতে লেখেন)
export const T_EN: typeof T = {
  greet: 'Hello, welcome to Smart Feni!\n\nWe deliver anything from any shop in Feni — food, medicine, groceries and more.\n\nTo order, write in one message:\n1. What you need (and from which shop)\n2. Where to deliver\n3. Your phone number\n\nA photo of your list or prescription, or a voice message, also works.',
  notUnderstood: 'Sorry, I did not understand. Please write what to buy, where to deliver and your phone number.',
  ask: (missing: string[]) => 'Thank you! To take your order we still need: ' + missing.join(', ') + '. Please send it.',
  summary: (f: OrderFields, night: boolean, fee?: number | null, free?: boolean) =>
    'Your order:\n'
    + (f.pickup_name ? '• From: ' + f.pickup_name + '\n' : '')
    + '• Item: ' + f.details + '\n'
    + '• Address: ' + f.drop_address + '\n'
    + '• Phone: ' + f.customer_phone + '\n'
    + (f.is_asap ? '• Time: as soon as possible\n' : f.delivery_date || f.delivery_time ? '• Time: ' + [f.delivery_date, f.delivery_time].filter(Boolean).join(' ') + '\n' : '')
    + (free ? '• Delivery charge: FREE (5+ litres of date juice)\n' : fee ? '• Delivery charge: ৳' + fee + '\n' : '')
    + '\nProduct price is as per the shop bill.' + (free || fee ? '' : ' Our team will tell you the delivery charge.')
    + '\nAn advance payment is needed to confirm the order (just the delivery charge, part or full amount).'
    + (night ? '\nIt is night now, the rider may set out in the morning.' : '')
    + '\n\nIf everything is correct, tap "Confirm".',
  confirmed: (no: string) => 'Order #' + no + ' received. Our team will set the delivery charge and assign a rider, then we will send the bKash number for the advance. Thank you!',
  published: (no: string) => 'Order #' + no + ' received and sent to our riders. Once a rider accepts, we will send the bKash number for the advance. Thank you!',
  queued: (no: string) => 'Order #' + no + ' received. It will be sent to our riders in a few minutes. Once a rider accepts, we will send the bKash number for the advance. Thank you!',
  askUpazila: 'To calculate the delivery charge: which upazila is your address in?',
  askUnion: (up: string) => 'Which union/municipality of ' + up + '?',
  unknown: "Don't know",
  locationOk: 'Location received, thank you!',
  askArea: "We couldn't find this address. To get the correct delivery charge, please share your location (Messenger + button → Location), or write your village, union and upazila.",
  advanceGot: 'Thank you! We sent the advance details to the rider. The rider will check bKash and set out.',
  advanceHow: (bkash: string) => 'Please Send Money the advance to this bKash number: ' + bkash + '\nThen write the TrxID (e.g. BJK7A1B2C3) or the last 4 digits of the number you sent from.',
  editAsk: 'Sure, please write what you want to change.',
  codExplain: 'We do not offer cash on delivery. Our rider buys the items from the shop with their own money, so a cancelled order is a loss for them. An advance is needed to confirm the order; the delivery charge alone is enough. You can pay the rest when you receive the items.',
  codOk: 'Thank you!',
  mediaAsk: 'Sorry, I could not clearly understand that photo/voice. Please type it.',
  cancelled: 'Okay, the order has been cancelled. Let us know whenever you need anything.',
  noActive: 'You have no active order right now. To order, write what to buy, where to deliver and your phone number.',
  handoff: 'Thank you, your message has been forwarded to our team. A representative will reply shortly.',
  afterOrder: (no: string) => 'Your order #' + no + ' is in progress. Your message has been forwarded to our team, they will reply shortly.',
  activeAsk: (nos: string) => 'Your order #' + nos + ' is in progress. Do you want to place another order, or talk about the current order?',
  advanceMissing: (no: string, bkash: string) => 'We have not received the advance for order #' + no + ' yet. Please Send Money to this bKash number: ' + bkash + '\nThen write the TrxID or the last 4 digits of the number you sent from.',
  whichOrder: 'Which order did you send the advance for?',
  newOrderAsk: 'Sure! For the new order, write what to buy, where to deliver and your phone number.',
  menuHint: 'If you cannot see the buttons, reply with the number:',
  smalltalk: 'Thank you! If you need anything delivered, write what to buy, where to deliver and your phone number.',
  partnerReply: 'Thank you for reaching out! A representative will contact you shortly.',
  menuAfter: (name: string) => 'Above is the menu of ' + name + '. Write what you want from it, your address and phone number.',
};

export const QR = {
  confirm: [
    { content_type: 'text', title: 'কনফার্ম', payload: 'SF_CONFIRM' },
    { content_type: 'text', title: 'বদলাতে চাই', payload: 'SF_EDIT' },
  ],
  cod: [
    { content_type: 'text', title: 'ঠিক আছে, অগ্রিম দেব', payload: 'SF_COD_OK' },
    { content_type: 'text', title: 'ক্যাশ অন ডেলিভারি চাই', payload: 'SF_COD_NEED' },
  ],
  active: [
    { content_type: 'text', title: 'নতুন অর্ডার', payload: 'SF_NEW_ORDER' },
    { content_type: 'text', title: 'অর্ডার নিয়ে কথা', payload: 'SF_TALK' },
  ],
};
export const QR_EN: typeof QR = {
  confirm: [
    { content_type: 'text', title: 'Confirm', payload: 'SF_CONFIRM' },
    { content_type: 'text', title: 'Change', payload: 'SF_EDIT' },
  ],
  cod: [
    { content_type: 'text', title: 'OK, I will pay advance', payload: 'SF_COD_OK' },
    { content_type: 'text', title: 'I still need COD', payload: 'SF_COD_NEED' },
  ],
  active: [
    { content_type: 'text', title: 'New order', payload: 'SF_NEW_ORDER' },
    { content_type: 'text', title: 'About my order', payload: 'SF_TALK' },
  ],
};
// ভাষা: বাংলা অক্ষর থাকলে বাংলা; ইংরেজি অক্ষরে লেখা হলে সাধারণ ইংরেজি শব্দ অন্তত ২টা থাকলে ইংরেজি
// (বাংলিশ যেমন "ami burger chai" বাংলাই থাকে); বাকিতে আগের ভাষা, না থাকলে বাংলা।
// ইংরেজি উত্তর শুধু Meta-র টেস্ট ভিডিওর জন্য ছিল; SF-এর নির্দেশে বন্ধ — সব উত্তর বাংলায়।
// আবার লাগলে true করলেই detectLang আর দুই ভাষার স্বাগত চালু হবে।
export const ENGLISH_REPLIES = false;
const EN_WORDS = /\b(i|need|want|please|deliver|delivery|from|the|order|new|my|send|buy|address|phone|talk|human|hello|can|you|to|and|is|it|of|for|with|confirm|change|still|will|pay)\b/gi;
export function detectLang(text: string, prev?: string): 'bn' | 'en' {
  if (!ENGLISH_REPLIES) return 'bn';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  const hits = new Set((text.match(EN_WORDS) || []).map((w) => w.toLowerCase()));
  if (hits.size >= 2) return 'en';
  return prev === 'en' ? 'en' : 'bn';
}

// ---------- লেখা চেনা (ছোট, নিশ্চিত শব্দ) ----------
const RE_HUMAN = /(মানুষ|অ্যাডমিন|এডমিন|প্রতিনিধি|কল\s*(দিন|দেন|করেন|করুন)|ফোন\s*(দিন|দেন|করেন|করুন)|\badmin\b|\bhuman\b|\bagent\b|real\s*person|representative)/i;
const RE_COMPLAINT = /(অভিযোগ|প্রতারণা|প্রতারক|ধোকা|ধোঁকা|বাটপার|চিটার|রিফান্ড|টাকা\s*ফেরত|খারাপ\s*ব্যবহার|\bcomplain|\brefund\b|\bfraud\b|\bscam\b)/i;
const RE_COD = /(ক্যাশ\s*অন|হাতে\s*পেয়ে\s*টাকা|পণ্য\s*পেয়ে\s*টাকা|পরে\s*টাকা\s*দি|\bcod\b|cash\s*on)/i;
const RE_DELETE = /(delete\s*my\s*data|remove\s*my\s*data|তথ্য\s*মুছ|ডেটা\s*মুছ|ডাটা\s*মুছ)/i;
const RE_GREET_ONLY = /^(hi|hello|hlw|হাই|হ্যালো|সালাম|আসসালামু.*|assalamu.*|slm|ok|ওকে|thanks?|ধন্যবাদ|\?|\.)+[\s!.?।]*$/i;

export function dhakaHour(d = new Date()): number {
  return new Date(d.getTime() + 6 * 3600 * 1000).getUTCHours();
}
export function isNight(from: number, to: number, d = new Date()): boolean {
  const h = dhakaHour(d);
  return from > to ? h >= from || h < to : h >= from && h < to;
}

// ---------- Graph API ----------
// ছবি (পাবলিক https লিংক থেকে Meta নিজে নামিয়ে নেয়)
export async function graphSendImage(pageToken: string, psid: string, url: string, metadata = 'sfbot') {
  try {
    const res = await fetch(GRAPH_URL + '/me/messages?access_token=' + encodeURIComponent(pageToken), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        recipient: { id: psid },
        messaging_type: 'RESPONSE',
        message: { metadata, attachment: { type: 'image', payload: { url, is_reusable: true } } },
      }),
    });
    const out: any = await res.json().catch(() => ({}));
    return res.ok ? { ok: true as const, mid: String(out?.message_id || '') || null } : { ok: false as const, error: String(out?.error?.message || 'send failed').slice(0, 300), code: out?.error?.code };
  } catch (e: any) {
    return { ok: false as const, error: String(e?.name || 'Error'), code: undefined };
  }
}

// "দেখেছে" / "লিখছে…" দেখানো (ব্যর্থ হলেও কিছু যায় আসে না)
export async function graphAction(pageToken: string, psid: string, action: 'mark_seen' | 'typing_on' | 'typing_off') {
  try {
    await fetch(GRAPH_URL + '/me/messages?access_token=' + encodeURIComponent(pageToken), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({ recipient: { id: psid }, sender_action: action }),
    });
  } catch { /* উপেক্ষা */ }
}

// গ্রাহকের কাছে যাওয়া লেখায় ইমোজি আইকন নয় (SF ১৮ ডিসে) — টেমপ্লেট, AI-র উত্তর, outbox সব এখান দিয়ে যায়
const EMOJI_RE = /(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{2604}\u{2607}-\u{2610}\u{2612}-\u{26FF}\u{2700}-\u{2712}\u{2716}-\u{27BF}\u{2B50}\u{2B06}\u{2B55}\u{231A}\u{231B}\u{23E9}-\u{23FA}][\u{FE0F}\u{200D}]*)+ ?/gu;
export function stripEmoji(t: string): string {
  const out = String(t || '').replace(EMOJI_RE, '').replace(/[ ]{2,}/g, ' ').replace(/ +\n/g, '\n').trim();
  return out || String(t || '');
}

export async function graphSend(pageToken: string, psid: string, text: string, quickReplies?: any[], metadata = 'sfbot') {
  text = stripEmoji(text);
  if (quickReplies) quickReplies = quickReplies.map((q) => (q && typeof q.title === 'string' ? { ...q, title: stripEmoji(q.title) } : q));
  try {
    const res = await fetch(GRAPH_URL + '/me/messages?access_token=' + encodeURIComponent(pageToken), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        recipient: { id: psid },
        messaging_type: 'RESPONSE',
        message: { text: text.slice(0, 1990), metadata, ...(quickReplies ? { quick_replies: quickReplies } : {}) },
      }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) return { ok: false as const, error: String(data?.error?.message || res.status).slice(0, 200), code: data?.error?.code ?? res.status };
    return { ok: true as const, mid: String(data?.message_id || '') || null };
  } catch (e: any) {
    return { ok: false as const, error: String(e?.name || 'Error'), code: 'network' };
  }
}

async function graphName(pageToken: string, psid: string): Promise<string | null> {
  try {
    const res = await fetch(GRAPH_URL + '/' + encodeURIComponent(psid) + '?fields=first_name,last_name&access_token=' + encodeURIComponent(pageToken), { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const d: any = await res.json();
    const n = [d?.first_name, d?.last_name].filter((x) => typeof x === 'string' && x).join(' ').trim();
    return n ? n.slice(0, 120) : null;
  } catch {
    return null;
  }
}

// ---------- DB ----------
// sandbox: কনসোলের "বট পরীক্ষা" — উত্তর Messenger-এ যায় না (out-এ জমা), আসল অর্ডার/নোটিফিকেশন হয় না
export type Ctx = { db: any; pageToken: string; apiKey: string | undefined; sandbox?: { out: string[]; heard: string | null } };
export const SANDBOX_PREFIX = 'sbx_';

async function getSettings(db: any) {
  const { data } = await db.from('site_settings').select('key, value').in('key', ['messenger_bot_enabled', 'messenger_night_from', 'messenger_night_to']);
  const m: Record<string, string> = {};
  (data || []).forEach((r: any) => { m[r.key] = r.value; });
  return {
    enabled: m.messenger_bot_enabled === 'true',
    nightFrom: parseInt(m.messenger_night_from, 10) || 21,
    nightTo: parseInt(m.messenger_night_to, 10) || 10,
  };
}

async function getConversation(ctx: Ctx, psid: string) {
  const { data: found } = await ctx.db.from('messenger_conversations').select('*').eq('psid', psid).maybeSingle();
  if (found) return found;
  const name = psid.startsWith(SANDBOX_PREFIX) ? '🧪 বট পরীক্ষা' : ctx.pageToken ? await graphName(ctx.pageToken, psid) : null;
  const { data, error } = await ctx.db.from('messenger_conversations').insert({ psid, customer_name: name }).select('*').single();
  if (error) {
    // একসাথে দুই ইভেন্ট এলে অন্যটা আগে বানিয়ে ফেলতে পারে
    const { data: again } = await ctx.db.from('messenger_conversations').select('*').eq('psid', psid).maybeSingle();
    if (again) return again;
    throw error;
  }
  return data;
}

// true = নতুন মেসেজ; false = আগেই জমা (Meta আবার পাঠিয়েছে)
async function logMessage(db: any, convId: string, direction: 'in' | 'out' | 'admin', text: string | null, mid: string | null, sentBy?: string | null, meta?: Record<string, any> | null) {
  const { error } = await db.from('messenger_messages').insert({
    conversation_id: convId, direction, text: text ? text.slice(0, 4000) : null, mid: mid || null, sent_by: sentBy || null,
    ...(meta ? { meta } : {}),
  });
  if (error && error.code === '23505') return false;
  if (error) throw error;
  return true;
}

async function updateConv(db: any, id: string, patch: Record<string, any>) {
  const { error } = await db.from('messenger_conversations').update(patch).eq('id', id);
  if (error) throw error;
}

// Facebook Lite-এ quick reply বাটন দেখা যায় না: বাটনের সাথে নম্বর দেওয়া তালিকাও যায়,
// আর তালিকাটা state.menu-তে থাকে যাতে কাস্টমার নম্বর/লেখা দিয়ে উত্তর দিলেও বোঝা যায় (menuPick)
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const numOf = (conv: any, n: number) => (conv?.state?.lang === 'en' ? String(n) : String(n).replace(/\d/g, (d) => BN_DIGITS[+d]));

async function say(ctx: Ctx, conv: any, text: string, qr?: any[]) {
  if (text.startsWith(SOFT_MARK)) {
    const draft = text.split(SOFT_MARK).join('');
    text = draft;
    if (ctx.apiKey) {
      try {
        const history = await recentHistory(ctx, conv.id);
        text = (await humanizeReply(draft, history, conv.customer_name || null, ctx.apiKey)) || draft;
      } catch { text = draft; }
    }
  }
  text = await fixSalamReply(ctx, conv.id, text);
  if (qr?.length) {
    text = text + '\n\n' + tOf(conv).menuHint + '\n' + qr.map((b, i) => numOf(conv, i + 1) + '. ' + b.title).join('\n');
    const { data: cur } = await ctx.db.from('messenger_conversations').select('state').eq('id', conv.id).maybeSingle();
    await updateConv(ctx.db, conv.id, { state: { ...(cur?.state || {}), menu: qr.map((b) => ({ t: b.title, p: b.payload })) } });
  }
  if (ctx.sandbox) {
    ctx.sandbox.out.push(text);
    await logMessage(ctx.db, conv.id, 'out', text, null);
    return;
  }
  const r = await graphSend(ctx.pageToken, conv.psid, text, qr);
  if (!r.ok) {
    await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_send', title: 'Messenger: মেসেজ পাঠানো যায়নি', message: r.error, code: r.code, status: 502 });
    await logMessage(ctx.db, conv.id, 'out', '[পাঠানো যায়নি] ' + text, null);
    return;
  }
  await logMessage(ctx.db, conv.id, 'out', text, r.mid);
}

// কাস্টমার সালাম না দিলে "ওয়ালাইকুম সালাম" নয় (SF ২৬ ডিসে); য় দুই ইউনিকোড রূপেই ধরা হয়
const RE_WALAIKUM = /^\s*ও(?:\u09DF|\u09AF\u09BC)া\s*(?:আ)?লাইকুম(?:ুস)?\s*(?:আস)?সালাম/;
const RE_SALAM = /সালাম|sala+m|\bslm\b/i;
async function fixSalamReply(ctx: Ctx, convId: string, text: string): Promise<string> {
  if (!RE_WALAIKUM.test(text)) return text;
  const { data } = await ctx.db.from('messenger_messages').select('text').eq('conversation_id', convId).eq('direction', 'in').order('created_at', { ascending: false }).limit(3);
  if ((data || []).some((m: any) => RE_SALAM.test(String(m?.text || '')))) return text;
  return text.replace(RE_WALAIKUM, 'আসসালামু আলাইকুম');
}

const tOf = (conv: any) => (conv?.state?.lang === 'en' ? T_EN : T);
const qrOf = (conv: any) => (conv?.state?.lang === 'en' ? QR_EN : QR);

// প্রতিনিধির কাছে পাঠানো: বট থামে, অ্যাডমিনকে নোটিফিকেশন। কাস্টমারকে কিছু লেখে শুধু তখন, যখন বোঝা গেছে কী
// চান আর এই কথার জন্য লেখা উত্তর আছে (text); না বুঝলে কিছু না লিখে চুপ (SF ১৭ ডিসে: মুখস্থ কথা নয়)।
async function handoff(ctx: Ctx, conv: any, reason: string, text?: string | null) {
  if (ctx.sandbox) {
    // পরীক্ষায় কথোপকথন অ্যাডমিনের কাছে যায় না, নোটিফিকেশনও না; বট পরের মেসেজেও উত্তর দেয়
    if (text) await say(ctx, conv, text);
    ctx.sandbox.out.push('🧪 [বট থামত' + (text ? '' : ', কাস্টমারকে কিছু লিখত না') + '; অ্যাডমিনের কাছে যেত: ' + reason + ']');
    return;
  }
  await updateConv(ctx.db, conv.id, { status: 'human', handoff_reason: reason.slice(0, 200) });
  if (text) await say(ctx, conv, text);
  // Meta Business Suite-এর ইনবক্সে লেবেল (messengerLabels.ts)
  if (/অভিযোগ/.test(reason)) await addLabel(ctx, conv, 'complaint');
  await addLabel(ctx, conv, 'admin');
  const who = conv.customer_name || 'একজন কাস্টমার';
  await ctx.db.rpc('notify_admins_and_moderators', {
    p_message: 'Messenger: ' + who + '-এর সাথে কথা বলা দরকার (' + reason + ')',
    p_link_label: 'কথোপকথন খুলুন',
    p_action_url: '/console/messenger?open=' + conv.id,
    p_priority: 'high',
  });
}

// ---------- অর্ডার ----------
const REQUIRED: [keyof OrderFields, string, string][] = [
  ['details', 'কী কী প্রয়োজন', 'what to buy'],
  ['drop_address', 'কোথায় পৌঁছে দিতে হবে', 'delivery address'],
  ['customer_phone', 'আপনার মোবাইল নম্বর', 'phone number'],
];

function mergeFields(old: any, fresh: OrderFields): OrderFields {
  const out: any = { ...(old || {}) };
  Object.entries(fresh).forEach(([k, v]) => {
    if (k === 'is_asap') out[k] = !!v || !!out[k];
    else if (v != null && v !== '') out[k] = v;
  });
  return out;
}

function scheduledAt(f: OrderFields): { at: string; asap: boolean } {
  if (f.delivery_date || f.delivery_time) {
    const today = new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
    const iso = (f.delivery_date || today) + 'T' + (f.delivery_time || '12:00') + ':00+06:00';
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now() - 3600_000) return { at: d.toISOString(), asap: false };
  }
  return { at: new Date().toISOString(), asap: true };
}

async function createOrder(ctx: Ctx, conv: any) {
  const f: OrderFields = conv.state?.fields || {};
  if (!f.details || !f.drop_address || !f.customer_phone) return false;
  if (ctx.sandbox) {
    await updateConv(ctx.db, conv.id, { status: 'bot', fail_count: 0, cod_asked: 0, media_asked: 0, state: { lang: conv.state?.lang || 'bn' } });
    ctx.sandbox.out.push('🧪 [আসলে এখানে অর্ডার তৈরি হয়ে রাইডারদের কাছে যেত। পরীক্ষায় কিছু তৈরি হয়নি।]');
    return true;
  }
  const when = scheduledAt(f);
  const fee: number | null = Number(conv.state?.fee) > 0 ? Number(conv.state.fee) : null;
  const outside = pickupOutsideTown(f.pickup_name);
  const coords = conv.state?.coords || null;
  const g = conv.state?.geo;
  const area = !coords && g && conv.state?.fee_basis === 'address'
    ? 'ঠিকানা থেকে আন্দাজি লোকেশন' + (g.label ? ' (' + String(g.label).slice(0, 60) + ')' : '') + ': ' + mapLink(g) + ' — যাচাই করুন'
    : conv.state?.union ? 'এলাকা: ' + conv.state.union : (!coords && !Number(conv.state?.fee) && !conv.state?.fee_free ? 'এলাকা নিশ্চিত না, চার্জ বসান' : null);
  const freeNote = conv.state?.fee_free ? 'খেঁজুরের রস ৫+ লিটার: কাস্টমারের ডেলিভারি ফ্রি' + (Number(conv.state?.fee_quote) > 0 ? ' (দূরত্ব অনুযায়ী চার্জ হতো ৳' + Number(conv.state.fee_quote) + ')' : '') + ', রাইডারের পেমেন্ট বসিয়ে পাবলিশ করুন' : null;
  const note = ['Messenger বট', freeNote, area, f.note].filter(Boolean).join(' · ').slice(0, 1000);
  const { data: order, error } = await ctx.db.from('manual_orders').insert({
    source: 'messenger',
    customer_name: (f.customer_name || conv.customer_name || 'Messenger কাস্টমার').slice(0, 120),
    customer_phone: f.customer_phone,
    drop_address: f.drop_address,
    drop_map_link: f.drop_map_link || (coords ? mapLink(coords) : null),
    pickup_name: f.pickup_name || null,
    details: f.details,
    scheduled_at: when.at,
    is_asap: when.asap,
    product_price: f.product_price || 0,
    delivery_fee: fee || 0,
    note,
    messenger_conversation_id: conv.id,
  }).select('id, order_no').single();
  if (error) throw error;
  await updateConv(ctx.db, conv.id, {
    status: 'done', manual_order_id: order.id, fail_count: 0, cod_asked: 0, media_asked: 0,
    state: { step: 'ordered', ordered_at: new Date().toISOString(), order_no: order.order_no, lang: conv.state?.lang || 'bn' },
  });
  // চার্জ ঠিক আর দোকান শহরে হলে টাইমার (site_settings.messenger_auto_publish_minutes, ডিফল্ট ১০):
  // এই সময়ে অ্যাডমিন দেখে আগেই পাবলিশ বা রাইডার বসাতে পারেন, না হলে cron নিজে পাবলিশ করে। ০ = সাথে সাথে।
  let published = false, queuedMin = 0;
  if (fee && !outside) {
    const { data: ms } = await ctx.db.from('site_settings').select('value').eq('key', 'messenger_auto_publish_minutes').maybeSingle();
    const raw = parseInt(String(ms?.value ?? '10'), 10);
    const mins = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 240) : 10;
    if (mins > 0) {
      const { error: qErr } = await ctx.db.from('manual_orders').update({ auto_publish_at: new Date(Date.now() + mins * 60000).toISOString() }).eq('id', order.id);
      if (!qErr) queuedMin = mins;
      else await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_publish', title: 'Messenger বট: পাবলিশ টাইমার বসেনি', message: String(qErr.message).slice(0, 200), code: qErr.code || null });
    }
    if (!queuedMin) {
      const { data: pub, error: pubErr } = await ctx.db.rpc('bot_publish_manual_order', { p_order_id: order.id, p_fee: fee });
      published = !pubErr && !!pub?.ok;
      if (!published) await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_publish', title: 'Messenger বট: অর্ডার প্রকাশ হয়নি', message: String(pubErr?.message || pub?.reason || 'unknown').slice(0, 200), code: pubErr?.code || null });
    }
  }
  await addLabel(ctx, conv, 'confirmed');
  await say(ctx, conv, published ? tOf(conv).published(order.order_no) : queuedMin ? tOf(conv).queued(order.order_no) : tOf(conv).confirmed(order.order_no));
  const why = conv.state?.fee_free ? 'খেঁজুরের রস ৫+ লিটার, ডেলিভারি ফ্রি' : !fee ? 'চার্জ ঠিক হয়নি' : outside ? 'দোকান শহরের বাইরে' : 'নিজে প্রকাশ হয়নি';
  await ctx.db.rpc('notify_admins_and_moderators', {
    p_message: published
      ? 'Messenger অর্ডার #' + order.order_no + ' রাইডারদের কাছে নিজে প্রকাশ হয়েছে (চার্জ ৳' + fee + ')'
      : queuedMin
        ? 'Messenger অর্ডার #' + order.order_no + ' (' + (f.pickup_name || f.details).slice(0, 60) + '), চার্জ ৳' + fee + '। ' + queuedMin + ' মিনিট পর নিজে রাইডারদের কাছে যাবে, আগে দেখতে চাইলে খুলুন'
        : 'Messenger থেকে নতুন অর্ডার #' + order.order_no + ' (' + (f.pickup_name || f.details).slice(0, 60) + '), ' + why + (conv.state?.fee_free ? ', রাইডারের পেমেন্ট বসিয়ে প্রকাশ করুন' : ', চার্জ বসিয়ে প্রকাশ করুন'),
    p_link_label: queuedMin ? 'অর্ডার দেখুন' : 'কথোপকথন খুলুন',
    p_action_url: queuedMin ? '/console/manual-orders?o=' + order.id : '/console/messenger?open=' + conv.id,
    p_priority: published || queuedMin ? 'normal' : 'high',
  });
  return true;
}

// কনফার্মের পর (SF ১৮ ডিসে): অ্যাপে অর্ডার তৈরি নয় (createOrder এখন ব্যবহার হয় না)। চ্যাটে "অর্ডার কনফার্ম" লেবেল,
// কাস্টমারকে ছোট বার্তা, কথোপকথন প্রতিনিধির কাছে (status human, বট থামে), অ্যাডমিনকে অর্ডারের সারাংশসহ নোটিফিকেশন।
async function forwardOrder(ctx: Ctx, conv: any) {
  const f: OrderFields = conv.state?.fields || {};
  if (!f.details || !f.drop_address || !f.customer_phone) return false;
  const lang = conv.state?.lang || 'bn';
  const msg = lang === 'en' ? 'Thank you! Your order has been sent to our representative. They will contact you shortly.' : 'ধন্যবাদ, আপনার অর্ডারটি আমাদের প্রতিনিধির কাছে পাঠানো হয়েছে। তিনি শিগগিরই যোগাযোগ করবেন।';
  if (ctx.sandbox) {
    await say(ctx, conv, msg);
    ctx.sandbox.out.push('🧪 [আসলে চ্যাটে "অর্ডার কনফার্ম" লেবেল বসত আর প্রতিনিধির কাছে যেত]');
    await updateConv(ctx.db, conv.id, { status: 'bot', fail_count: 0, state: { lang } });
    return true;
  }
  await addLabel(ctx, conv, 'confirmed');
  await updateConv(ctx.db, conv.id, {
    status: 'human', handoff_reason: 'অর্ডার কনফার্ম করেছেন', fail_count: 0, cod_asked: 0, media_asked: 0,
    state: { step: 'forwarded', forwarded_at: new Date().toISOString(), lang, last_fields: f, fee: conv.state?.fee ?? null, fee_free: !!conv.state?.fee_free },
  });
  await say(ctx, conv, msg);
  const who = conv.customer_name || 'একজন কাস্টমার';
  const fee = conv.state?.fee_free ? ' · চার্জ ফ্রি (খেজুর ৫+ লি.)' : Number(conv.state?.fee) > 0 ? ' · চার্জ ৳' + Number(conv.state.fee) : '';
  await ctx.db.rpc('notify_admins_and_moderators', {
    p_message: ('Messenger অর্ডার কনফার্ম: ' + who + ' — ' + [f.pickup_name, f.details].filter(Boolean).join(', ') + ' · ' + f.drop_address + ' · ' + f.customer_phone + fee).slice(0, 480),
    p_link_label: 'কথোপকথন খুলুন',
    p_action_url: '/console/messenger?open=' + conv.id,
    p_priority: 'high',
  });
  return true;
}

// খেঁজুরের রস ৫ লিটার বা বেশি? (বাংলা/ইংরেজি অঙ্ক, "৫ লিটার", "5L", "৫ লি.")
export function khejurFree(f: OrderFields): boolean {
  const text = [f.details, f.pickup_name, f.note].filter(Boolean).join(' ').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  if (!/খে[ঁ]?জু[রড়]|khejur|kheju?r|date\s*juice/i.test(text)) return false;
  let litres = 0;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:লিটার|লি\.?|ltr|litre|liter|l\b)/gi)) litres += Number(m[1]) || 0;
  return litres >= 5;
}

// সব তথ্য আছে: চার্জ বের করে সারাংশ। উপজেলা/ইউনিয়ন বাটন নেই (SF ১৭ ডিসে); ক্রম:
// ১) কাস্টমারের পিন/ম্যাপ লিংক ২) ঠিকানার গ্রাম/জায়গার নাম থেকে লোকেশন (ভুল ইউনিয়ন লিখলেও গ্রাম ধরে)
// ৩) লেখায় ইউনিয়নের নাম ৪) একবার লোকেশন/গ্রাম-ইউনিয়ন চাওয়া ৫) তবুও না হলে চার্জ ছাড়া, প্রতিনিধি বসাবেন
// site_settings.messenger_quote_fare = 'false' হলে বট চার্জ বলে না, প্রতিনিধি জানান (না থাকলে আগের মতো চালু)
async function fareQuoteEnabled(db: any): Promise<boolean> {
  const { data } = await db.from('site_settings').select('value').eq('key', 'messenger_quote_fare').maybeSingle();
  return String(data?.value ?? 'true') !== 'false';
}

async function quoteAndSummarize(ctx: Ctx, conv: any, state: any, fields: OrderFields, night: boolean) {
  const t = tOf(conv);
  const pin = state.coords || coordsFromLink(fields.drop_map_link);
  const addrText = [fields.drop_address, state.area_hint].filter(Boolean).join(', ');
  let geo: any = null;
  let union: string | null = state.union || null;
  if (!pin && !union) {
    geo = state.geo || (await findPlace(ctx.db, addrText));
    if (!geo) {
      const a = detectArea(addrText);
      if (a.union) union = a.union;
      // লোকেশন চেয়ে আটকানো বন্ধ (SF ১৮ ডিসে): চার্জ না পেলে সারাংশে চার্জ থাকে না, প্রতিনিধি জানান
    }
  }
  const coords = pin || (geo ? { lat: geo.lat, lng: geo.lng } : null);
  let fee: number | null = null;
  let basis: string | null = null;
  const quoteOn = await fareQuoteEnabled(ctx.db);
  const { data: q, error: qErr } = quoteOn
    ? await ctx.db.rpc('bot_quote_fare', { p_lat: coords?.lat ?? null, p_lng: coords?.lng ?? null, p_union: coords ? null : union })
    : { data: null, error: null };
  if (qErr) await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_quote', title: 'Messenger বট: চার্জ হিসাব হয়নি', message: String(qErr.message || '').slice(0, 200), code: qErr.code || null });
  else if (Number(q?.fare) > 0) { fee = Number(q.fare); basis = geo && !pin && q.basis === 'map' ? 'address' : q.basis || null; }
  // অফার: খেঁজুরের রস ৫ লিটার বা বেশি হলে কাস্টমারের ডেলিভারি চার্জ ফ্রি (SF ১৭ ডিসে); রাইডারের পেমেন্ট প্রতিনিধি বসান
  const free = khejurFree(fields);
  const fee_quote = fee;
  if (free) { fee = null; basis = 'promo_khejur'; }
  await updateConv(ctx.db, conv.id, { fail_count: 0, state: { ...state, fields, union, coords: pin || null, geo: geo || null, fee, fee_basis: basis, fee_free: free, fee_quote, step: 'confirm' } });
  await say(ctx, conv, t.summary(fields, night, fee, free), qrOf(conv).confirm);
}

const REQUIRED_OK = (f: any) => REQUIRED.every(([k]) => !!f?.[k]);

// অগ্রিমের প্রমাণ: বিকাশ TrxID (অক্ষর+সংখ্যা, ৮–১২) অথবা পাঠানো নম্বরের শেষ ৪ সংখ্যা
export function parseAdvanceRef(raw: string): string | null {
  const t = toAsciiDigits(String(raw || '')).trim();
  if (!t) return null;
  const trx = t.match(/(?:^|[^A-Za-z0-9])([A-Za-z0-9]{8,12})(?=$|[^A-Za-z0-9])/g)
    ?.map((x) => x.replace(/^[^A-Za-z0-9]/, ''))
    .find((x) => /[A-Za-z]/.test(x) && /\d/.test(x));
  if (trx) return 'TrxID: ' + trx.toUpperCase();
  const phone = t.replace(/[\s-]/g, '').match(/(?:\+?88)?(01[3-9]\d{8})/);
  if (phone) return 'শেষ ৪: ' + phone[1].slice(-4);
  const four = t.match(/(?:^|\D)(\d{4})(?:\D|$)/);
  const isAmount = four && new RegExp('(৳|tk\\.?)\\s*' + four[1] + '|' + four[1] + '\\s*(টাকা|taka|tk|৳)', 'i').test(t);
  if (four && !isAmount && (t.length <= 20 || /শেষ|last/i.test(t))) return 'শেষ ৪: ' + four[1];
  return null;
}

// কথোপকথনের চালু অর্ডার (ডেলিভার্ড/বাতিল নয়) — সময় নয়, অর্ডারের অবস্থাই ঠিক করে নতুন অর্ডার কিনা
type ActiveOrder = { id: string; order_no: string; status: string; awaiting: boolean; bkash: string | null };
async function activeOrders(ctx: Ctx, convId: string): Promise<ActiveOrder[] | null> {
  const { data, error } = await ctx.db.rpc('bot_active_orders', { p_conv: convId });
  if (error) {
    await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_active_orders', title: 'Messenger বট: চালু অর্ডার দেখা যায়নি', message: String(error.message || '').slice(0, 200), code: error.code || null });
    return null;
  }
  return Array.isArray(data) ? data : [];
}
const orderNos = (list: ActiveOrder[]) => list.map((o) => o.order_no).join(', #');

async function recordAdvance(ctx: Ctx, conv: any, state: any, orderId: string, ref: string) {
  const { data: rec, error } = await ctx.db.rpc('bot_record_advance', { p_order_id: orderId, p_ref: ref });
  if (error || !rec?.ok) { await handoff(ctx, conv, 'অগ্রিমের তথ্য রাখা যায়নি'); return; }
  await updateConv(ctx.db, conv.id, { state: { ...state, pending_ref: null, active_asked: 0 } });
  await say(ctx, conv, tOf(conv).advanceGot);
}

// বাটন না চেপে লিখলে: নম্বর, বাটনের লেখা বা ছোট সমার্থক শব্দ → সেই বাটনের payload
const normTxt = (x: string) => String(x || '').normalize('NFC').toLowerCase().replace(/[\u{1F000}-\u{1FFFF}\u2600-\u27BF\uFE0F#]/gu, '').replace(/[!.?।,'"’]/g, ' ').replace(/\s+/g, ' ').trim();
const SYN: Record<string, RegExp> = {
  SF_CONFIRM: /^(হ্যাঁ|হ্যা|হা|হাঁ|জি|জ্বি|ওকে|ঠিক আছে|কনফার্ম|কনফার্ম করুন|কনফার্ম করলাম|ok|okay|yes|ha|haa|confirm|done)$/,
  SF_EDIT: /^(না|বদলাব|বদলাতে চাই|ভুল|no|na|change|edit)$/,
  SF_NEW_ORDER: /^(নতুন|নতুন অর্ডার|আরেকটা অর্ডার|new|new order)$/,
  SF_TALK: /^(কথা|কথা বলব|কথা বলতে চাই|অর্ডার নিয়ে কথা|talk)$/,
  SF_COD_OK: /^(ঠিক আছে|অগ্রিম দেব|অগ্রিম দিব|ওকে|ok|okay)$/,
  SF_UN_NONE: /^(জানি না|জানিনা|জানি নাহ|don t know|dont know|unknown)$/,
};
export function menuPick(text: string, menu: { t: string; p: string }[]): string | null {
  if (!Array.isArray(menu) || !menu.length || !text || text.length > 30) return null;
  const n = toAsciiDigits(text).match(/^\s*(\d{1,2})\s*[.)।]?\s*$/);
  if (n) return menu[+n[1] - 1]?.p || null;
  const x = normTxt(text);
  if (!x) return null;
  const byTitle = menu.find((m) => normTxt(m.t) === x);
  if (byTitle) return byTitle.p;
  const bySyn = menu.find((m) => SYN[m.p]?.test(x));
  return bySyn ? bySyn.p : null;
}

// ---------- মূল: একটা messaging ইভেন্ট ----------
// Meta থেকে আসা বাড়তি তথ্য (কোন মেসেজের উত্তর, পোস্ট/বিজ্ঞাপন থেকে এসেছে কিনা, ফাইলের ধরন) — পরে কমেন্টের কাজে লাগবে
function metaOf(ev: any): Record<string, any> | null {
  const m = ev?.message || {};
  const meta: Record<string, any> = {};
  if (m.reply_to?.mid) meta.reply_to = String(m.reply_to.mid).slice(0, 200);
  const ref = ev?.referral || m.referral || ev?.postback?.referral;
  if (ref && typeof ref === 'object') {
    const keep: Record<string, string> = {};
    for (const k of ['source', 'type', 'ref', 'ad_id', 'post_id', 'referer_uri']) if (ref[k] != null) keep[k] = String(ref[k]).slice(0, 300);
    if (Object.keys(keep).length) meta.referral = keep;
  }
  if (Array.isArray(m.attachments) && m.attachments.length) meta.att = m.attachments.map((a: any) => String(a?.type || 'file').slice(0, 20));
  return Object.keys(meta).length ? meta : null;
}

// শেষ কয়েকটা মেসেজ (এখনকারটা বাদ) — AI-কে প্রসঙ্গ বোঝাতে
// দুই লেখা প্রায় একই কিনা (একই উত্তর বারবার ঠেকাতে)
function sameText(a: any, b: any): boolean {
  const n = (x: any) => String(x || '').replace(/[\s\p{P}\p{S}]+/gu, '').slice(0, 300);
  const x = n(a); const y = n(b);
  return !!x && x.length > 20 && x === y;
}

async function recentHistory(ctx: Ctx, convId: string, limit = 7): Promise<HistoryItem[]> {
  const { data } = await ctx.db.from('messenger_messages').select('direction, text').eq('conversation_id', convId).order('created_at', { ascending: false }).limit(limit);
  return ((data || []) as HistoryItem[]).slice(1).reverse();
}

async function lastOutText(ctx: Ctx, convId: string): Promise<string | null> {
  const { data } = await ctx.db.from('messenger_messages').select('text').eq('conversation_id', convId).eq('direction', 'out').order('created_at', { ascending: false }).limit(1);
  return data?.[0]?.text || null;
}

// AI-র intent অনুযায়ী উত্তর। true = সামলানো হয়েছে; false = আগের নিয়মে (অর্ডারের তথ্য বের করা) চলবে।
// mode: 'fresh' (অর্ডারের মাঝে নয়), 'mid' (তথ্য নেওয়ার মাঝে, অগ্রগতি নেই), 'active' (চালু অর্ডার আছে)
async function handleIntent(ctx: Ctx, conv: any, state: any, r: BrainOut, mode: 'fresh' | 'mid' | 'active', missing: string[] = [], text = ''): Promise<boolean> {
  const t = tOf(conv);
  switch (r.intent) {
    case 'question':
      // শুধু উত্তর; অর্ডারের মাঝে থাকলে state থাকে, পরের মেসেজে তথ্য দিলে অর্ডার চলবে
      if (!r.confident || !r.answer) { await handoff(ctx, conv, 'প্রশ্ন'); return true; }
      await say(ctx, conv, r.answer);
      return true;
    case 'smalltalk': {
      if (mode === 'mid' && missing.length) { await say(ctx, conv, t.ask(missing)); return true; }
      if (mode === 'mid') return false;
      // কথা চলার মাঝে ছোট কথা ("ঠিক আছে", "ধন্যবাদ") — মুখস্থ উত্তর নয়
      if (await talkingRecently(ctx, conv.id)) return true;
      await say(ctx, conv, t.smalltalk);
      return true;
    }
    case 'menu': {
      const m = await findMenu(ctx.db, r.menu, text);
      if (!m) { await handoff(ctx, conv, 'মেনু চেয়েছেন'); return true; }
      let sent = 0;
      for (const url of m.images) {
        if (ctx.sandbox) { ctx.sandbox.out.push('[মেনুর ছবি: ' + m.name + '] ' + url); sent++; continue; }
        const s = await graphSendImage(ctx.pageToken, conv.psid, url);
        if (s.ok) { sent++; await logMessage(ctx.db, conv.id, 'out', '[মেনুর ছবি: ' + m.name + ']', s.mid); }
        else await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_send_image', title: 'Messenger: মেনুর ছবি পাঠানো যায়নি', message: s.error, code: s.code, status: 502 });
      }
      if (!sent) { await handoff(ctx, conv, 'মেনু চেয়েছেন'); return true; }
      // খসড়ায় দোকানের নাম বসে, কাস্টমারকে আবার লিখতে হয় না (চলমান অর্ডারের মাঝে হলে আগের তথ্য থাকে)
      const base = mode === 'mid' ? state : { lang: state.lang };
      const next = { ...base, step: 'collect', fields: { ...(base.fields || {}), pickup_name: m.name } };
      await updateConv(ctx.db, conv.id, { state: next, fail_count: 0 });
      await say(ctx, { ...conv, state: next }, t.menuAfter(m.name));
      return true;
    }
    case 'partner': await handoff(ctx, conv, 'দোকানদার যোগাযোগ', t.partnerReply); return true;
    case 'rider': await handoff(ctx, conv, 'রাইডার হতে চান', t.partnerReply); return true;
    case 'complaint': await handoff(ctx, conv, 'অভিযোগ'); return true;
    default: return false;
  }
}

// গত ১২ ঘণ্টায় বট/প্রতিনিধি এই কাস্টমারকে কিছু বলেছে কিনা (তাহলে কথা চলছে, নতুন করে স্বাগত নয়)
async function talkingRecently(ctx: Ctx, convId: string): Promise<boolean> {
  const since = new Date(Date.now() - 12 * 3600_000).toISOString();
  const { data } = await ctx.db.from('messenger_messages').select('id').eq('conversation_id', convId).in('direction', ['out', 'admin']).gte('created_at', since).limit(1);
  return !!(data && data.length);
}

async function askBrain(ctx: Ctx, conv: any, text: string): Promise<BrainOut | null> {
  if (!ctx.apiKey) return null;
  try {
    const [history, knowledge] = await Promise.all([recentHistory(ctx, conv.id), buildKnowledge(ctx.db)]);
    return await routeMessage(text, history, knowledge, ctx.apiKey, AI_TIMEOUT_MS);
  } catch {
    return null;
  }
}

export async function handleEvent(ctx: Ctx, ev: any): Promise<void> {
  const msg = ev?.message;
  // পেজ থেকে যাওয়া মেসেজের কপি (echo): বট/কনসোলের নিজেরটা বাদ, পরিচালক নিজে লিখলে বট থামবে
  if (msg?.is_echo) {
    const psid = String(ev?.recipient?.id || '');
    if (!psid || msg.metadata === 'sfbot' || msg.metadata === 'sfadmin') return;
    const conv = await getConversation(ctx, psid);
    const fresh = await logMessage(ctx.db, conv.id, 'admin', typeof msg.text === 'string' ? msg.text : '[ছবি/ফাইল]', msg.mid || null);
    if (fresh) {
      await updateConv(ctx.db, conv.id, {
        bot_paused_until: new Date(Date.now() + ECHO_PAUSE_HOURS * 3600_000).toISOString(),
        last_message_at: new Date().toISOString(),
      });
    }
    return;
  }

  const psid = String(ev?.sender?.id || '');
  if (!psid) return;
  let payload: string | null = msg?.quick_reply?.payload || ev?.postback?.payload || null;
  let text: string = typeof msg?.text === 'string' ? msg.text.trim() : typeof ev?.postback?.title === 'string' ? ev.postback.title : '';
  const atts: any[] = Array.isArray(msg?.attachments) ? msg.attachments : [];
  if (!msg && !ev?.postback) return; // read/delivery ইত্যাদি

  let conv = await getConversation(ctx, psid);
  const logText = text || (atts.length ? '[' + atts.map((a) => a?.type || 'file').join(', ') + ']' : '');
  const fresh = await logMessage(ctx.db, conv.id, 'in', logText, msg?.mid || null, null, metaOf(ev));
  if (!fresh) return;
  await updateConv(ctx.db, conv.id, { last_message_at: new Date().toISOString() });

  const st = await getSettings(ctx.db);
  if (!ctx.sandbox && (!st.enabled || !ctx.pageToken)) return;
  if (!ctx.sandbox && conv.status === 'human') return;
  if (!ctx.sandbox && conv.bot_paused_until && new Date(conv.bot_paused_until).getTime() > Date.now()) return;

  if (!ctx.sandbox && ctx.pageToken) {
    await graphAction(ctx.pageToken, psid, 'mark_seen');
    await graphAction(ctx.pageToken, psid, 'typing_on');
  }

  // Messenger-এর স্থায়ী মেনু / শুরু করুন / দ্রুত প্রশ্ন (api/messenger/setup বসায়)
  if (payload === 'SF_ICE_FEE') payload = null; // প্রশ্নের লেখা (postback.title) দিয়েই সাধারণ উত্তর

  // ছবি/ভয়েস (লেখা ছাড়া): AI দিয়ে "কাস্টমার যেন লিখেছেন" এমন লেখা বানিয়ে বাকিটা লেখা মেসেজের মতোই
  if (!text && !payload && atts.length && ctx.apiKey) {
    const media = atts.find((a) => mediaKindOf(a));
    if (media) {
      let why = '';
      const u = await understandMedia(media, ctx.apiKey, (w) => { why = w; });
      if (!u && why && !why.startsWith('unreadable')) {
        await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_media', title: 'Messenger: ' + (mediaKindOf(media) === 'voice' ? 'ভয়েস' : 'ছবি') + ' বোঝা যায়নি', message: why.slice(0, 300), code: null, status: 502 });
      }
      if (u) {
        text = u.trxid && !u.text.includes(u.trxid) ? u.text + ' TrxID ' + u.trxid : u.text;
        const label = (u.kind === 'voice' ? '[ভয়েস] ' : '[ছবি] ') + text;
        if (ctx.sandbox) ctx.sandbox.heard = label;
        if (msg?.mid) await ctx.db.from('messenger_messages').update({ text: label.slice(0, 4000) }).eq('mid', msg.mid);
      }
    }
  }

  // ভাষা: কাস্টমারের লেখা দেখে (বাটনের লেখাও), আগেরটা মনে রাখা হয়
  const lang = text ? detectLang(text, conv.state?.lang) : ENGLISH_REPLIES && conv.state?.lang === 'en' ? 'en' : 'bn';
  if (lang !== conv.state?.lang) {
    conv = { ...conv, state: { ...(conv.state || {}), lang } };
    await updateConv(ctx.db, conv.id, { state: conv.state });
  }

  let state = conv.state || {};
  const t = tOf(conv);
  const qr = qrOf(conv);
  // আগের মেসেজের বাটন-তালিকা: বাটন না চেপে নম্বর/লেখা দিলে সেই বাটন ধরা; তালিকা একবারই কাজে লাগে
  if (state.menu) {
    if (!payload && text) payload = menuPick(text, state.menu);
    const { menu: _m, ...rest } = state;
    state = rest;
    conv = { ...conv, state };
  }

  // বাটন
  if (payload === 'SF_GET_STARTED' || payload === 'SF_MENU_ORDER') {
    await updateConv(ctx.db, conv.id, { state: { ...state, step: state.step || 'collect' } });
    await say(ctx, conv, t.greet);
    return;
  } else if (payload === 'SF_MENU_STATUS') {
    const list = await activeOrders(ctx, conv.id);
    if (list && list.length) await say(ctx, conv, t.activeAsk(orderNos(list)), qr.active);
    else await say(ctx, conv, t.noActive);
    return;
  } else if (payload === 'SF_CONFIRM') {
    if (state.step === 'confirm') await forwardOrder(ctx, conv);
    return;
  } else if (payload === 'SF_EDIT') {
    await updateConv(ctx.db, conv.id, { state: { ...state, step: 'collect' } });
    await say(ctx, conv, t.editAsk);
    return;
  } else if (payload === 'SF_COD_OK') {
    await say(ctx, conv, t.codOk);
    if (state.step === 'confirm' && state.fields) await say(ctx, conv, t.summary(state.fields, isNight(st.nightFrom, st.nightTo), state.fee, !!state.fee_free), qr.confirm);
    return;
  } else if (payload === 'SF_COD_NEED') {
    await handoff(ctx, conv, 'COD চান');
    return;
  } else if (payload === 'SF_NEW_ORDER') {
    const list = await activeOrders(ctx, conv.id);
    if (!list || list.length >= MAX_ACTIVE_ORDERS) { await handoff(ctx, conv, 'একসাথে ৩টার বেশি অর্ডার'); return; }
    await updateConv(ctx.db, conv.id, { status: 'bot', fail_count: 0, cod_asked: 0, media_asked: 0, state: { lang, step: 'collect' } });
    await say(ctx, conv, t.newOrderAsk);
    return;
  } else if (payload === 'SF_TALK') {
    const list = (await activeOrders(ctx, conv.id)) || [];
    await handoff(ctx, conv, 'অর্ডার নিয়ে কথা', list.length ? t.afterOrder(orderNos(list)) : t.handoff);
    return;
  } else if (payload?.startsWith('SF_ADV:')) {
    const id = payload.slice(7);
    const list = (await activeOrders(ctx, conv.id)) || [];
    if (state.pending_ref && list.some((o) => o.id === id && o.awaiting)) await recordAdvance(ctx, conv, state, id, state.pending_ref);
    return;
  }
  const areaPick = parseAreaPayload(payload);
  if (areaPick && REQUIRED_OK(state.fields)) {
    // পুরনো উপজেলা/ইউনিয়ন বাটন (আগের কথোপকথনে থেকে যাওয়া): এখন আর নতুন বাটন নয়
    const next = areaPick.kind === 'union' ? { ...state, union: areaPick.union, area_asked: true }
      : areaPick.kind === 'up' ? { ...state, area_hint: UPAZILA_NAMES[areaPick.up], area_asked: true }
      : { ...state, area_skip: true };
    await quoteAndSummarize(ctx, conv, next, state.fields, isNight(st.nightFrom, st.nightTo));
    return;
  }
  if (areaPick) return; // পুরনো বাটন

  // অনেক আগের অর্ধেক খসড়া → নতুন করে শুরু (conv.last_message_at এখানে আগের মেসেজের সময়)
  const prevAt = conv.last_message_at ? new Date(conv.last_message_at).getTime() : 0;
  if (COLLECT_STEPS.includes(state.step) && prevAt && Date.now() - prevAt > STALE_DRAFT_HOURS * 3600_000) {
    state = { lang: state.lang || lang };
    conv = { ...conv, state, fail_count: 0 };
    await updateConv(ctx.db, conv.id, { state, fail_count: 0 });
  }

  // ---------- চালু অর্ডার আর অগ্রিম (TrxID) ----------
  const collecting = COLLECT_STEPS.includes(state.step);
  const ref = text ? parseAdvanceRef(text) : null;
  const active = await activeOrders(ctx, conv.id);
  if (active === null) { await handoff(ctx, conv, 'বট এখন বুঝতে পারছে না'); return; }
  {
    const awaiting = active.filter((o) => o.awaiting);
    // তথ্য নেওয়ার মাঝে শুধু স্পষ্ট TrxID (ফোন নম্বর/৪ সংখ্যা নয়, ওগুলো অর্ডারের তথ্যও হতে পারে)
    if (ref && awaiting.length && (!collecting || (ref.startsWith('TrxID') && text.length <= 40))) {
      if (awaiting.length === 1) { await recordAdvance(ctx, conv, state, awaiting[0].id, ref); return; }
      await updateConv(ctx.db, conv.id, { state: { ...state, pending_ref: ref } });
      await say(ctx, conv, t.whichOrder, awaiting.slice(0, 13).map((o) => ({ content_type: 'text', title: ('#' + o.order_no).slice(0, 20), payload: 'SF_ADV:' + o.id })));
      return;
    }
    if (!collecting && !active.length && (state.step || conv.status === 'done')) {
      // আগের সব অর্ডার শেষ/বাতিল → নতুন করে শুরু
      state = { lang };
      conv = { ...conv, status: 'bot', state, fail_count: 0, cod_asked: 0, media_asked: 0 };
      await updateConv(ctx.db, conv.id, { status: 'bot', state, fail_count: 0, cod_asked: 0, media_asked: 0, manual_order_id: null });
    }
  }

  // Messenger-এ লোকেশন শেয়ার
  const loc = atts.find((a) => a?.type === 'location' && a?.payload?.coordinates);
  if (loc) {
    const c = { lat: Number(loc.payload.coordinates.lat), lng: Number(loc.payload.coordinates.long) };
    if (Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
      const next = { ...state, coords: c, geo: null };
      if (state.fields?.drop_address && !ctx.sandbox) await confirmPlace(ctx.db, state.fields.drop_address, c);
      if (REQUIRED_OK(state.fields)) {
        await say(ctx, conv, t.locationOk);
        await quoteAndSummarize(ctx, conv, next, state.fields, isNight(st.nightFrom, st.nightTo));
      } else {
        await updateConv(ctx.db, conv.id, { state: next });
        const missing = REQUIRED.filter(([k]) => !state.fields?.[k]).map(([, bn, en]) => (lang === 'en' ? en : bn));
        await say(ctx, conv, t.locationOk + '\n' + t.ask(missing));
      }
      return;
    }
  }

  // ভয়েস/ছবি/ফাইল (লেখা ছাড়া)
  if (!text && atts.length) {
    if (atts.every((a) => a?.payload?.sticker_id)) return; // লাইক/স্টিকার
    // AI বুঝতে পারেনি (বা AI নেই): মুখস্থ "লিখে পাঠান" নয়, সরাসরি প্রতিনিধি
    await updateConv(ctx.db, conv.id, { media_asked: (conv.media_asked || 0) + 1 });
    const kindOf = atts.some((a) => a?.type === 'video') ? 'ভিডিও পাঠিয়েছেন' : atts.some((a) => a?.type === 'file') ? 'ফাইল পাঠিয়েছেন' : 'ভয়েস/ছবি বোঝা যায়নি';
    await handoff(ctx, conv, kindOf);
    return;
  }
  if (!text) return;

  if (RE_DELETE.test(text)) { await handoff(ctx, conv, 'তথ্য মুছতে চান'); return; }
  // মানুষ চাওয়া, অভিযোগ, ক্যাশ অন ডেলিভারি: শব্দ মিলিয়ে বাঁধা উত্তর নয়, নিচে AI প্রসঙ্গ দেখে ঠিক করে


  if (!ctx.apiKey) { await handoff(ctx, conv, 'AI চালু নেই'); return; }

  // ---------- AI সিদ্ধান্ত: পুরো প্রসঙ্গ দেখে কী করা হবে ----------
  const [history, knowledge, recent] = await Promise.all([
    recentHistory(ctx, conv.id, 13),
    buildKnowledge(ctx.db),
    talkingRecently(ctx, conv.id),
  ]);
  const d = await decideTurn({
    text, history, knowledge, fresh: !recent, name: conv.customer_name || null,
    draft: collecting ? state.fields || null : null, step: state.step || null,
    active: active.map((o) => ({ no: o.order_no, status: o.status, awaiting: o.awaiting })),
  }, ctx.apiKey, AI_TIMEOUT_MS + 2000);
  if (!d) { await handoff(ctx, conv, 'বট এখন বুঝতে পারছে না'); return; }
  // বিষয়ের লেবেল (ইনবক্সে ফিল্টারের জন্য): খেজুর রস, দামের প্রশ্ন, অর্ডার
  if (RE_KHEJUR.test(text)) await addLabel(ctx, conv, 'khejur');
  if (d.action === 'reply' && RE_PRICE.test(text)) await addLabel(ctx, conv, 'price');
  if (d.action === 'order' || d.action === 'confirm' || collecting) await addLabel(ctx, conv, 'order');
  if (!d.confident && d.action !== 'ignore') { await handoff(ctx, conv, d.reason || 'বট বুঝতে পারেনি'); return; } // না বুঝলে চুপ
  // একই উত্তর আবার দিতে হলে (কাস্টমার একই সমস্যা বারবার বলছেন) → প্রতিনিধি
  if (d.reply && (d.action === 'reply' || d.action === 'order') && history.some((m) => m.direction === 'out' && sameText(m.text, d.reply))) {
    await handoff(ctx, conv, 'একই উত্তর আবার লাগত'); return;
  }

  switch (d.action) {
    case 'ignore':
      return;
    case 'handoff':
      await handoff(ctx, conv, d.reason || 'প্রতিনিধি দরকার', d.reply || undefined);
      return;
    case 'reply':
      if (!d.reply) { await handoff(ctx, conv, d.reason || 'প্রশ্ন'); return; }
      await say(ctx, conv, d.reply);
      return;
    case 'menu':
      await handleIntent(ctx, conv, state, { intent: 'menu', menu: d.menu, answer: null, confident: true }, collecting ? 'mid' : 'fresh', [], text);
      return;
    case 'cancel': {
      if (collecting && state.fields) {
        state = { lang };
        await updateConv(ctx.db, conv.id, { status: 'bot', state, fail_count: 0 });
        await say(ctx, { ...conv, state }, d.reply || t.cancelled);
        return;
      }
      // কনফার্ম হওয়া অর্ডার বাতিল প্রতিনিধি করবেন
      if (active.length) { await handoff(ctx, conv, 'অর্ডার বাতিল করতে চান', d.reply || t.afterOrder(orderNos(active))); return; }
      await say(ctx, conv, d.reply || t.cancelled);
      return;
    }
    case 'confirm':
      if (state.step === 'confirm' && REQUIRED_OK(state.fields)) { await forwardOrder(ctx, conv); return; }
      break; // খসড়া নেই: অর্ডারের তথ্য হিসেবে দেখা
    default:
      break;
  }

  // এলাকা চাওয়ার পর কাস্টমার গ্রাম/ইউনিয়ন/উপজেলা লিখলে (AI order বললে তবেই; "ক্যান্সেল"/প্রশ্ন উপরে আলাদা)
  if ((state.step === 'ask_area' || state.step === 'pick_upazila' || state.step === 'pick_union') && REQUIRED_OK(state.fields) && d.action === 'order') {
    await quoteAndSummarize(ctx, conv, { ...state, area_hint: text.slice(0, 160), area_asked: true, union: null, geo: null }, state.fields, isNight(st.nightFrom, st.nightTo));
    return;
  }

  // ---------- অর্ডার: শুধু অর্ডারের মেসেজগুলো থেকে তথ্য (প্রশ্ন/অন্য কথা খসড়ায় মেশে না) ----------
  if (!collecting && active.length >= MAX_ACTIVE_ORDERS) { await handoff(ctx, conv, 'একসাথে ৩টার বেশি অর্ডার'); return; }
  const texts: string[] = [...(collecting && Array.isArray(state.texts) ? state.texts : []), text.slice(0, 1000)].slice(-MAX_TEXTS);
  let joined = texts.join('\n');
  if (joined.length > MAX_JOINED) joined = joined.slice(-MAX_JOINED);
  const r = await extractOrderFields(joined, ctx.apiKey, AI_TIMEOUT_MS);
  if (!r.ok) {
    await reportServerError(ctx.db, { route: ROUTE, action: 'messenger_' + r.action, title: 'Messenger বট: ' + r.title, message: r.message, code: r.code });
    await handoff(ctx, conv, 'বট এখন বুঝতে পারছে না');
    return;
  }
  const before: any = collecting ? state.fields || {} : {};
  const fields = mergeFields(before, r.fields);
  if (fields.customer_phone) fields.customer_phone = cleanPhone(fields.customer_phone);
  const area: any = fields.drop_address !== before.drop_address ? { union: null, area_skip: false, geo: null, area_hint: null, area_asked: false } : {};
  const missing = REQUIRED.filter(([k]) => !fields[k]).map(([, bn, en]) => (lang === 'en' ? en : bn));
  const progressed = REQUIRED.some(([k]) => fields[k] && fields[k] !== before[k]) || fields.pickup_name !== before.pickup_name;
  const base = collecting ? state : { lang };

  if (!progressed) {
    // অর্ডার শুরু করতে চান কিন্তু তথ্য এখনো দেননি ("খাবার অর্ডার করব") — AI-র স্বাভাবিক প্রশ্ন
    const n = (conv.fail_count || 0) + 1;
    await updateConv(ctx.db, conv.id, { fail_count: n, state: { ...base, texts, fields, step: base.step && COLLECT_STEPS.includes(base.step) ? base.step : 'collect' } });
    if (n >= 3) { await handoff(ctx, conv, 'বট ৩ বার তথ্য পায়নি'); return; }
    if (base.step === 'confirm' && !missing.length) { await say(ctx, conv, t.summary(fields, isNight(st.nightFrom, st.nightTo), base.fee, !!base.fee_free), qr.confirm); return; }
    if (!d.reply) { await handoff(ctx, conv, 'অর্ডারের কথা বোঝা যায়নি'); return; }
    await say(ctx, conv, d.reply);
    return;
  }
  if (missing.length) {
    await updateConv(ctx.db, conv.id, { fail_count: 0, state: { ...base, texts, fields, step: 'collect' } });
    // AI-র উত্তরে পণ্যের দাম/অফার আর পরের প্রশ্ন থাকে; না থাকলে ছাঁচের প্রশ্ন
    if (!d.reply) { await handoff(ctx, conv, 'অর্ডারের বাকি তথ্য চাওয়ার উত্তর AI দেয়নি'); return; }
    await say(ctx, conv, d.reply);
    return;
  }
  await updateConv(ctx.db, conv.id, { fail_count: 0 });
  await quoteAndSummarize(ctx, conv, { ...base, ...area, texts }, fields, isNight(st.nightFrom, st.nightTo));
}

// ---------- webhook সই যাচাই (X-Hub-Signature-256) ----------
export async function validSignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header || !header.startsWith('sha256=') || !appSecret) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  const given = header.slice(7).toLowerCase();
  if (given.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
