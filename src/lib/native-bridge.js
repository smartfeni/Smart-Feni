// ============================================================
// Native Bridge — Capacitor (Android app) ও Browser এর মধ্যে
// platform detect করে সঠিক API (native plugin বা web API) ব্যবহার করে।
// Website এ (browser) এই ফাইল থাকলেও কোনো আচরণ বদলাবে না —
// শুধু app এর ভেতরে চললেই native path নেয়।
//
// আপডেট: rememberLastUrl() যোগ — অ্যাপে প্রতিটা পেজ খুললে তার URL
// নেটিভ স্টোরেজে (Preferences, key: sf_last_url) সেভ হয়, যাতে ইন্টারনেট/
// সার্ভার সমস্যায় www/error.html এ "আবার চেষ্টা করুন" চাপলে ঠিক ওই
// পেজেই ফেরা যায়।
//
// আপডেট: Android back বাটন এখন আগে খোলা drawer/modal বন্ধ করে
// (notification, category, post-flow, hamburger, auth, chat ইত্যাদি),
// তারপর কিছু খোলা না থাকলে তবেই পেজ পিছনে যায়।
//
// আপডেট: Splash screen (অ্যাপ আইকন) এখন পেজের HTML পার্স হয়ে প্রথম
// ফ্রেম আঁকা হলেই সরে যায় (hideSplashWhenReady) — আগে সব ছবি নামা
// (`load` ইভেন্ট) পর্যন্ত অপেক্ষা করত, তাই ধীর নেটে ১০+ সেকেন্ড লাগত।
// capacitor.config.json এ সর্বোচ্চ ১৫ সেকেন্ডের সেফটি লিমিট আছে।
//
// আপডেট: নোটিফিকেশন (initNotificationHandlers) —
//   ১) Android notification channel তৈরি (ফোনের Settings → Apps → Smart Feni
//      → Notifications এ প্রতিটার আলাদা সুইচ/শব্দ; আইডি send.ts এর সাথে মিলতে হবে)
//   ২) পুশে ট্যাপ করলে সঠিক পেজে যাওয়া (ওয়েবের sw.js notificationclick এর মতোই)
//   ৩) লগইন/লগআউটে FCM টোকেন সিঙ্ক ও মোছা (push.js এর initNativePushLifecycle)
//   ৪) অফলাইন ব্যানার (O4) — নেট নেই বোঝা গেলে ওপরে পাতলা বার;
//      এটা ওয়েব ও অ্যাপ দুই জায়গাতেই কাজ করে (isNativeApp() গার্ড ছাড়া)
//   ৫) অফলাইন write গার্ড (O6) — অফলাইনে POST/PUT/PATCH/DELETE (পোস্ট,
//      লাইক, চ্যাট, চেকআউট) fetch()-এর স্তরেই আটকে বন্ধুত্বপূর্ণ বার্তা
//      দেখায়, প্রতিটা পেজ/বাটন আলাদা করে ছুঁতে হয় না
//   ৬) Deep link (D3) — smartfeni.com এর লিংকে ট্যাপ করলে (WhatsApp/SMS/
//      Facebook থেকে) সরাসরি অ্যাপের সঠিক পেজে যাওয়া। অ্যাপ চালু থাকা
//      অবস্থায় (appUrlOpen) ও বন্ধ অবস্থা থেকে খোলা হলে (getLaunchUrl)
//      দুটোই ধরে। assetlinks.json ইতিমধ্যে সাইটে আছে (D1)।
//   ৭) (বাদ) চালুর সময় রোলের ড্যাশবোর্ডে রিডাইরেক্ট — মেইন, Pro, কনসোল এখন আলাদা অ্যাপ।
//   ৮) Back বাটন এখন ফ্লোটিং অ্যাক্টিভিটি বারের বটম শিটও বন্ধ করে।
//   ৯) রেফার সিস্টেম — অ্যাপ প্রথমবার খুললে Google Play Install Referrer থেকে
//      রেফার কোড (ref_XXXXXXXX) পড়ে নেটিভ Preferences-এ রাখে (sf_pending_ref),
//      আর ডিভাইস আইডি (Android ID) দেয়। সাইন আপের সময় AuthModal এগুলো
//      apply_referral() এ পাঠাবে। নেটিভ অংশ: InstallReferrerPlugin.java।
//  ১০) ফোনের আইডি জমা — অ্যাপ চালুর সময় referral.js এর startDeviceRegistration()
//      ডাকে, লগইন করা ইউজারের ফোনের আইডি user_devices-এ রাখে (রেফার ফ্রড চেক)।
// ============================================================

import { Capacitor, registerPlugin } from '@capacitor/core';

export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

// ---------------- Referral: Install Referrer + Device ID ----------------
// রেফার লিংক (smartfeni.com/r/<কোড>) Play Store-এ খোলে "&referrer=ref_<কোড>" সহ।
// অ্যাপ ইনস্টল হয়ে প্রথমবার খুললে Play Install Referrer API সেই মান দেয়।
// কোডটা Preferences-এ (sf_pending_ref) থাকে — সাইন আপ শেষে apply করে মুছে ফেলা হয়।
// প্লাগিন না থাকলে (পুরোনো অ্যাপ ভার্সন) বা ওয়েবসাইটে সব ফাংশন চুপচাপ null দেয়।
const InstallReferrer = registerPlugin('InstallReferrer');

const REF_PENDING_KEY = 'sf_pending_ref';
const REF_CHECKED_KEY = 'sf_ref_checked_v1';
const REFERRER_TIMEOUT_MS = 4000;
const DEVICE_ID_TIMEOUT_MS = 3000;

let referrerCapturePromise = null;
let cachedDeviceId = null;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

// "ref_ABCD2345" বা "utm_source=...&ref_ABCD2345" থেকে ৮ অক্ষরের কোড বের করে
export function parseReferralCode(referrer) {
  try {
    if (!referrer) return null;
    let text = String(referrer);
    try {
      text = decodeURIComponent(text);
    } catch (err) {
      // ডিকোড না হলে যেমন আছে তেমনই খোঁজা হবে
    }
    const match = text.match(/(?:^|[&?])ref_([A-Za-z0-9]{8})(?![A-Za-z0-9])/);
    return match ? match[1].toUpperCase() : null;
  } catch (err) {
    return null;
  }
}

