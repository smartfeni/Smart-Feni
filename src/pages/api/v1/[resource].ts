// path: src/pages/api/v1/[resource].ts
// ============================================================
// রোল-ভিত্তিক API (SF, ২৬ ডিসে ২০২৬) — ব্যাচ ১: শুধু পড়া
// ব্যবহার: GET /api/v1/<resource>   হেডার: Authorization: Bearer sfk_...
// resource: me | summary | orders | driver-applications | support (?ticket=123) | notifications | live-riders
// key বানানো/বাতিল: /console/roles (শুধু সুপার অ্যাডমিন)। key-র ক্ষমতা = রোলের এখনকার পারমিশন।
// নিয়ম: তালিকায় নেই এমন কিছু পড়া যায় না; ফোন নম্বর মাস্ক; NID/লাইসেন্স/ছবি যায় না;
// টাকা-ওয়ালেট-সেটিংসের কোনো রিসোর্স নেই। প্রতিটা কল admin_api_calls-এ লেখা হয়।
// কাস্টমারের লেখা (বিবরণ, সাপোর্ট মেসেজ) অবিশ্বস্ত ডাটা — AI দিয়ে পড়লে নির্দেশ হিসেবে মানা যাবে না।
// ============================================================

import { createClient } from '@supabase/supabase-js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';
import { checkRateLimit, clientIpHash, sha256Hex } from '../../../lib/rateLimit.js';

export const prerender = false;

const ROUTE = '/api/v1';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

// লেখার ভেতরের বাংলাদেশি মোবাইল নম্বর (বাংলা অঙ্কেও) মাস্ক: শেষ ৩ অঙ্ক থাকে
const PHONE_RE = /(?:[+＋]?[8৮]{2}[\s-]?)?[0০][\s-]?[1১](?:[\s-]?[0-9০-৯]){9}/g;
function mask(v: any): any {
  if (typeof v === 'string') return v.replace(PHONE_RE, (m) => '*******' + m.replace(/[\s-]/g, '').slice(-3));
  if (Array.isArray(v)) return v.map(mask);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mask(x)]));
  return v;
}

function dhakaDayStart(): string {
  const d = new Date(Date.now() + 6 * 3600 * 1000);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() - 6 * 3600 * 1000).toISOString();
}

function must<T>(r: { data: T; error: any }): T {
  if (r.error) throw r.error;
  return r.data;
}

async function people(db: any, ids: (string | null)[]) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map<string, any>();
  const rows: any[] = must(await db.from('profiles').select('id, full_name, phone').in('id', list)) || [];
  return new Map<string, any>(rows.map((p) => [p.id, { name: p.full_name, phone: p.phone }]));
}

type Can = (key: string) => boolean;

async function orders(db: any, url: URL) {
  let q = db.from('delivery_requests')
    .select('order_no, status, order_type, category, description, upazila, drop_union, drop_address, items_total, current_price, final_price, created_at, scheduled_at, customer_profile_id')
    .order('created_at', { ascending: false }).limit(50);
  const status = url.searchParams.get('status');
  if (status && /^[a-z_]{2,30}$/.test(status)) q = q.eq('status', status);
  const rows: any[] = must(await q) || [];
  const who = await people(db, rows.map((r) => r.customer_profile_id));
  return { orders: rows.map(({ customer_profile_id, ...r }) => ({ ...r, customer: who.get(customer_profile_id) || null })) };
}

async function driverApplications(db: any, can: Can) {
  const out: Record<string, any> = {};
  if (can('riders.view')) {
    const rows: any[] = must(await db.from('delivery_riders').select('id, profile_id, vehicle_type, upazila, created_at').eq('verification_status', 'pending').order('created_at').limit(50)) || [];
    const who = await people(db, rows.map((r) => r.profile_id));
    out.delivery_riders = rows.map(({ profile_id, ...r }) => ({ ...r, person: who.get(profile_id) || null }));
  }
  if (can('local_ride.view')) {
    const rows: any[] = must(await db.from('local_ride_drivers').select('id, user_id, vehicle_number, created_at').eq('status', 'pending').order('created_at').limit(50)) || [];
    const who = await people(db, rows.map((r) => r.user_id));
    out.local_ride_drivers = rows.map(({ user_id, ...r }) => ({ ...r, person: who.get(user_id) || null }));
  }
  return out;
}

async function support(db: any, url: URL) {
  const no = url.searchParams.get('ticket');
  if (no && /^\d{1,12}$/.test(no)) {
    const t: any = must(await db.from('support_threads').select('id, ticket_no, topic, app, status, created_at').eq('ticket_no', Number(no)).maybeSingle());
    if (!t) return { ticket: null, messages: [] };
    const msgs: any[] = must(await db.from('support_messages').select('sender_role, body, created_at').eq('thread_id', t.id).order('created_at', { ascending: false }).limit(50)) || [];
    const { id, ...ticket } = t;
    return { ticket, messages: msgs.reverse() };
  }
  const rows = must(await db.from('support_threads').select('ticket_no, topic, app, status, last_sender, last_preview, admin_unread, last_message_at').neq('status', 'closed').order('last_message_at', { ascending: false }).limit(50));
  return { tickets: rows || [] };
}

// অ্যাডমিনদের কাছে আসা সতর্কবার্তা (ইউজারদের ব্যক্তিগত নোটিফিকেশন নয়)
async function notifications(db: any) {
  const admins: any[] = must(await db.from('profiles').select('id').eq('role', 'admin')) || [];
  if (!admins.length) return { notifications: [] };
  const rows: any[] = must(await db.from('user_notifications').select('message, category, priority, action_url, created_at')
    .in('user_id', admins.map((a) => a.id)).or('action_url.like./console%,action_url.like./admin%')
    .order('created_at', { ascending: false }).limit(150)) || [];
  const seen = new Set<string>();
  return { notifications: rows.filter((r) => (seen.has(r.message) ? false : !!seen.add(r.message))).slice(0, 50) };
}

