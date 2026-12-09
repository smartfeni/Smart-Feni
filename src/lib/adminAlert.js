// path: src/lib/adminAlert.js
// ============================================================
// Smart Feni Admin (/console) — কনসোল খোলা অবস্থায় জরুরি নোটিফিকেশনের শব্দ
// কেন: অ্যাপ খোলা থাকলে Android সিস্টেম নোটিফিকেশন (ও চ্যানেলের শব্দ) দেখায় না,
//      তাই consoleApp.js-এর রিয়েলটাইম সাবস্ক্রিপশন থেকে এখানকার playAdminAlert() ডাকা হয়।
//      ব্রাউজারে কনসোল খোলা থাকলেও একই কাজ করে।
// কী করে: শব্দ বাজায় (/admin-alert.mp3 = admin-assets/admin_alert.mp3-এর কপি),
//         ফোন কাঁপায়, ওপরে ব্যানার দেখায় (ট্যাপ করলে ওই কনসোল পেজে যায়)।
// কোনটা জরুরি: শুধু যেখানে সাথে সাথে কাজ দরকার (নতুন ডেলিভারি রিকোয়েস্ট, ডিসপিউট,
//   Messenger-এ মানুষ লাগবে বা নতুন অর্ডার, অগ্রিম যাচাই বাকি/মেলেনি, রাইডারের দাম বদল,
//   রাইডার অর্ডার ছাড়তে চান, অর্ডারের চ্যাটে মেসেজ)। আবেদন, লিস্টিং, সারাংশ, এরর ইত্যাদিতে নয়।
// ⚠️ লেখা দেখে চেনা হয় — DB-র নোটিফিকেশন-টেক্সট বদলালে এই রেজেক্স ও
//    src/pages/api/push/send.ts-এর ADMIN_ALERT_TEXT_RE একসাথে ঠিক করুন।
// শব্দ বদলাতে: admin-assets/admin_alert.mp3 ও public/admin-alert.mp3 দুটোই (চ্যানেল নোট native-bridge.js-এ)।
// ইউজারের/ডাটাবেসের লেখা শুধু textContent দিয়ে বসে।
// ============================================================

export const ADMIN_ALERT_TEXT_RE = /(নতুন ডেলিভারি রিকোয়েস্ট #|ডিসপিউট খোলা হয়েছে|নতুন ডিসপিউট রিপোর্ট|Messenger: .*কথা বলা দরকার|Messenger থেকে নতুন অর্ডার|অগ্রিম পেমেন্ট, যাচাই বাকি|অগ্রিম "মেলেনি"|বদলে ৳\S* চেয়েছেন|ছাড়তে চান|💬 অর্ডার #(?:SFD|FB)-|কোনো ড্রাইভার পাননি|ট্রিপ ছেড়েছেন)/;

export function isAdminAlertNotif(row) {
  return !!row && ADMIN_ALERT_TEXT_RE.test(String(row.message || ''));
}

const SOUND_URL = '/admin-alert.mp3';
const BANNER_ID = 'sf-admin-alert-banner';
const BANNER_MS = 7000;

let audio = null;
let primed = false;
let hideTimer = null;

function getAudio() {
  if (!audio) {
    audio = new Audio(SOUND_URL);
    audio.preload = 'auto';
  }
  return audio;
}

// অটোপ্লে আটকালে: প্রথম ট্যাচে নিঃশব্দে একবার চালিয়ে "আনলক" করে রাখা
export function primeAdminAlert() {
  if (primed || typeof document === 'undefined') return;
  primed = true;
  const unlock = () => {
    document.removeEventListener('pointerdown', unlock, true);
    try {
      const a = getAudio();
      if (!a.paused) return;
      a.muted = true;
      const p = a.play();
      const done = () => { try { a.pause(); a.currentTime = 0; } catch (_) { /* উপেক্ষা */ } a.muted = false; };
      if (p && p.then) p.then(done).catch(() => { a.muted = false; });
      else done();
    } catch (_) { /* উপেক্ষা */ }
  };
  document.addEventListener('pointerdown', unlock, true);
}

function hideBanner() {
  const el = document.getElementById(BANNER_ID);
  if (el) el.style.transform = 'translateY(-160%)';
}

// শুধু নিজের সাইটের /console বা /admin পাথ (পুরনো /admin পাথ middleware /console-এ পাঠায়)
function consoleTarget(actionUrl) {
  try {
    const u = new URL(String(actionUrl || ''), window.location.origin);
    if (u.origin !== window.location.origin) return '/console/inbox';
    if (!/^\/(console|admin)(?:[/?#]|$)/.test(u.pathname)) return '/console/inbox';
    return u.pathname + u.search + u.hash;
  } catch (_) {
    return '/console/inbox';
  }
}

function showBanner(row) {
  let el = document.getElementById(BANNER_ID);
  if (!el) {
    el = document.createElement('button');
    el.id = BANNER_ID;
    el.type = 'button';
    el.setAttribute('role', 'alert');
    Object.assign(el.style, {
      position: 'fixed',
      top: 'calc(8px + env(safe-area-inset-top, 0px))',
      left: '10px',
      right: '10px',
      zIndex: '4001',
      display: 'block',
      textAlign: 'left',
      padding: '12px 14px',
      background: '#1B2A4A',
      color: '#fff',
      border: '0',
      borderBottom: '3px solid #FF6B35',
      borderRadius: '14px',
      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.3)',
      fontSize: '0.92rem',
      fontWeight: '600',
      lineHeight: '1.4',
      fontFamily: 'inherit',
      cursor: 'pointer',
      transform: 'translateY(-160%)',
      transition: 'transform 0.25s ease',
    });
    document.body.appendChild(el);
  }
  el.textContent = '🔔 ' + String((row && row.message) || 'নতুন নোটিফিকেশন');
  el.onclick = () => {
    hideBanner();
    const t = consoleTarget(row && row.action_url);
    try {
      const u = new URL(t, window.location.origin);
      if (row && row.id) u.searchParams.set('notif', row.id);
      window.location.href = u.pathname + u.search + u.hash;
    } catch (_) {
      window.location.href = t;
    }
  };
  requestAnimationFrame(() => { el.style.transform = 'translateY(0)'; });
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hideBanner, BANNER_MS);
}

// row = user_notifications-এর নতুন রো (id, message, action_url ...)
export function playAdminAlert(row) {
  try { showBanner(row); } catch (_) { /* ব্যানার না দেখালেও শব্দ বাজবে */ }
  try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (_) { /* উপেক্ষা */ }
  try {
    const a = getAudio();
    if (!a.paused) return; // এখনো বাজছে — ওভারল্যাপ নয়
    a.muted = false;
    a.currentTime = 0;
    const p = a.play();
    if (p && p.catch) p.catch(() => { /* অটোপ্লে আটকালে ব্যানার ও কাঁপুনি তো আছেই */ });
  } catch (_) { /* উপেক্ষা */ }
}
