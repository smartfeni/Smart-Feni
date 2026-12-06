// path: src/pages/api/messenger/dispatch.ts
// ============================================================
// Messenger outbox পাঠানো (/api/messenger/dispatch) — শুধু Supabase থেকে কল হয়।
// কে ডাকে: DB ট্রিগার private.manual_orders_messenger_events → private.messenger_enqueue (সাথে সাথে)
//          আর pg_cron messenger-dispatch-retry (প্রতি মিনিটে, বাকি থাকলে)। দুটোই pg_net, X-Internal-Secret।
// কাজ: messenger_outbox-এর না-পাঠানো সারি (সর্বোচ্চ ৫ বার চেষ্টা) Graph API দিয়ে কাস্টমারকে পাঠানো,
//      পাঠানো হলে messenger_messages-এ 'out' লগ। ৬ ঘণ্টার বেশি পুরনো সারি আর পাঠানো হয় না।
// env: PUSH_INTERNAL_SECRET, MESSENGER_PAGE_TOKEN, PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// ============================================================

export const prerender = false;

import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { graphSend } from '../../../lib/messengerBot';

const ROUTE = '/api/messenger/dispatch';
const BATCH = 20;
const MAX_ATTEMPTS = 5;
const STALE_MS = 6 * 3600_000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request }) => {
  const expected = import.meta.env.PUSH_INTERNAL_SECRET;
  if (!expected || request.headers.get('X-Internal-Secret') !== expected) return json({ ok: false }, 401);

  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const pageToken = import.meta.env.MESSENGER_PAGE_TOKEN || '';
  if (!supabaseUrl || !serviceKey || !pageToken) return json({ ok: false, reason: 'not_configured' }, 503);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  let sent = 0;
  let failed = 0;
  try {
    const { data: rows, error } = await db
      .from('messenger_outbox')
      .select('id, conversation_id, text, buttons, attempts, created_at')
      .is('sent_at', null)
      .lt('attempts', MAX_ATTEMPTS)
      .order('id', { ascending: true })
      .limit(BATCH);
    if (error) throw error;

    for (const row of rows || []) {
      // একসাথে দুই কল এলে একই সারি দুবার না যায়: attempts মিলিয়ে দাবি
      const { data: claimed } = await db
        .from('messenger_outbox')
        .update({ attempts: row.attempts + 1 })
        .eq('id', row.id)
        .eq('attempts', row.attempts)
        .is('sent_at', null)
        .select('id');
      if (!claimed?.length) continue;

      if (Date.now() - new Date(row.created_at).getTime() > STALE_MS) {
        await db.from('messenger_outbox').update({ attempts: MAX_ATTEMPTS, error: 'stale' }).eq('id', row.id);
        continue;
      }
      const { data: conv } = await db.from('messenger_conversations').select('psid').eq('id', row.conversation_id).maybeSingle();
      if (!conv?.psid) {
        await db.from('messenger_outbox').update({ attempts: MAX_ATTEMPTS, error: 'no_conversation' }).eq('id', row.id);
        continue;
      }
      const r = await graphSend(pageToken, conv.psid, row.text, Array.isArray(row.buttons) && row.buttons.length ? row.buttons : undefined);
      if (r.ok) {
        await db.from('messenger_outbox').update({ sent_at: new Date().toISOString(), error: null }).eq('id', row.id);
        await db.from('messenger_messages').insert({ conversation_id: row.conversation_id, direction: 'out', text: row.text.slice(0, 4000), mid: r.mid || null });
        sent++;
      } else {
        failed++;
        // ২৪ ঘণ্টার উইন্ডো পার হলে বা কাস্টমার ব্লক করলে আর চেষ্টা নয়
        const final = String(r.code) === '10' || String(r.code) === '551' || /outside of allowed window/i.test(r.error);
        await db.from('messenger_outbox').update({ error: String(r.error).slice(0, 200), ...(final ? { attempts: MAX_ATTEMPTS } : {}) }).eq('id', row.id);
        if (row.attempts + 1 >= MAX_ATTEMPTS || final) {
          await reportServerError(db, { route: ROUTE, action: 'messenger_dispatch', title: 'Messenger: কাস্টমারকে আপডেট পাঠানো যায়নি', message: String(r.error).slice(0, 200), code: r.code, status: 502 });
        }
      }
    }
    return json({ ok: true, sent, failed });
  } catch (err: any) {
    await reportServerError(db, { route: ROUTE, action: 'messenger_dispatch', title: 'Messenger dispatch চলেনি', message: `${err?.name || 'Error'}: ${String(err?.message || err).slice(0, 150)}`, code: err?.code, status: 500 });
    return json({ ok: false }, 500);
  }
};
