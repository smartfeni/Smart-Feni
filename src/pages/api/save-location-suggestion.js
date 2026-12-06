// ============================================================
// API এন্ডপয়েন্ট: কাস্টমার-কনফার্মড লোকেশন সেভ (/api/save-location-suggestion)
//
// কখন কল হয়: Delivery Hero-র পিকআপ LocationPicker-এ কাস্টমার ম্যাপে
// পিন বসিয়ে "সেভ করুন" চাপার সময়, যদি ঐচ্ছিক "জায়গার নাম" ফিল্ডে কিছু
// লেখে (যেমন "নবী হোটেল")। শুধু তখনই এই এন্ডপয়েন্ট কল হয় — খালি
// রাখলে fire হয়ই না (LocationPicker.astro-তেই স্কিপ হয়ে যায়)।
//
// গুরুত্বপূর্ণ: এখানে reverse-geocode করা লম্বা ঠিকানা সেভ হয় না —
// শুধু কাস্টমারের নিজের দেওয়া ছোট নামটাই সেভ হয়, যাতে ভবিষ্যতে
// রিকমেন্ডেশন ড্রপডাউনে ছোট, চেনা নাম দেখায়।
//
// ডুপ্লিকেট ঠেকানো: একই স্থানের ৫০ মিটারের মধ্যে আগে থেকে কোনো
// সাজেশন থাকলে নতুন করে সেভ হয় না (বারবার একই জায়গা যোগ হওয়া আটকাতে)।
// ============================================================

import { createClient } from '@supabase/supabase-js';
// ব্যাচ ১ (১৫ নভে ২০২৬ অডিট): লগইন বাধ্যতামূলক
import { getAuthedUser } from '../../lib/deliverySupabase.js';
// এরর মনিটরিং (ধাপ ৯): ৫০০ পথ ও গিলে-ফেলা এরর অ্যাডমিন এরর লগে রিপোর্ট হয়
import { reportServerError } from '../../lib/serverErrorReporter.js';
import { checkRateLimit } from '../../lib/rateLimit.js';

// একজন ইউজার ঘণ্টায় কয়টা নতুন জায়গার নাম যোগ করতে পারবেন
const PER_USER_HOUR = 20;

export const prerender = false;

const DUPLICATE_RADIUS_METERS = 50;
const BD_BOUNDS = { minLat: 20.5, maxLat: 26.7, minLng: 88, maxLng: 92.8 };

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export async function POST({ request }) {
  // এরর রিপোর্টের client: service role client তৈরির পর সেট হয়
  let reportDb = null;
  try {
    // লগইন ছাড়া সেভ নয় (আগে যে কেউ নাম বসাতে পারত → stored XSS ঝুঁকি)
    const { user: authUser, error: authError } = await getAuthedUser(request);
    if (authError) {
      return new Response(JSON.stringify({ error: authError }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = await request.json();
    const name = (body?.name || '').trim();
    const lat = Number(body?.lat);
    const lng = Number(body?.lng);

    if (!name || name.length < 2 || name.length > 60) {
      return new Response(JSON.stringify({ error: 'নাম ২-৬০ অক্ষরের মধ্যে হতে হবে' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // HTML/কন্ট্রোল ক্যারেক্টার নয় (পরে ড্রপডাউনে দেখানো হয়)
    if (/[<>"`\u0000-\u001F\u007F]/.test(name)) {
      return new Response(JSON.stringify({ error: 'নামে অবৈধ চিহ্ন আছে' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < BD_BOUNDS.minLat ||
      lat > BD_BOUNDS.maxLat ||
      lng < BD_BOUNDS.minLng ||
      lng > BD_BOUNDS.maxLng
    ) {
      return new Response(JSON.stringify({ error: 'অবৈধ লোকেশন' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
    const serviceRoleKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    reportDb = supabaseAdmin;

    const allowed = await checkRateLimit(supabaseAdmin, {
      scope: 'loc_save_user', subject: authUser.id, windowMinutes: 60, limit: PER_USER_HOUR, route: '/api/save-location-suggestion',
    });
    if (!allowed) {
      return new Response(JSON.stringify({ error: 'অল্প সময়ে অনেক জায়গা যোগ হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // কাছাকাছি (~500 মিটার বক্স) আগে থেকে কোনো সাজেশন আছে কিনা চেক —
    // ছোট রেঞ্জে DB থেকে টেনে এনে নিখুঁত দূরত্ব হিসাব করা হচ্ছে
    const latDelta = 0.005;
    const lngDelta = 0.005;
    const { data: nearby, error: nearbyError } = await supabaseAdmin
      .from('location_suggestions')
      .select('id, lat, lng')
      .gte('lat', lat - latDelta)
      .lte('lat', lat + latDelta)
      .gte('lng', lng - lngDelta)
      .lte('lng', lng + lngDelta);
    if (nearbyError) {
      await reportServerError(reportDb, {
        route: '/api/save-location-suggestion',
        action: 'save_location_nearby',
        title: 'লোকেশন সেভ: কাছাকাছি সাজেশন চেক ব্যর্থ (ডুপ্লিকেট চেক হয়নি)',
        message: nearbyError.message,
        code: nearbyError.code,
        status: 200,
      });
    }

    const isDuplicate = (nearby || []).some(
      (row) => haversineMeters(lat, lng, row.lat, row.lng) < DUPLICATE_RADIUS_METERS
    );

    if (isDuplicate) {
      return new Response(JSON.stringify({ success: true, skipped: 'duplicate' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const { error: insertError } = await supabaseAdmin.from('location_suggestions').insert({
      name,
      lat,
      lng,
      source: 'user_confirmed',
    });

    if (insertError) {
      await reportServerError(reportDb, {
        route: '/api/save-location-suggestion',
        action: 'save_location_insert',
        title: 'লোকেশন সাজেশন সেভ (insert) ব্যর্থ',
        message: insertError.message,
        code: insertError.code,
        status: 500,
      });
      return new Response(JSON.stringify({ error: 'সেভ ব্যর্থ: ' + insertError.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    await reportServerError(reportDb, {
      route: '/api/save-location-suggestion',
      action: 'save_location_unexpected',
      title: 'লোকেশন সাজেশন সেভ: অপ্রত্যাশিত ক্র্যাশ',
      message: err && err.message,
      status: 500,
    });
    return new Response(JSON.stringify({ error: 'অপ্রত্যাশিত ত্রুটি: ' + err.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
