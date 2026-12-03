// path: src/lib/proDash.js
// ============================================================
// Pro ড্যাশবোর্ডের শেয়ার্ড UI (দোকান, পরে ক্লাব/ক্লিনিক)।
// সব লেখা textContent দিয়ে বসে, ইউজারের লেখা নিরাপদ।
// স্টাইল একবার <style id="pdStyle"> হিসেবে ইনজেক্ট হয় (pd- ক্লাস)।
// ============================================================

const CSS = `
.pd-sec { display:flex; flex-direction:column; gap:10px; }
.pd-h { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:6px 2px 0; }
.pd-h b { font-size:15px; color:#1B2A4A; }
.pd-h a, .pd-h button { font:inherit; font-size:13px; font-weight:700; color:#FF6B35; background:none; border:0; cursor:pointer; min-height:44px; padding:0 4px; text-decoration:none; display:inline-flex; align-items:center; }
.pd-todo { display:flex; align-items:center; gap:12px; width:100%; min-height:60px; padding:10px 14px; border-radius:16px; border:1.5px solid #FFD9C4; background:#FFF8F3; color:#1B2A4A; font:inherit; text-align:left; cursor:pointer; }
.pd-todo.info { border-color:#D6E2F5; background:#F5F8FD; }
.pd-todo .pd-ic { width:38px; height:38px; flex:0 0 38px; border-radius:12px; display:flex; align-items:center; justify-content:center; background:#FF6B35; color:#fff; font-size:16px; }
.pd-todo.info .pd-ic { background:#1B2A4A; }
.pd-todo .pd-tx { flex:1; min-width:0; display:flex; flex-direction:column; }
.pd-todo .pd-tx b { font-size:14px; }
.pd-todo .pd-tx small { font-size:12px; color:#6B7891; margin-top:1px; }
.pd-todo .pd-n { font-weight:800; font-size:17px; color:#FF6B35; }
.pd-todo.info .pd-n { color:#1B2A4A; }
.pd-kpis { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; }
.pd-kpi { background:#fff; border-radius:18px; padding:12px 14px; box-shadow:0 2px 12px rgba(27,42,74,.07); display:flex; flex-direction:column; gap:2px; min-width:0; }
.pd-kpi.dark { background:linear-gradient(135deg,#1B2A4A,#2C4372); color:#fff; }
.pd-kpi small { font-size:12px; font-weight:600; color:#6B7891; }
.pd-kpi.dark small { color:#C8D2E6; }
.pd-kpi b { font-size:21px; color:#1B2A4A; line-height:1.25; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.pd-kpi.dark b { color:#fff; }
.pd-kpi span { font-size:12px; color:#6B7891; }
.pd-kpi.dark span { color:#C8D2E6; }
.pd-tiles { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; }
.pd-tile { position:relative; min-height:96px; border-radius:18px; border:0; background:#fff; box-shadow:0 2px 12px rgba(27,42,74,.07); color:#1B2A4A; font:inherit; cursor:pointer; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; padding:12px 6px; text-align:center; }
.pd-tile:active { transform:scale(.97); }
.pd-tile .pd-ti { width:42px; height:42px; border-radius:14px; display:flex; align-items:center; justify-content:center; font-size:18px; background:#FFF1E8; color:#FF6B35; }
.pd-tile b { font-size:13px; font-weight:700; line-height:1.3; }
.pd-tile small { font-size:11px; color:#6B7891; margin-top:-6px; }
.pd-tile .pd-bdg { position:absolute; top:8px; right:8px; min-width:22px; height:22px; padding:0 6px; border-radius:999px; background:#E5484D; color:#fff; font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:center; }
.pd-tile .pd-bdg[hidden] { display:none; }
.pd-tile .pd-bdg.soft { background:#FFF1E8; color:#C2410C; }
.pd-comp { display:flex; flex-direction:column; gap:8px; width:100%; padding:12px 14px; border-radius:18px; border:0; background:#fff; box-shadow:0 2px 12px rgba(27,42,74,.07); font:inherit; color:#1B2A4A; text-align:left; cursor:pointer; }
.pd-comp .pd-ct { display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:14px; }
.pd-comp .pd-bar { height:8px; border-radius:99px; background:#F1F4F8; overflow:hidden; }
.pd-comp .pd-bar i { display:block; height:100%; border-radius:99px; background:linear-gradient(90deg,#FF6B35,#FF9A6B); transition:width .3s; }
.pd-comp small { font-size:12px; color:#6B7891; }
.pd-empty { padding:14px; border-radius:16px; background:#fff; color:#6B7891; font-size:14px; text-align:center; }
`;

