// path: src/lib/messengerLabels.ts
// ============================================================
// Messenger চ্যাটে লেবেল (Meta Business Suite ইনবক্সে দেখা যায়, ফিল্টার করা যায়) — SF, ১৮ ডিসে ২০২৬।
// বট কথোপকথনের ঘটনা দেখে লেবেল বসায় (messengerBot.ts): অর্ডার, খেজুর রস, দামের প্রশ্ন, অভিযোগ,
// অ্যাডমিন দেখবে, অর্ডার কনফার্ম।
//
// - লেবেলের নাম/Meta আইডি: public.messenger_labels (key → name, fb_label_id)। আইডি না থাকলে প্রথমবার
//   Meta-য় লেবেল বানিয়ে আইডি সেভ হয়, পরে আবার ব্যবহার।
// - কথোপকথনে কোন লেবেল বসেছে: messenger_conversations.labels (কনসোলে চিপ হিসেবে দেখায়)।
// - ব্যর্থ হলে (যেমন পেজ অ্যাডমিন Page Contact Terms মানেননি) বট থামে না, শুধু এরর রিপোর্ট।
// - বট পরীক্ষায় (sandbox) Meta-য় কিছু যায় না, শুধু DB-তে লেবেল বসে।
// ============================================================

import { reportServerError } from './serverErrorReporter.js';

export type LabelKey = 'order' | 'khejur' | 'price' | 'complaint' | 'admin' | 'confirmed';

const GRAPH = 'https://graph.facebook.com/v21.0';
const ROUTE = '/api/messenger/webhook';

async function graph(path: string, pageToken: string, body: Record<string, string>) {
  const res = await fetch(GRAPH + path + '?access_token=' + encodeURIComponent(pageToken), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(String(data?.error?.message || res.status).slice(0, 200)), { code: data?.error?.code ?? res.status });
  return data;
}

async function fbLabelId(db: any, pageToken: string, key: LabelKey): Promise<string> {
  const { data: row, error } = await db.from('messenger_labels').select('name, fb_label_id').eq('key', key).maybeSingle();
  if (error || !row) throw new Error('label row missing: ' + key);
  if (row.fb_label_id) return row.fb_label_id;
  const made = await graph('/me/custom_labels', pageToken, { page_label_name: row.name });
  const id = String(made?.id || '');
  if (!id) throw new Error('no label id');
  await db.from('messenger_labels').update({ fb_label_id: id }).eq('key', key).is('fb_label_id', null);
  const { data: again } = await db.from('messenger_labels').select('fb_label_id').eq('key', key).maybeSingle();
  return again?.fb_label_id || id; // একসাথে দুইবার বানালে প্রথমটাই থাকে
}

// কথোপকথনে লেবেল বসানো। আগেই বসে থাকলে কিছু করে না। কখনো throw করে না।
export async function addLabel(ctx: { db: any; pageToken: string; sandbox?: unknown }, conv: { id: string; psid: string; labels?: string[] | null }, key: LabelKey) {
  if (Array.isArray(conv.labels) && conv.labels.includes(key)) return; // কথোপকথনের সারিতে আগেই আছে: DB/Meta কল নয়
  try {
    const { data: cur } = await ctx.db.from('messenger_conversations').select('labels').eq('id', conv.id).maybeSingle();
    const have: string[] = Array.isArray(cur?.labels) ? cur.labels : [];
    if (have.includes(key)) { conv.labels = have; return; }
    if (!ctx.sandbox && ctx.pageToken) {
      const id = await fbLabelId(ctx.db, ctx.pageToken, key);
      const attach = () => graph('/' + encodeURIComponent(id) + '/label', ctx.pageToken, { user: conv.psid });
      // টাইমআউটে একবার আবার চেষ্টা (একই লেবেল দুবার বসালে ক্ষতি নেই)
      await attach().catch((e: any) => { if (e?.name !== 'TimeoutError') throw e; return attach(); });
    }
    conv.labels = [...have, key];
    await ctx.db.from('messenger_conversations').update({ labels: conv.labels }).eq('id', conv.id);
  } catch (e: any) {
    try {
      await reportServerError(ctx.db, {
        route: ROUTE, action: 'messenger_label', title: 'Messenger: চ্যাটে লেবেল বসানো যায়নি',
        message: String(e?.message || e).slice(0, 200), code: e?.code ?? null, status: 502,
      });
    } catch { /* উপেক্ষা */ }
  }
}

// কথা দেখে কোন লেবেল (AI-র সিদ্ধান্তের পরে, শব্দ মিলিয়ে শুধু বিষয় চেনা — উত্তর নয়)
export const RE_KHEJUR = /খে[ঁ]?জু[রড়]|khejur|date\s*juice/i;
export const RE_PRICE = /দাম|চার্জ|ভাড়া|কত\s*টাকা|কতো?\s*টাকা|price|charge|rate|koto\s*taka|dam\b/i;
