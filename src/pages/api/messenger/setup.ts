// path: src/pages/api/messenger/setup.ts
// ============================================================
// ফেসবুক পেজের Messenger প্রোফাইল বসানো (/api/messenger/setup): "শুরু করুন" বাটন, স্বাগত লেখা,
// স্থায়ী মেনু (অর্ডার / অর্ডারের খবর / লোকাল রাইড / প্রতিনিধি) আর ৪টা দ্রুত প্রশ্ন (ice breakers)।
// বাটনের payload lib/messengerBot.ts-এ ধরা হয় (SF_GET_STARTED, SF_MENU_ORDER, SF_MENU_STATUS, SF_TALK, SF_ICE_FEE)।
// কে: Authorization Bearer → manual_orders.manage, ব্লক নয়। একবার চাপলেই হয়; আবার চাপলে একই জিনিস নতুন করে বসে।
// env: MESSENGER_PAGE_TOKEN, PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// ============================================================

export const prerender = false;

import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { callerCan } from '../../../lib/serverPermission.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { GRAPH_URL } from '../../../lib/messengerBot';

const ROUTE = '/api/messenger/setup';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const PROFILE = {
  get_started: { payload: 'SF_GET_STARTED' },
  greeting: [
    { locale: 'default', text: 'আসসালামু আলাইকুম {{user_first_name}}! স্মার্ট ফেনী — ফেনীর যেকোনো দোকান থেকে যেকোনো জিনিস এনে দিই। "শুরু করুন" চাপুন।' },
  ],
  persistent_menu: [
    {
      locale: 'default',
      composer_input_disabled: false,
      call_to_actions: [
        { type: 'postback', title: '🛵 অর্ডার দিন', payload: 'SF_MENU_ORDER' },
        { type: 'postback', title: '📦 আমার অর্ডারের খবর', payload: 'SF_MENU_STATUS' },
        { type: 'web_url', title: '🚕 লোকাল রাইড (সিএনজি/অটো)', url: 'https://smartfeni.com/ride', webview_height_ratio: 'full' },
        { type: 'postback', title: '👤 প্রতিনিধির সাথে কথা', payload: 'SF_TALK' },
      ],
    },
  ],
  ice_breakers: [
    {
      locale: 'default',
      call_to_actions: [
        { question: 'কীভাবে অর্ডার দেব?', payload: 'SF_MENU_ORDER' },
        { question: 'ডেলিভারি চার্জ কত?', payload: 'SF_ICE_FEE' },
        { question: 'আমার অর্ডার কোথায়?', payload: 'SF_MENU_STATUS' },
        { question: 'প্রতিনিধির সাথে কথা বলব', payload: 'SF_TALK' },
      ],
    },
  ],
};

export const POST: APIRoute = async ({ request }) => {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const pageToken = import.meta.env.MESSENGER_PAGE_TOKEN || '';
  const db = supabaseUrl && serviceKey
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  if (!db) return json({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }, 500);
  if (!pageToken) return json({ error: 'পেজ টোকেন বসানো নেই (Vercel env)' }, 503);

  try {
    const token = (request.headers.get('Authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: u, error: uErr } = await db.auth.getUser(token);
    if (uErr || !u?.user) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: profile } = await db.from('profiles').select('is_blocked').eq('id', u.user.id).single();
    if (!profile || profile.is_blocked || !(await callerCan(db, u.user.id, 'manual_orders.manage'))) return json({ error: 'অনুমতি নেই' }, 403);

    const res = await fetch(GRAPH_URL + '/me/messenger_profile?access_token=' + encodeURIComponent(pageToken), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(PROFILE),
    });
    const out: any = await res.json().catch(() => ({}));
    if (!res.ok || out?.result !== 'success') {
      const msg = String(out?.error?.message || 'HTTP ' + res.status).slice(0, 300);
      await reportServerError(db, { route: ROUTE, action: 'messenger_setup', title: 'Messenger সেটআপ হয়নি', message: msg, code: out?.error?.code || null, status: 502 });
      return json({ error: 'ফেসবুক সেটআপ নেয়নি: ' + msg }, 502);
    }
    return json({ ok: true });
  } catch (e: any) {
    await reportServerError(db, { route: ROUTE, action: 'messenger_setup', title: 'Messenger সেটআপ হয়নি', message: String(e?.message || e).slice(0, 300), code: null, status: 500 });
    return json({ error: 'হয়নি, আবার চেষ্টা করুন' }, 500);
  }
};