async function doCaptureInstallReferrer() {
  try {
    if (!isNativeApp()) return;

    const { Preferences } = await import('@capacitor/preferences');
    const checked = await Preferences.get({ key: REF_CHECKED_KEY });
    if (checked.value === '1') return; // চূড়ান্ত উত্তর আগেই পাওয়া গেছে

    const result = await withTimeout(InstallReferrer.getInstallReferrer(), REFERRER_TIMEOUT_MS);
    const status = result?.status;

    if (status === 'ok') {
      const code = parseReferralCode(result.referrer);
      if (code) await Preferences.set({ key: REF_PENDING_KEY, value: code });
      await Preferences.set({ key: REF_CHECKED_KEY, value: '1' });
    } else if (status === 'unsupported') {
      await Preferences.set({ key: REF_CHECKED_KEY, value: '1' });
    }
    // 'unavailable' / 'error' হলে ফ্ল্যাগ বসাই না — পরের পেজ/অ্যাপ খোলায় আবার চেষ্টা হবে
  } catch (err) {
    // প্লাগিন নেই / টাইমআউট — অ্যাপ স্বাভাবিক চলবে, রেফার কাউন্ট হবে না
  }
}

// প্রতি পেজে একবারের বেশি চলে না (একই promise ফেরত দেয়)
export function captureInstallReferrer() {
  if (!referrerCapturePromise) referrerCapturePromise = doCaptureInstallReferrer();
  return referrerCapturePromise;
}

// সাইন আপের সময় ডাকা হয় — চেক শেষ না হলে অপেক্ষা করে, তারপর কোড পড়ে
export async function getPendingReferralCode() {
  try {
    if (!isNativeApp()) return null;
    await captureInstallReferrer();
    const { Preferences } = await import('@capacitor/preferences');
    const { value } = await Preferences.get({ key: REF_PENDING_KEY });
    return value || null;
  } catch (err) {
    return null;
  }
}

export async function clearPendingReferral() {
  try {
    if (!isNativeApp()) return;
    const { Preferences } = await import('@capacitor/preferences');
    await Preferences.remove({ key: REF_PENDING_KEY });
  } catch (err) {
    // মুছতে না পারলেও সার্ভার একই ইউজারের দ্বিতীয় রেফার গ্রহণ করে না
  }
}

// "১ ফোন = ১ রেফার" চেকের জন্য ফোনের আইডি; না পেলে null (তখন রেফার কাউন্ট হবে না)
export async function getNativeDeviceId() {
  try {
    if (!isNativeApp()) return null;
    if (cachedDeviceId) return cachedDeviceId;
    const result = await withTimeout(InstallReferrer.getDeviceId(), DEVICE_ID_TIMEOUT_MS);
    cachedDeviceId = result?.id || null;
    return cachedDeviceId;
  } catch (err) {
    return null;
  }
}

// ---------------- Location ----------------
// browser এর navigator.geolocation.getCurrentPosition() এর মতোই
// callback signature: (onSuccess, onError, options)
// pos.coords.latitude / pos.coords.longitude একই ফরম্যাটে পাওয়া যাবে।
export async function getCurrentPosition(onSuccess, onError, options = {}) {
  if (isNativeApp()) {
    try {
      const { Geolocation } = await import('@capacitor/geolocation');
      const permStatus = await Geolocation.checkPermissions();
      if (permStatus.location !== 'granted' && permStatus.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
          onError(new Error('Location permission denied'));
          return;
        }
      }
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: options.enableHighAccuracy ?? true,
        timeout: options.timeout ?? 8000,
      });
      onSuccess(pos);
    } catch (err) {
      onError(err);
    }
    return;
  }

  if (!navigator.geolocation) {
    onError(new Error('Geolocation not supported'));
    return;
  }
  navigator.geolocation.getCurrentPosition(onSuccess, onError, options);
}

// ---------------- Camera / Gallery ----------------
// source: 'camera' | 'gallery'
// রিটার্ন করে একটা File object — compressImage()/uploadChatImage() এ
// সরাসরি ব্যবহার করা যাবে, ঠিক যেমন <input type="file"> থেকে পাওয়া File।
export async function capturePhoto(source = 'camera') {
  if (!isNativeApp()) {
    throw new Error('capturePhoto শুধু native app এ ব্যবহার করুন');
  }

  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');

  const photo = await Camera.getPhoto({
    quality: 85,
    resultType: CameraResultType.Uri,
    source: source === 'gallery' ? CameraSource.Photos : CameraSource.Camera,
  });

  const response = await fetch(photo.webPath);
  const blob = await response.blob();
  const ext = photo.format || 'jpg';
  return new File([blob], `photo-${Date.now()}.${ext}`, {
    type: blob.type || `image/${ext}`,
  });
}

// ---------------- Hardware Back Button ----------------
// Android এর back বাটন চাপলে:
//   ১) কোনো drawer/modal খোলা থাকলে সবচেয়ে উপরেরটা বন্ধ হবে (পেজ পিছনে যাবে না)
//   ২) কিছু খোলা না থাকলে: WebView history তে আগের পেজ থাকলে সেখানে ফিরে যাবে
//   ৩) history ও না থাকলে (হোমপেজে) app বন্ধ না করে minimize করবে

// সাইটের সব drawer/modal এর "খোলা" অবস্থার ক্লাস — .open বা .active
// (নতুন drawer/modal এই নামের নিয়ম মানলে নিজে থেকেই কাজ করবে)
const OPEN_OVERLAY_SELECTOR = [
  '[class*="overlay"].open',
  '[class*="overlay"].active',
  '[class*="-modal"].open',
  '#sf-chat-panel.sf-open',
  '.sf-act-sheet:not([hidden])',
].join(',');

const CLOSE_BUTTON_SELECTOR = [
  'button[aria-label*="বন্ধ"]',
  'button[aria-label*="close" i]',
  'button[class*="close"]',
  'button[id*="Close"]',
  'button[id*="close"]',
].join(',');

function isVisible(el) {
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
}

// একাধিক খোলা থাকলে z-index সবচেয়ে বেশি যেটার সেটা; সমান হলে DOM এ যেটা পরে
function getTopOpenOverlay() {
  const open = Array.from(document.querySelectorAll(OPEN_OVERLAY_SELECTOR)).filter(isVisible);
  let top = null;
  let topZ = -Infinity;
  open.forEach((el) => {
    const z = parseInt(window.getComputedStyle(el).zIndex, 10);
    const zIndex = Number.isNaN(z) ? 0 : z;
    if (zIndex >= topZ) {
      top = el;
      topZ = zIndex;
    }
  });
  return top;
}

// drawer/modal এর নিজের close কোড চালানোর জন্য ইউজারের মতোই ক্লিক করে
// (এতে body scroll-lock ইত্যাদি তাদের নিজের নিয়মেই ঠিক হয়)
function closeTopOverlay() {
  const overlay = getTopOpenOverlay();
  if (!overlay) return false;

  const closeBtn = overlay.querySelector(CLOSE_BUTTON_SELECTOR);
  if (closeBtn) {
    closeBtn.click();
    return true;
  }

  const backdrop = overlay.querySelector('[class*="backdrop"]');
  if (backdrop) {
    backdrop.click();
    return true;
  }

  overlay.click();
  return true;
}

