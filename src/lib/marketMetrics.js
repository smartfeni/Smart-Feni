// path: src/lib/marketMetrics.js
// ============================================================
// কুইক ডেলিভারির অর্ডারের হিসাব (মেট্রিক) — /admin/quick-delivery ও /console/qd-stats একই কোড।
// ডেটা: delivery_requests (is_market, গত ৩০ দিন)। RLS: delivery_orders.view / disputes.view / অ্যাডমিন।
// হিসাব ব্রাউজারে: মোট, সম্পন্ন, বাতিলের হার, রাইডার কনফার্ম ও ডেলিভারির গড় সময়,
//   কাস্টমার (আবার এসেছেন), বাতিলের কারণ। ৭/৩০ দিন বদলানো যায়।
// সব লেখা textContent দিয়ে (cancel_reason-এ ইউজারের লেখা থাকতে পারে)।
// স্টাইল: নিজের <style> একবার বসায় (JS-এ বানানো HTML, তাই গ্লোবাল)।
// ============================================================

const bnN = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);

function injectStyle() {
  if (document.getElementById('sf-mm-style')) return;
  const st = document.createElement('style');
  st.id = 'sf-mm-style';
  st.textContent = `
    .mm-box { background: #fff; border: 1px solid #E5EAF0; border-radius: 18px; padding: 14px; color: #1B2A4A; }
    .mm-sh { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
    .mm-sh b { font-size: 14px; color: #4A5568; }
    .mm-seg { display: flex; background: #EEF1F6; border-radius: 12px; padding: 3px; }
    .mm-seg button { min-height: 38px; min-width: 64px; border: 0; border-radius: 10px; background: none; font-family: inherit; font-weight: 700; font-size: 13.5px; color: #5B6B86; cursor: pointer; }
    .mm-seg button[aria-pressed='true'] { background: #fff; color: #1B2A4A; box-shadow: 0 1px 4px rgba(15,23,42,.12); }
    .mm-seg button:focus-visible { outline: 3px solid #1B2A4A; outline-offset: 1px; }
    .mm-kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .mm-kpi { background: #F8FAFC; border-radius: 14px; padding: 10px; min-width: 0; }
    .mm-kpi b { display: block; font-size: 20px; line-height: 1.2; }
    .mm-kpi span { display: block; font-size: 12px; color: #5B6B86; font-weight: 600; line-height: 1.35; }
    .mm-kpi.bad b { color: #B91C1C; }
    .mm-reasons { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; }
    .mm-rs-h { font-size: 13px; font-weight: 700; color: #4A5568; }
    .mm-rs { display: grid; grid-template-columns: minmax(0, 1fr) 90px 28px; align-items: center; gap: 8px; font-size: 13px; }
    .mm-rs > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mm-bar { height: 8px; border-radius: 4px; background: #EEF1F6; overflow: hidden; }
    .mm-bar i { display: block; height: 100%; background: #E8551C; border-radius: 4px; }
    .mm-rs b { text-align: right; }
    .mm-note { margin: 10px 0 0; font-size: 12px; color: #64748B; }
  `;
  document.head.appendChild(st);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}
function mins(a, b) { return a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 60000 : null; }
function avg(list) {
  const l = list.filter((x) => x !== null && x >= 0);
  return l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : null;
}
function reasonOf(r) {
  const t = String(r.cancel_reason || '').replace(/^কাস্টমার:\s*/, '').trim();
  return t || 'কারণ নেই';
}

// গত ৩০ দিনের কুইক ডেলিভারি অর্ডার। ব্যর্থ হলে null।
export async function fetchMarketStatRows(supabase) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data, error } = await supabase
    .from('delivery_requests')
    .select('status, created_at, market_accepted_at, market_completed_at, cancel_reason, customer_profile_id')
    .eq('is_market', true)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) return null;
  return data || [];
}

