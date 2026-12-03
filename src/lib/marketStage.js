// path: src/lib/marketStage.js
// ============================================================
// কুইক ডেলিভারি অর্ডারের ধাপ — /market/order ও /my-orders একই নিয়মে দেখায়।
// - অগ্রিমের সময়সীমা: রাইডার কনফার্মের (market_accepted_at) ১ ঘণ্টা পর।
//   DB-র market_advance_watch শুধু market_stage null/'awaiting_advance' অর্ডার অটো-বাতিল করে
//   (জমা দেওয়া বা মেলেনি এমন অর্ডারে সময় গোনা হয় না)।
// ============================================================

export const ADVANCE_WINDOW_MS = 60 * 60 * 1000;
export const REPORT_WINDOW_MS = 60 * 60 * 1000;

// ফেরত: review | finding | expired | advance | pickup | onway | done | cancelled | disputed
export function marketStage(r) {
  if (!r) return 'finding';
  if (r.status === 'cancelled') return 'cancelled';
  if (r.status === 'disputed') return 'disputed';
  if (r.status === 'completed' || r.status === 'delivered') return 'done';
  if (r.status === 'confirmed') {
    if (r.pickup_done_at) return 'onway';
    return r.is_market && !r.advance_verified ? 'advance' : 'pickup';
  }
  if (r.publish_status === 'pending' || r.publish_status === 'hold') return 'review';
  if (r.expires_at && new Date(r.expires_at).getTime() < Date.now()) return 'expired';
  return 'finding';
}

// অগ্রিমের সময় গোনা চলছে কিনা (জমা/মেলেনি হলে না)
export function advanceClockRunning(r) {
  return !!(r && r.market_accepted_at && marketStage(r) === 'advance'
    && (!r.market_stage || r.market_stage === 'awaiting_advance'));
}

// অগ্রিমের বাকি সময় (ms, ০-র নিচে নয়); সময় গোনা না চললে null
export function advanceLeftMs(r) {
  if (!advanceClockRunning(r)) return null;
  return Math.max(0, new Date(r.market_accepted_at).getTime() + ADVANCE_WINDOW_MS - Date.now());
}

// ডেলিভারি শেষ হওয়ার সময় (রিপোর্টের ১ ঘণ্টা এখান থেকে)
export function completedAtMs(r) {
  const t = r && (r.market_completed_at || r.updated_at);
  return t ? new Date(t).getTime() : 0;
}