// হোমে ব্যাক: প্রথম চাপে বার্তা, ২ সেকেন্ডের মধ্যে আবার চাপলে অ্যাপ minimize (SF, ডিসে ২০২৬)
let lastExitBackAt = 0;
const EXIT_BACK_WINDOW_MS = 2000;
function exitOnDoubleBack(App) {
  const now = Date.now();
  if (now - lastExitBackAt < EXIT_BACK_WINDOW_MS) {
    lastExitBackAt = 0;
    App.minimizeApp();
    return;
  }
  lastExitBackAt = now;
  if (window.showToast) window.showToast('বের হতে আবার ব্যাক চাপুন', 'success', EXIT_BACK_WINDOW_MS, true);
}

export async function initBackButtonHandler() {
  if (!isNativeApp()) return;

  // BaseLayout প্রতিটা পেজ লোডে এই ফাংশন চালায় — তাই শেষ পেজ মনে রাখার কাজও এখানেই
  rememberLastUrl();

  // রেফার: প্রথমবার খুললে Play Install Referrer থেকে কোড ধরে রাখে (পরে আর কিছু করে না)
  captureInstallReferrer();

  // রেফার ফ্রড চেক: লগইন করা ইউজারের ফোনের আইডি জমা (প্রতি অ্যাপ সেশনে একবার, ব্যাকগ্রাউন্ডে)
  import('./referral.js')
    .then((mod) => mod.startDeviceRegistration())
    .catch(() => {});

  const { App } = await import('@capacitor/app');

  // Deep link (cold start): অ্যাপ বন্ধ অবস্থা থেকে লিংক দিয়ে খোলা হলে —
  // splash সরানোর আগেই চেক করা হয়, যাতে হোমপেজ এক মুহূর্তের জন্যও না দেখিয়ে
  // সরাসরি লিংকের পেজে যাওয়া যায়
  await handleDeepLink(await App.getLaunchUrl().catch(() => null));

  // Pro/Admin অ্যাপ মেইন হোমে (/) এসে পড়লে (এরর পেজের "হোম", পুরনো ইতিহাস ইত্যাদি) নিজের হোমে
  if (window.location.pathname === '/') {
    let home = await scopedAppPath('/');
    // প্রথম চালুতে ধীর ফোনে অ্যাপ-আইডি টাইমআউট হলে আরেকবার (proApp.js টাইমআউট ক্যাশ করে না)
    if (home === '/') home = await scopedAppPath('/');
    if (home !== '/') { navigatingAway = true; window.location.replace(home); return; }
  }

  // (আগে এখানে "রাইডার/দোকানের কাজ থাকলে অ্যাপ খুলতেই ড্যাশবোর্ডে" রিডাইরেক্ট ছিল — বাদ: মেইন অ্যাপ
  // আলাদা, রোলের কাজ শুধু Pro অ্যাপে। Pro অ্যাপ প্রথম চালুতে শনাক্ত না হলে এটাই রাইডারকে
  // কুইক ডেলিভারিতে পাঠাত।)

  hideSplashWhenReady();
  initNotificationHandlers();
  resumePendingTap();
  initOfflineBanner();
  initOfflineWriteGuard();
  initSafeLinkNavigation();
  scheduleAppUpdateCheck();

  // Deep link (অ্যাপ চালু থাকা অবস্থায়): WhatsApp/SMS/Facebook থেকে লিংকে ট্যাপ
  App.addListener('appUrlOpen', (data) => {
    handleDeepLink(data);
  })?.catch?.(() => {});

  App.addListener('backButton', ({ canGoBack }) => {
    if (closeTopOverlay()) return;

    // হোমপেজে (/) ব্যাক কখনো আগের পেজে নেবে না: অ্যাপ minimize
    if (window.location.pathname === '/') {
      exitOnDoubleBack(App);
      return;
    }

    if (canGoBack) {
      window.history.back();
    } else {
      window.location.replace('/'); // হিস্ট্রি নেই: আগে হোমে
    }
  })?.catch?.(() => {});
}

// ---------------- Safe Navigation (দুর্বল মোবাইল ডেটায় এরর পেজ এড়াতে) ----------------
// অ্যাপ server.url মোডে চলে, তাই প্রতিটা পেজ বদল একটা পুরো নেটওয়ার্ক লোড।
// নেটওয়ার্ক ক্ষণিক গেলে (টাওয়ার বদল / দুর্বল সিগনাল) সেই লোড ফেইল করে সরাসরি
// error.html আসে। তাই যাওয়ার আগে ছোট একটা কানেকশন চেক করি; ফেইল করলে কয়েকবার
// আবার চেষ্টা করি, তারপরও না হলে পেজে থেকে বার্তা দেখাই (এরর পেজে পাঠাই না)।
// ৫ সেকেন্ডের মধ্যে একবার চেক পাস করলে আবার চেক করি না (প্রতি ট্যাপে দেরি এড়াতে)।
const NAV_CHECK_TIMEOUT_MS = 6000;
const NAV_SOFT_WAIT_MS = 3000;
const NAV_CHECK_GAP_MS = 1500;
const NAV_RECENT_OK_MS = 5000;
let navLastOkAt = 0;
let navCheckBusy = false;