// সংখ্যাগুলো (টেস্টেও কাজে লাগে)
export function computeMarketStats(rows, days) {
  const since = Date.now() - days * 86400000;
  const list = (rows || []).filter((r) => new Date(r.created_at).getTime() >= since);
  const done = list.filter((r) => r.status === 'completed' || r.status === 'delivered');
  const canc = list.filter((r) => r.status === 'cancelled');
  const ended = done.length + canc.length;
  const byCust = {};
  list.forEach((r) => { if (r.customer_profile_id) byCust[r.customer_profile_id] = (byCust[r.customer_profile_id] || 0) + 1; });
  const reasons = {};
  canc.forEach((r) => { const t = reasonOf(r); reasons[t] = (reasons[t] || 0) + 1; });
  return {
    total: list.length,
    done: done.length,
    cancelled: canc.length,
    cancelPct: ended ? Math.round((canc.length / ended) * 100) : 0,
    acceptMin: avg(list.map((r) => mins(r.created_at, r.market_accepted_at))),
    deliverMin: avg(done.map((r) => mins(r.created_at, r.market_completed_at))),
    customers: Object.keys(byCust).length,
    repeat: Object.values(byCust).filter((n) => n > 1).length,
    reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]),
  };
}

// root-এর ভেতরে পুরো কার্ড আঁকে (৭/৩০ দিনের বাটনসহ)
export function mountMarketStats(root, rows, { title = 'অর্ডারের হিসাব', days = 7, note = '' } = {}) {
  injectStyle();
  let cur = days;
  root.textContent = '';
  const box = el('div', 'mm-box');
  const sh = el('div', 'mm-sh');
  sh.appendChild(el('b', '', title));
  const seg = el('div', 'mm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'সময়');
  const kpis = el('div', 'mm-kpis');
  const rs = el('div', 'mm-reasons');
  [[7, '৭ দিন'], [30, '৩০ দিন']].forEach(([d, t]) => {
    const b = el('button', '', t);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(d === cur));
    b.addEventListener('click', () => {
      cur = d;
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      paint();
    });
    seg.appendChild(b);
  });
  sh.appendChild(seg);
  box.appendChild(sh);
  box.appendChild(kpis);
  box.appendChild(rs);
  if (note) box.appendChild(el('p', 'mm-note', note));
  root.appendChild(box);

  function kpi(label, val, bad) {
    const d = el('div', 'mm-kpi' + (bad ? ' bad' : ''));
    d.appendChild(el('b', '', val));
    d.appendChild(el('span', '', label));
    return d;
  }
  function paint() {
    const s = computeMarketStats(rows, cur);
    kpis.textContent = '';
    kpis.appendChild(kpi('মোট অর্ডার', bnN(s.total)));
    kpis.appendChild(kpi('সম্পন্ন', bnN(s.done)));
    kpis.appendChild(kpi('বাতিলের হার', bnN(s.cancelPct) + '%', s.cancelPct >= 40));
    kpis.appendChild(kpi('রাইডার কনফার্মে গড়', s.acceptMin === null ? '—' : bnN(s.acceptMin) + ' মি'));
    kpis.appendChild(kpi('ডেলিভারিতে গড়', s.deliverMin === null ? '—' : bnN(s.deliverMin) + ' মি'));
    kpis.appendChild(kpi('কাস্টমার (আবার এসেছেন)', bnN(s.customers) + ' (' + bnN(s.repeat) + ')'));
    rs.textContent = '';
    if (!s.cancelled) return;
    rs.appendChild(el('div', 'mm-rs-h', 'বাতিলের কারণ'));
    s.reasons.slice(0, 6).forEach(([t, n]) => {
      const row = el('div', 'mm-rs');
      const a = el('span', '', t); a.title = t;
      const bar = el('span', 'mm-bar');
      const i = el('i'); i.style.width = Math.round((n / s.cancelled) * 100) + '%';
      bar.appendChild(i);
      row.appendChild(a); row.appendChild(bar); row.appendChild(el('b', '', bnN(n)));
      rs.appendChild(row);
    });
  }
  paint();
}
