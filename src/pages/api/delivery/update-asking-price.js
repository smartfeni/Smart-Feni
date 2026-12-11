// path: src/pages/api/delivery/update-asking-price.js
//
// আপডেট (এরর মনিটরিং, ধাপ ৯ — ডেলিভারি গ্রুপ): serverErrorReporter.js দিয়ে অ্যাডমিন এরর লগে রিপোর্ট —
// delivery_price_request_lookup, delivery_price_active_query, delivery_price_update,
// delivery_price_unexpected। ৪০০/৪০১/৪০৩/৪০৪ এবং রেস কন্ডিশন (PGRST116) রিপোর্ট হয় না।
// রেসপন্স ও লজিক অপরিবর্তিত।
//
// আপডেট (N19): sendBulkNotifications এ priority: 'high' যোগ — দাম বাড়ানো হিরোদের সাথে সাথে জানা দরকার।
// ============================================================
// API এন্ডপয়েন্ট: কাস্টমার নিজের প্রস্তাবিত মূল্য বাড়াবে
// (/api/delivery/update-asking-price)
// নিয়ম: শুধু বাড়ানো যাবে, কমানো যাবে না — কমাতে চাইলে
// রিকোয়েস্ট বাতিল করে নতুন করে পোস্ট করতে হবে।
// ============================================================

import { getAuthedUser, getAdminClient } from '../../../lib/deliverySupabase.js';
import { sendBulkNotifications } from '../../../lib/notify.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';

export const prerender = false;

const ROUTE = '/api/delivery/update-asking-price';

