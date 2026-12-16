// ============================================================
// API: রাস্তা ধরে দূরত্ব ও রুট (/api/route) — লোকাল রাইড/ম্যাজিক ম্যাপ (ডিসে ২০২৬, SF ok)
// GET /api/route?from=lat,lng&to=lat,lng   (Authorization: Bearer <লগইন টোকেন>)
// রেসপন্স: { km, min, line: [[lat,lng],...], source: 'osrm' | 'est' }
// - ফ্রি OSRM রুটিং (router.project-osrm.org) — ৬ সেকেন্ডে না এলে বা ব্যর্থ হলে
//   আনুমানিক: সোজা দূরত্ব × ১.৫ (ফেনীর ১,১২৮ জোড়া ইউনিয়নের টেস্টে গড় অনুপাত ১.৫)।
// - শুধু লগইন ইউজার; IP পিছু ঘণ্টায় ২০০ (check_rate_limit); দুই বিন্দুই বাংলাদেশের ভেতরে।
// - একই রুট CDN-এ ১ দিন ক্যাশ (ক্লায়েন্ট কোঅর্ডিনেট ৪ দশমিকে রাউন্ড করে পাঠায়)।
// ============================================================
import { createClient } from '@supabase/supabase-js';
import { reportServerError } from '../../lib/serverErrorReporter.js';
import { checkRateLimit, clientIpHash } from '../../lib/rateLimit.js';

export const prerender = false;
const ROUTE = '/api/route';
const ROAD_FACTOR = 1.5;

function admin() {
  const url = import.meta.env.PUBLIC_SUPABASE_URL;
  const key = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}
function parsePt(s) {
  const m = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{2,3}(?:\.\d+)?)$/.exec(String(s || '').trim());
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  if (!(lat >= 20.5 && lat <= 26.8 && lng >= 88 && lng <= 92.8)) return null;
  return { lat, lng };
}
function airKm(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
const json = (body, status = 200, cache = false) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': cache ? 'public, max-age=0, s-maxage=86400' : 'no-store' },
});

export async function GET({ request, url, clientAddress }) {
  const db = admin();
  try {
    const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || !db) return json({ error: 'AUTH_REQUIRED' }, 401);
    const { data: who } = await db.auth.getUser(token).catch(() => ({ data: null }));
    if (!who || !who.user) return json({ error: 'AUTH_REQUIRED' }, 401);

    const a = parsePt(url.searchParams.get('from'));
    const b = parsePt(url.searchParams.get('to'));
    if (!a || !b) return json({ error: 'BAD_POINTS' }, 400);

    const ip = await clientIpHash(request, clientAddress, 'route');
    const ok = await checkRateLimit(db, { scope: 'route_ip', subject: ip, windowMinutes: 60, limit: 200, route: ROUTE });
    if (!ok) return json({ error: 'RATE_LIMIT' }, 429);

    const est = () => {
      const km = Math.round(airKm(a, b) * ROAD_FACTOR * 10) / 10;
      return { km, min: Math.max(3, Math.round(km * 2.6)), line: [[a.lat, a.lng], [b.lat, b.lng]], source: 'est' };
    };
    if (airKm(a, b) < 0.05) return json({ km: 0, min: 0, line: [[a.lat, a.lng], [b.lat, b.lng]], source: 'est' });

    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=simplified&geometries=geojson`, {
        signal: ctl.signal,
        headers: { 'User-Agent': 'SmartFeni/1.0 (smartfeni.com)' },
      });
      clearTimeout(t);
      if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
      const d = await res.json();
      const r = d && d.code === 'Ok' && d.routes && d.routes[0];
      if (!r) throw new Error('OSRM ' + (d && d.code));
      const km = Math.round((r.distance / 1000) * 10) / 10;
      // OSRM-এর গাড়ির গতি বেশি ধরে; ফেনীর রাস্তায় সিএনজি/অটোর জন্য ১.৩ গুণ সময়
      const min = Math.max(2, Math.round((r.duration / 60) * 1.3));
      const line = (r.geometry && r.geometry.coordinates || []).map((c) => [Math.round(c[1] * 1e5) / 1e5, Math.round(c[0] * 1e5) / 1e5]);
      return json({ km, min, line, source: 'osrm' }, 200, true);
    } catch (_) {
      return json(est());
    }
  } catch (err) {
    await reportServerError(db, { route: ROUTE, action: 'route', title: 'রুট API ব্যর্থ', message: err && err.message, status: 500 });
    return json({ error: 'SERVER' }, 500);
  }
}
