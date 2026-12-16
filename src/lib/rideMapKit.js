// ============================================================
// রাইড ম্যাপ কিট (ডিসে ২০২৬, SF ok) — লোকাল রাইড (/ride) ও ম্যাজিক ম্যাপে ব্যবহার
// ১) স্যাটেলাইট ভিউ: Esri World Imagery (ফ্রি, অ্যাট্রিবিউশন বাধ্যতামূলক) + রাস্তা ও জায়গার নামের লেয়ার।
//    toggleSatellite(L, map, on) — সাধারণ ↔ স্যাটেলাইট।
// ২) জায়গার নাম লেয়ার: আমাদের location_suggestions (বাজার, স্কুল, হাসপাতাল…) জুম ১৫+-এ ছোট লেবেল।
//    addPlaceLabels(L, map) — ম্যাপ সরালে আশেপাশের নাম আনে (একবারে ≤২০০টা)।
// ৩) পিনের কাছের জায়গা: nearestPlace(lat, lng) → "X-এর কাছে" লেখার জন্য (৭০০ মিটারের মধ্যে)।
// ৪) রাস্তা ধরে দূরত্ব/রুট: getRoute(a, b) → { km, min, line, source } (/api/route; না হলে সোজা × ১.৫)।
// ৫) গাড়ি অনুযায়ী ভাড়া: loadFareSettings() + fareFor(km, s) — max(সর্বনিম্ন, বেস + কিমি × রেট), ১০ টাকায় রাউন্ড।
// ৬) জায়গা খোঁজা: searchPlaces(q) → /api/location-suggestions-search (নিজেদের ডাটাবেস)।
// ============================================================
import { supabase } from './supabase.js';
import { authFetch } from './authToken.js';

const ESRI_IMG = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_ROADS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}';
const ESRI_PLACES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const ESRI_ATTR = 'Imagery &copy; Esri, Maxar, Earthstar Geographics';
export const ROAD_FACTOR = 1.5;

// ---------- স্যাটেলাইট ----------
let satGroup = null;
export function toggleSatellite(L, map, on) {
  if (!satGroup) {
    if (!map.getPane('sfSat')) { map.createPane('sfSat'); map.getPane('sfSat').style.zIndex = 250; }
    satGroup = L.layerGroup([
      L.tileLayer(ESRI_IMG, { pane: 'sfSat', maxZoom: 19, maxNativeZoom: 18, attribution: ESRI_ATTR }),
      L.tileLayer(ESRI_ROADS, { pane: 'sfSat', maxZoom: 19, maxNativeZoom: 18, opacity: 0.85 }),
      L.tileLayer(ESRI_PLACES, { pane: 'sfSat', maxZoom: 19, maxNativeZoom: 18 }),
    ]);
  }
  if (on) satGroup.addTo(map); else map.removeLayer(satGroup);
  try { document.documentElement.toggleAttribute('data-sf-sat', !!on); } catch (_) { /* উপেক্ষা */ }
  try { localStorage.setItem('sf_map_sat', on ? '1' : '0'); } catch (_) { /* উপেক্ষা */ }
}
export function satPreferred() {
  try { return localStorage.getItem('sf_map_sat') === '1'; } catch (_) { return false; }
}
// ম্যাপের কোণে "স্যাটেলাইট" বোতাম (button এলিমেন্ট দিলে সেটাতেই হুক)
export function bindSatButton(L, map, btn) {
  let on = satPreferred();
  const paint = () => {
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'সাধারণ ম্যাপ' : 'স্যাটেলাইট ভিউ');
    btn.title = on ? 'সাধারণ ম্যাপ' : 'স্যাটেলাইট ভিউ';
  };
  if (on) toggleSatellite(L, map, true);
  paint();
  btn.addEventListener('click', () => { on = !on; toggleSatellite(L, map, on); paint(); });
}

