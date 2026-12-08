// ============================================================
// API এন্ডপয়েন্ট: প্রোফাইল ছবি আপলোড (/api/upload-avatar)
// আগে ক্লায়েন্ট থেকে সরাসরি supabase.storage.upload() কল করা হতো,
// কিন্তু listing-images বাকেটে ইউজারের SELECT পলিসি না থাকায় Storage-এর
// INSERT…RETURNING ফেইল করত ("new row violates row-level security policy"
// — রোলব্যাক টেস্টে কনফার্ম, ২ নভে ২০২৬)।
// এই রুট service role key দিয়ে সরাসরি আপলোড করে, তাই ইউজার-RLS
// বাইপাস হয়ে যায়। ইউজারের পরিচয় client-এর
// পাঠানো userId থেকে না নিয়ে, Authorization header-এর access
// token থেকে সার্ভার নিজে যাচাই করে বের করে (নিরাপত্তার জন্য)।
// আপডেট: আপলোডে cacheControl = ১ বছর (ছবি দ্রুত লোড হওয়ার জন্য)।
// আপডেট (এরর মনিটরিং, ধাপ ৯): সার্ভারের ৫০০ এরর (কনফিগ, Storage আপলোড, অপ্রত্যাশিত)
// public.report_client_error() দিয়ে /admin/errors-এ যায়। ৪০০/৪০১ (ইউজারের ভুল/সেশন) রিপোর্ট হয় না।
// ============================================================

import { createClient } from '@supabase/supabase-js';
import { reportServerError } from '../../lib/serverErrorReporter.js';
import { r2Configured, r2Put, r2PublicUrl } from '../../lib/r2.js';
// আসল বাইট দেখে ছবি যাচাই + সাইজ সীমা (upload-image.js-এর একই নিয়ম)
import { MAX_UPLOAD_BYTES, sniffImageType } from '../../lib/uploadGuard.js';

export const prerender = false;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function POST({ request }) {
  let reportClient = null;
  try {
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace('Bearer ', '').trim();

    if (!token) {
      return json({ error: 'অনুমতি নেই, আগে লগইন করুন' }, 401);
    }

    const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
    const serviceRoleKey = import.meta.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      // সার্ভিস ক্লায়েন্ট নেই, তাই রিপোর্ট পাঠানো সম্ভব নয় — শুধু লগ
      console.error('upload-avatar: সার্ভার কনফিগারেশন ঠিক নেই');
      return json({ error: 'সার্ভার কনফিগারেশন ঠিক নেই' }, 500);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    reportClient = supabaseAdmin;

    // টোকেন যাচাই করে আসল ইউজার আইডি বের করা হচ্ছে — ক্লায়েন্ট থেকে
    // পাঠানো কোনো userId কখনো সরাসরি বিশ্বাস করা হয় না
    const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);

    if (userError || !userData?.user) {
      return json({ error: 'সেশন যাচাই ব্যর্থ, আবার লগইন করুন' }, 401);
    }

    const userId = userData.user.id;

    const formData = await request.formData();
    const file = formData.get('file');

    if (!file || typeof file === 'string') {
      return json({ error: 'ফাইল পাওয়া যায়নি' }, 400);
    }

    if (typeof file.size === 'number' && file.size > MAX_UPLOAD_BYTES) {
      return json({ error: 'ছবি ৪MB-এর বেশি, ছোট করে দিন' }, 413);
    }
    const arrayBuffer = await file.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_UPLOAD_BYTES) {
      return json({ error: 'ছবি ৪MB-এর বেশি, ছোট করে দিন' }, 413);
    }
    // ফাইলের নাম/টাইপ নয়, আসল বাইট দেখে: jpeg/png/webp/gif ছাড়া কিছু নয়; এক্সটেনশনও সেখান থেকে
    const sniffed = sniffImageType(new Uint8Array(arrayBuffer, 0, Math.min(16, arrayBuffer.byteLength)));
    if (!sniffed) {
      return json({ error: 'শুধু JPG, PNG, WEBP বা GIF ছবি আপলোড করা যায়' }, 415);
    }
    const filePath = `avatars/${userId}-${Date.now()}.${sniffed.ext}`;

    // R2 (Cloudflare): নতুন প্রোফাইল ছবি এখানে যায় (egress ফ্রি); ব্যর্থ হলে নিচে Supabase-এ ফলব্যাক
    if (r2Configured()) {
      try {
        const r2 = await r2Put(filePath, new Uint8Array(arrayBuffer), sniffed.type);
        if (r2.ok || r2.dup) {
          return json({ url: r2PublicUrl(filePath) }, 200);
        }
        console.error('avatar R2 upload status:', r2.status);
      } catch (r2Err) {
        console.error('avatar R2 upload error:', r2Err && r2Err.message);
      }
    }

    const { error: uploadError } = await supabaseAdmin.storage
      .from('listing-images')
      .upload(filePath, arrayBuffer, {
        upsert: true,
        contentType: sniffed.type,
        // প্রতিটা আপলোডের পাথ ইউনিক (userId + timestamp), তাই ১ বছরের ক্যাশ নিরাপদ।
        // আগে ডিফল্ট ১ ঘণ্টা ছিল — ফলে অ্যাপ/ব্রাউজার ঘণ্টায় ঘণ্টায় ছবি আবার নামাতো।
        cacheControl: '31536000',
      });

    if (uploadError) {
      console.error('avatar upload error:', uploadError.message);
      await reportServerError(supabaseAdmin, {
        route: '/api/upload-avatar',
        action: 'avatar_upload_storage',
        title: 'প্রোফাইল ছবি আপলোড ব্যর্থ (Storage)',
        message: uploadError.message,
        code: uploadError.statusCode || uploadError.code,
        status: 500,
      });
      return json({ error: 'ছবি আপলোড ব্যর্থ: ' + uploadError.message }, 500);
    }

    const { data: publicData } = supabaseAdmin.storage.from('listing-images').getPublicUrl(filePath);

    return json({ url: publicData?.publicUrl || null }, 200);
  } catch (err) {
    console.error('upload-avatar API এরর:', err);
    await reportServerError(reportClient, {
      route: '/api/upload-avatar',
      action: 'avatar_upload_unexpected',
      title: 'প্রোফাইল ছবি API অপ্রত্যাশিত এরর',
      message: err?.message || String(err),
      status: 500,
    });
    return json({ error: 'অপ্রত্যাশিত সমস্যা হয়েছে' }, 500);
  }
}