export async function POST({ request }) {
  // এরর রিপোর্টের ক্লায়েন্ট: লগইনের পর ইউজারের নিজের client (যাতে এরর লগে ইউজার আইডি যায়)
  let reportClient = null;

  try {
    const { client, user, error: authError } = await getAuthedUser(request);
    if (authError) {
      return new Response(JSON.stringify({ error: authError }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    reportClient = client;

    const { requestId, newPrice } = await request.json();

    if (!requestId || !newPrice) {
      return new Response(
        JSON.stringify({ error: 'requestId ও newPrice আবশ্যক' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const price = Number(newPrice);
    if (!Number.isFinite(price) || price <= 0) {
      return new Response(
        JSON.stringify({ error: 'সঠিক দাম দাও' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // RLS নিজেই নিশ্চিত করবে এটা এই কাস্টমারের নিজের রিকোয়েস্ট কিনা
    const { data: reqRow, error: reqError } = await client
      .from('delivery_requests')
      .select('id, status, customer_asking_price, customer_profile_id, promo_code')
      .eq('id', requestId)
      .maybeSingle();

    if (reqError) {
      // শুধু DB এরর রিপোর্ট; "পাওয়া যায়নি" স্বাভাবিক পরিস্থিতি
      await reportServerError(reportClient, {
        route: ROUTE,
        action: 'delivery_price_request_lookup',
        title: 'দাম বাড়ানো: রিকোয়েস্ট পড়া ব্যর্থ',
        message: reqError.message,
        code: reqError.code,
        status: 404,
      });
    }

    if (reqError || !reqRow) {
      return new Response(
        JSON.stringify({ error: 'রিকোয়েস্ট পাওয়া যায়নি' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (reqRow.customer_profile_id !== user.id) {
      return new Response(
        JSON.stringify({ error: 'এটা তোমার রিকোয়েস্ট না' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (reqRow.status !== 'open') {
      return new Response(
        JSON.stringify({ error: 'এই রিকোয়েস্ট আর খোলা নাই' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // অফারের অর্ডারে চার্জ ফিক্সড (যেমন বিজয় দিবস ৳১৬) — বদলানো যায় না
    if (reqRow.promo_code) {
      return new Response(
        JSON.stringify({ error: 'অফারের অর্ডারে ডেলিভারি চার্জ বদলানো যায় না', code: 'PROMO_FIXED' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const currentAsking = Number(reqRow.customer_asking_price);
    if (price <= currentAsking) {
      return new Response(
        JSON.stringify({ error: `বর্তমান দামের (৳${currentAsking}) চেয়ে বেশি দিতে হবে, কমানো যাবে না` }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // নতুন দাম অবশ্যই বর্তমান সর্বনিম্ন হিরো অফারের চেয়ে কম থাকতে হবে —
    // নাহলে কাস্টমার সরাসরি accept-best-price দিয়ে ওই হিরোর অফারই
    // নিয়ে নিতে পারবে, নতুন করে দাম বাড়িয়ে অফারকে ছাড়িয়ে যাওয়ার
    // দরকার নাই (এটাই নেগোসিয়েশনের জায়গা খোলা রাখে)
    const { data: activeOffers, error: activeOffersError } = await client
      .from('delivery_offers')
      .select('offer_price, rider_profile_id')
      .eq('request_id', requestId)
      .eq('status', 'active');

    if (activeOffersError) {
      // শুধু রিপোর্ট — আচরণ অপরিবর্তিত (ফেইল হলে লিস্ট ফাঁকা ধরা হয়, মানে সর্বনিম্ন-অফার চেক এড়িয়ে যায়)
      await reportServerError(reportClient, {
        route: ROUTE,
        action: 'delivery_price_active_query',
        title: 'দাম বাড়ানো: বর্তমান অফার তালিকা পড়া ব্যর্থ',
        message: activeOffersError.message,
        code: activeOffersError.code,
        status: 200,
      });
    }

    const lowestOffer = (activeOffers || []).reduce(
      (min, o) => (o.offer_price < min ? o.offer_price : min),
      Infinity
    );

    if (lowestOffer !== Infinity && price >= lowestOffer) {
      return new Response(
        JSON.stringify({ error: `নতুন দাম অবশ্যই বর্তমান সর্বনিম্ন হিরো অফারের (৳${lowestOffer}) চেয়ে কম হতে হবে — এর বেশি হলে সরাসরি ওই অফারই গ্রহণ করুন` }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: updated, error: updateError } = await client
      .from('delivery_requests')
      .update({ customer_asking_price: price, updated_at: new Date().toISOString() })
      .eq('id', requestId)
      .eq('status', 'open')
      .select()
      .single();

    if (updateError || !updated) {
      // PGRST116 = কোনো রো মেলেনি (চেক ও আপডেটের মাঝে রিকোয়েস্ট আর open নেই, রেস) — রিপোর্ট নয়
      if (updateError && updateError.code !== 'PGRST116') {
        await reportServerError(reportClient, {
          route: ROUTE,
          action: 'delivery_price_update',
          title: 'দাম আপডেট ব্যর্থ',
          message: updateError.message,
          code: updateError.code,
          status: 500,
        });
      }
      return new Response(
        JSON.stringify({ error: 'দাম আপডেট ব্যর্থ: ' + (updateError?.message || 'অজানা কারণ') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // একটিভ অফার দেওয়া হিরোদের জানানো — কাস্টমার দাম বাড়িয়েছে, হয়তো
    // তারা আরেকটু কম অফার দিয়ে জিততে পারবে। best-effort, ব্যর্থ হলেও
    // দাম আপডেট সফল হয়েছে এই রেসপন্সে প্রভাব পড়বে না। উপরে যাচাইয়ের
    // জন্য আনা activeOffers-ই রিইউজ করা হলো, আলাদা কুয়েরির দরকার নাই
    const { client: adminClient } = getAdminClient();
    if (adminClient) {
      const riderProfileIds = (activeOffers || []).map((o) => o.rider_profile_id).filter(Boolean);
      const categoryLabel = updated.category === 'ride' ? 'রাইড' : 'ডেলিভারি';
      await sendBulkNotifications(adminClient, riderProfileIds, () => ({
        message: `একটা ${categoryLabel} রিকোয়েস্টে কাস্টমার দাম বাড়িয়েছেন — নতুন করে অফার দিয়ে দেখুন`,
        category: 'rider_offer',
        actionUrl: updated.category === 'ride' ? '/ride-hero' : '/delivery-hero',
        relatedEntityType: 'delivery_request',
        relatedEntityId: requestId,
        senderType: 'customer',
        senderId: user.id,
        priority: 'high',
      }));
    }

    return new Response(
      JSON.stringify({ success: true, request: updated }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    // লগইনের আগেই ক্র্যাশ করলে reportClient নেই — তখন service role client
    let fallbackClient = reportClient;
    if (!fallbackClient) {
      try {
        fallbackClient = getAdminClient().client || null;
      } catch (_) {
        fallbackClient = null;
      }
    }
    await reportServerError(fallbackClient, {
      route: ROUTE,
      action: 'delivery_price_unexpected',
      title: 'দাম বাড়ানো: অপ্রত্যাশিত ক্র্যাশ',
      message: err && err.message,
      status: 500,
    });
    return new Response(
      JSON.stringify({ error: 'অপ্রত্যাশিত ত্রুটি: ' + err.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
