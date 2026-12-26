// ============================================================
// ফাইল: src/lib/push.js
// ফাংশন: Push Notification পারমিশন চাওয়া, subscribe করা এবং
//         সাবস্ক্রিপশন সার্ভারে পাঠানো — Browser (Web Push/VAPID)
//         এবং Native Android App (FCM) দুটোই সাপোর্ট করে।
//
// আপডেট (নেটিভ পার্মিশন প্রজেক্ট): isNativeApp() চেক করে
//         native app এ থাকলে @capacitor/push-notifications দিয়ে
//         FCM token নিয়ে subscribe করবে (platform: 'android'),
//         browser এ থাকলে আগের VAPID flow অপরিবর্তিত (platform: 'web')।
//
// আপডেট (নোটিফিকেশন লাইফসাইকেল): initNativePushLifecycle() —
//         অ্যাপে (Android) প্রতিটা পেজ লোডে native-bridge.js থেকে চলে:
//         ১) লগইন থাকলে (ও ফোনে অনুমতি দেওয়া থাকলে) বর্তমান FCM টোকেন
//            বর্তমান ইউজারের নামে সার্ভারে সিঙ্ক (একই ইউজারের জন্য ২৪ ঘণ্টায় একবার)
//            → ইউজার বদলালে/টোকেন বদলালে ঠিক থাকে
//         ২) লগআউটে ফোনের FCM টোকেন মুছে ফেলা (unregister) → আগের ইউজারের
//            নোটিফিকেশন আর এই ফোনে আসে না
//         ৩) লগআউটে offline ক্যাশ পরিষ্কার (O7) — শেয়ার্ড ফোনে আগের
//            ইউজারের সংরক্ষিত পেজ/ছবি পরের ইউজারের কাছে থেকে না যায়
//
// আপডেট (গেস্ট ডিভাইস, Oct 2026): লগইন না থাকলেও অ্যাপে ফোনের অনুমতি
//         দেওয়া থাকলে FCM টোকেন /api/push/guest-register-এ সেভ হয়
//         (registerGuestDevice) — যাতে অ্যাডমিন লগইন ছাড়া সব ইনস্টলড
//         অ্যাপে প্রমো পাঠাতে পারে। লগইন করলে টোকেন ইউজারের নামে সরে যায়
//         (subscribe.ts গেস্ট রো মুছে দেয়), লগআউটে আবার গেস্ট হিসেবে ফেরে।
//
// ব্যবহার (অন্য কম্পোনেন্ট থেকে, আগের মতোই অপরিবর্তিত):
//   import { subscribeToPush, getPushPermissionState, isPushSupported } from '../../lib/push.js';
//   const result = await subscribeToPush();
// ============================================================

import { supabase } from './supabase.js';
import { isNativeApp } from './native-bridge.js';
import { isProApp, isAdminApp } from './proApp.js';

const NATIVE_PUSH_GRANTED_KEY = 'smartfeni_push_granted';

// কোন অ্যাপ থেকে টোকেন যাচ্ছে: 'pro' (Smart Feni Pro), 'admin' (Smart Feni Admin) বা 'main'।
// সার্ভার (send.ts) এটা দেখে Pro নোটিফিকেশন Pro টোকেনে, অ্যাডমিন নোটিফিকেশন Admin টোকেনে পাঠায়।
// ভুল হলেও 'main' (আগের আচরণ)।
async function getAppId() {
  try {
    if (await isProApp()) return 'pro';
    if (await isAdminApp()) return 'admin';
    return 'main';
  } catch (_) { return 'main'; }
}