export function injectStyle() {
  if (document.getElementById('pdStyle')) return;
  const s = document.createElement('style');
  s.id = 'pdStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

// সেকশনের শিরোনাম; link: { text, onClick }
export function secHead(title, link) {
  const d = el('div', 'pd-h');
  d.appendChild(el('b', '', title));
  if (link) {
    const b = el('button', '', link.text);
    b.type = 'button';
    b.addEventListener('click', link.onClick);
    d.appendChild(b);
  }
  return d;
}

// করণীয় কার্ড: { icon, title, sub, count, tone:'warn'|'info', onClick }
export function todoCard(t) {
  const b = el('button', 'pd-todo' + (t.tone === 'info' ? ' info' : ''));
  b.type = 'button';
  const ic = el('span', 'pd-ic');
  ic.appendChild(el('i', 'fas ' + (t.icon || 'fa-circle-exclamation')));
  b.appendChild(ic);
  const tx = el('span', 'pd-tx');
  tx.appendChild(el('b', '', t.title));
  if (t.sub) tx.appendChild(el('small', '', t.sub));
  b.appendChild(tx);
  if (t.count !== undefined && t.count !== null && t.count !== '') b.appendChild(el('span', 'pd-n', String(t.count)));
  const ch = el('i', 'fas fa-chevron-right');
  ch.style.cssText = 'color:#9AA6BC;font-size:13px;';
  b.appendChild(ch);
  if (t.onClick) b.addEventListener('click', t.onClick);
  return b;
}

// KPI গ্রিড: [{ key, label, value, sub, dark }] → ধারক; key দিয়ে পরে setKpi
export function kpiRow(list) {
  const g = el('div', 'pd-kpis');
  list.forEach((k) => {
    const d = el('div', 'pd-kpi' + (k.dark ? ' dark' : ''));
    if (k.key) d.dataset.kpi = k.key;
    d.appendChild(el('small', '', k.label));
    d.appendChild(el('b', '', k.value));
    d.appendChild(el('span', '', k.sub || ''));
    g.appendChild(d);
  });
  return g;
}

export function setKpi(root, key, value, sub) {
  const d = root.querySelector('[data-kpi="' + key + '"]');
  if (!d) return;
  d.querySelector('b').textContent = value;
  if (sub !== undefined) d.querySelector('span').textContent = sub || '';
}

// মেনু টাইল: [{ key, icon, label, sub, badge, soft, onClick }]
export function tileGrid(list) {
  const g = el('div', 'pd-tiles');
  list.forEach((t) => {
    const b = el('button', 'pd-tile');
    b.type = 'button';
    if (t.key) b.dataset.tile = t.key;
    const ic = el('span', 'pd-ti');
    ic.appendChild(el('i', 'fas ' + t.icon));
    b.appendChild(ic);
    b.appendChild(el('b', '', t.label));
    if (t.sub) b.appendChild(el('small', '', t.sub));
    const bd = el('span', 'pd-bdg' + (t.soft ? ' soft' : ''));
    bd.hidden = !t.badge;
    if (t.badge) bd.textContent = String(t.badge);
    b.appendChild(bd);
    if (t.onClick) b.addEventListener('click', t.onClick);
    g.appendChild(b);
  });
  return g;
}

export function setTileBadge(root, key, text, soft) {
  const b = root.querySelector('[data-tile="' + key + '"] .pd-bdg');
  if (!b) return;
  b.hidden = !text;
  b.textContent = text ? String(text) : '';
  b.classList.toggle('soft', !!soft);
}

// প্রোফাইল পূর্ণতা: { title, pct, pctText, next, onClick }
export function completeBar(c) {
  const b = el('button', 'pd-comp');
  b.type = 'button';
  const t = el('span', 'pd-ct');
  t.appendChild(el('b', '', c.title));
  t.appendChild(el('b', '', c.pctText));
  b.appendChild(t);
  const bar = el('span', 'pd-bar');
  const fill = el('i');
  fill.style.width = Math.max(4, Math.min(100, c.pct)) + '%';
  bar.appendChild(fill);
  b.appendChild(bar);
  if (c.next) b.appendChild(el('small', '', c.next));
  if (c.onClick) b.addEventListener('click', c.onClick);
  return b;
}