async function connectionOk() {
  if (navigator.onLine === false) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NAV_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch('/ping.txt?_=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
    return res.status < 500;
  } catch (err) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForConnection(retries) {
  if (Date.now() - navLastOkAt < NAV_RECENT_OK_MS) return true;
  for (let i = 0; i <= retries; i++) {
    if (await connectionOk()) {
      navLastOkAt = Date.now();
      return true;
    }
    if (i === 0) {
      try {
        window.showToast?.('নেটওয়ার্ক ধরছে, একটু অপেক্ষা করুন…', 'error');
      } catch (err) {
        // টোস্ট না দেখালেও চেক চলবে
      }
    }
    if (i < retries) await new Promise((resolve) => setTimeout(resolve, NAV_CHECK_GAP_MS));
  }
  return false;
}

// retries: নোটিফিকেশন/ডিপ লিংকে বেশি (৬), সাধারণ লিংকে ২
async function safeNavigate(target, { retries = 2 } = {}) {
  if (navCheckBusy) return;
  // Pro/Admin অ্যাপে মেইন হোম বা মেইনের পাতায় না গিয়ে নিজের পাতায় (proApp.js scopedAppPath)
  target = await scopedAppPath(target);
  navCheckBusy = true;
  let ok = false;
  try {
    const check = waitForConnection(retries);
    if (retries <= 2) {
      // সাধারণ লিংক: ধীর নেটে ইউজারকে আটকাব না — ৩ সেকেন্ডে চেক শেষ না হলে সরাসরি পেজে যাই
      const soft = await Promise.race([check, new Promise((resolve) => setTimeout(() => resolve(null), NAV_SOFT_WAIT_MS))]);
      ok = soft === null ? navigator.onLine !== false : soft; // ঝুলে থাকলে যাই; তবে সত্যিই অফলাইন হলে নয়
    } else {
      ok = await check; // নোটিফিকেশন/ডিপ লিংক: নেট ফেরা পর্যন্ত অপেক্ষা (আগের মতো)
    }
  } catch (err) {
    ok = true; // চেক নিজে ভাঙলে আগের মতোই যাও
  } finally {
    navCheckBusy = false;
  }

  // ফোন নিজে অনলাইন বলছে কিন্তু চেক ফেইল = ধীর/অস্থির নেট। এমন ইউজারকে "নেটওয়ার্ক দুর্বল" বলে আটকাব না;
  // পেজ নিজে লোড চেষ্টা করুক (সত্যিই না এলে error.html-এ অটো-রিট্রাই আছে)। শুধু সত্যিই অফলাইনে আটকাই।
  if (!ok && retries <= 2 && navigator.onLine !== false) ok = true;

  if (!ok) {
    navigatingAway = false;
    try {
      window.showToast?.('নেটওয়ার্ক দুর্বল — একটু পরে আবার চেষ্টা করুন', 'error');
    } catch (err) {
      // টোস্ট না দেখালেও পেজ অক্ষত থাকবে
    }
    return;
  }
  window.location.href = target;
}

// অ্যাপের ভেতরে নিজের সাইটের সাধারণ লিংকে ট্যাপ করলেও একই চেক।
// bubble ফেজে বসানো — পেজের নিজের হ্যান্ডলার preventDefault করলে আমরা কিছু করি না।
function initSafeLinkNavigation() {
  try {
    if (!isNativeApp()) return;
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;

      let url;
      try {
        url = new URL(a.href, window.location.href);
      } catch (err) {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith('/api/')) return;
      // শুধু # বদলালে (একই পেজ) কিছু করার নেই
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      e.preventDefault();
      safeNavigate(url.pathname + url.search + url.hash, { retries: 2 });
    });
  } catch (err) {
    // ফেইল করলে লিংক আগের মতোই কাজ করবে
  }
}

// ---------------- Play Store In-App Update (ঐচ্ছিক / Flexible) ----------------
// Play Store-এ নতুন ভার্সন এলে Google-এর নিজস্ব আপডেট ডায়ালগ দেখায় ("আপডেট" / "না, থাক")।
// ডাউনলোড ব্যাকগ্রাউন্ডে হয়; শেষ হলে নিচে "রিস্টার্ট করুন" বার আসে।
// নিয়ম: অ্যাপ চালুর ৬ সেকেন্ড পর চেক (splash/ড্যাশবোর্ড রিডাইরেক্ট আটকায় না); ২৪ ঘণ্টায় একবারের
// বেশি ডায়ালগ নয়; শুধু Play Store থেকে ইনস্টল করা অ্যাপে কাজ করে। প্লাগিন না থাকলে
// (পুরোনো অ্যাপ ভার্সন) বা ওয়েবে চুপচাপ বাদ।
const UPDATE_PROMPT_AT_KEY = 'sf_update_prompt_at';
const UPDATE_PROMPT_GAP_MS = 24 * 60 * 60 * 1000;
const UPDATE_CHECK_DELAY_MS = 6000;
const UPDATE_BAR_ID = 'sf-update-ready-bar';
let appUpdateChecked = false;

function showUpdateReadyBar(AppUpdate) {
  try {
    if (document.getElementById(UPDATE_BAR_ID)) return;

    const bar = document.createElement('div');
    bar.id = UPDATE_BAR_ID;
    bar.setAttribute('role', 'status');
    Object.assign(bar.style, {
      position: 'fixed',
      left: '12px',
      right: '12px',
      bottom: 'calc(94px + env(safe-area-inset-bottom, 0px))',
      zIndex: '4000',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
      padding: '12px 14px',
      background: '#1B2A4A',
      color: '#fff',
      borderRadius: '14px',
      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.25)',
      fontSize: '0.88rem',
      fontWeight: '600',
    });

    const text = document.createElement('span');
    text.textContent = 'নতুন আপডেট ডাউনলোড হয়েছে';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'রিস্টার্ট করুন';
    Object.assign(btn.style, {
      background: '#FF6B35',
      color: '#fff',
      border: 'none',
      borderRadius: '10px',
      padding: '8px 14px',
      fontSize: '0.85rem',
      fontWeight: '700',
      fontFamily: 'inherit',
      cursor: 'pointer',
      flexShrink: '0',
    });
    btn.addEventListener('click', () => {
      btn.disabled = true;
      AppUpdate.completeFlexibleUpdate().catch(() => {
        btn.disabled = false;
      });
    });

    bar.appendChild(text);
    bar.appendChild(btn);
    document.body.appendChild(bar);
  } catch (err) {
    // বার দেখানো না গেলে Play নিজেই পরে ইনস্টল করে নেবে
  }
}

async function checkForAppUpdate() {
  try {
    if (!isNativeApp() || appUpdateChecked) return;
    appUpdateChecked = true;

    const { AppUpdate, AppUpdateAvailability, FlexibleUpdateInstallStatus } = await import('@capawesome/capacitor-app-update');

    // ডাউনলোড শেষ হলে "রিস্টার্ট করুন" বার
    AppUpdate.addListener('onFlexibleUpdateStateChange', (state) => {
      if (state.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) showUpdateReadyBar(AppUpdate);
    })?.catch?.(() => {});

    const info = await AppUpdate.getAppUpdateInfo();

    // আগের সেশনে ডাউনলোড শেষ হয়ে ইনস্টল বাকি থাকলে
    if (info.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED) {
      showUpdateReadyBar(AppUpdate);
      return;
    }

    if (info.updateAvailability !== AppUpdateAvailability.UPDATE_AVAILABLE || !info.flexibleUpdateAllowed) return;

    // একই দিনে বারবার বিরক্ত নয়
    let last = 0;
    try {
      last = Number(localStorage.getItem(UPDATE_PROMPT_AT_KEY)) || 0;
    } catch (err) {
      // স্টোরেজ না পেলে প্রতি সেশনে একবার
    }
    if (Date.now() - last < UPDATE_PROMPT_GAP_MS) return;
    try {
      localStorage.setItem(UPDATE_PROMPT_AT_KEY, String(Date.now()));
    } catch (err) {
      // সেভ না হলেও সমস্যা নেই
    }

    await AppUpdate.startFlexibleUpdate();
  } catch (err) {
    // প্লাগিন নেই (পুরোনো অ্যাপ) / Play Store ছাড়া ইনস্টল / নেট নেই — চুপচাপ বাদ
  }
}

