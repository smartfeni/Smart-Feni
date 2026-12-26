// ============================================================
// ফাইল: public/sw.js
// ফাংশন: Service Worker — PWA/TWA প্রয়োজনীয়তা পূরণ করে +
//         Push Notification হ্যান্ডলিং + অফলাইন ক্যাশ (Phase 4)
// আপডেট: push event এ 4-tier priority সিস্টেম (urgent/high/
//         normal/low) — প্রতিটার আলাদা vibration pattern ও
//         requireInteraction বিহেভিয়ার। Blood Request/Response
//         urgent priority কিন্তু requireInteraction=false
//         (voluntary action, জোর করে থাকবে না)।
// বাগফিক্স: আগে fetch হ্যান্ডলার নেট ফেইলে খালি ক্যাশ ফেরত দিত (কিছুই না),
//         ফলে ইন্টারনেট থাকা অবস্থাতেও "net::ERR_FAILED" আসত। এখন সঠিক
//         ফলব্যাক (নিচে দেখুন) — কখনো খালি রেসপন্স ফেরত যায় না।
//
// আপডেট (O1+O2, অফলাইন ক্যাশ):
//   ১) স্ট্যাটিক (JS/CSS/ফন্ট/আইকন) → cache-first
//   ২) হোমপেজ (/) → ডিসে ২০২৬ থেকে বাকি পেজের মতো network-first। আগে stale-while-revalidate ছিল:
//      ডেপ্লয়ের পর পুরনো HTML মুছে যাওয়া পুরনো JS খুঁজত → লগইন বাটনসহ পেজের কোড চলত না।
//   ৩) অন্যান্য পাবলিক পেজ → network-first (৪ সেকেন্ড টাইমআউট), না পেলে ক্যাশ
//   ৪) Supabase ছবি (listing-images) → stale-while-revalidate, সর্বোচ্চ ৬০টা
//   ৫) কখনো ক্যাশ নয়: /api/, /admin, /cart, /checkout, /my-, /profile,
//      /reset-password, GET ছাড়া অন্য মেথড, Supabase-এর ডাটাবেস/auth কল
//   ৬) কিছুই না পেলে (প্রথমবার অফলাইনে) → offline.html (O2)
//   ৭) install এ আগে থেকে ক্যাশ (O3+O5): emergency, doctor-directory,
//      blood ল্যান্ডিং + ৮টা ব্লাড গ্রুপের ডোনার তালিকা পেজ (সার্ভার-রেন্ডার,
//      তাই HTML ক্যাশ করাই যথেষ্ট — আলাদা ডেটা-ক্যাশ লাগে না) — অফলাইনে
//      সবচেয়ে বেশি দরকার, tel: লিংক নেট ছাড়াও কাজ করে
// ============================================================
const HOME_CACHE_NAME = "smartfeni-home-v1";
const HOME_MAX_AGE_MS = 24 * 60 * 60 * 1000; // এর চেয়ে পুরনো সেভ করা হোম দেখানো হয় না
const HOME_TIME_HEADER = "x-sf-saved-at";
const CACHE_NAME = "smartfeni-v6"; // v6 (ডিসে ২০২৬): পুরনো হোমপেজ HTML ক্যাশ মুছতে
// স্ট্যাটিক অ্যাসেট (JS/CSS/ফন্ট/আইকন) আলাদা ক্যাশে, সর্বোচ্চ সংখ্যা বাঁধা (অডিট P2, ১৯ নভে ২০২৬):
// আগে প্রতি ডেপ্লয়ের হ্যাশ করা ফাইল CACHE_NAME-এ জমত, কখনো মুছত না → ফোনের স্টোরেজ বাড়ত।
// সীমা বড় রাখা হয়েছে যাতে SWR-এ দেখানো শেষ শেলের অ্যাসেট মুছে না যায়।
const STATIC_CACHE_NAME = "smartfeni-static-v1";
const MAX_STATIC_ITEMS = 250;
const IMAGE_CACHE_NAME = "smartfeni-images-v1";
const MAX_IMAGE_CACHE_ITEMS = 60;
const NETWORK_TIMEOUT_MS = 4000;
const OFFLINE_URL = "/offline.html";

// Pro অ্যাপের পেজ (/pro, /pro/...): stale-while-revalidate — অ্যাপ খুললে শেষবারের শেল সাথে সাথে।
// (/pro-app ডাউনলোড পেজ এর বাইরে; পেজগুলো সার্ভারে ইউজারের কিছু পড়ে না, ডেটা ক্লায়েন্ট থেকে আসে)
const PRO_CACHE_NAME = "smartfeni-pro-v1";
const MAX_PRO_PAGES = 40;
function isProPage(pathname) {
  return pathname === "/pro" || pathname.startsWith("/pro/");
}

