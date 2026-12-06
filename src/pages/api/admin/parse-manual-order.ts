// path: src/pages/api/admin/parse-manual-order.ts
// ============================================================
// API এন্ডপয়েন্ট: ফেসবুক মেসেজ থেকে ম্যানুয়াল অর্ডারের তথ্য বের করা (/api/admin/parse-manual-order)
// ব্যবহার: /admin/manual-orders-এর "অটো-ফিল" বাটন।
//
// কে কল করতে পারবে: Authorization Bearer টোকেন যাচাই → profiles.role = admin বা moderator, ব্লক নয়।
// কী করে: কাস্টমারের পেস্ট করা মেসেজ Gemini-কে দিয়ে শুধু তথ্য বের করায় (নাম, ফোন, ঠিকানা, পিকআপ,
//   অর্ডারের বিবরণ, ডেলিভারির তারিখ/সময়, দাম, ডেলিভারি ফি, অ্যাডভান্স)। কিছু সেভ করে না, শুধু ফর্মের
//   জন্য প্রস্তাব ফেরত দেয়; মানুষ মিলিয়ে সেভ করে।
// নিরাপত্তা: কাস্টমারের মেসেজ অবিশ্বস্ত ইনপুট। প্রম্পটে নির্দেশ অগ্রাহ্য করতে বলা আছে, আর সার্ভার
//   প্রতিটা ফিল্ড নিজে যাচাই/ছাঁটাই করে (ফোন, সংখ্যা, তারিখ, সময়, https লিংক, অ্যাডভান্সের ধরন)।
// প্রাইভেসি: মেসেজের লেখা সেভ বা লগ হয় না; এরর রিপোর্টে শুধু কারণ/কোড যায়।
// env: GEMINI_API_KEY, PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// AI অংশ: src/lib/orderExtract.ts (Messenger বটও এটা ব্যবহার করে)। মডেল বদলাতে শুধু src/lib/geminiConfig.js
// ============================================================

export const prerender = false;

import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { callerCan } from '../../../lib/serverPermission.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { extractOrderFields, MAX_TEXT_CHARS } from '../../../lib/orderExtract';

const MAX_BODY_CHARS = 8000;
const GEMINI_TIMEOUT_MS = 15000;
const PER_USER_HOUR_LIMIT = 40;

// সহজ রেট লিমিট (প্রতি সার্ভার-ইনস্ট্যান্সে); স্টাফ-অনলি রুট, তাই হালকা সুরক্ষাই যথেষ্ট
const hits = new Map<string, number[]>();
function overLimit(userId: string): boolean {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter((t) => now - t < 3600_000);
  if (list.length >= PER_USER_HOUR_LIMIT) { hits.set(userId, list); return true; }
  list.push(now);
  hits.set(userId, list);
  return false;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export const POST: APIRoute = async ({ request }) => {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const apiKey = import.meta.env.GEMINI_API_KEY;

  const db = supabaseUrl && serviceKey
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;

  const report = (action: string, title: string, message: string, code?: string | number, status?: number) =>
    reportServerError(db, { route: '/api/admin/parse-manual-order', action, title, message, code, status });

  try {
    if (!db || !apiKey) {
      await report('parse_manual_order_env_missing', 'অটো-ফিল: env নেই', `gemini=${apiKey ? 'ok' : 'missing'} db=${db ? 'ok' : 'missing'}`);
      return json({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }, 500);
    }

    // ---------- ১) কে কল করছে ----------
    const token = (request.headers.get('Authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: callerData, error: callerErr } = await db.auth.getUser(token);
    if (callerErr || !callerData?.user) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: profile } = await db.from('profiles').select('role, is_blocked').eq('id', callerData.user.id).single();
    if (!profile || profile.is_blocked || !(await callerCan(db, callerData.user.id, 'manual_orders.manage'))) {
      return json({ error: 'অনুমতি নেই' }, 403);
    }
    if (overLimit(callerData.user.id)) {
      return json({ error: 'অল্প সময়ে অনেকবার অটো-ফিল হয়েছে, একটু পরে চেষ্টা করুন বা হাতে লিখুন।' }, 429);
    }

    // ---------- ২) ইনপুট ----------
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) return json({ error: 'মেসেজ অনেক বড়' }, 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return json({ error: 'অনুরোধ বোঝা যায়নি' }, 400); }
    const text = String(body?.text ?? '').trim();
    if (text.length < 5) return json({ error: 'মেসেজ খালি' }, 400);
    if (text.length > MAX_TEXT_CHARS) return json({ error: 'মেসেজ সর্বোচ্চ ' + MAX_TEXT_CHARS + ' অক্ষর হতে পারে, ছোট করে দিন' }, 400);

    // ---------- ৩) AI (lib/orderExtract: Gemini ২ বার → Groq) ----------
    const r = await extractOrderFields(text, apiKey, GEMINI_TIMEOUT_MS);
    if (!r.ok) {
      await report(r.action, r.title, r.message, r.code, typeof r.code === 'number' ? r.code : undefined);
      return json({ error: 'অটো-ফিল এই মুহূর্তে কাজ করছে না, হাতে লিখুন।' }, 502);
    }

    return json({ ok: true, fields: r.fields });
  } catch (err: any) {
    console.error('parse-manual-order: unexpected error', err?.message || err);
    await report('parse_manual_order_unexpected', 'অটো-ফিল: অপ্রত্যাশিত এরর', `${err?.name || 'Error'}: ${String(err?.message || err).slice(0, 100)}`);
    return json({ error: 'অটো-ফিল হয়নি, হাতে লিখুন।' }, 500);
  }
};
