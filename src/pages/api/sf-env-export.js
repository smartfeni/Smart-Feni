// path: src/pages/api/sf-env-export.js
// সাময়িক রুট: Vercel-এর env গুলো SF-এর পাবলিক কী দিয়ে এনক্রিপ্ট করে দেয় (Cloudflare-এ সরানোর জন্য)।
// শুধু সুপার অ্যাডমিন। প্রাইভেট কী শুধু SF-এর ফোনে। কাজ শেষে এই ফাইল ও sf-export.astro মুছে ফেলতে হবে।
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import { checkRateLimit } from '../../lib/rateLimit.js';

export const prerender = false;

const ROUTE = '/api/sf-env-export';
const EXPIRES = Date.parse('2027-01-06T00:00:00Z'); // এরপর রুট নিজে থেকে বন্ধ

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEA38Eg6UUy8I8hpsnW6t00
fd95Vn0/VKC1cetdAVuYzzpEFATxbDUi1nisCyoGMOH/40c6+FDjSwLtlGU84g3j
XWeoL6+mLrLIZGat0975ZCv5qV7bgCr6B+aPRkOjy4VQHc+1oA6gh/f3ia5mK/tt
6/RLOE85Xk2LcAeuWH9Xfe/t0w5oAIzWckmgiwiL6oxtxCpDxhsPm9WqwaRPDhlg
AthfcJXP9YYVqHNOzanNDUHqbC6FDmDeq+poDBylbQYAJ5YazavK5hNNgcsQrqn3
86uvZFovo0gHiuQfNlHR8k9D+AXaHvk/Nj3DVsbXDgTE0KiduTBBEormSp0k6ImL
d1MWlaJ7Xfmi8dC3oAu8N5RoPNy5cWg5enu/1biO4Xx+wAWyLp7iq9dSunWJLFs+
GErEZse6FnrleUgh4MpgOoHHQe8tYtn09DUjfAqipHrAgGu4uruthbaJENZRWGBG
TM2sEAWZR8SEfvr5sE+oOFguNvQixwgSqatZ0Cq69L+tqFNVNWAW1VuJ6JP3lhAc
7fDH+yDJ2P4tuqilf/rqVGpW05utZ07jcpY/Hjow8d4jPas8pgQ1QJ4DKLs8JmDq
qFi1i64mgOtVRitxLq1UCIiLFtBjZZ9ZM3/dPJ+zMx6FIl6P4tA0gYmpop0hh7qM
05XicXVK2cAsW+sM9RComr8CAwEAAQ==
-----END PUBLIC KEY-----`;

const NAMES = [
  'PUBLIC_SUPABASE_URL', 'PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
  'PUSH_INTERNAL_SECRET', 'PUSH_KEY_PUBLIC', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
  'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY',
  'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'RESEND_API_KEY', 'NOTIFY_EMAIL',
  'MESSENGER_PAGE_TOKEN', 'MESSENGER_VERIFY_TOKEN', 'MESSENGER_APP_SECRET',
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_BASE',
  'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_HERO_BOT_TOKEN', 'SHOP_TELEGRAM_BOT_TOKEN',
  'PUBLIC_IMG_THUMBS', 'PUBLIC_SENTRY_DSN',
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export async function POST({ request }) {
  if (Date.now() > EXPIRES) return json({ error: 'মেয়াদ শেষ' }, 410);
  try {
    const db = createClient(import.meta.env.PUBLIC_SUPABASE_URL, import.meta.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } });
    const token = (request.headers.get('Authorization') || '').replace('Bearer ', '').trim();
    if (!token) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: u, error } = await db.auth.getUser(token);
    if (error || !u?.user) return json({ error: 'অনুমতি নেই' }, 401);
    const { data: caller } = await db.from('profiles').select('role, is_blocked').eq('id', u.user.id).single();
    if (!caller || caller.is_blocked || caller.role !== 'admin') return json({ error: 'অনুমতি নেই' }, 403);
    const ok = await checkRateLimit(db, { scope: 'sf_env_export', subject: u.user.id, windowMinutes: 60, limit: 5, route: ROUTE });
    if (!ok) return json({ error: 'এক ঘণ্টায় ৫ বারের বেশি নয়' }, 429);

    const values = {};
    const missing = [];
    for (const name of NAMES) {
      if (process.env[name]) values[name] = process.env[name];
      else missing.push(name);
    }
    const aesKey = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(values), 'utf8'), cipher.final()]);
    const key = crypto.publicEncrypt({ key: PUBLIC_KEY, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, aesKey);
    return json({
      key: key.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64'), count: Object.keys(values).length, missing,
    });
  } catch (e) {
    console.error(ROUTE, e?.message);
    return json({ error: 'হয়নি' }, 500);
  }
}