function scheduleAppUpdateCheck() {
  try {
    if (!isNativeApp()) return;
    setTimeout(() => {
      checkForAppUpdate();
    }, UPDATE_CHECK_DELAY_MS);
  } catch (err) {
    // ফেইল করলে অ্যাপ স্বাভাবিক চলবে
  }
}

let navigatingAway = false;

// ---------------- Deep Link Handling (D3) ----------------
// getLaunchUrl() এর রেজাল্ট { url } আকারে, appUrlOpen ইভেন্টও { url } আকারে —
// তাই দুই জায়গা থেকেই একই ফাংশনে পাঠানো যায়।
function handleDeepLink(data) {
  try {
    if (!data?.url) return;

    const url = new URL(data.url);
    if (url.hostname !== 'smartfeni.com' && url.hostname !== 'www.smartfeni.com') return;
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;

    const target = url.pathname + url.search;
    if (target === window.location.pathname + window.location.search) return; // একই পেজ, কিছু করার নেই

    navigatingAway = true; // ড্যাশবোর্ড রিডাইরেক্ট যেন লিংকের পেজ নষ্ট না করে
    safeNavigate(target, { retries: 6 });
  } catch (err) {
    // ভুল/অসম্পূর্ণ লিংক হলে অ্যাপ স্বাভাবিক (হোমপেজ) খুলবে
  }
}

// ---------------- Last Visited Page (Error Page Retry) ----------------
// অ্যাপে শেষ যে পেজ খোলা হয়েছিল তার URL নেটিভ স্টোরেজে রাখে।
// www/error.html একই key (sf_last_url) থেকে পড়ে "আবার চেষ্টা করুন" এ ওই পেজে ফেরে।
// নিরাপত্তা: hash বাদ যায়; পাসওয়ার্ড রিসেট বা token/code যুক্ত URL সেভ হয় না।
const LAST_URL_KEY = 'sf_last_url';

async function rememberLastUrl() {
  try {
    if (!isNativeApp()) return;
    if (window.location.origin !== 'https://smartfeni.com') return;

    const { pathname, search } = window.location;
    if (pathname.startsWith('/reset-password') || pathname.startsWith('/api/')) return;
    if (/token|code=/i.test(search)) return;

    const { Preferences } = await import('@capacitor/preferences');
    await Preferences.set({
      key: LAST_URL_KEY,
      value: window.location.origin + pathname + search,
    });
  } catch (err) {
    // সেভ ফেইল করলে অ্যাপের কিছু যায় আসে না — error.html তখন হোমে ফিরবে
  }
}

// ---------------- Splash Screen ----------------
// অ্যাপ খোলার সময় splash (আইকন) দেখায়; ওয়েবসাইটের পেজ পার্স হয়ে প্রথম
// ফ্রেম আঁকা হলেই সরিয়ে দেয়। ছবি/ফন্ট নামার জন্য অপেক্ষা করে না —
// ওগুলো পেজে ধীরে ধীরে দেখা যাবে (ধীর নেটে splash ১০+ সেকেন্ড আটকে
// থাকা এড়াতে)।
// (সাইট একেবারেই না খুললে capacitor.config.json এর ১৫ সেকেন্ডের লিমিট কাজ করে)
async function hideSplashWhenReady() {
  try {
    if (!isNativeApp()) return;

    const { SplashScreen } = await import('@capacitor/splash-screen');

    let hidden = false;
    const hide = () => {
      if (hidden) return;
      hidden = true;
      window.__sfSplashHidden = true; // head-এর Splash সেফটি টাইমার (BaseLayout) আর কিছু করবে না
      // দুইবার requestAnimationFrame: প্রথম পেজ আঁকা হওয়ার পর সরায়, যাতে সাদা ঝলক না আসে
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => {});
        });
      });
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', hide, { once: true });
    } else {
      hide();
    }
  } catch (err) {
    // ফেইল করলে capacitor.config.json এর সেফটি লিমিটে splash নিজে সরে যাবে
  }
}

// ---------------- Notification Channels + Tap Handler ----------------
// চ্যানেল আইডি অবশ্যই src/pages/api/push/send.ts এর CHANNEL_BY_CATEGORY এর সাথে মিলতে হবে।
// ⚠️ চ্যানেল একবার তৈরি হলে শব্দ/গুরুত্ব অ্যাপ আর বদলাতে পারে না (ইউজার বদলায়)।
// বদলাতে হলে নতুন আইডি (_v2) দিন এবং CHANNELS_FLAG এর ভার্সনও বাড়ান।
// importance: 1 min · 2 low · 3 default · 4 high · 5 max
const NOTIF_CHANNELS = [
  { id: 'sf_blood_v1', name: 'Urgent blood requests', description: 'Blood requests and donor responses', importance: 5, visibility: 1, vibration: true },
  { id: 'sf_rider_v1', name: 'Hero requests', description: 'New delivery and ride requests', importance: 4, visibility: 1, vibration: true },
  { id: 'sf_delivery_v1', name: 'Delivery updates', description: 'Every step of your delivery', importance: 4, visibility: 1, vibration: true },
  { id: 'sf_orders_v1', name: 'Orders', description: 'New shop orders and order status', importance: 4, visibility: 1, vibration: true },
  { id: 'sf_message_v1', name: 'Messages', description: 'Chats and direct messages', importance: 4, visibility: 1, vibration: true },
  { id: 'sf_updates_v1', name: 'Listing and account updates', description: 'Listing approvals, new post alerts, application results and security alerts', importance: 3, visibility: 1, vibration: true },
  { id: 'sf_promo_v1', name: 'Offers', description: 'Offers and announcements', importance: 2, visibility: 1, vibration: false },
];

// শুধু অ্যাডমিন/মডারেটরের ফোনে (/admin পেজ খুললে তৈরি হয়)
const ADMIN_CHANNEL = {
  id: 'sf_admin_v1', name: 'Admin alerts', description: 'Site alerts for admins and moderators',
  importance: 3, visibility: 1, vibration: true,
};