// VAPID public key (base64url string) কে Uint8Array এ কনভার্ট করা,
// pushManager.subscribe() এর applicationServerKey এর জন্য এই ফরম্যাট লাগে
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// বর্তমান পারমিশন স্ট্যাটাস চেক করার জন্য — 'granted' | 'denied' | 'default'
export function getPushPermissionState() {
  if (isNativeApp()) {
    return localStorage.getItem(NATIVE_PUSH_GRANTED_KEY) === '1' ? 'granted' : 'default';
  }
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

// app এ (native) সবসময় সাপোর্টেড ধরা হয় (Capacitor plugin এর মাধ্যমে);
// browser এ পুরনো ফিচার-চেক অপরিবর্তিত
export function isPushSupported() {
  if (isNativeApp()) return true;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// ------------------ Native (Android app / FCM) ------------------
async function subscribeNative() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    return { success: false, error: 'নোটিফিকেশন অন করতে আগে লগইন করুন' };
  }

  const { PushNotifications } = await import('@capacitor/push-notifications');

  let permStatus = await PushNotifications.checkPermissions();
  if (permStatus.receive !== 'granted') {
    permStatus = await PushNotifications.requestPermissions();
  }
  if (permStatus.receive !== 'granted') {
    return { success: false, error: 'পারমিশন দেওয়া হয়নি', permission: 'denied' };
  }

  return new Promise((resolve) => {
    PushNotifications.addListener('registration', async (token) => {
      try {
        const ua = navigator.userAgent;
        const response = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accessToken: session.access_token,
            platform: 'android',
            app_id: await getAppId(),
            fcm_token: token.value,
            device_label: 'Android App',
          }),
        });

        const result = await response.json();

        if (!response.ok) {
          resolve({ success: false, error: result.error || 'সাবস্ক্রিপশন সেভ করতে ব্যর্থ' });
          return;
        }

        localStorage.setItem(NATIVE_PUSH_GRANTED_KEY, '1');
        resolve({ success: true });
      } catch (err) {
        resolve({ success: false, error: String(err) });
      }
    });

    PushNotifications.addListener('registrationError', (err) => {
      resolve({ success: false, error: 'FCM রেজিস্ট্রেশন ব্যর্থ: ' + JSON.stringify(err) });
    });

    PushNotifications.register();
  });
}

// ------------------ Web (Browser / VAPID) ------------------
async function subscribeWeb() {
  if (!isPushSupported()) {
    return { success: false, error: 'এই ব্রাউজার পুশ নোটিফিকেশন সাপোর্ট করে না' };
  }

  const vapidPublicKey = window.__SMARTFENI_VAPID_KEY;
  if (!vapidPublicKey) {
    return { success: false, error: 'VAPID কী কনফিগার করা নেই' };
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    return { success: false, error: 'নোটিফিকেশন অন করতে আগে লগইন করুন' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { success: false, error: 'পারমিশন দেওয়া হয়নি', permission };
  }

  try {
    const registration = await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const subJson = subscription.toJSON();

    const ua = navigator.userAgent;
    const deviceLabel = /Android/i.test(ua)
      ? 'Chrome - Android'
      : /iPhone|iPad/i.test(ua)
      ? 'Safari - iOS'
      : 'Browser - Desktop';

    const response = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessToken: session.access_token,
        platform: 'web',
        endpoint: subJson.endpoint,
        keys: subJson.keys,
        device_label: deviceLabel,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      return { success: false, error: result.error || 'সাবস্ক্রিপশন সেভ করতে ব্যর্থ' };
    }

    return { success: true };
  } catch (err) {
    return { success: false, error: String(err) };
  }
}

// ------------------ মূল এন্ট্রি পয়েন্ট ------------------
export async function subscribeToPush() {
  // কলার (যেমন NotificationPermissionPrompt) await ছাড়া ডাকে — তাই এখানে কোনো এরর
  // বাইরে যেতে দেওয়া হয় না। পুরনো নেটিভ বিল্ডে প্লাগিন না থাকলেও unhandled rejection হবে না।
  try {
    if (isNativeApp()) {
      return await subscribeNative();
    }
    return await subscribeWeb();
  } catch (err) {
    return { success: false, error: String((err && err.message) || err) };
  }
}

// ------------------ Native লাইফসাইকেল (লগইন / লগআউট / টোকেন রিফ্রেশ) ------------------
// সমস্যা যেটা ঠিক করে: "অনুমতি দেওয়া আছে" ফ্ল্যাগ (smartfeni_push_granted) ফোনে একবারই
// সেভ থাকে, ইউজারের নামে না। তাই লগআউট করে অন্য কেউ লগইন করলে নতুন ইউজারের সাবস্ক্রিপশন
// তৈরি হতো না, আর টোকেন আগের ইউজারের নামে থেকে যেত (আগের ইউজারের নোটিফিকেশন আসতে থাকত)।
const SYNC_KEY = 'smartfeni_push_last_sync'; // মান: "<userId>:<সময়>"
const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

