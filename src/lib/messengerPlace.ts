// path: src/lib/messengerPlace.ts
// ============================================================
// Messenger বট: ঠিকানার লেখা (গ্রাম/বাড়ি/বাজারের নাম) থেকে লোকেশন আন্দাজ।
// কাস্টমার ভুল ইউনিয়ন লিখলেও গ্রামের নাম ঠিক থাকলে চার্জ গ্রামের লোকেশন ধরে হয় (SF ১৭ ডিসে)।
// ক্রম: messenger_place_cache (আগে নিশ্চিত/খোঁজা) → Google Places text search (ফেনীর ভেতরে)।
// কাস্টমার পরে পিন পাঠালে সেই ঠিকানা 'confirmed' হিসেবে জমা হয় (শেখা)।
// ============================================================

import { reportServerError } from './serverErrorReporter.js';

export type Place = { lat: number; lng: number; label: string | null; source: 'google' | 'confirmed' };

// bot_quote_fare-এর মতো ফেনীর সীমা
const inFeni = (lat: number, lng: number) => lat >= 22.6 && lat <= 23.4 && lng >= 91.1 && lng <= 91.8;

// ফোন নম্বর, বিরামচিহ্ন, "ফেনী"/"বাংলাদেশ" বাদ দিয়ে ছোট হাতের লেখা
export function placeKey(raw: string | null | undefined): string {
  return String(raw || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, '')
    .replace(/(\+?88)?0?1[3-9][0-9০-৯]{8}/g, ' ')
    .replace(/[০-৯0-9]{6,}/g, ' ')
    .replace(/[.,;:!?/\\|()\[\]{}"'`~@#$%^&*_=+<>-]+/g, ' ')
    .replace(/\b(feni|bangladesh)\b|ফেনী জেলা|বাংলাদেশ/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

// Google ফলাফল যদি শুধু জেলা/শহরের নাম হয় (গ্রাম চেনেনি), সেটা বাদ, নাহলে ভুল কম চার্জ হবে
function tooVague(r: any): boolean {
  const types: string[] = Array.isArray(r?.types) ? r.types : [];
  if (types.some((t) => /^administrative_area_level_[12]$|^country$/.test(t))) return true;
  const name = String(r?.name || '').toLowerCase().trim();
  if (types.includes('locality') && /^(feni|ফেনী)$/.test(name)) return true;
  return false;
}

export async function findPlace(db: any, text: string | null | undefined): Promise<Place | null> {
  const key = placeKey(text);
  if (key.length < 3) return null;
  try {
    const { data: hit } = await db.from('messenger_place_cache').select('lat, lng, label, source, hits').eq('query_norm', key).maybeSingle();
    if (hit) {
      db.from('messenger_place_cache').update({ hits: (hit.hits || 0) + 1, updated_at: new Date().toISOString() }).eq('query_norm', key).then(() => {}, () => {});
      return { lat: Number(hit.lat), lng: Number(hit.lng), label: hit.label || null, source: hit.source === 'confirmed' ? 'confirmed' : 'google' };
    }
  } catch { /* ক্যাশ না পেলে Google */ }

  const apiKey = import.meta.env.GOOGLE_PLACES_API_KEY || (typeof process !== 'undefined' ? process.env?.GOOGLE_PLACES_API_KEY : undefined);
  if (!apiKey) return null;
  try {
    const params = new URLSearchParams({
      query: key + ', Feni, Bangladesh',
      location: '23.0159,91.3976',
      radius: '35000',
      region: 'bd',
      key: apiKey,
    });
    const res = await fetch('https://maps.googleapis.com/maps/api/place/textsearch/json?' + params, { signal: AbortSignal.timeout(6000) });
    const data: any = await res.json();
    if (data?.status !== 'OK') {
      if (data?.status && data.status !== 'ZERO_RESULTS') {
        await reportServerError(db, { route: '/api/messenger/webhook', action: 'messenger_place', title: 'Messenger বট: ঠিকানা খোঁজা যায়নি', message: 'Google Places status: ' + data.status, code: null });
      }
      return null;
    }
    const r = (data.results || []).find((x: any) => {
      const lat = Number(x?.geometry?.location?.lat), lng = Number(x?.geometry?.location?.lng);
      return Number.isFinite(lat) && Number.isFinite(lng) && inFeni(lat, lng) && !tooVague(x);
    });
    if (!r) return null;
    const place: Place = { lat: Number(r.geometry.location.lat), lng: Number(r.geometry.location.lng), label: String(r.name || r.formatted_address || '').slice(0, 160) || null, source: 'google' };
    await db.from('messenger_place_cache').upsert({ query_norm: key, lat: place.lat, lng: place.lng, label: place.label, source: 'google' }, { onConflict: 'query_norm', ignoreDuplicates: true });
    return place;
  } catch (e: any) {
    await reportServerError(db, { route: '/api/messenger/webhook', action: 'messenger_place', title: 'Messenger বট: ঠিকানা খোঁজা যায়নি', message: String(e?.message || e).slice(0, 200), code: null });
    return null;
  }
}

// কাস্টমার নিজে পিন পাঠালে: এই ঠিকানার লেখা = এই লোকেশন (পরের বার একই গ্রাম/বাড়ি নিজে চিনবে)
export async function confirmPlace(db: any, text: string | null | undefined, c: { lat: number; lng: number }) {
  const key = placeKey(text);
  if (key.length < 3 || !inFeni(c.lat, c.lng)) return;
  try {
    await db.from('messenger_place_cache').upsert(
      { query_norm: key, lat: c.lat, lng: c.lng, label: null, source: 'confirmed', updated_at: new Date().toISOString() },
      { onConflict: 'query_norm' },
    );
  } catch { /* শেখা না হলেও অর্ডার চলবে */ }
}
