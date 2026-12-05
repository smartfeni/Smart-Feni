// path: src/lib/proPushBanner.js
// ============================================================
// Pro (সব রোল): নোটিফিকেশন বন্ধ থাকলে নিচে একটা ছোট ব্যানার — নতুন কাজ/অর্ডার/সিরিয়ালের খবর মিস না হয়।
// সাধারণ অনুমতি-প্রম্পট (NotificationPermissionPrompt) "পরে করব"-র পর ৭ দিন চুপ থাকে, আর ব্লক হলে কিছু বলে না;
// Pro-তে কাজের খবর জরুরি বলে এখানে:
//   - অনুমতি চাওয়া যায় (ওয়েব 'default' / অ্যাপ 'prompt') → "চালু করুন" বাটন (subscribeToPush)
//   - ব্লক ('denied') → কীভাবে সেটিংস থেকে চালু করবেন তার এক লাইন
//   - "পরে" চাপলে ১ দিন চুপ (ব্লকের ক্ষেত্রে ৩ দিন)
// সাধারণ প্রম্পটের মোডাল খোলা থাকলে ব্যানার অপেক্ষা করে (একসাথে দুটো নয়)।
// শুধু লগইন থাকলে। ব্রাউজারে পুশ সাপোর্ট না থাকলে (যেমন iPhone Safari) কিছু দেখায় না।
// ============================================================
import { supabase } from './supabase.js';
import { subscribeToPush, getPushPermissionState, isPushSupported } from './push.js';
import { isNativeApp } from './native-bridge.js';

const SNOOZE_KEY = 'sf_pro_push_snooze_until';
const DAY = 86400000;

async function permState() {
  if (isNativeApp()) {
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      const p = await PushNotifications.checkPermissions();
      if (p.receive === 'granted') return 'granted';
      if (p.receive === 'denied') return 'denied';
      return 'default';
    } catch (_) {
      return getPushPermissionState();
    }
  }
  if (!isPushSupported()) return 'unsupported';
  return getPushPermissionState();
}

function snoozed() {
  try { return Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now(); } catch (_) { return false; }
}
function snooze(ms) {
  try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + ms)); } catch (_) {}
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function build(state) {
  const box = el('div', 'ppb');
  box.setAttribute('role', 'status');
  const ic = el('span', 'ppb-ic');
  ic.appendChild(el('i', 'fas fa-bell-slash'));
  const txt = el('div', 'ppb-txt');
  txt.appendChild(el('b', '', 'নোটিফিকেশন বন্ধ আছে'));
  txt.appendChild(el('span', '', state === 'denied'
    ? (isNativeApp()
      ? 'নতুন কাজের খবর পেতে ফোনের Settings > Apps > Smart Feni Pro > Notifications চালু করুন।'
      : 'নতুন কাজের খবর পেতে ব্রাউজারের ঠিকানার পাশের তালা চিহ্নে চেপে Notifications চালু করুন।')
    : 'চালু করলে নতুন কাজ/অর্ডার এলেই জানতে পারবেন, অ্যাপ বন্ধ থাকলেও।'));
  const btns = el('div', 'ppb-btns');
  const later = el('button', 'ppb-later', state === 'denied' ? 'বুঝেছি' : 'পরে');
  later.type = 'button';
  btns.appendChild(later);
  let on = null;
  if (state !== 'denied') {
    on = el('button', 'ppb-on', 'চালু করুন');
    on.type = 'button';
    btns.appendChild(on);
  }
  box.append(ic, txt, btns);
  return { box, later, on };
}

// hasRole: রোল না থাকলে ("Pro ভূমিকা নেই") ব্যানার দেখানোর মানে নেই — কলার async চেক দেয়
export async function initProPushBanner(hasRole) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || snoozed()) return;
    const state = await permState();
    if (state === 'granted' || state === 'unsupported') return;
    if (typeof hasRole === 'function' && !(await hasRole())) return;

    const { box, later, on } = build(state);
    later.addEventListener('click', () => { snooze(state === 'denied' ? 3 * DAY : DAY); box.remove(); });
    if (on) {
      on.addEventListener('click', async () => {
        on.disabled = true;
        on.textContent = 'একটু অপেক্ষা…';
        const r = await subscribeToPush();
        if (r && r.success) {
          box.remove();
          if (window.showToast) window.showToast('নোটিফিকেশন চালু হয়েছে ✓', 'success');
          return;
        }
        on.disabled = false;
        on.textContent = 'চালু করুন';
        if (r && r.permission === 'denied') {
          box.remove();
          if (window.showToast) window.showToast('অনুমতি দেওয়া হয়নি। পরে সেটিংস থেকে চালু করতে পারবেন', 'error');
          snooze(3 * DAY);
        } else if (window.showToast) {
          window.showToast('চালু করা যায়নি, আবার চেষ্টা করুন', 'error');
        }
      });
    }

    // সাধারণ প্রম্পট আগে দেখানোর সুযোগ পায় (২.৫ সেকেন্ড); সেটা খোলা থাকলে অপেক্ষা
    let tries = 0;
    const show = async () => {
      if (document.querySelector('#npOverlay.open')) { if (++tries < 40) setTimeout(show, 3000); return; }
      // এর মধ্যে চালু হয়ে গেলে আর দরকার নেই
      if ((await permState()) === 'granted') return;
      document.body.appendChild(box);
    };
    setTimeout(show, 4000);
  } catch (_) {
    /* ব্যানার না এলেও কাজ চলবে */
  }
}