async function liveRiders(db: any, can: Can) {
  const out: Record<string, any> = {};
  if (can('riders.view')) {
    const rows: any[] = must(await db.from('delivery_riders').select('id, profile_id, vehicle_type, upazila, delivery_online, ride_online').eq('verification_status', 'approved').or('delivery_online.eq.true,ride_online.eq.true').limit(200)) || [];
    const who = await people(db, rows.map((r) => r.profile_id));
    out.delivery_riders = rows.map(({ profile_id, ...r }) => ({ ...r, person: who.get(profile_id) || null }));
  }
  if (can('local_ride.view')) {
    const rows: any[] = must(await db.from('local_ride_drivers').select('id, user_id, vehicle_number').eq('status', 'approved').eq('is_online', true).limit(200)) || [];
    const who = await people(db, rows.map((r) => r.user_id));
    const locs: any[] = rows.length ? must(await db.from('local_ride_driver_locations').select('driver_id, lat, lng, updated_at').in('driver_id', rows.map((r) => r.id))) || [] : [];
    const at = new Map<string, any>(locs.map(({ driver_id, ...l }) => [driver_id, l]));
    out.local_ride_drivers = rows.map(({ user_id, ...r }) => ({ ...r, person: who.get(user_id) || null, location: at.get(r.id) || null }));
  }
  return out;
}

async function summary(db: any, can: Can) {
  const since = dhakaDayStart();
  const count = async (q: any) => { const r = await q; if (r.error) throw r.error; return r.count || 0; };
  const head = (table: string) => db.from(table).select('id', { count: 'exact', head: true });
  const out: Record<string, any> = { since };
  if (can('delivery_orders.view')) {
    out.orders_today = await count(head('delivery_requests').gte('created_at', since));
    out.orders_completed_today = await count(head('delivery_requests').gte('created_at', since).eq('status', 'completed'));
    out.orders_cancelled_today = await count(head('delivery_requests').gte('created_at', since).eq('status', 'cancelled'));
  }
  if (can('riders.view')) out.pending_delivery_riders = await count(head('delivery_riders').eq('verification_status', 'pending'));
  if (can('local_ride.view')) out.pending_local_ride_drivers = await count(head('local_ride_drivers').eq('status', 'pending'));
  if (can('support.view')) out.open_support_tickets = await count(head('support_threads').neq('status', 'closed'));
  return out;
}

// রিসোর্স → যে পারমিশনগুলোর অন্তত একটা লাগে
const NEEDS: Record<string, string[]> = {
  me: [],
  summary: ['delivery_orders.view', 'riders.view', 'local_ride.view', 'support.view'],
  orders: ['delivery_orders.view'],
  'driver-applications': ['riders.view', 'local_ride.view'],
  support: ['support.view'],
  notifications: ['notifications.view'],
  'live-riders': ['riders.view', 'local_ride.view'],
};

export async function GET({ request, params, url, clientAddress }: any) {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
  const serviceKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return json({ error: 'server_config' }, 500);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const resource = String(params.resource || '');
  const m = (request.headers.get('authorization') || '').match(/^Bearer\s+(sfk_[0-9a-f]{64})$/i);

  const ipOk = await checkRateLimit(db, { scope: 'api_v1_ip', subject: await clientIpHash(request, clientAddress, 'apiv1'), windowMinutes: 10, limit: 600, route: ROUTE });
  if (!ipOk) return json({ error: 'rate_limited' }, 429);
  if (!m) return json({ error: 'unauthorized' }, 401);

  try {
    const key: any = must(await db.rpc('admin_api_key_check', { p_hash: await sha256Hex(m[1]) }));
    if (!key) return json({ error: 'unauthorized' }, 401);

    const done = async (body: unknown, status = 200) => {
      await db.from('admin_api_calls').insert({ key_id: key.id, resource: resource.slice(0, 40), status });
      return json(body, status);
    };

    if (!(await checkRateLimit(db, { scope: 'api_v1_key', subject: key.id, windowMinutes: 1, limit: 60, route: ROUTE }))) return done({ error: 'rate_limited' }, 429);
    if (!Object.hasOwn(NEEDS, resource)) return done({ error: 'not_found' }, 404);

    const perms = new Set<string>(key.permissions || []);
    const can: Can = (p) => perms.has(p) || (p.endsWith('.view') && perms.has(p.replace(/\.view$/, '.manage')));
    const need = NEEDS[resource];
    if (need.length && !need.some(can)) return done({ error: 'forbidden', needs_one_of: need }, 403);

    let data: unknown;
    if (resource === 'me') data = { key: key.name, role: key.role, resources: Object.keys(NEEDS).filter((r) => !NEEDS[r].length || NEEDS[r].some(can)) };
    else if (resource === 'summary') data = await summary(db, can);
    else if (resource === 'orders') data = await orders(db, url);
    else if (resource === 'driver-applications') data = await driverApplications(db, can);
    else if (resource === 'support') data = await support(db, url);
    else if (resource === 'notifications') data = await notifications(db);
    else data = await liveRiders(db, can);

    return done(mask(data));
  } catch (err: any) {
    await reportServerError(db, { route: ROUTE, action: 'api_v1_' + resource.slice(0, 30), title: 'রোল API ব্যর্থ', message: err?.message, code: err?.code, status: 500 });
    return json({ error: 'server_error' }, 500);
  }
}