const CHANNELS_FLAG = 'sf_notif_channels_v2'; // v2 (১৮ ডিসে): ফোনের সেটিংসে চ্যানেলের নাম ইংরেজিতে, আইকন ছাড়া
const ADMIN_CHANNEL_FLAG = 'sf_notif_admin_channel_v2';

// Pro অ্যাপ (com.smartfeni.pro) চ্যানেল — আইডি send.ts-এর PRO_CHANNEL_BY_CATEGORY/PRO_DEFAULT_CHANNEL-এর সাথে মিলতে হবে।
// (অর্ডার চ্যানেলে পরে রিংটোন বসবে: নতুন আইডি _v2 দিয়ে, কারণ চ্যানেলের শব্দ পরে বদলানো যায় না)
const PRO_CHANNELS = [
  { id: 'sf_pro_message_v1', name: 'Messages', description: 'Messages from customers and riders', importance: 4, visibility: 1, vibration: true },
  { id: 'sf_pro_updates_v1', name: 'Updates', description: 'Applications, account and other updates', importance: 3, visibility: 1, vibration: true },
];
const PRO_CHANNELS_FLAG = 'sf_pro_channels_v2';

// জরুরি অর্ডার-এলার্ট চ্যানেল: রিংটোন android/app/src/main/res/raw/order_alert.mp3 (Pro APK বিল্ডে workflow বসায়)।
// ⚠️ রিংটোন বদলাতে: pro-assets/order_alert.mp3 বদলে নতুন আইডি (_v3), send.ts-এর PRO_ALERT_CHANNEL ও
// এখানে PRO_SOUND_FLAG-এর ভার্সন বাড়ান, নতুন APK বিল্ড করুন (চ্যানেলের শব্দ একবার তৈরির পর বদলানো যায় না)।
const PRO_SOUND_CHANNEL = { id: 'sf_pro_orders_v2', name: 'New orders and requests', description: 'New shop orders and hero requests (with ringtone)', importance: 5, visibility: 1, vibration: true, sound: 'order_alert.mp3' };
const PRO_SOUND_FLAG = 'sf_pro_sound_channel_v3';

// Smart Feni Admin-এর জরুরি চ্যানেল: শব্দ android/app/src/main/res/raw/admin_alert.mp3 (Admin APK বিল্ডে workflow বসায়)।
// কোন নোটিফিকেশন এখানে যায়: send.ts-এর ADMIN_ALERT_TEXT_RE (= src/lib/adminAlert.js)।
// ⚠️ শব্দ বদলাতে: admin-assets/admin_alert.mp3 + public/admin-alert.mp3 বদলে নতুন আইডি (_v2), send.ts-এর
// ADMIN_ALERT_CHANNEL ও এখানে ADMIN_SOUND_FLAG বাড়ান, নতুন APK বিল্ড করুন।
const ADMIN_SOUND_CHANNEL = { id: 'sf_admin_alert_v1', name: 'Urgent admin alerts', description: 'New orders, disputes, Messenger and other items that need action right away', importance: 5, visibility: 1, vibration: true, sound: 'admin_alert.mp3' };
const ADMIN_SOUND_FLAG = 'sf_admin_sound_channel_v2';

import { isProApp, isAdminApp, proPath, scopedAppPath, APP_SCOPED_URL_RE, ADMIN_FLAG_KEY } from './proApp.js';

// একই নোটিফিকেশনের ট্যাপ বারবার প্রসেস না করার জন্য (শেষ ৭ দিনের হ্যান্ডেল হওয়া আইডি মনে রাখে)
const TAP_SEEN_KEY = 'sf_notif_tap_seen_v1';
const TAP_SEEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function wasTapHandled(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(TAP_SEEN_KEY) || '{}') || {};
    const t = Number(raw[key]);
    return !!t && Date.now() - t < TAP_SEEN_TTL_MS;
  } catch (err) {
    return false;
  }
}

function rememberTapHandled(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(TAP_SEEN_KEY) || '{}') || {};
    const now = Date.now();
    const alive = {};
    Object.keys(raw).forEach((k) => {
      if (now - Number(raw[k]) < TAP_SEEN_TTL_MS) alive[k] = Number(raw[k]);
    });
    alive[key] = now;
    const newest = Object.keys(alive).sort((a, b) => alive[b] - alive[a]).slice(0, 50);
    const trimmed = {};
    newest.forEach((k) => {
      trimmed[k] = alive[k];
    });
    localStorage.setItem(TAP_SEEN_KEY, JSON.stringify(trimmed));
  } catch (err) {
    // সেভ না হলেও ট্যাপ স্বাভাবিক কাজ করবে
  }
}

// Pro অ্যাপে ট্যাপের গন্তব্য মনে রাখা: ট্যাপের পর অন্য পেজ (যেমন /pro-র "শেষ রোলে" রিডাইরেক্ট) পেজ
// বদলে ফেললে নেভিগেশন হারিয়ে যেত। এখন গন্তব্য sessionStorage-এ থাকে, পরের পেজ লোডে
// resumePendingTap() আবার সেখানে নিয়ে যায় (সর্বোচ্চ ১২ সেকেন্ড, ২ বার চেষ্টা)।
const TAP_PENDING_KEY = 'sf_tap_pending';
const TAP_PENDING_TTL_MS = 12000;

function setPendingTap(key, target) {
  try {
    sessionStorage.setItem(TAP_PENDING_KEY, JSON.stringify({ k: key, target, t: Date.now(), n: 0 }));
  } catch (err) {
    // সেভ না হলে আগের আচরণ
  }
}