// এই পাথের নেভিগেশন কখনো ক্যাশ হবে না বা ক্যাশ থেকে ফেরত যাবে না —
// সংবেদনশীল/ব্যক্তিগত/লেনদেন-সম্পর্কিত পেজ
const NEVER_CACHE_PATH_PREFIXES = [
  "/api/", "/admin", "/console", "/cart", "/checkout", "/my-listings", "/my-orders",
  "/my-shop", "/my-club", "/profile", "/reset-password", "/become-a-shop-owner",
  "/services/blood/",
];

// হোমপেজের মতো stale-while-revalidate (সাথে সাথে ক্যাশ, ব্যাকগ্রাউন্ডে আপডেট)
const SWR_PATHS = new Set([]); // ডিসে ২০২৬: "/" বাদ — ডেপ্লয়ের পর পুরনো HTML + মুছে যাওয়া JS সমস্যা

function isNeverCachePath(pathname) {
  return NEVER_CACHE_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_astro/") ||
    pathname.startsWith("/fonts/") ||
    pathname.startsWith("/categories/") ||
    /\.(?:js|css|woff2?|ttf|ico)$/.test(pathname)
  );
}

function isSupabaseImage(url) {
  return (
    (url.hostname.endsWith(".supabase.co") && url.pathname.includes("/storage/v1/object/public/listing-images/")) ||
    url.hostname === "img.smartfeni.com"
  );
}

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxItems) return;
  // সবচেয়ে পুরোনো এন্ট্রি (keys[0]) আগে মুছবে
  for (let i = 0; i < keys.length - maxItems; i++) {
    await cache.delete(keys[i]);
  }
}

function timeoutPromise(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

// cache-first: ক্যাশে থাকলে সরাসরি, নাহলে নেট থেকে এনে ক্যাশে রাখা
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    // ডেপ্লয়ের পর পুরনো বান্ডেল না পাওয়া গেলে সেভ করা হোম ফেলে দাও, রিলোডে নতুন হোম আসবে
    if (response && response.status === 404 && new URL(request.url).pathname.startsWith("/_astro/")) {
      await caches.delete(HOME_CACHE_NAME);
    }
    if (response && response.ok) {
      const cache = await caches.open(STATIC_CACHE_NAME);
      cache.put(request, response.clone()).then(() => trimCache(STATIC_CACHE_NAME, MAX_STATIC_ITEMS)).catch(() => {});
    }
    return response;
  } catch (err) {
    return cached || Response.error();
  }
}

// stale-while-revalidate: ক্যাশ থাকলে সাথে সাথে সেটা, ব্যাকগ্রাউন্ডে রিফ্রেশ
async function staleWhileRevalidate(request, cacheName = CACHE_NAME) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkFetch = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) {
    networkFetch; // ব্যাকগ্রাউন্ডে চলতে দাও, অপেক্ষা করি না
    return cached;
  }

  const fresh = await networkFetch;
  return fresh || Response.error();
}

// network-first with timeout: আগে নেট (সময়সীমাসহ), না পেলে ক্যাশ, তাও না পেলে offline.html
// navigation preload: সার্ভিস ওয়ার্কার চালু হতে হতেই ব্রাউজার পেজ আনা শুরু করে
async function navigationFetch(event) {
  const preloaded = await event.preloadResponse;
  return preloaded || fetch(event.request);
}

// হোমের HTML যে /_astro/ ফাইলগুলো চায় সেগুলো সেভ হওয়ার পরই HTML সেভ হয়
async function saveHome(response) {
  if (!response || !response.ok || response.redirected) return;
  const html = await response.text();
  const assets = [...new Set(html.match(/\/_astro\/[A-Za-z0-9_.@-]+\.(?:js|css)/g) || [])];
  const staticCache = await caches.open(STATIC_CACHE_NAME);
  await Promise.all(assets.map(async (path) => {
    if (!(await staticCache.match(path))) await staticCache.add(path);
  }));
  const headers = new Headers(response.headers);
  headers.set(HOME_TIME_HEADER, String(Date.now()));
  const home = await caches.open(HOME_CACHE_NAME);
  await home.put("/", new Response(html, { status: 200, headers }));
}

async function homePage(event) {
  const home = await caches.open(HOME_CACHE_NAME);
  const cached = await home.match("/");
  const network = navigationFetch(event);
  event.waitUntil(network.then((r) => saveHome(r.clone())).catch(() => {}));
  if (cached && Date.now() - Number(cached.headers.get(HOME_TIME_HEADER)) < HOME_MAX_AGE_MS) return cached;
  try {
    return await Promise.race([network, timeoutPromise(NETWORK_TIMEOUT_MS)]);
  } catch (err) {
    return cached || (await caches.match(OFFLINE_URL)) || Response.error();
  }
}

