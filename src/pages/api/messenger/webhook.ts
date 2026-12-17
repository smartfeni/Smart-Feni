// path: src/pages/api/messenger/webhook.ts
// ============================================================
// ফেসবুক পেজের Messenger webhook (/api/messenger/webhook)।
// GET: Meta-র যাচাই (hub.verify_token = MESSENGER_VERIFY_TOKEN হলে hub.challenge ফেরত)।
// POST: X-Hub-Signature-256 (HMAC, MESSENGER_APP_SECRET) মিললে ইভেন্টগুলো lib/messengerBot.ts-এ,
//   পেজের পোস্টের কমেন্ট (entry.changes, field 'feed') lib/messengerComments.ts-এ।
//   সই না মিললে 403। বাকি সব ক্ষেত্রে 200 (Meta যেন বারবার না পাঠায়); এরর রিপোর্টে যায়।
// রেট লিমিট: প্রতি কাস্টমার (psid) মিনিটে ২০ ইভেন্ট।
// env: MESSENGER_PAGE_TOKEN, MESSENGER_APP_SECRET, MESSENGER_VERIFY_TOKEN, GEMINI_API_KEY,
//      PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (কোনো মান কোডে নয়)
// ============================================================

export const prerender = false;

import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { checkRateLimit } from '../../../lib/rateLimit.js';
import { handleEvent, validSignature, ROUTE } from '../../../lib/messengerBot';
import { handleFeedChange } from '../../../lib/messengerComments';

const MAX_BODY = 200_000;

function ok(): Response {
  return new Response('EVENT_RECEIVED', { status: 200, headers: { 'Cache-Control': 'no-store' } });
}

export const GET: APIRoute = async ({ url }) => {
  const verify = import.meta.env.MESSENGER_VERIFY_TOKEN;
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge') || '';
  if (verify && mode === 'subscribe' && token === verify && /^[\w-]{1,200}$/.test(challenge)) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  }
  return new Response('Forbidden', { status: 403 });
};

export const POST: APIRoute = async ({ request }) => {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  const appSecret = import.meta.env.MESSENGER_APP_SECRET;
  const pageToken = import.meta.env.MESSENGER_PAGE_TOKEN || '';
  const apiKey = import.meta.env.GEMINI_API_KEY;
  const db = supabaseUrl && serviceKey
    ? createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;

  const raw = await request.text();
  if (raw.length > MAX_BODY) return new Response('Too large', { status: 413 });
  if (!appSecret || !(await validSignature(raw, request.headers.get('x-hub-signature-256'), appSecret))) {
    return new Response('Forbidden', { status: 403 });
  }
  if (!db) return ok();

  let body: any;
  try { body = JSON.parse(raw); } catch { return ok(); }
  if (body?.object !== 'page' || !Array.isArray(body?.entry)) return ok();

  const ctx = { db, pageToken, apiKey };
  for (const entry of body.entry.slice(0, 20)) {
    // পেজের পোস্টে কমেন্ট (field 'feed') — lib/messengerComments.ts
    const changes: any[] = Array.isArray(entry?.changes) ? entry.changes.slice(0, 50) : [];
    for (const ch of changes) {
      try {
        const subject = String(ch?.value?.from?.id || 'unknown').slice(0, 64);
        const allowed = await checkRateLimit(db, { scope: 'messenger_comment', subject, windowMinutes: 10, limit: 10, route: ROUTE });
        if (!allowed) continue;
        await handleFeedChange(ctx, String(entry?.id || ''), ch);
      } catch (err: any) {
        await reportServerError(db, {
          route: ROUTE, action: 'messenger_comment', title: 'পেজের কমেন্ট সামলানো যায়নি',
          message: `${err?.name || 'Error'}: ${String(err?.message || err).slice(0, 150)}`, code: err?.code, status: 500,
        });
      }
    }
    const events: any[] = Array.isArray(entry?.messaging) ? entry.messaging.slice(0, 50) : [];
    for (const ev of events) {
      try {
        const subject = String(ev?.message?.is_echo ? ev?.recipient?.id : ev?.sender?.id || 'unknown').slice(0, 64);
        const allowed = await checkRateLimit(db, { scope: 'messenger_psid', subject, windowMinutes: 1, limit: 20, route: ROUTE });
        if (!allowed) continue;
        await handleEvent(ctx, ev);
      } catch (err: any) {
        console.error('messenger webhook: event error', err?.message || err);
        await reportServerError(db, {
          route: ROUTE, action: 'messenger_event', title: 'Messenger বট: ইভেন্ট সামলানো যায়নি',
          message: `${err?.name || 'Error'}: ${String(err?.message || err).slice(0, 150)}`, code: err?.code, status: 500,
        });
      }
    }
  }
  return ok();
};
