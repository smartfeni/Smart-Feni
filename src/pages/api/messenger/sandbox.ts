// path: src/pages/api/messenger/sandbox.ts
// ============================================================
// কনসোলের "বট পরীক্ষা" (/api/messenger/sandbox): অ্যাডমিন লেখা/ছবি/ভয়েস পাঠিয়ে বটের উত্তর দেখেন।
// আসল কাস্টমারের কাছে কিছু যায় না, অর্ডার তৈরি হয় না, নোটিফিকেশন যায় না (lib/messengerBot.ts ctx.sandbox)।
// বট বন্ধ থাকলেও চলে — চালুর আগে পরীক্ষার জন্যই।
// কথোপকথন: psid 'sbx_<অ্যাডমিনের id>' (কনসোলের Messenger তালিকায় দেখায় না)।
// কে: Authorization Bearer টোকেন → manual_orders.manage অনুমতি, ব্লক নয়।
// body: { text?, media?: { kind: 'image'|'voice', mime, data(base64) }, payload?, reset? }
// রেট লিমিট: প্রতি অ্যাডমিন মিনিটে ২০।
// env: GEMINI_API_KEY, PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// ============================================================

export const prerender = false;

import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { callerCan } from '../../../lib/serverPermission.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { checkRateLimit } from '../../../lib/rateLimit.js';
import { handleEvent, SANDBOX_PREFIX, type Ctx } from '../../../lib/messengerBot';

const ROUTE = '/api/messenger/sandbox';
const MAX_BODY = 4_000_000; // ব্রাউজারে ছবি ছোট করে পাঠানো হয়; ভয়েস ২ মিনিট পর্যন্ত

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request }) => {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const apiKey = import.meta.env.GEMINI_API_KEY;
  const db = supabaseUrl && serviceKey
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  if (!db) return json({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }, 500);

  try {
    const token = (request.headers.get('Authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: u, error: uErr } = await db.auth.getUser(token);
    if (uErr || !u?.user) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: profile } = await db.from('profiles').select('is_blocked').eq('id', u.user.id).single();
    if (!profile || profile.is_blocked || !(await callerCan(db, u.user.id, 'manual_orders.manage'))) {
      return json({ error: 'অনুমতি নেই' }, 403);
    }
    const allowed = await checkRateLimit(db, { scope: 'messenger_sandbox', subject: u.user.id, windowMinutes: 1, limit: 20, route: ROUTE });
    if (!allowed) return json({ error: 'একটু ধীরে পাঠান (মিনিটে ২০টা)' }, 429);

    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: 'ফাইল অনেক বড় (ছবি ছোট করে বা ২ মিনিটের কম ভয়েস দিন)' }, 413);
    let body: any;
    try { body = JSON.parse(raw); } catch { return json({ error: 'অনুরোধ বোঝা যায়নি' }, 400); }

    const psid = SANDBOX_PREFIX + u.user.id;
    if (body?.reset === true) {
      // পরীক্ষার কথোপকথন মুছে নতুন করে (মেসেজ CASCADE)
      await db.from('messenger_conversations').delete().eq('psid', psid);
      return json({ ok: true, out: [] });
    }

    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1500) : '';
    const payload = typeof body?.payload === 'string' && /^SF_[A-Z_:0-9a-f-]{1,80}$/.test(body.payload) ? body.payload : null;
    const m = body?.media;
    const attachments: any[] = [];
    if (m && (m.kind === 'image' || m.kind === 'voice') && typeof m.data === 'string' && m.data.length > 100) {
      attachments.push({ type: m.kind === 'image' ? 'image' : 'audio', payload: { data: m.data, mime: String(m.mime || '').slice(0, 60) } });
    }
    if (!text && !payload && !attachments.length) return json({ error: 'কিছু লিখুন বা ছবি/ভয়েস দিন' }, 400);

    const ev = {
      sender: { id: psid },
      recipient: { id: 'page' },
      timestamp: Date.now(),
      message: { mid: null, text: text || undefined, ...(payload ? { quick_reply: { payload } } : {}), ...(attachments.length ? { attachments } : {}) },
    };
    const ctx: Ctx = { db, pageToken: '', apiKey, sandbox: { out: [], heard: null } };
    await handleEvent(ctx, ev);
    return json({ ok: true, out: ctx.sandbox!.out, heard: ctx.sandbox!.heard });
  } catch (e: any) {
    await reportServerError(db, { route: ROUTE, action: 'messenger_sandbox', title: 'বট পরীক্ষা কাজ করেনি', message: String(e?.message || e).slice(0, 300), code: e?.code || null, status: 500 });
    return json({ error: 'বট উত্তর দিতে পারেনি, আবার চেষ্টা করুন' }, 500);
  }
};
