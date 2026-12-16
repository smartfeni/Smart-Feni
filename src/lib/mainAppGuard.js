// ============================================================
// মেইন অ্যাপে Pro/অ্যাডমিনের পাতা আটকানো (SF, ১৬ ডিসে ২০২৬)
// শুধু মেইন নেটিভ অ্যাপে (Capacitor, Pro/Admin অ্যাপ নয়)। ব্রাউজারে /pro ও /console আগের মতোই পুরো চলে।
// ১) পাতা খুললে: /pro, /console, /admin, পুরনো রোলের পথ (APP_SCOPED_URL_RE) → বার্তা + হোম।
// ২) লিংকে চাপলে: ওই পথের লিংক আটকে বার্তা।
// ৩) push ট্যাপ: native-bridge.js আগেই '/?scoped=<পথ>' বানায়, এখানে বার্তা দেখায়।
// বার্তা: Pro হলে "Pro অ্যাপে খুলুন" + /pro-app বাটন; অ্যাডমিন হলে "অ্যাডমিন অ্যাপে খুলুন"।
// ============================================================
import { isNativeApp } from './native-bridge.js';
import { isProApp, isAdminApp, APP_SCOPED_URL_RE } from './proApp.js';

const ADMIN_RE = /^\/(admin|console)(?:[/?#]|$)/;

async function isMainNative() {
  try {
    if (!isNativeApp()) return false;
    if (await isProApp()) return false;
    if (await isAdminApp()) return false;
    return true;
  } catch (_) { return false; }
}

function showBlocked(path, leave) {
  const admin = ADMIN_RE.test(path);
  if (document.getElementById('sfScopedBlock')) return;
  const ov = document.createElement('div');
  ov.id = 'sfScopedBlock';
  ov.setAttribute('role', 'alertdialog');
  ov.style.cssText = 'position:fixed;inset:0;z-index:100001;background:rgba(27,42,74,.55);display:flex;align-items:flex-end;justify-content:center;font-family:"Hind Siliguri",system-ui,sans-serif;';
  const box = document.createElement('div');
  box.style.cssText = 'background:#fff;width:100%;max-width:520px;border-radius:24px 24px 0 0;padding:22px 18px calc(18px + env(safe-area-inset-bottom));text-align:center;color:#1B2A4A;box-sizing:border-box;';
  const ic = document.createElement('div');
  ic.style.cssText = 'width:64px;height:64px;margin:0 auto 10px;border-radius:20px;background:#FFF1E9;color:#FF6B35;display:flex;align-items:center;justify-content:center;font-size:26px;';
  const i = document.createElement('i'); i.className = 'fas ' + (admin ? 'fa-user-shield' : 'fa-briefcase'); ic.appendChild(i);
  const h = document.createElement('h3'); h.style.cssText = 'margin:0 0 6px;font-size:19px;';
  h.textContent = admin ? 'এটা অ্যাডমিন অ্যাপের পাতা' : 'এটা Smart Feni Pro অ্যাপের কাজ';
  const p = document.createElement('p'); p.style.cssText = 'margin:0 0 14px;font-size:14px;line-height:1.6;color:#5B6478;';
  p.textContent = admin ? 'এই কাজটা অ্যাডমিন অ্যাপে খুলুন।' : 'ক্লাব, দোকান, রাইডার, ড্রাইভার ও হিরোর কাজ Smart Feni Pro অ্যাপে হয়। Pro অ্যাপে খুলুন।';
  box.append(ic, h, p);
  if (!admin) {
    const a = document.createElement('a');
    a.href = '/pro-app';
    a.textContent = 'Pro অ্যাপ পান';
    a.style.cssText = 'display:flex;align-items:center;justify-content:center;min-height:52px;border-radius:16px;background:#FF6B35;color:#fff;font-weight:700;font-size:16px;text-decoration:none;';
    box.appendChild(a);
  }
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = leave ? 'হোমে যান' : 'ঠিক আছে';
  b.style.cssText = 'width:100%;min-height:50px;margin-top:10px;border:1.5px solid #E3E7EE;border-radius:16px;background:#fff;color:#3B4458;font:inherit;font-size:15.5px;font-weight:700;cursor:pointer;';
  b.addEventListener('click', () => { if (leave) location.replace('/'); else ov.remove(); });
  box.appendChild(b);
  ov.appendChild(box);
  if (!leave) ov.addEventListener('click', (e) => { if (e.target === ov) ov.remove(); });
  document.body.appendChild(ov);
}

export async function initMainAppGuard() {
  if (!(await isMainNative())) return;
  const path = location.pathname;
  // ১) সরাসরি খোলা পাতা
  if (APP_SCOPED_URL_RE.test(path)) { showBlocked(path, true); return; }
  // ৩) push ট্যাপ থেকে
  try {
    const sc = new URLSearchParams(location.search).get('scoped');
    if (sc) {
      showBlocked(sc, false);
      const u = new URL(location.href); u.searchParams.delete('scoped');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    }
  } catch (_) { /* উপেক্ষা */ }
  // ২) লিংকে চাপ
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    let u;
    try { u = new URL(a.getAttribute('href'), location.origin); } catch (_) { return; }
    if (u.origin !== location.origin || !APP_SCOPED_URL_RE.test(u.pathname)) return;
    e.preventDefault();
    e.stopPropagation();
    showBlocked(u.pathname, false);
  }, true);
}