function resumePendingTap() {
  try {
    const raw = sessionStorage.getItem(TAP_PENDING_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (!p || !p.target || Date.now() - Number(p.t) > TAP_PENDING_TTL_MS || Number(p.n) >= 2) {
      sessionStorage.removeItem(TAP_PENDING_KEY);
      return;
    }
    const want = new URL(p.target, window.location.origin);
    if (window.location.pathname === want.pathname) {
      sessionStorage.removeItem(TAP_PENDING_KEY); // গন্তব্যে পৌঁছে গেছি
      return;
    }
    p.n = Number(p.n) + 1;
    sessionStorage.setItem(TAP_PENDING_KEY, JSON.stringify(p));
    navigatingAway = true;
    safeNavigate(p.target, { retries: 6 });
  } catch (err) {
    // ফেইল করলে অ্যাপ যেমন আছে তেমনই
  }
}

// পুশে ট্যাপ → সঠিক পেজ (ওয়েবের sw.js এর মতো: action_url এর পাথ + ?notif=<id>,
// যাতে নোটিফিকেশন ড্রয়ার ওই পেজে গিয়ে নোটিফিকেশনটা খুলে দেখায়)
function handleNotificationTap(event) {
  try {
    const data = event?.notification?.data || {};
    const rawUrl = data.action_url || '/';

    // একই নোটিফিকেশনের ট্যাপ ইভেন্ট ফোন/প্লাগিন আবার দিলেও (অ্যাপ খুললে বা পেজ লোডে)
    // প্রতিবার ওই পেজে নিয়ে যাওয়া বন্ধ: প্রতিটা নোটিফিকেশন শুধু একবার পেজ বদলায়
    const tapKey = String(data.notification_id || event?.notification?.id || '');
    if (tapKey) {
      if (wasTapHandled(tapKey)) return;
      rememberTapHandled(tapKey);
    }
    const url = new URL(rawUrl, window.location.origin);

    // শুধু নিজের সাইটের লিংক
    if (url.origin !== window.location.origin) return;

    navigatingAway = true; // ড্যাশবোর্ড রিডাইরেক্ট যেন ট্যাপের পেজ নষ্ট না করে
    const notifId = data.notification_id;
    const guestPromoId = data.guest_promo_id; // লগইন ছাড়া ডিভাইসের প্রমো (guest-broadcast)
    let target;
    // Pro অ্যাপে (<html data-pro-app>): মেইনের লিংক Pro পেজে বদলায় (proPath), মেইনের নোটিফিকেশন
    // ড্রয়ার না খুলে ?pn=<id> বসে (Pro পেজ এটা দেখে পড়া মার্ক করবে)। মেইন অ্যাপে কিছুই বদলায় না।
    if (document.documentElement.hasAttribute('data-pro-app')) {
      const q = new URLSearchParams(url.search);
      if (notifId) q.set('pn', notifId);
      const qs = q.toString();
      const pp = proPath(url.pathname);
      // মেইন সাইটের পেজ হলে Pro-র নোটিফিকেশন পেজে (Pro থেকে মেইনে যাওয়া নয়)
      target = (pp === '/pro' || pp.indexOf('/pro/') === 0)
        ? pp + (qs ? '?' + qs : '')
        : '/pro/notifications' + (notifId ? '?pn=' + encodeURIComponent(notifId) : '');
    } else if (notifId) {
      // action_url-এর নিজের query (?id=, ?tab=) রেখে notif যোগ (আগে মুছে যেত → /ride/trip id হারাত)
      const q = new URLSearchParams(url.search);
      q.set('notif', notifId);
      target = `${url.pathname}?${q.toString()}`;
    } else if (guestPromoId && !data.action_url) {
      // লিংক ছাড়া গেস্ট প্রমো — হোমে গিয়ে "অফার ও খবর" তালিকা খোলে
      target = `/?promo=${encodeURIComponent(guestPromoId)}`;
    } else {
      target = url.pathname + url.search;
    }
    // মেইন অ্যাপে Pro/অ্যাডমিনের লিংক খুলবে না (mainAppGuard.js বার্তা দেখায়)। Pro ও অ্যাডমিন অ্যাপে অপরিবর্তিত।
    let adminApp = false;
    try { adminApp = localStorage.getItem(ADMIN_FLAG_KEY) === '1'; } catch (_) { adminApp = false; }
    if (!document.documentElement.hasAttribute('data-pro-app') && !adminApp && APP_SCOPED_URL_RE.test(url.pathname)) {
      target = '/?scoped=' + encodeURIComponent(url.pathname);
    }

    if (document.documentElement.hasAttribute('data-pro-app')) setPendingTap(tapKey, target);
    safeNavigate(target, { retries: 6 });
  } catch (err) {
    // ট্যাপ হ্যান্ডলিং ফেইল করলে অ্যাপ যেমন খুলেছে তেমনই থাকবে
  }
}

async function createChannelOnce(PushNotifications, channel) {
  await PushNotifications.createChannel(channel);
}

async function initNotificationHandlers() {
  try {
    if (!isNativeApp()) return;

    const { PushNotifications } = await import('@capacitor/push-notifications');

    // ১) ট্যাপ হ্যান্ডলার — অ্যাপ বন্ধ থাকা অবস্থায় ট্যাপ করে খুললেও ইভেন্টটা
    //    listener বসার সাথে সাথে পৌঁছায়
    PushNotifications.addListener('pushNotificationActionPerformed', handleNotificationTap)?.catch?.(() => {});

    // ১.৫) লগইন/লগআউটে টোকেন সিঙ্ক (আলাদা try — এটা ফেইল করলে চ্যানেল তৈরি আটকাবে না)
    try {
      const { initNativePushLifecycle } = await import('./push.js');
      initNativePushLifecycle();
    } catch (err) {
      // ফেইল করলে টোকেন সিঙ্ক শুধু প্রম্পটের মাধ্যমেই হবে (আগের মতো)
    }

    // ২) চ্যানেল তৈরি — একবার সফল হলে ফ্ল্যাগ সেভ, তাই প্রতি পেজে আবার নয়
    if (localStorage.getItem(CHANNELS_FLAG) !== 'done') {
      for (const channel of NOTIF_CHANNELS) {
        await createChannelOnce(PushNotifications, channel);
      }
      localStorage.setItem(CHANNELS_FLAG, 'done');
    }

    // ২.৫) Pro অ্যাপে অর্ডার/মেসেজ/আপডেট চ্যানেল (একবার; ফেইল করলে সাধারণ চ্যানেলে আসবে)
    try {
      if ((await isProApp()) && localStorage.getItem(PRO_CHANNELS_FLAG) !== 'done') {
        for (const channel of PRO_CHANNELS) {
          await createChannelOnce(PushNotifications, channel);
        }
        localStorage.setItem(PRO_CHANNELS_FLAG, 'done');
      }
    } catch (err) {
      // ফেইল করলে Pro নোটিফিকেশন সাধারণ চ্যানেলে আসবে — ভাঙবে না
    }

    // ২.৬) Pro অর্ডার-এলার্ট চ্যানেল (রিংটোনসহ) — শুধু রিংটোন-সহ APK-তে (versionName শেষে -snd)।
    // রিংটোন ছাড়া APK-তে বানালে চ্যানেল চিরতরে নিঃশব্দ থেকে যেত, তাই পুরোনো APK-তে বানাই না
    // (সেখানে FCM সাধারণ চ্যানেলে দেখায়, ভাঙে না)। বানানোর পর পুরোনো sf_pro_orders_v1 মুছে ফেলা।
    try {
      if ((await isProApp()) && localStorage.getItem(PRO_SOUND_FLAG) !== 'done') {
        const { App } = await import('@capacitor/app');
        const info = await App.getInfo();
        if (/-snd$/.test(String((info && info.version) || ''))) {
          await createChannelOnce(PushNotifications, PRO_SOUND_CHANNEL);
          try { await PushNotifications.deleteChannel({ id: 'sf_pro_orders_v1' }); } catch (e) { /* ছিল না */ }
          localStorage.setItem(PRO_SOUND_FLAG, 'done');
        }
      }
    } catch (err) {
      // ফেইল করলে অর্ডার নোটিফিকেশন সাধারণ চ্যানেলে আসবে — ভাঙবে না
    }

    // ২.৭) Admin অ্যাপের জরুরি চ্যানেল (শব্দসহ) — শুধু শব্দ-সহ APK-তে (versionName শেষে -snd)
    try {
      if ((await isAdminApp()) && localStorage.getItem(ADMIN_SOUND_FLAG) !== 'done') {
        const { App } = await import('@capacitor/app');
        const info = await App.getInfo();
        if (/-snd$/.test(String((info && info.version) || ''))) {
          await createChannelOnce(PushNotifications, ADMIN_SOUND_CHANNEL);
          localStorage.setItem(ADMIN_SOUND_FLAG, 'done');
        }
      }
    } catch (err) {
      // ফেইল করলে জরুরি নোটিফিকেশন সাধারণ চ্যানেলে আসবে — ভাঙবে না
    }

    // ৩) অ্যাডমিন চ্যানেল — শুধু অ্যাডমিন/মডারেটর যখন অ্যাডমিন পেজ খোলে
    window.addEventListener('smartfeni:admin-ready', async () => {
      try {
        if (localStorage.getItem(ADMIN_CHANNEL_FLAG) === 'done') return;
        await createChannelOnce(PushNotifications, ADMIN_CHANNEL);
        localStorage.setItem(ADMIN_CHANNEL_FLAG, 'done');
      } catch (err) {
        // ফেইল করলে অ্যাডমিন নোটিফিকেশন সাধারণ চ্যানেলে আসবে — ভাঙবে না
      }
    });
  } catch (err) {
    // প্লাগইন না থাকলে (পুরোনো অ্যাপ ভার্সন) বা ফেইল করলে চুপচাপ বাদ — নোটিফিকেশন সাধারণ চ্যানেলে আসবে
  }
}

// ---------------- Offline Banner ----------------
// নেট না থাকলে পেজের উপরে একটা পাতলা বার দেখায়। ওয়েব ও অ্যাপ দুই জায়গাতেই
// কাজ করে (isNativeApp() গার্ড ইচ্ছাকৃতভাবে নেই)। কাস্টমারের ভাষায় লেখা —
// "ক্যাশ", "সার্ভার" এর মতো টেকনিক্যাল শব্দ ব্যবহার করা হয়নি।
const OFFLINE_BANNER_ID = 'sf-offline-banner';

function ensureOfflineBannerEl() {
  let el = document.getElementById(OFFLINE_BANNER_ID);
  if (el) return el;

  el = document.createElement('div');
  el.id = OFFLINE_BANNER_ID;
  el.setAttribute('role', 'status');
  el.textContent = 'ইন্টারনেট নেই — সংযোগ ফিরলে আবার চেষ্টা করুন';
  Object.assign(el.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    right: '0',
    zIndex: '4000', // ড্রয়ার/মডালের চেয়েও ওপরে, সবসময় দেখা যাবে
    padding: 'calc(8px + env(safe-area-inset-top, 0px)) 16px 8px',
    background: '#FFF1E6',
    color: '#7A4A1E',
    fontSize: '0.85rem',
    fontWeight: '600',
    textAlign: 'center',
    borderBottom: '1px solid #F3D9BE',
    transform: 'translateY(-100%)',
    transition: 'transform 0.25s ease',
  });
  document.body.appendChild(el);
  return el;
}

