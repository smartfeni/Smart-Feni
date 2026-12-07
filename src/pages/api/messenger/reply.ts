// path: src/pages/api/messenger/reply.ts
// ============================================================
// কনসোল (/console/messenger) থেকে Messenger কথোপকথনে কাজ (/api/messenger/reply)।
// কে: Authorization Bearer টোকেন → manual_orders.manage অনুমতি, ব্লক নয়।
// body: { conversation_id, action }
//   action 'send'   + text   → কাস্টমারকে পেজ থেকে উত্তর (metadata 'sfadmin', তাই echo-তে বট থামে না)
//   action 'status' + status → 'bot' (বট আবার চালু, বিরতি মুছে) | 'human' (বট বন্ধ) | 'done'
//   action 'delete'          → কথোপকথন মোছা (মেসেজ/outbox CASCADE, অর্ডার থাকে, লিংক NULL);
//                              চালু অর্ডার থাকলে 409। ফেসবুক ইনবক্সে চ্যাট থেকে যায় (API-তে মোছা যায় না)।
// টেবিলে লেখা শুধু service role দিয়ে, তাই এই রুট।
// env: MESSENGER_PAGE_TOKEN, PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// ============================================================

export const prerender = false;

import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { callerCan } from '../../../lib/serverPermission.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { graphSend } from '../../../lib/messengerBot';

const ROUTE = '/api/messenger/reply';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request }) => {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const pageToken = import.meta.env.MESSENGER_PAGE_TOKEN || '';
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

    let body: any;
    try { body = JSON.parse((await request.text()).slice(0, 10000)); } catch { return json({ error: 'অনুরোধ বোঝা যায়নি' }, 400); }
    const id = String(body?.conversation_id || '');
    if (!UUID_RE.test(id)) return json({ error: 'কথোপকথন পাওয়া যায়নি' }, 400);
    const { data: conv } = await db.from('messenger_conversations').select('id, psid, status').eq('id', id).maybeSingle();
    if (!conv) return json({ error: 'কথোপকথন পাওয়া যায়নি' }, 404);

    if (body?.action === 'send') {
      const text = String(body?.text || '').trim();
      if (!text) return json({ error: 'উত্তর লিখুন' }, 400);
      if (text.length > 1900) return json({ error: 'উত্তর সর্বোচ্চ ১৯০০ অক্ষর' }, 400);
      if (!pageToken) return json({ error: 'পেজ টোকেন বসানো নেই (Vercel env)' }, 503);
      const r = await graphSend(pageToken, conv.psid, text, undefined, 'sfadmin');
      if (!r.ok) {
        await reportServerError(db, { route: ROUTE, action: 'messenger_admin_send', title: 'Messenger: কনসোল থেকে উত্তর যায়নি', message: r.error, code: r.code, status: 502 });
        const window24 = String(r.code) === '10' || /24|window|outside/i.test(r.error || '');
        return json({ error: window24 ? 'কাস্টমারের শেষ মেসেজের ২৪ ঘণ্টা পার হয়েছে, পেজের ইনবক্স থেকে উত্তর দিন।' : 'মেসেজ যায়নি, আবার চেষ্টা করুন।' }, 502);
      }
      await db.from('messenger_messages').insert({ conversation_id: conv.id, direction: 'admin', text, mid: r.mid, sent_by: u.user.id });
      await db.from('messenger_conversations').update({ last_message_at: new Date().toISOString() }).eq('id', conv.id);
      return json({ ok: true });
    }

    if (body?.action === 'status') {
      const status = String(body?.status || '');
      if (!['bot', 'human', 'done'].includes(status)) return json({ error: 'অবস্থা ঠিক নেই' }, 400);
      const patch: Record<string, any> = { status };
      if (status === 'bot') Object.assign(patch, { bot_paused_until: null, fail_count: 0, cod_asked: 0, media_asked: 0, handoff_reason: null });
      if (status === 'done') Object.assign(patch, { state: {}, fail_count: 0, cod_asked: 0, media_asked: 0 });
      const { error } = await db.from('messenger_conversations').update(patch).eq('id', conv.id);
      if (error) throw error;
      return json({ ok: true });
    }

    if (body?.action === 'delete') {
      const { data: open, error: oErr } = await db.from('manual_orders').select('id')
        .eq('messenger_conversation_id', conv.id).not('status', 'in', '(delivered,completed,cancelled)').limit(1);
      if (oErr) throw oErr;
      if (open && open.length) return json({ error: 'চালু অর্ডার আছে, অর্ডার শেষ বা বাতিল হলে মুছুন' }, 409);
      const { error } = await db.from('messenger_conversations').delete().eq('id', conv.id);
      if (error) throw error;
      return json({ ok: true });
    }

    return json({ error: 'অনুরোধ বোঝা যায়নি' }, 400);
  } catch (err: any) {
    await reportServerError(db, { route: ROUTE, action: 'messenger_reply_unexpected', title: 'Messenger কনসোল: অপ্রত্যাশিত এরর', message: `${err?.name || 'Error'}: ${String(err?.message || err).slice(0, 120)}`, code: err?.code, status: 500 });
    return json({ error: 'কাজ হয়নি, আবার চেষ্টা করুন।' }, 500);
  }
};
