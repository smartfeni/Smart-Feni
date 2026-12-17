// path: src/pages/api/admin/password-reset-link.js
// ============================================================
// কনসোল → ইউজার: কোনো ইউজারের জন্য পাসওয়ার্ড রিসেট লিংক বানানো (/api/admin/password-reset-link)
// অনেক ইউজারের রিকভারি ইমেইল নেই বা ইমেইল দেখেন না; অ্যাডমিন লিংক বানিয়ে WhatsApp-এ পাঠান (SF ১৭ ডিসে)।
//
// লিংক club.smartfeni.com-এ: অ্যাপের App Links শুধু smartfeni.com/www ধরে, তাই এই লিংক অ্যাপ থাকলেও
// ব্রাউজারে খোলে (SF চান রিসেট ব্রাউজারে হোক)। একই Vercel প্রজেক্ট, /reset-password পেজ একই।
// টোকেন: generateLink-এর hashed_token (forgot-password.js-এর মতো) → পেজে JS চালু হলে তবেই verifyOtp,
// তাই WhatsApp/মেসেঞ্জারের লিংক-প্রিভিউ বট টোকেন খরচ করে ফেলে না। লিংক একবারই কাজ করে।
//
// কে: Authorization Bearer → সুপার অ্যাডমিন (role=admin) বা users.manage অনুমতি; ব্লক নয়।
// কার: শুধু সাধারণ ইউজার (role=user) — অ্যাডমিন/মডারেটরের অ্যাকাউন্টে নয় (স্টাফ অ্যাকাউন্ট দখল ঠেকাতে)।
// রেট লিমিট: প্রতি অ্যাডমিন ঘণ্টায় ২০টা। প্রতিটা লিংক অ্যাডমিন অ্যাক্টিভিটি লগে।
// ============================================================

import { createClient } from '@supabase/supabase-js';
import { callerCan } from '../../../lib/serverPermission.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { checkRateLimit } from '../../../lib/rateLimit.js';
import { logAdminAction } from '../../../lib/adminAudit.js';

export const prerender = false;

const ROUTE = '/api/admin/password-reset-link';
const RESET_HOST = 'https://club.smartfeni.com';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export async function POST({ request }) {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = supabaseUrl && serviceKey
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  if (!db) return json({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }, 500);

  try {
    const token = (request.headers.get('Authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: u, error: uErr } = await db.auth.getUser(token);
    if (uErr || !u?.user) return json({ error: 'অনুমতি নেই' }, 401);
    const callerId = u.user.id;

    const { data: caller } = await db.from('profiles').select('role, is_blocked').eq('id', callerId).single();
    const can = !!caller && !caller.is_blocked
      && (caller.role === 'admin' || (caller.role === 'moderator' && (await callerCan(db, callerId, 'users.manage'))));
    if (!can) return json({ error: 'অনুমতি নেই' }, 403);

    const body = await request.json().catch(() => ({}));
    const targetId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(targetId)) return json({ error: 'ইউজার ঠিক নেই' }, 400);
    if (targetId === callerId) return json({ error: 'নিজের জন্য নয়, প্রোফাইল থেকে পাসওয়ার্ড বদলান' }, 400);

    const allowed = await checkRateLimit(db, { scope: 'admin_reset_link', subject: callerId, windowMinutes: 60, limit: 20, route: ROUTE });
    if (!allowed) return json({ error: 'এক ঘণ্টায় ২০টার বেশি লিংক নয়, পরে চেষ্টা করুন' }, 429);

    const { data: target } = await db.from('profiles').select('id, full_name, phone, role').eq('id', targetId).maybeSingle();
    if (!target) return json({ error: 'ইউজার পাওয়া যায়নি' }, 404);
    if (target.role !== 'user') return json({ error: 'অ্যাডমিন/মডারেটরের অ্যাকাউন্টে লিংক বানানো যায় না' }, 403);

    const { data: au, error: auErr } = await db.auth.admin.getUserById(targetId);
    const email = au?.user?.email;
    if (auErr || !email) return json({ error: 'এই অ্যাকাউন্টে পাসওয়ার্ড লগইন নেই (হয়তো Google দিয়ে খোলা)' }, 400);

    const { data: link, error: linkErr } = await db.auth.admin.generateLink({ type: 'recovery', email });
    const hashed = link?.properties?.hashed_token;
    if (linkErr || !hashed) {
      await reportServerError(db, { route: ROUTE, action: 'admin_reset_link', title: 'রিসেট লিংক বানানো যায়নি', message: String(linkErr?.message || 'hashed_token নেই').slice(0, 300), code: linkErr?.code || null, status: 500 });
      return json({ error: 'লিংক বানানো যায়নি, আবার চেষ্টা করুন' }, 500);
    }

    await logAdminAction(db, {
      actorId: callerId, action: 'other', entity: 'users', entityId: targetId,
      label: target.full_name || target.phone || null, details: { kind: 'password_reset_link', phone: target.phone || null },
    });

    return json({
      ok: true,
      link: RESET_HOST + '/reset-password?token_hash=' + encodeURIComponent(hashed) + '&type=recovery',
      name: target.full_name || null,
      phone: target.phone || null,
    });
  } catch (e) {
    await reportServerError(db, { route: ROUTE, action: 'admin_reset_link', title: 'রিসেট লিংক: অপ্রত্যাশিত ত্রুটি', message: String(e?.message || e).slice(0, 300), code: e?.code || null, status: 500 });
    return json({ error: 'হয়নি, আবার চেষ্টা করুন' }, 500);
  }
}
