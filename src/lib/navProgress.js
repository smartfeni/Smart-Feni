// ============================================================
// Smart Feni — পেজ বদলের লোডিং (ডিসে ২০২৬, SF ok)
//
// সমস্যা: ধীর নেটে কার্ড/লিংকে ট্যাপ করলে পরের পেজ (সার্ভারে তৈরি) আসা পর্যন্ত পুরনো পেজ স্থির থাকে,
// অ্যাপে কোনো প্রোগ্রেস বারও নেই → ইউজার ভাবে ট্যাপ হয়নি।
//
// সমাধান (BaseLayout থেকে initNavProgress() একবার):
//   ১) সাইটের ভেতরের লিংকে ট্যাপ বা যেকোনো পেজ বদল (beforeunload: location.href, অ্যাপের safeNavigate) হলে
//      উপরে পাতলা কমলা প্রোগ্রেস বার।
//   ২) ৪ সেকেন্ডেও পেজ না এলে শেয়ার্ড SFLoading ("লোড হচ্ছে…") আর ট্যাপ করা কার্ড/লিংক ঝাপসা।
//   ৩) পেছনে ফিরলে (pageshow), অ্যাপে ফিরে এলে (visibilitychange) বা ২৫ সেকেন্ডে সব নিজে বন্ধ।
//   ৪) কার্ডে ট্যাপের ইফেক্ট (সামান্য ছোট হয়)।
// বাদ: নতুন ট্যাব, download, tel:/mailto:/wa.me/বাইরের সাইট, একই পেজের #হ্যাশ, Ctrl/Meta ক্লিক,
//       পেজের নিজের হ্যান্ডলার preventDefault করলে (তবে পরে আসল পেজ বদল হলে beforeunload ধরে)।
// ============================================================

const SLOW_MS = 4000;
const MAX_MS = 25000;

let bar = null;
let started = 0;
let slowTimer = 0;
let maxTimer = 0;
let pressedEl = null;
let loadingShown = false;

function ensureUi() {
  if (bar) return;
  const st = document.createElement('style');
  st.textContent =
    '#sf-nav-bar{position:fixed;top:0;left:0;height:3px;width:0;z-index:100000;background:linear-gradient(90deg,#FF8A5B,#FF6B35);box-shadow:0 0 8px rgba(255,107,53,.6);opacity:0;pointer-events:none;transition:width .35s ease,opacity .25s ease}' +
    '#sf-nav-bar.on{opacity:1}' +
    '.sf-nav-pressed{opacity:.55;transition:opacity .2s}' +
    '.sfd-card,.khl-hero,.repair-card,.housing-card,.hs-tile,.hs-now-row,.hs-now-card{-webkit-tap-highlight-color:transparent}' +
    '.sfd-card:active,.khl-hero:active,.repair-card:active,.housing-card:active,.hs-tile:active,.hs-now-row:active,.hs-now-card:active{transform:scale(.98);transition:transform .08s ease}' +
    '@media (prefers-reduced-motion:reduce){#sf-nav-bar{transition:none}.sfd-card:active,.khl-hero:active,.repair-card:active,.housing-card:active,.hs-tile:active,.hs-now-row:active,.hs-now-card:active{transform:none}}';
  document.head.appendChild(st);
  bar = document.createElement('div');
  bar.id = 'sf-nav-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
}

function setWidth(pct) { if (bar) bar.style.width = pct + '%'; }

function start(el) {
  try {
    ensureUi();
    if (el) pressedEl = el;
    if (started) return;
    started = Date.now();
    bar.classList.add('on');
    setWidth(12);
    // ধীরে ধীরে এগোয়, ৯০%-এর বেশি নয় (পেজ এলে পেজটাই বদলে যায়)
    let w = 12;
    const step = () => {
      if (!started) return;
      w = Math.min(90, w + (90 - w) * 0.12);
      setWidth(w);
      setTimeout(step, 400);
    };
    setTimeout(step, 200);
    slowTimer = setTimeout(() => {
      if (!started) return;
      if (pressedEl) pressedEl.classList.add('sf-nav-pressed');
      if (window.SFLoading && typeof window.SFLoading.show === 'function') {
        window.SFLoading.show('লোড হচ্ছে…');
        loadingShown = true;
      }
    }, SLOW_MS);
    maxTimer = setTimeout(stop, MAX_MS);
  } catch (e) {
    // লোডিং না দেখালেও নেভিগেশন চলবে
  }
}

function stop() {
  if (!started) return;
  started = 0;
  clearTimeout(slowTimer);
  clearTimeout(maxTimer);
  if (bar) { bar.classList.remove('on'); setTimeout(() => { if (!started) setWidth(0); }, 260); }
  if (pressedEl) { pressedEl.classList.remove('sf-nav-pressed'); pressedEl = null; }
  if (loadingShown && window.SFLoading && typeof window.SFLoading.hide === 'function') {
    try { window.SFLoading.hide(); } catch (e) { /* ignore */ }
  }
  loadingShown = false;
}

function eligibleLink(e) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
  if (!a) return null;
  if (a.hasAttribute('download')) return null;
  const tgt = (a.getAttribute('target') || '').toLowerCase();
  if (tgt && tgt !== '_self') return null;
  if (a.dataset.navLoader === 'off') return null;
  let url;
  try { url = new URL(a.href, location.href); } catch (err) { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.origin !== location.origin) return null;
  // একই পেজের শুধু #হ্যাশ বদল
  if (url.pathname === location.pathname && url.search === location.search && url.hash) return null;
  if (/\.(pdf|apk|aab|zip|jpe?g|png|webp|gif|mp4)$/i.test(url.pathname)) return null;
  return a;
}

export function initNavProgress() {
  if (typeof window === 'undefined' || window.__sfNavProgressInit) return;
  window.__sfNavProgressInit = true;

  // ক্যাপচারে লিংক ধরি, তবে পেজের হ্যান্ডলার preventDefault করলে (মডাল/নিজের নেভিগেশন) এখানে কিছু নয়
  document.addEventListener('click', (e) => {
    const a = eligibleLink(e);
    if (!a) return;
    setTimeout(() => { if (!e.defaultPrevented) start(a.closest('.sfd-card, .khl-hero, .repair-card, .housing-card, .hs-tile, .hs-now-row, .hs-now-card') || a); }, 0);
  }, true);

  // location.href / অ্যাপের safeNavigate / ফর্ম সাবমিট — আসল পেজ বদলের মুহূর্ত
  window.addEventListener('beforeunload', () => start(null));

  // পেছনে ফেরা (bfcache) বা বাইরের অ্যাপ (WhatsApp/কল) থেকে ফেরা
  window.addEventListener('pageshow', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && started && Date.now() - started > 1000) stop();
  });

  window.SFNavProgress = { start, stop };
}
