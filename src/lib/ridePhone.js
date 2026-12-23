// লোকাল রাইডের ফোন গেট: প্রোফাইলে বৈধ বাংলাদেশি নাম্বার না থাকলে বক্সে নিয়ে profiles.contact_phone-এ রাখে।
// profiles.phone লগইন পরিচয়, তাই এখান থেকে বদলায় না।
import { supabase } from './supabase.js';

export function bdPhone(v) {
  const s = String(v || '')
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[\s-]/g, '')
    .replace(/^\+?88/, '');
  return /^01[3-9]\d{8}$/.test(s) ? s : '';
}

// দেখানোর নাম্বার: প্রোফাইলেরটা বৈধ হলে সেটাই, না হলে রাইডের জন্য দেওয়া নাম্বার
export function ridePhone(p) {
  if (!p) return '';
  return bdPhone(p.phone) ? p.phone : (p.contact_phone || p.phone || '');
}

let busy = false;

// true = রিকোয়েস্ট পাঠানো যাবে। লগইন না থাকলে true (আগের লগইন চেক/RPC সামলাবে)।
export async function ensureRidePhone() {
  if (busy) return false;
  busy = true;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return true;
    const { data, error } = await supabase.from('profiles').select('phone, contact_phone').eq('id', session.user.id).maybeSingle();
    if (error) {
      if (window.showToast) window.showToast('নাম্বার যাচাই করা যায়নি, আবার চেষ্টা করুন');
      return false;
    }
    if (data && (bdPhone(data.phone) || bdPhone(data.contact_phone))) return true;
    return await askPhone(session.user.id);
  } catch (_) {
    if (window.showToast) window.showToast('নাম্বার যাচাই করা যায়নি, আবার চেষ্টা করুন');
    return false;
  } finally {
    busy = false;
  }
}

function askPhone(uid) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'sfRpTitle');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(27,42,74,.55);display:flex;align-items:flex-end;justify-content:center';
    wrap.innerHTML = '<form novalidate style="width:100%;max-width:480px;background:#fff;border-radius:24px 24px 0 0;padding:20px 18px calc(18px + env(safe-area-inset-bottom));box-sizing:border-box;display:flex;flex-direction:column;gap:10px">'
      + '<b id="sfRpTitle" style="font-size:18px;color:#1B2A4A">আপনার মোবাইল নাম্বার দিন</b>'
      + '<span style="font-size:14px;color:#5B6478">ড্রাইভার এই নাম্বারে কল করবেন।</span>'
      + '<label for="sfRpIn" style="font-size:13px;font-weight:600;color:#5B6478">মোবাইল নাম্বার <span class="required-mark" style="color:#DC2626">*</span></label>'
      + '<input id="sfRpIn" type="tel" inputmode="tel" autocomplete="tel" maxlength="17" required placeholder="01XXXXXXXXX" style="height:50px;border-radius:14px;border:1.5px solid #E3E6EC;padding:0 14px;font:inherit;font-size:18px;color:#1B2A4A;box-sizing:border-box;width:100%">'
      + '<span data-err role="alert" style="font-size:13px;color:#B91C1C;min-height:18px"></span>'
      + '<button type="submit" style="height:52px;border:0;border-radius:16px;background:#FF6B35;color:#fff;font:inherit;font-size:16px;font-weight:700">সেভ করে রিকোয়েস্ট পাঠান</button>'
      + '<button type="button" data-x style="height:40px;border:0;background:none;color:#5B6478;font:inherit;font-weight:600">বাতিল</button>'
      + '</form>';
    document.body.appendChild(wrap);
    const form = wrap.querySelector('form');
    const input = wrap.querySelector('#sfRpIn');
    const err = wrap.querySelector('[data-err]');
    const btn = wrap.querySelector('button[type="submit"]');
    const done = (ok) => { wrap.remove(); resolve(ok); };
    wrap.querySelector('[data-x]').addEventListener('click', () => done(false));
    input.addEventListener('input', () => { err.textContent = ''; });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const phone = bdPhone(input.value);
      if (!phone) { err.textContent = 'সঠিক ১১ ডিজিটের নাম্বার দিন (01 দিয়ে শুরু)'; input.focus(); return; }
      btn.disabled = true;
      let failed = true;
      try {
        const { data, error } = await supabase.from('profiles').update({ contact_phone: phone }).eq('id', uid).select('id');
        failed = !!error || !data || !data.length;
      } catch (_) {}
      if (failed) { btn.disabled = false; err.textContent = 'সেভ হয়নি, আবার চেষ্টা করুন'; return; }
      done(true);
    });
    input.focus();
  });
}