// ---------- জায়গার নাম ----------
const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let placeCache = [];
async function placesIn(b) {
  const { data } = await supabase.from('location_suggestions')
    .select('id, name, lat, lng')
    .gte('lat', b.s).lte('lat', b.n).gte('lng', b.w).lte('lng', b.e)
    .limit(200);
  const list = data || [];
  list.forEach((p) => { if (!placeCache.some((x) => x.id === p.id)) placeCache.push(p); });
  if (placeCache.length > 2000) placeCache = placeCache.slice(-1500);
  return list;
}
export function addPlaceLabels(L, map, opts = {}) {
  const minZoom = opts.minZoom || 15;
  if (!map.getPane('sfPlaces')) { map.createPane('sfPlaces'); map.getPane('sfPlaces').style.zIndex = 420; map.getPane('sfPlaces').style.pointerEvents = 'none'; }
  const layer = L.layerGroup().addTo(map);
  let t = 0, seq = 0;
  async function refresh() {
    const my = ++seq;
    if (map.getZoom() < minZoom) { layer.clearLayers(); return; }
    const bb = map.getBounds();
    const list = await placesIn({ s: bb.getSouth(), n: bb.getNorth(), w: bb.getWest(), e: bb.getEast() }).catch(() => []);
    if (my !== seq) return;
    layer.clearLayers();
    list.forEach((p) => {
      L.marker([p.lat, p.lng], {
        pane: 'sfPlaces', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'sf-place-lbl', iconSize: null, html: '<span><i></i>' + esc(p.name) + '</span>' }),
      }).addTo(layer);
    });
  }
  map.on('moveend zoomend', () => { clearTimeout(t); t = setTimeout(refresh, 350); });
  refresh();
  if (!document.getElementById('sfPlaceCss')) {
    const st = document.createElement('style');
    st.id = 'sfPlaceCss';
    st.textContent = '.sf-place-lbl span{display:inline-flex;align-items:center;gap:4px;transform:translate(-6px,-50%);white-space:nowrap;font:600 11.5px/1.2 "Hind Siliguri",system-ui,sans-serif;color:#1B2A4A;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff}.sf-place-lbl i{width:7px;height:7px;border-radius:50%;background:#FF6B35;border:1.5px solid #fff;flex:none}[data-sf-sat] .sf-place-lbl span{color:#fff;text-shadow:0 0 3px #000,0 0 3px #000}';
    document.head.appendChild(st);
  }
  return { refresh, layer };
}
function distM(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
export async function nearestPlace(lat, lng, maxM = 700) {
  const d = 0.008;
  let list = placeCache.filter((p) => Math.abs(p.lat - lat) < d && Math.abs(p.lng - lng) < d);
  if (!list.length) list = await placesIn({ s: lat - d, n: lat + d, w: lng - d, e: lng + d }).catch(() => []);
  let best = null, bd = Infinity;
  list.forEach((p) => { const m = distM({ lat, lng }, p); if (m < bd) { bd = m; best = p; } });
  return best && bd <= maxM ? { name: best.name, m: Math.round(bd) } : null;
}

// ---------- রুট ----------
const routeCache = new Map();
export function airKm(a, b) { return distM(a, b) / 1000; }
export function estimateRoute(a, b) {
  const km = Math.round(airKm(a, b) * ROAD_FACTOR * 10) / 10;
  return { km, min: Math.max(3, Math.round(km * 2.6)), line: [[a.lat, a.lng], [b.lat, b.lng]], source: 'est' };
}
export async function getRoute(a, b) {
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const key = [r4(a.lat), r4(a.lng), r4(b.lat), r4(b.lng)].join(',');
  if (routeCache.has(key)) return routeCache.get(key);
  try {
    const res = await authFetch('/api/route?from=' + r4(a.lat) + ',' + r4(a.lng) + '&to=' + r4(b.lat) + ',' + r4(b.lng));
    if (!res.ok) throw new Error('route ' + res.status);
    const d = await res.json();
    if (!(d && typeof d.km === 'number')) throw new Error('bad');
    routeCache.set(key, d);
    return d;
  } catch (_) {
    return estimateRoute(a, b);
  }
}

export function kmText(km) {
  const bnd = (v) => String(v).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
  if (km < 1) return '~১ কিমির কম';
  return '~' + bnd(km < 10 ? Math.round(km * 10) / 10 : Math.round(km)) + ' কিমি';
}

// ---------- ভাড়া ----------
let fareRows = null;
export async function loadFareSettings() {
  if (fareRows) return fareRows;
  const { data } = await supabase.from('local_ride_fare_settings').select('vehicle_type_id, base_fare, per_km, min_fare');
  fareRows = {};
  (data || []).forEach((r) => { fareRows[r.vehicle_type_id] = r; });
  return fareRows;
}
export function fareFor(km, s) {
  if (!s || km == null) return null;
  const raw = Math.max(Number(s.min_fare) || 0, (Number(s.base_fare) || 0) + (Number(s.per_km) || 0) * km);
  return Math.max(10, Math.round(raw / 10) * 10);
}

// ---------- খোঁজা ----------
export async function searchPlaces(q) {
  const s = String(q || '').trim();
  if (s.length < 2) return [];
  try {
    const res = await fetch('/api/location-suggestions-search?q=' + encodeURIComponent(s));
    if (!res.ok) return [];
    const d = await res.json();
    return (d && d.results) || [];
  } catch (_) { return []; }
}
