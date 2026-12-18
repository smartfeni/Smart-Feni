// ============================================================
// API এন্ডপয়েন্ট: আসল push notification পাঠানো (/api/push/send)
// ফাংশন: Supabase এর dispatch_pending_push_notifications() cron
//         থেকে (pg_net এর মাধ্যমে) কল হয় — এখানে সেই ইউজারের
//         সব ডিভাইসে (web + android, একাধিক হতে পারে) আসল push পাঠানো হয়
//
// আপডেট (নেটিভ পার্মিশন প্রজেক্ট): dual-send —
//         platform === 'web'     → web-push (VAPID)
//         platform === 'android' → firebase-admin (FCM)
//
// আপডেট (নোটিফিকেশন চ্যানেল): Android পুশে ক্যাটাগরি অনুযায়ী
//         notification channel (শব্দ/গুরুত্ব ইউজার ফোনের সেটিংসে ঠিক করবে),
//         priority অনুযায়ী FCM priority ও মেয়াদ (TTL), চ্যাটে গ্রুপিং tag,
//         ব্র্যান্ড রঙ। ওয়েব-পুশ অংশ অপরিবর্তিত। 'low' priority পাঠানো হয় না।
//
// নিরাপত্তা: X-Internal-Secret হেডার যাচাই করা হয় — শুধু
// Supabase cron থেকেই কল আসার কথা, বাইরের কেউ কল করলে 401 পাবে
//
// Stale subscription cleanup:
//   - web: 404/410 রেসপন্স এলে রেকর্ড ডিলিট
//   - android: FCM 'messaging/registration-token-not-registered' বা
//     'messaging/invalid-registration-token' এলে রেকর্ড ডিলিট করা হয় না —
//     uninstalled_at = now() বসানো হয় (আনইনস্টল ট্র্যাকিংয়ের জন্য)।
//     uninstalled_at বসা টোকেনে আর পুশ পাঠানো হয় না।
// ============================================================

