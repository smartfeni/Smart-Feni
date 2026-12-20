// path: src/pages/api/delivery/raise-dispute.js
//
// আপডেট (এরর মনিটরিং, ধাপ ৯ — ডেলিভারি গ্রুপ): serverErrorReporter.js দিয়ে অ্যাডমিন এরর লগে রিপোর্ট —
// delivery_dispute_request_lookup, delivery_dispute_admin_config, delivery_dispute_update,
// delivery_dispute_admin_list, delivery_dispute_unexpected। ৪০০/৪০১/৪০৩/৪০৪ রিপোর্ট হয় না।
// রেসপন্স ও লজিক অপরিবর্তিত।
//
// ============================================================
// API এন্ডপয়েন্ট: ডেলিভারি নিয়ে ক্লেইম/সমস্যা রিপোর্ট (/api/delivery/raise-dispute)
// কাস্টমার বা রাইডার — দুইজনেই status "delivered" অবস্থায় ডিসপিউট রেইজ করতে পারবে
// (যেমন: রাইডার confirm করছে না, বা ডেলিভারি নিয়ে সমস্যা আছে)।
// status -> disputed, admin panel এ ফ্ল্যাগ হয়ে যায়, resolve-dispute.js
// দিয়ে এডমিন পরে ফাইনাল ডিসিশন দিবে।
//
// আপডেট (এই সেশন): reason এখন সত্যিই সেভ হয় — delivery_requests এ
// dispute_reason, disputed_by, disputed_at কলাম যোগ হয়েছে (migration)।
// আগে এই তথ্য শুধু status=disputed করে দিত, কারণ কোথাও সেভ হতো না —
// এডমিন প্যানেলে দেখানোর মতো কিছু ছিল না। এখন এডমিন ডিসপিউট
// রিজলভ করার আগে reason + কে রিপোর্ট করেছে (customer/rider) দেখতে পারবে।
// ============================================================

import { getAuthedUser, getAdminClient } from '../../../lib/deliverySupabase.js';
import { sendBulkNotifications } from '../../../lib/notify.js';
import { reportServerError } from '../../../lib/serverErrorReporter.js';

export const prerender = false;