async function networkFirstWithTimeout(event) {
  const request = event.request;
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await Promise.race([navigationFetch(event), timeoutPromise(NETWORK_TIMEOUT_MS)]);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    const offline = await caches.match(OFFLINE_URL);
    return offline || Response.error();
  }
}

// Pro পেজ: নেট-আগে (২.৫ সেকেন্ড টাইমআউট), না পেলে ক্যাশ। (শুধু ক্যাশ-আগে করলে নতুন ডেপ্লয়ের পরে পুরনো শেল
// মুছে যাওয়া পুরনো JS খুঁজে লোডিংয়ে আটকে যেত।) শুধু সরাসরি (redirect ছাড়া) সফল রেসপন্স ক্যাশ হয়।
async function proPageSWR(event) {
  const request = event.request;
  const cache = await caches.open(PRO_CACHE_NAME);
  try {
    const response = await Promise.race([navigationFetch(event), timeoutPromise(2500)]);
    if (response && response.ok && !response.redirected) {
      cache.put(request, response.clone()).then(() => trimCache(PRO_CACHE_NAME, MAX_PRO_PAGES)).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    try { return await fetch(request); } catch (e2) { /* নেট নেই */ }
    const offline = await caches.match(OFFLINE_URL);
    return offline || Response.error();
  }
}

// O3: গুরুত্বপূর্ণ পেজ — অফলাইনে সবচেয়ে বেশি দরকার পড়তে পারে
// (ইমার্জেন্সি নম্বর, ডাক্তার/হাসপাতাল তালিকা, ব্লাড ডোনার — tel: লিংক নেট
// ছাড়াও কাজ করে)। প্রতিটা আলাদাভাবে try করা হয়, একটা ব্যর্থ হলেও বাকিগুলো
// ও install থেমে যাবে না।
const PRECACHE_PAGES = [
  "/services/emergency",
  "/services/doctor-directory",
  "/services/blood",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.add(OFFLINE_URL).catch(() => {});
      await Promise.all(PRECACHE_PAGES.map((url) => cache.add(url).catch(() => {})));
      // হোমপেজের ক্যাটাগরি ছবি আগেই ক্যাশে (v নম্বর CategoryGrid.astro-র সাথে মিলিয়ে রাখো)
      const CAT_SLUGS = ["blood","car-rental","clubs","courier","doctor-directory","health","housing","job","local-ride","online-shop","recycle","repair","ride","sports","tuition"];
      await Promise.all(CAT_SLUGS.map((s) => cache.add("/categories/" + s + ".webp?v=1").catch(() => {})));
    })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== HOME_CACHE_NAME && key !== CACHE_NAME && key !== STATIC_CACHE_NAME && key !== PRO_CACHE_NAME && key !== IMAGE_CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  if (self.registration.navigationPreload) {
    event.waitUntil(self.registration.navigationPreload.enable().catch(() => {}));
  }
  self.clients.claim();
});

// ---------------- Navigation / Static / Image Fetch Handling ----------------
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // POST/PUT/DELETE কখনো ক্যাশ নয়

  const url = new URL(request.url);
  if (url.origin !== self.location.origin && !isSupabaseImage(url)) return; // অন্য কোনো থার্ড-পার্টি ডোমেইন ছোঁয়া হবে না

  // পেজ নেভিগেশন
  if (request.mode === "navigate") {
    // ক্যাশ নয়, তবে preload-করা রেসপন্সটাই দিতে হবে, নাহলে রিকোয়েস্ট দুইবার যায়
    if (isNeverCachePath(url.pathname)) {
      event.respondWith(navigationFetch(event));
      return;
    }
    if (url.pathname === "/" && !url.search) {
      event.respondWith(homePage(event));
      return;
    }
    if (isProPage(url.pathname)) {
      event.respondWith(proPageSWR(event));
      return;
    }
    if (SWR_PATHS.has(url.pathname)) {
      event.respondWith(staleWhileRevalidate(request));
    } else {
      event.respondWith(networkFirstWithTimeout(event));
    }
    return;
  }

  // Supabase এর পাবলিক লিস্টিং ছবি
  if (isSupabaseImage(url)) {
    event.respondWith(
      staleWhileRevalidate(request, IMAGE_CACHE_NAME).then((response) => {
        trimCache(IMAGE_CACHE_NAME, MAX_IMAGE_CACHE_ITEMS);
        return response;
      })
    );
    return;
  }

  // স্ট্যাটিক অ্যাসেট (নিজের ডোমেইনের)
  if (url.origin === self.location.origin && isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // বাকি সব (API, ডাটাবেস কল ইত্যাদি) — সরাসরি নেট, ছোঁয়া হবে না
});