function setOfflineBannerVisible(visible) {
  const el = ensureOfflineBannerEl();
  el.style.transform = visible ? 'translateY(0)' : 'translateY(-100%)';
}

function initOfflineBanner() {
  try {
    setOfflineBannerVisible(!navigator.onLine);
    window.addEventListener('online', () => setOfflineBannerVisible(false));
    window.addEventListener('offline', () => setOfflineBannerVisible(true));
  } catch (err) {
    // ব্যানার দেখানো না গেলেও সাইট স্বাভাবিক চলবে
  }
}

// ---------------- Offline Write Guard ----------------
// অফলাইনে "লেখা"-জাতীয় রিকোয়েস্ট (পোস্ট, লাইক, চ্যাট, চেকআউট, স্ট্যাটাস
// বদল ইত্যাদি) fetch()-এর স্তরেই আটকে দেয়, যাতে নেটওয়ার্ক টাইমআউটের জন্য
// অপেক্ষা করতে না হয় এবং ইউজার সাথে সাথে বুঝতে পারে কেন কাজ হলো না।
// শুধু GET ছাড়া অন্য মেথড, আর নিজের সাইট/Supabase-এর দিকে যাওয়া রিকোয়েস্ট
// আটকায় — অন্য কোনো থার্ড-পার্টি (ফন্ট, স্ক্রিপ্ট) কল অপ্রভাবিত।
// একবারই চালু হয় — দ্বিতীয়বার initOfflineWriteGuard() ডাকা হলেও fetch
// দ্বিতীয়বার wrap হবে না।
let offlineWriteGuardInstalled = false;

function isWriteGuardedUrl(url) {
  try {
    const target = new URL(url, window.location.origin);
    return target.origin === window.location.origin || target.hostname.endsWith('.supabase.co');
  } catch (err) {
    return false;
  }
}

function initOfflineWriteGuard() {
  if (offlineWriteGuardInstalled) return;
  offlineWriteGuardInstalled = true;

  try {
    const originalFetch = window.fetch.bind(window);

    window.fetch = function guardedFetch(input, init) {
      const method = (init?.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase();
      const url = typeof input === 'string' ? input : input?.url || '';

      if (method !== 'GET' && !navigator.onLine && isWriteGuardedUrl(url)) {
        try {
          window.showToast?.('ইন্টারনেট নেই — একটু পরে আবার চেষ্টা করুন', 'error');
        } catch (err) {
          // টোস্ট দেখানো না গেলেও রিকোয়েস্ট আটকাতে সমস্যা নেই
        }
        return Promise.reject(new Error('অফলাইন — রিকোয়েস্ট পাঠানো হয়নি'));
      }

      return originalFetch(input, init);
    };
  } catch (err) {
    // fetch wrap করা না গেলে সাইট স্বাভাবিক চলবে, শুধু guard ছাড়া
  }
}