let lifecycleStarted = false;
let currentSession = null;
let registrationListenerAdded = false;

async function syncNativeToken(session) {
  try {
    if (!session?.user?.id) return;

    // একই ইউজারের জন্য ২৪ ঘণ্টার মধ্যে আবার সিঙ্ক নয়; ইউজার বদলালে সাথে সাথে সিঙ্ক
    const [lastUserId, lastTime] = (localStorage.getItem(SYNC_KEY) || '').split(':');
    if (lastUserId === session.user.id && Date.now() - Number(lastTime) < SYNC_INTERVAL_MS) return;

    // ব্যর্থ হলে প্রতি পেজ লোডে আবার নয়: একই ইউজারের জন্য কমপক্ষে ১০ মিনিট ব্যবধান।
    // (ধীর নেটে এই রিকোয়েস্ট ~৫ সেকেন্ড ঝুলে পেজ লোডের ব্যান্ডউইথ কাড়ত: ৮৬৩ ডিভাইসে সপ্তাহে ৪,৯২১ ফেল)
    const tryKey = 'smartfeni_push_last_try';
    const lastTry = lastUserId === session.user.id ? Number(localStorage.getItem(tryKey) || 0) : 0;
    if (lastTry && Date.now() - lastTry < 10 * 60 * 1000) return;
    localStorage.setItem(tryKey, String(Date.now()));

    const { PushNotifications } = await import('@capacitor/push-notifications');

    // ফোনের সেটিংসে অনুমতি না থাকলে কিছু করি না (অনুমতি চাওয়া প্রম্পটের কাজ)
    const permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive !== 'granted') return;

    if (!registrationListenerAdded) {
      registrationListenerAdded = true;
      await PushNotifications.addListener('registration', async (token) => {
        const activeSession = currentSession;
        if (!activeSession?.user?.id) return;
        try {
          const response = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              accessToken: activeSession.access_token,
              platform: 'android',
              app_id: await getAppId(),
              fcm_token: token.value,
              device_label: 'Android App',
            }),
          });
          // সফল হলেই সময় সেভ — ব্যর্থ হলে পরের পেজ লোডে আবার চেষ্টা হবে
          if (response.ok) {
            localStorage.setItem(NATIVE_PUSH_GRANTED_KEY, '1'); // রিইনস্টলের পরও UI-তে "চালু" দেখাতে
            localStorage.setItem(SYNC_KEY, `${activeSession.user.id}:${Date.now()}`);
          }
        } catch (err) {
          // নেটওয়ার্ক সমস্যা — পরের পেজ লোডে আবার চেষ্টা
        }
      });
    }

    await PushNotifications.register();
  } catch (err) {
    // সিঙ্ক ফেইল করলে অ্যাপ স্বাভাবিক চলবে
  }
}

// ------------------ গেস্ট ডিভাইস (লগইন ছাড়া) ------------------
// লগইন নেই কিন্তু ফোনে নোটিফিকেশন অনুমতি দেওয়া আছে — টোকেন সার্ভারে সেভ হয়,
// শুধু অ্যাডমিনের প্রমো পাওয়ার জন্য (ব্যক্তিগত কিছু কখনো এই পথে আসে না)।
const GUEST_SYNC_KEY = 'smartfeni_guest_push_last_sync';
const GUEST_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
let guestListenerAdded = false;