// ============================================================
// PUSH NOTIFICATION HANDLING
// ============================================================

// প্রতিটা ক্যাটাগরির জন্য priority বিহেভিয়ার ম্যাপিং
// (সার্ভার থেকে category না পাঠালেও ডিফল্ট normal ধরে নেওয়া হবে)
const NOTIFICATION_BEHAVIOR = {
  blood_request:   { vibrate: [300, 100, 300, 100, 300], requireInteraction: false },
  blood_response:  { vibrate: [300, 100, 300, 100, 300], requireInteraction: false },
  rider_offer:     { vibrate: [250, 100, 250],            requireInteraction: true  },
  shop_order:      { vibrate: [250, 100, 250],            requireInteraction: true  },
  delivery_hero:   { vibrate: [200, 100, 200],             requireInteraction: false },
  listing_status:  { vibrate: [100],                        requireInteraction: false },
  message:         { vibrate: [100],                        requireInteraction: false },
  promo:           { vibrate: [50],                          requireInteraction: false },
  system:          { vibrate: [100],                        requireInteraction: false },
};

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch (e) {
    // যদি JSON পার্স ফেইল করে, প্লেইন টেক্সট হিসেবে ধরে নেওয়া
    payload = { title: "স্মার্ট ফেনী", body: event.data.text() };
  }

  const category = payload.category || "system";
  const behavior = NOTIFICATION_BEHAVIOR[category] || NOTIFICATION_BEHAVIOR.system;

  const title = payload.title || "স্মার্ট ফেনী";
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icon-192.png",
    badge: "/icon-192.png",
    image: payload.image_url || undefined, // বড় ছবি দেখাতে (promo/blood request)
    data: {
      action_url: payload.action_url || "/",
      notification_id: payload.notification_id || null,
      alert_id: category === "listing_alert" ? payload.related_entity_id || null : null,
    },
    tag: category, // একই ক্যাটাগরির নোটিফিকেশন স্ট্যাক হবে
    renotify: true,
    requireInteraction: behavior.requireInteraction,
    vibrate: behavior.vibrate,
  };

  // নতুন পোস্টের খবর (listing_alert): পুশেই "দেখুন" ও "আর জানাবেন না" বাটন (SF ১৮ ডিসে)
  if (category === "listing_alert" && options.data.alert_id) {
    options.actions = [
      { action: "view", title: "দেখুন" },
      { action: "alert_off", title: "আর জানাবেন না" },
    ];
    options.tag = "listing_alert_" + (payload.notification_id || Date.now());
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

// নোটিফিকেশনে ট্যাপ করলে সরাসরি সেই নির্দিষ্ট মেসেজের ফুল-স্ক্রিন
// ডিটেইল ভিউ খোলা — হোমপেজে গিয়ে আবার বেল আইকনে ক্লিক করার
// দরকার নাই। notification_id থাকলে ?notif= প্যারামিটার যোগ করে
// দেওয়া হচ্ছে, NotificationDrawer.astro এটা পড়ে অটো-ওপেন করবে।
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const notificationId = event.notification.data?.notification_id;
  let actionUrl = event.notification.data?.action_url || "/";
  // "আর জানাবেন না": /my-alerts?off=<id> খুললে সেই খবর বন্ধ হয় (লগইন সেশন দিয়ে)
  const alertId = event.notification.data?.alert_id;
  if (event.action === "alert_off" && alertId && /^[0-9a-f-]{36}$/i.test(alertId)) {
    actionUrl = "/my-alerts?off=" + alertId;
  }

  // action_url-এর নিজের query (?id=, ?tab=, ?open=) রেখে notif যোগ — আগে ? এর পরের সব মুছে যেত,
  // তাই /ride/trip?id=... খুললে id হারিয়ে লোকাল রাইডের প্রথম পেজে চলে যেত (২৭ নভে ২০২৬ ফিক্স)
  let targetUrl = actionUrl;
  if (notificationId && event.action !== "alert_off") {
    try {
      const u = new URL(actionUrl, self.location.origin);
      u.searchParams.set("notif", notificationId);
      targetUrl = u.origin === self.location.origin ? u.pathname + u.search + u.hash : actionUrl;
    } catch (_) {
      targetUrl = `${actionUrl}${actionUrl.includes("?") ? "&" : "?"}notif=${notificationId}`;
    }
  }

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      // অ্যাপ ইতিমধ্যে খোলা থাকলে সেই ট্যাবেই নেভিগেট করা, নতুন ট্যাব না খুলে
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      // অ্যাপ খোলা না থাকলে নতুন উইন্ডোতে খোলা
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