const ROUTE = '/api/delivery/raise-dispute';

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

    const { requestId, reason } = await request.json();

    if (!requestId || !reason) {
      return new Response(
        JSON.stringify({ error: 'requestId ও সমস্যার বিবরণ (reason) আবশ্যক' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { data: deliveryRequest, error: reqError } = await client
      .from('delivery_requests')
      .select('id, status, customer_profile_id, accepted_rider_id, updated_at')
      .eq('id', requestId)
      .maybeSingle();

    if (reqError) {
      // শুধু DB এরর রিপোর্ট; "পাওয়া যায়নি" স্বাভাবিক পরিস্থিতি
      await reportServerError(reportClient, {
        route: ROUTE,
        action: 'delivery_dispute_request_lookup',
        title: 'ডিসপিউট: রিকোয়েস্ট পড়া ব্যর্থ',
        message: reqError.message,
        code: reqError.code,
        status: 404,
      });
    }

    if (reqError || !deliveryRequest) {
      return new Response(
        JSON.stringify({ error: 'রিকোয়েস্ট পাওয়া যায়নি' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // caller কাস্টমার নাকি রাইডার তা যাচাই — এই ডেলিভারির সাথে সম্পর্কিত কিনা
    const isCustomer = deliveryRequest.customer_profile_id === user.id;
    let isRider = false;

    if (!isCustomer) {
      const { data: rider } = await client
        .from('delivery_riders')
        .select('id')
        .eq('profile_id', user.id)
        .maybeSingle();
      isRider = rider && rider.id === deliveryRequest.accepted_rider_id;
    }

    if (!isCustomer && !isRider) {
      return new Response(
        JSON.stringify({ error: 'এই ডেলিভারির সাথে তোমার সম্পর্ক নেই' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const allowedStatuses = ['confirmed', 'delivered', 'completed'];
    if (!allowedStatuses.includes(deliveryRequest.status)) {
      return new Response(
        JSON.stringify({ error: 'এই অবস্থায় ডিসপিউট রেইজ করা যাবে না' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // completed হওয়ার পর ১ ঘন্টা পর্যন্ত ডিসপিউট রেইজ করা যাবে (যেমন
    // পণ্য পাওয়ার পর ত্রুটি ধরা পড়লে সাথে সাথে না হলেও রিপোর্ট করার
    // সুযোগ থাকা দরকার) — এরপর আর যাবে না। আলাদা completed_at কলাম
    // নাই, তাই updated_at ব্যবহার করা হলো (confirm-delivery.js এটাই
    // completed হওয়ার মুহূর্তে সেট করে, আর completed টার্মিনাল স্টেট
    // হওয়ায় এরপর আর বদলায় না — নিরাপদ প্রক্সি)
    if (deliveryRequest.status === 'completed') {
      const completedAt = new Date(deliveryRequest.updated_at).getTime();
      const oneHourMs = 60 * 60 * 1000;
      if (Date.now() - completedAt > oneHourMs) {
        return new Response(
          JSON.stringify({ error: 'সম্পন্ন হওয়ার ১ ঘন্টার মধ্যেই শুধু ডিসপিউট রেইজ করা যায়' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    const { client: adminClient, error: adminError } = getAdminClient();
    if (adminError) {
      // সার্ভিস-কী কনফিগ সমস্যা — ইউজারের client দিয়ে রিপোর্ট
      await reportServerError(reportClient, {
        route: ROUTE,
        action: 'delivery_dispute_admin_config',
        title: 'ডিসপিউট: সার্ভার কনফিগ সমস্যা (service role)',
        message: adminError,
        status: 500,
      });
      return new Response(JSON.stringify({ error: adminError }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // রিপোর্টকারী কে (customer/rider) সেটাও reason এর সাথে prefix করে রাখা হচ্ছে,
    // যাতে এডমিন সহজে বুঝতে পারে কার অভিযোগ
    const reporterLabel = isCustomer ? 'কাস্টমার' : 'রাইডার';
    const fullReason = `[${reporterLabel} রিপোর্ট করেছে] ${reason}`;

    const { data: updated, error: updateError } = await adminClient
      .from('delivery_requests')
      .update({
        status: 'disputed',
        dispute_reason: fullReason,
        disputed_by: user.id,
        disputed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .select()
      .single();

    if (updateError || !updated) {
      await reportServerError(reportClient, {
        route: ROUTE,
        action: 'delivery_dispute_update',
        title: 'ডিসপিউট রেইজ ব্যর্থ',
        message: updateError?.message || 'update থেকে কোনো রো ফেরত আসেনি',
        code: updateError?.code,
        status: 500,
      });
      return new Response(
        JSON.stringify({ error: 'ডিসপিউট রেইজ ব্যর্থ: ' + (updateError?.message || 'অজানা কারণ') }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // শুধু এডমিনদের জানানো হবে — অন্য পক্ষকে (যে রিপোর্ট করেনি) ইচ্ছাকৃতভাবে
    // জানানো হচ্ছে না, যাতে এডমিন প্রথমে নিজে দেখে সিদ্ধান্ত নিতে পারে,
    // দুই পক্ষ একে অপরের সাথে আগেভাগে তর্কে না জড়ায়। best-effort,
    // ব্যর্থ হলেও ডিসপিউট রেইজ সফল হয়েছে এই রেসপন্সে প্রভাব পড়বে না
    // রিপোর্ট সাপোর্ট চ্যাটে থ্রেড হয়ে খোলে (DB: support_report_delivery); ব্যর্থ হলে আগের মতো অ্যাডমিন নোটিফিকেশনই যায়
    let supportThreadId = null;
    try {
      const { data: tid, error: tErr } = await adminClient.rpc('support_report_delivery', {
        p_request_id: requestId,
        p_reporter: user.id,
        p_reason: reason,
      });
      if (!tErr && tid) {
        supportThreadId = tid;
      } else if (tErr) {
        await reportServerError(reportClient, {
          route: ROUTE,
          action: 'delivery_dispute_support_thread',
          title: 'ডিসপিউট: সাপোর্ট থ্রেড খোলা ব্যর্থ (ডিসপিউট সেভ হয়েছে)',
          message: tErr.message,
          code: tErr.code,
          status: 200,
        });
      }
    } catch (_) { /* আগের নোটিফিকেশনেই ফলব্যাক */ }

    const categoryLabel = updated.category === 'ride' ? 'রাইড' : 'ডেলিভারি';

    const { data: admins, error: adminsError } = await adminClient
      .from('profiles')
      .select('id')
      .eq('role', 'admin');

    if (adminsError) {
      // শুধু রিপোর্ট — ডিসপিউট সেভ হয়েছে, কিন্তু অ্যাডমিনদের নোটিফিকেশন যাবে না
      await reportServerError(reportClient, {
        route: ROUTE,
        action: 'delivery_dispute_admin_list',
        title: 'ডিসপিউট: অ্যাডমিন তালিকা পড়া ব্যর্থ (নোটিফিকেশন যায়নি)',
        message: adminsError.message,
        code: adminsError.code,
        status: 200,
      });
    }

    if (!supportThreadId) await sendBulkNotifications(adminClient, (admins || []).map((a) => a.id), () => ({
      message: `নতুন ডিসপিউট রিপোর্ট হয়েছে (${reporterLabel}) — ${categoryLabel} রিকোয়েস্ট`,
      category: 'system',
      actionUrl: '/admin/delivery-disputes',
      relatedEntityType: 'delivery_request',
      relatedEntityId: requestId,
      senderType: 'system',
      priority: 'high',
    }));

    return new Response(
      JSON.stringify({ success: true, request: updated, support_thread_id: supportThreadId }),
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
      action: 'delivery_dispute_unexpected',
      title: 'ডিসপিউট: অপ্রত্যাশিত ক্র্যাশ',
      message: err && err.message,
      status: 500,
    });
    return new Response(
      JSON.stringify({ error: 'অপ্রত্যাশিত ত্রুটি: ' + err.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