import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { initializeApp, cert, getApps, getApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { reportServerError } from '../../../lib/serverErrorReporter.js';

export const prerender = false;

// ---------- Android notification channel ম্যাপ ----------
// চ্যানেল আইডিগুলো অ্যাপে (native-bridge.js, PushNotifications.createChannel)
// একই আইডিতে তৈরি হয়। অ্যাপে চ্যানেল না থাকলে (পুরোনো ভার্সন) FCM নিজে
// সাধারণ চ্যানেলে দেখায় — ভাঙে না।
const CHANNEL_BY_CATEGORY = {
  blood_request: 'sf_blood_v1',
  blood_response: 'sf_blood_v1',
  rider_offer: 'sf_rider_v1',
  delivery_hero: 'sf_delivery_v1',
  shop_order: 'sf_orders_v1',
  order_status: 'sf_orders_v1',
  message: 'sf_message_v1',
  listing_status: 'sf_updates_v1',
  account_status: 'sf_updates_v1',
  club_request: 'sf_updates_v1',
  security: 'sf_updates_v1',
  listing_alert: 'sf_updates_v1',
  promo: 'sf_promo_v1',
  system: 'sf_admin_v1',
};
const DEFAULT_CHANNEL = 'sf_updates_v1';

// ---------- Pro অ্যাপ (com.smartfeni.pro) ----------
// Pro নোটিফিকেশন চেনা হয় action_url দেখে (ক্যাটাগরি দিয়ে নয়, কারণ delivery_hero/message
// কাস্টমারকেও যায়, তাদের লিংক /my-orders)। চ্যানেল আইডি native-bridge.js PRO_CHANNELS-এর সাথে মিলতে হবে।
const PRO_URL_RE = /^\/(pro|delivery-hero|ride-hero|offline-orders|my-shop|my-club|my-clinic)(?:[/?#]|$)/;
function isProNotification(actionUrl) {
  return typeof actionUrl === 'string' && PRO_URL_RE.test(actionUrl);
}
// ---------- Smart Feni Admin (com.smartfeni.admin) ----------
// অ্যাডমিন নোটিফিকেশন (/admin/*, /console/*) -> শুধু Admin অ্যাপের টোকেনে; মেইন/Pro অ্যাপে কখনো না।
// Admin টোকেন কখনো অন্য নোটিফিকেশন পায় না।
const ADMIN_URL_RE = /^\/(admin|console)(?:[/?#]|$)/;
function isAdminNotification(actionUrl) {
  return typeof actionUrl === 'string' && ADMIN_URL_RE.test(actionUrl);
}
// জরুরি -> sf_pro_orders_v2 (রিংটোন order_alert.mp3); বাকি সব -> ফোনের ডিফল্ট শব্দ।
// ⚠️ জরুরি শুধু: নতুন অর্ডার/রিকোয়েস্ট (শপ, রাইডার, অফলাইন, ক্লিনিক সিরিয়াল), কাস্টমার দাম একসেপ্ট, priority=urgent।
// ক্যাটাগরি দিয়ে চেনা যায় না (rider_offer/delivery_hero-তে বাতিল, দাম বাড়ানো, অভিযোগ, ধাপের আপডেটও আসে),
// তাই নোটিফিকেশনের লেখা দেখা হয়। ডাটাবেসের নোটিফিকেশন-টেক্সট বদলালে এই রেজেক্স এবং
// src/lib/proInbox.js-এর PRO_ALERT_TEXT_RE (অ্যাপ খোলা অবস্থার রিংটোন) একসাথে ঠিক করুন।
const PRO_ALERT_CHANNEL = 'sf_pro_orders_v2';
const PRO_ALERT_TEXT_RE = /(নতুন অর্ডার এসেছে|নতুন (?:ডেলিভারি|রাইড) রিকোয়েস্ট|নতুন অফলাইন অর্ডার|নতুন সিরিয়াল রিকোয়েস্ট|নতুন বুকিং রিকোয়েস্ট|আপনার অফার দিন|আপনার প্রস্তাব নিশ্চিত করেছে)/;
// Admin অ্যাপে "সাথে সাথে কাজ দরকার" এমন নোটিফিকেশন -> sf_admin_alert_v1 (শব্দ admin_alert.mp3); বাকি আগের মতো।
// ⚠️ src/lib/adminAlert.js-এর ADMIN_ALERT_TEXT_RE (কনসোল খোলা অবস্থার শব্দ)-এর সাথে হুবহু এক রাখুন।
const ADMIN_ALERT_CHANNEL = 'sf_admin_alert_v1';
const ADMIN_ALERT_TEXT_RE = /(নতুন ডেলিভারি রিকোয়েস্ট #|ডিসপিউট খোলা হয়েছে|নতুন ডিসপিউট রিপোর্ট|Messenger: .*কথা বলা দরকার|Messenger থেকে নতুন অর্ডার|অগ্রিম পেমেন্ট, যাচাই বাকি|অগ্রিম "মেলেনি"|বদলে ৳\S* চেয়েছেন|ছাড়তে চান|💬 অর্ডার #(?:SFD|FB)-|কোনো ড্রাইভার পাননি|ট্রিপ ছেড়েছেন)/;
const PRO_CHANNEL_BY_CATEGORY = {
  message: 'sf_pro_message_v1',
};
const PRO_DEFAULT_CHANNEL = 'sf_pro_updates_v1';

// priority → FCM priority ও মেয়াদ (ms)। মেয়াদ পেরিয়ে গেলে ডিভাইস অনলাইনে
// এলেও পুরোনো নোটিফিকেশন আর আসে না (যেমন ১ ঘণ্টা আগের রক্তের অনুরোধ)।
const HOUR = 60 * 60 * 1000;
const PRIORITY_CONFIG = {
  urgent: { fcmPriority: 'high', ttl: 1 * HOUR },
  high: { fcmPriority: 'high', ttl: 6 * HOUR },
  normal: { fcmPriority: 'normal', ttl: 24 * HOUR },
};
const BRAND_COLOR = '#FF6B35';

function buildAndroidConfig({ category, priority, related_entity_id, isPro = false, isAdmin = false, alertText = '' }) {
  const cfg = PRIORITY_CONFIG[priority] || PRIORITY_CONFIG.normal;
  const notification = {
    channelId: (isAdmin && ADMIN_ALERT_TEXT_RE.test(alertText)) ? ADMIN_ALERT_CHANNEL : isPro
      ? ((priority === 'urgent' || PRO_ALERT_TEXT_RE.test(alertText)) ? PRO_ALERT_CHANNEL : (PRO_CHANNEL_BY_CATEGORY[category] || PRO_DEFAULT_CHANNEL))
      : (CHANNEL_BY_CATEGORY[category] || DEFAULT_CHANNEL),
    color: BRAND_COLOR,
  };
  // চ্যাট: একই কথোপকথনের নতুন মেসেজ আগেরটার জায়গায় বসে (স্ট্যাক হয় না)
  if (category === 'message' && related_entity_id) {
    notification.tag = `chat_${related_entity_id}`;
  }
  return {
    priority: cfg.fcmPriority,
    ttl: cfg.ttl,
    notification,
  };
}

// Firebase Admin singleton — serverless function বারবার cold-start
// হলেও একই process এ multiple init এড়াতে চেক করা হয়
//
// নোট: `import admin from 'firebase-admin'` (namespace-style import) Vercel এর
// serverless bundler এ ESM/CJS interop সমস্যা করে (admin.credential undefined
// হয়ে যায়) — তাই এখানে firebase-admin/app ও firebase-admin/messaging থেকে
// সরাসরি (modular) ফাংশন import করা হচ্ছে, যেটা bundler-safe।
function getFirebaseAdmin() {
  if (getApps().length > 0) {
    return getApp();
  }

  const projectId = import.meta.env.FIREBASE_PROJECT_ID;
  const clientEmail = import.meta.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = (import.meta.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    return null;
  }

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

const ROUTE = '/api/push/send';

export async function POST({ request }) {
  // এরর রিপোর্টের ক্লায়েন্ট (service role) — তৈরি হওয়ার পর বসে
  let reportDb: any = null;

  try {
    const internalSecret = request.headers.get('X-Internal-Secret');
    const expectedSecret = import.meta.env.PUSH_INTERNAL_SECRET;

    if (!expectedSecret || internalSecret !== expectedSecret) {
      return new Response(
        JSON.stringify({ error: 'unauthorized' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { notification_id, user_id, title, body, category, priority, related_entity_id, image_url, action_url } = await request.json();

    if (!user_id || !title) {
      return new Response(
        JSON.stringify({ error: 'user_id ও title আবশ্যক' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // low priority শুধু অ্যাপের বেল তালিকার জন্য — পুশ পাঠানো হয় না
    if (priority === 'low') {
      return new Response(JSON.stringify({ success: true, sent: 0, note: 'low priority — পুশ নেই' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
    const serviceRoleKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
    const vapidPublicKey = import.meta.env.PUSH_KEY_PUBLIC;
    const vapidPrivateKey = import.meta.env.VAPID_PRIVATE_KEY;
    const vapidSubject = import.meta.env.VAPID_SUBJECT || 'mailto:info@smartfeni.com';

    if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
      return new Response(
        JSON.stringify({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const firebaseApp = getFirebaseAdmin();

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
    reportDb = supabaseAdmin;

    // uninstalled_at বসা (আনইনস্টল হয়ে যাওয়া) ডিভাইস স্কিপ
    const { data: subscriptions, error: fetchError } = await supabaseAdmin
      .from('push_subscriptions')
      .select('id, platform, endpoint, p256dh_key, auth_key, fcm_token, app_id')
      .eq('user_id', user_id)
      .is('uninstalled_at', null);

    if (fetchError) {
      await reportServerError(reportDb, {
        route: ROUTE,
        action: 'push_send_subscriptions_fetch',
        title: 'পুশ পাঠানো: সাবস্ক্রিপশন তালিকা পড়া ব্যর্থ',
        message: fetchError.message,
        code: fetchError.code,
        status: 500,
      });
      return new Response(
        JSON.stringify({ error: 'সাবস্ক্রিপশন খুঁজতে ব্যর্থ', details: fetchError.message }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!subscriptions || subscriptions.length === 0) {
      return new Response(JSON.stringify({ success: true, sent: 0, note: 'কোনো ডিভাইস সাবস্ক্রাইব করা নেই' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const webSubs = subscriptions.filter((s) => s.platform === 'android' ? false : true);
    // Android রাউটিং (SF, ২৭ নভে ২০২৬):
    // - Pro লিংক -> Pro অ্যাপ; Pro না থাকলে মেইনে।
    // - অ্যাডমিন লিংক (/admin, /console) -> শুধু Admin অ্যাপ (SF, ডিসে ২০২৬)। Admin অ্যাপ না থাকলে Android পুশ নয়
    //   (কনসোলের বেলে থাকে); মেইন বা Pro-তে কখনো না। ব্রাউজারের web push আগের মতো।
    // - বাকি সব (কাস্টমারের) -> শুধু মেইন অ্যাপ; মেইন না থাকলে push নয় (ইনবক্সে থাকে), Pro/Admin-এ কখনো না।
    const proAndroidSubs = subscriptions.filter((s) => s.platform === 'android' && s.app_id === 'pro');
    const adminAndroidSubs = subscriptions.filter((s) => s.platform === 'android' && s.app_id === 'admin');
    const mainAndroidSubs = subscriptions.filter((s) => s.platform === 'android' && s.app_id !== 'pro' && s.app_id !== 'admin');
    const androidSubs = isProNotification(action_url)
      ? (proAndroidSubs.length > 0 ? proAndroidSubs : mainAndroidSubs)
      : isAdminNotification(action_url)
        ? adminAndroidSubs
        : mainAndroidSubs;

    let sentCount = 0;
    const staleWebIds = [];        // web: ডিলিট হবে
    const uninstalledAndroidIds = []; // android: uninstalled_at বসবে
    const webFailCodes = new Set<string>();
    const fcmFailCodes = new Set<string>();

    // ---------- Web (VAPID) ----------
    const webPayload = JSON.stringify({
      notification_id,
      title,
      body,
      category,
      image_url,
      action_url,
      related_entity_id: related_entity_id || null, // listing_alert: পুশে "আর জানাবেন না" বাটনের জন্য (sw.js)
    });

    await Promise.all(
      webSubs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh_key, auth: sub.auth_key },
            },
            webPayload
          );
          sentCount++;
        } catch (err) {
          // 404/410 মানে এই সাবস্ক্রিপশন আর ভ্যালিড না (ব্রাউজার/ডিভাইসে ডেটা ক্লিয়ার ইত্যাদি)
          if (err.statusCode === 404 || err.statusCode === 410) {
            staleWebIds.push(sub.id);
          } else {
            // পুশ সার্ভিসের সাময়িক সমস্যা (৫xx, ৪২৯) ও নেটওয়ার্ক টাইমআউট রিপোর্ট নয়;
            // ৪০০/৪০১/৪০৩ (VAPID/কনফিগ সমস্যা) রিপোর্ট হবে
            const sc = Number(err.statusCode || 0);
            const transient =
              (sc >= 500 && sc < 600) ||
              sc === 429 ||
              (!sc && /ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|socket hang up|timeout/i.test(String(err.code || err.message || '')));
            if (!transient) webFailCodes.add(String(err.statusCode || err.code || 'unknown'));
          }
          // অন্য এরর (যেমন সাময়িক নেটওয়ার্ক সমস্যা) সাইলেন্টলি স্কিপ, পরের নোটিফিকেশনে আবার ট্রাই হবে
        }
      })
    );

    // ---------- Android (FCM) ----------
    if (androidSubs.length > 0 && !firebaseApp) {
      await reportServerError(reportDb, {
        route: ROUTE,
        action: 'push_send_firebase_missing',
        title: 'পুশ পাঠানো: Firebase কনফিগ নেই (Android পুশ যায়নি)',
        message: 'FIREBASE_* env ভেরিয়েবল পাওয়া যায়নি',
        status: 500,
      });
    }
    if (androidSubs.length > 0 && firebaseApp) {
      const messaging = getMessaging(firebaseApp);

      await Promise.all(
        androidSubs.map(async (sub) => {
          try {
            await messaging.send({
              token: sub.fcm_token,
              notification: {
                title,
                body: body || '',
                imageUrl: image_url || undefined,
              },
              data: {
                notification_id: notification_id ? String(notification_id) : '',
                category: category || '',
                priority: priority || 'normal',
                related_entity_id: related_entity_id ? String(related_entity_id) : '',
                action_url: action_url || '',
              },
              android: buildAndroidConfig({ category, priority, related_entity_id, isPro: sub.app_id === 'pro', isAdmin: sub.app_id === 'admin', alertText: (title || '') + ' ' + (body || '') }),
            });
            sentCount++;
          } catch (err) {
            const code = err?.errorInfo?.code || err?.code || '';
            if (
              code === 'messaging/registration-token-not-registered' ||
              code === 'messaging/invalid-registration-token'
            ) {
              uninstalledAndroidIds.push(sub.id);
            } else {
              // শুধু এরর কোড লগ (টোকেন/মেসেজ না) — Vercel logs এ কারণ দেখার জন্য
              console.error('FCM পাঠানো ব্যর্থ:', code || 'unknown');
              fcmFailCodes.add(code || 'unknown');
            }
            // এরর সাইলেন্টলি স্কিপ, পরের নোটিফিকেশনে আবার ট্রাই হবে
          }
        })
      );
    }

    // মৃত টোকেন (404/410, not-registered) স্বাভাবিক — রিপোর্ট নয়।
    // বাকি ডেলিভারি ব্যর্থতা (শুধু কোড, টোকেন/মেসেজ নয়) একবারে রিপোর্ট
    if (webFailCodes.size > 0 || fcmFailCodes.size > 0) {
      const failCodes = [
        ...Array.from(webFailCodes).sort().map((c) => 'web:' + c),
        ...Array.from(fcmFailCodes).sort().map((c) => 'fcm:' + c),
      ];
      await reportServerError(reportDb, {
        route: ROUTE,
        action: 'push_send_delivery_failed',
        title: 'পুশ পাঠানো ব্যর্থ (ডেলিভারি এরর)',
        message: 'পুশ পাঠানো ব্যর্থ — ' + failCodes.join(', '),
        code: failCodes[0],
        status: 200,
      });
    }

    // web: মৃত সাবস্ক্রিপশন ডিলিট
    if (staleWebIds.length > 0) {
      const { error: staleDeleteError } = await supabaseAdmin
        .from('push_subscriptions')
        .delete()
        .in('id', staleWebIds);
      if (staleDeleteError) {
        await reportServerError(reportDb, {
          route: ROUTE,
          action: 'push_send_stale_delete',
          title: 'পুশ: মৃত ওয়েব সাবস্ক্রিপশন ডিলিট ব্যর্থ',
          message: staleDeleteError.message,
          code: staleDeleteError.code,
          status: 200,
        });
      }
    }

    // android: ডিলিট না করে আনইনস্টলের সময় রেকর্ড (created_at থেকে ইনস্টল-থেকে-আনইনস্টল দিন বের হবে)
    if (uninstalledAndroidIds.length > 0) {
      const { error: uninstallMarkError } = await supabaseAdmin
        .from('push_subscriptions')
        .update({ uninstalled_at: new Date().toISOString() })
        .in('id', uninstalledAndroidIds)
        .is('uninstalled_at', null);
      if (uninstallMarkError) {
        await reportServerError(reportDb, {
          route: ROUTE,
          action: 'push_send_uninstall_mark',
          title: 'পুশ: আনইনস্টল চিহ্নিত করা ব্যর্থ',
          message: uninstallMarkError.message,
          code: uninstallMarkError.code,
          status: 200,
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        sent: sentCount,
        cleaned: staleWebIds.length,
        uninstalled: uninstalledAndroidIds.length,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    await reportServerError(reportDb, {
      route: ROUTE,
      action: 'push_send_unexpected',
      title: 'পুশ পাঠানো: অপ্রত্যাশিত ক্র্যাশ',
      message: String(err),
      status: 500,
    });
    return new Response(
      JSON.stringify({ error: 'সার্ভার এরর', details: String(err) }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