export async function registerGuestDevice() {
  try {
    if (!isNativeApp()) return;

    // Pro অ্যাপ গেস্ট/প্রমো ডিভাইস নয় (অ্যাডমিনের অফার মেইন অ্যাপেই যায়)
    if (await isProApp()) return;

    // লগইন থাকলে এটা গেস্ট না — ইউজারের নামের পথ (syncNativeToken) কাজ করবে
    const { data: { session } } = await supabase.auth.getSession();
    if (session) return;

    const last = Number(localStorage.getItem(GUEST_SYNC_KEY) || 0);
    if (last && Date.now() - last < GUEST_SYNC_INTERVAL_MS) return;

    const { PushNotifications } = await import('@capacitor/push-notifications');

    // অনুমতি না থাকলে কিছু করি না (অনুমতি চাওয়া প্রম্পটের কাজ)
    const permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive !== 'granted') return;

    if (!guestListenerAdded) {
      guestListenerAdded = true;
      await PushNotifications.addListener('registration', async (token) => {
        try {
          // টোকেন আসার মুহূর্তে আবার যাচাই — এর মধ্যে লগইন হয়ে গেলে গেস্ট হিসেবে সেভ করব না
          const { data: { session: nowSession } } = await supabase.auth.getSession();
          if (nowSession) return;

          const response = await fetch('/api/push/guest-register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fcm_token: token.value }),
          });
          if (response.ok) {
            localStorage.setItem(GUEST_SYNC_KEY, String(Date.now()));
          }
        } catch (err) {
          // নেটওয়ার্ক সমস্যা — পরের অ্যাপ খোলায় আবার চেষ্টা
        }
      });
    }

    await PushNotifications.register();
  } catch (err) {
    // গেস্ট রেজিস্ট্রেশন ফেইল করলে অ্যাপ স্বাভাবিক চলবে
  }
}

// O7: লগআউটে ক্যাশ করা পেজ/ছবি মুছে ফেলা — শেয়ার্ড ফোনে আগের ইউজারের
// সংরক্ষিত (অফলাইন) তথ্য পরের ইউজারের কাছে থেকে না যায়। sw.js এর
// CACHE_NAME/IMAGE_CACHE_NAME এর সাথে নাম মিলিয়ে রাখা জরুরি (ভার্সন
// বদলালে দুই জায়গাতেই বদলাতে হবে)।
async function clearOfflineCachesOnLogout() {
  try {
    if (typeof caches === 'undefined') return;
    await Promise.all([
      caches.delete('smartfeni-v2'),
      caches.delete('smartfeni-images-v1'),
    ]);
  } catch (err) {
    // ক্যাশ মুছতে না পারলেও লগআউট স্বাভাবিকভাবে সম্পন্ন হবে
  }
}

async function handleNativeSignedOut() {
  try {
    localStorage.removeItem(SYNC_KEY);
    const { PushNotifications } = await import('@capacitor/push-notifications');
    // ফোনের FCM টোকেন মুছে ফেলা — আগের ইউজারের নোটিফিকেশন আর আসবে না;
    // সার্ভারের পুরোনো রেকর্ড send.ts নিজেই মুছে দেবে (মরা টোকেন ধরে)
    if (typeof PushNotifications.unregister === 'function') {
      await PushNotifications.unregister();
    }
  } catch (err) {
    // ফেইল করলে পরের লগইনে টোকেন নতুন ইউজারের নামে সরে যাবে
  }

  clearOfflineCachesOnLogout(); // এটার সফলতা/ব্যর্থতা লগআউটের বাকি ধাপকে প্রভাবিত করবে না

  // লগআউটের পর এই ফোন আবার গেস্ট ডিভাইস — নতুন টোকেন নিয়ে প্রমো পাওয়ার জন্য
  localStorage.removeItem(GUEST_SYNC_KEY);
  setTimeout(registerGuestDevice, 1500);
}

export function initNativePushLifecycle() {
  if (!isNativeApp() || lifecycleStarted) return;
  lifecycleStarted = true;

  supabase.auth.onAuthStateChange((event, session) => {
    currentSession = session;

    // setTimeout: onAuthStateChange এর ভেতরে সরাসরি async কাজ না করাই নিরাপদ (supabase-js এর পরামর্শ)
    if (event === 'SIGNED_OUT') {
      setTimeout(handleNativeSignedOut, 0);
      return;
    }
    if (session && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN')) {
      // অ্যাপ খোলার মুহূর্তে (INITIAL_SESSION) ৪ সেকেন্ড পরে, যাতে পেজ লোডের সাথে নেটওয়ার্কে পাল্লা না দেয়; নতুন লগইনে সাথে সাথে
      setTimeout(() => syncNativeToken(session), event === 'INITIAL_SESSION' ? 4000 : 0);
    }
    // অ্যাপ খুলেছে কিন্তু লগইন নেই → গেস্ট ডিভাইস হিসেবে রেজিস্টার (অনুমতি থাকলে)
    if (!session && event === 'INITIAL_SESSION') {
      setTimeout(registerGuestDevice, 4000);
    }
  });
}
