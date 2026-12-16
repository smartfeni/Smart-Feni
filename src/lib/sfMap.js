// ============================================================
// স্মার্ট ফেনী শেয়ার্ড বেসিক ম্যাপ (ডিসে ২০২৬, SF ok) — অ্যাপের সব ম্যাপ এখান থেকে বানাবে
// ডিজাইন: Claude Design ক্যানভাস "স্মার্ট ফেনী শেয়ার্ড ম্যাপ" (স্ক্রিন ১–২)
//
// createSFMap(el, opts) একবারে করে দেয়:
//   • Leaflet লোড (না হলে "আবার চেষ্টা করুন" বাটন, চাপলে আবার শুরু)
//   • বেস ম্যাপ (baseMap.js: ভেক্টর, না হলে OSM রাস্টার)
//   • ফেনীর সীমানা/উপজেলা/ইউনিয়ন ওভারলে (feniOverlay.js) — opts.overlay=false দিলে বাদ
//   • বাজার/স্কুল/মসজিদের নাম লেয়ার, জুম ১৫+ (rideMapKit.addPlaceLabels) — opts.placeLabels=false দিলে বাদ
//   • স্যাটেলাইট: আগে বাছা থাকলে নিজে চালু; api.setSat(on) দিয়ে বদলানো (সব ম্যাপে একই পছন্দ মনে থাকে)
//   • "আমি এখানে" নীল বিন্দু: api.showMe(pt)
// sfIcon: সব ম্যাপের একই পিন — pickup (সবুজ), drop (নেভি পিন), me (নীল বিন্দু), car (গাড়ি, অফলাইন ধূসর),
//   person (হিরো/দোকান: ছবি বা প্রথম অক্ষর, অফলাইন ধূসর)।
// এই ফাইল বদলালে সব ম্যাপ একসাথে বদলায়। ক্যাটাগরির পেজ শুধু নিজের মার্কার/রুট/শিট যোগ করবে।
// ============================================================
import { loadLeaflet, mapRetryBox, removeMapRetryBox } from './leafletLoader.js';
import { addBaseMap } from './baseMap.js';
import { loadFeniGeo } from '../data/feniAreas.js';
import { addFeniOverlay } from './feniOverlay.js';
import { toggleSatellite, satPreferred, addPlaceLabels } from './rideMapKit.js';

export const SF_FENI_CENTER = [23.0159, 91.3976];
export const SF_COLORS = { brand: '#FF6B35', navy: '#1B2A4A', pickup: '#16A34A', me: '#2F6FED', off: '#9AA3B2' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = (u) => (/^https:\/\//.test(u || '') ? String(u).replace(/["'<>\s]/g, '') : '');

function injectCss() {
  if (document.getElementById('sfMapCss')) return;
  const st = document.createElement('style');
  st.id = 'sfMapCss';
  st.textContent = [
    '.sf-ic-me{width:18px;height:18px;border-radius:50%;background:#2F6FED;border:3px solid #fff;box-shadow:0 0 0 7px rgba(47,111,237,.18),0 2px 6px rgba(0,0,0,.3);box-sizing:border-box}',
    '.sf-ic-pick{width:22px;height:22px;border-radius:50%;background:#16A34A;border:4px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3);box-sizing:border-box}',
    '.sf-ic-car{width:30px;height:30px;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center;transition:transform .6s}',
    '.sf-ic-car.big{width:40px;height:40px;background:#1B2A4A}',
    '.sf-ic-car.off{opacity:.75}',
    '.sf-ic-per{position:relative;width:38px;height:38px;border-radius:50%;background:var(--c,#FF6B35);color:#fff;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font:700 15px/1 "Hind Siliguri",system-ui,sans-serif;overflow:hidden;box-sizing:border-box;cursor:pointer;transition:transform .15s}',
    '.sf-ic-per img{width:100%;height:100%;object-fit:cover}',
    '.sf-ic-per.off{background:#9AA3B2;width:34px;height:34px;font-size:13px}',
    '.sf-ic-per.off img{filter:grayscale(1);opacity:.75}',
    '.sf-ic-per.sel{transform:scale(1.2);box-shadow:0 0 0 4px rgba(255,107,53,.35),0 4px 12px rgba(0,0,0,.3)}',
    '.sf-seg{display:flex;gap:2px;height:40px;box-sizing:border-box;padding:4px;border-radius:20px;background:#fff;box-shadow:0 4px 14px rgba(27,42,74,.18);font-family:"Hind Siliguri",system-ui,sans-serif}',
    '.sf-seg button{height:32px;border:0;border-radius:16px;background:transparent;padding:0 12px;font:700 13px/1 "Hind Siliguri",system-ui,sans-serif;color:#5B6478;cursor:pointer}',
    '.sf-seg button[aria-pressed="true"]{background:#1B2A4A;color:#fff}',
    '.sf-drop-pin{filter:drop-shadow(0 4px 6px rgba(0,0,0,.3))}',
    '.sf-cpin{position:absolute;left:50%;top:50%;z-index:650;pointer-events:none;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);transition:transform .15s}',
    '.sf-cpin.up{transform:translate(-50%,calc(-100% - 10px))}',
    '.sf-cpin svg{filter:drop-shadow(0 4px 6px rgba(0,0,0,.28))}',
    '.sf-cpin b{background:#1B2A4A;color:#fff;font:700 12.5px/1.2 "Hind Siliguri",system-ui,sans-serif;padding:6px 11px;border-radius:12px;margin-bottom:5px;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,.2)}',
    '.sf-cpin b:empty{display:none}',
    '.sf-cpin i{width:14px;height:5px;border-radius:50%;background:rgba(0,0,0,.28);margin-top:-2px}',
  ].join('');
  document.head.appendChild(st);
}

// ---------- এক সেট পিন ----------
export const sfIcon = {
  me(L) {
    injectCss();
    return L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9], html: '<div class="sf-ic-me" aria-label="আপনি"></div>' });
  },
  pickup(L) {
    injectCss();
    return L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="sf-ic-pick"></div>' });
  },
  // জায়গা বাছাইয়ের পিন (কমলা, ডিজাইনের মতো) — টেনে সরানো মার্কারেও
  pick(L) {
    injectCss();
    return L.divIcon({
      className: 'sf-drop-pin', iconSize: [36, 46], iconAnchor: [18, 44],
      html: '<svg width="36" height="46" viewBox="0 0 44 56" aria-hidden="true"><path d="M22 54c0 0 18-19.5 18-32A18 18 0 0 0 4 22c0 12.5 18 32 18 32z" fill="#FF6B35" stroke="#fff" stroke-width="3"/><circle cx="22" cy="22" r="7" fill="#fff"/></svg>',
    });
  },
  drop(L) {
    return L.divIcon({
      className: '', iconSize: [34, 44], iconAnchor: [17, 42],
      html: '<svg width="34" height="44" viewBox="0 0 44 56" aria-hidden="true"><path d="M22 54c0 0 18-19.5 18-32A18 18 0 0 0 4 22c0 12.5 18 32 18 32z" fill="#1B2A4A" stroke="#fff" stroke-width="3"/><circle cx="22" cy="22" r="7" fill="#fff"/></svg>',
    });
  },
  car(L, heading, opts = {}) {
    injectCss();
    const big = !!opts.big, off = !!opts.off;
    const s = big ? 40 : 30;
    const rot = typeof heading === 'number' && !isNaN(heading) ? heading : 0;
    const fill = big ? '#FF6B35' : off ? '#9AA3B2' : '#16A34A';
    return L.divIcon({
      className: '', iconSize: [s, s], iconAnchor: [s / 2, s / 2],
      html: `<div class="sf-ic-car${big ? ' big' : ''}${off ? ' off' : ''}" style="transform:rotate(${rot}deg)"><svg width="${Math.round(s * 0.6)}" height="${Math.round(s * 0.6)}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l6 18-6-4-6 4z" fill="${fill}"/></svg></div>`,
    });
  },
  // হিরো/দোকান/ড্রাইভার: ছবি থাকলে ছবি, নইলে নামের প্রথম অক্ষর (অথবা opts.html — যেমন আইকন)
  person(L, opts = {}) {
    injectCss();
    const off = !!opts.off, sel = !!opts.sel;
    const s = off ? 34 : 38;
    const img = safeImg(opts.photo);
    const inner = img ? `<img src="${esc(img)}" alt="">` : opts.html || esc(String(opts.name || '?').trim().charAt(0));
    const c = opts.color ? `--c:${esc(opts.color)}` : '';
    return L.divIcon({
      className: '', iconSize: [s, s], iconAnchor: [s / 2, s / 2],
      html: `<div class="sf-ic-per${off ? ' off' : ''}${sel ? ' sel' : ''}" style="${c}" role="button" aria-label="${esc(opts.label || opts.name || '')}">${inner}</div>`,
    });
  },
};

// ---------- আগে থেকে বানানো ম্যাপে শেয়ার্ড লেয়ার (যেসব কম্পোনেন্ট নিজে L.map বানায় ও নিজের ওভারলে আঁকে) ----------
// বেস ম্যাপ + স্যাটেলাইট পছন্দ + (opts.placeLabels !== false হলে) জায়গার নাম। সিঙ্ক্রোনাস।
export function sfDecorate(L, map, opts = {}) {
  injectCss();
  const base = addBaseMap(L, map, { poi: opts.poi !== false }).catch(() => null);
  if (opts.sat !== false && satPreferred()) toggleSatellite(L, map, true);
  // ভিউ না থাকা ম্যাপে (আগে L.map, পরে fitBounds) জায়গার নাম লেয়ার প্রথম ভিউয়ের পর
  if (opts.placeLabels !== false) { if (map._loaded) addPlaceLabels(L, map); else map.once('load', () => addPlaceLabels(L, map)); }
  return { base, setSat: (on) => toggleSatellite(L, map, !!on) };
}

// ---------- মাঝের স্থির পিন (SF, ১৭ ডিসে: সব জায়গায় টেনে-সরানো পিনের বদলে) ----------
// ম্যাপ সরালে পিনের ডগা = ম্যাপের মাঝখান। ইউজার ম্যাপ ছুঁয়ে/টেনে/জুম করার পর থেকে প্রতি moveend-এ onChange(center)।
// প্রোগ্রাম্যাটিক মুভে (খোলার সময়) onChange আসে না যতক্ষণ না ইউজার একবার ছোঁয়; opts.armed=true দিলে শুরু থেকেই।
export function sfCenterPin(L, map, opts = {}) {
  injectCss();
  const box = map.getContainer();
  const el = document.createElement('div');
  el.className = 'sf-cpin';
  el.setAttribute('aria-hidden', 'true');
  const tag = document.createElement('b');
  tag.textContent = opts.label || '';
  const color = opts.color || '#FF6B35';
  el.appendChild(tag);
  el.insertAdjacentHTML('beforeend', `<svg width="38" height="48" viewBox="0 0 44 56"><path d="M22 54c0 0 18-19.5 18-32A18 18 0 0 0 4 22c0 12.5 18 32 18 32z" fill="${esc(color)}" stroke="#fff" stroke-width="3"/><circle cx="22" cy="22" r="7" fill="#fff"/></svg><i></i>`);
  box.appendChild(el);
  let armed = !!opts.armed;
  const arm = () => { armed = true; };
  box.addEventListener('touchstart', arm, { passive: true });
  box.addEventListener('mousedown', arm);
  box.addEventListener('wheel', arm, { passive: true });
  // opts.minZoom: এর কম জুমে পিন বসে না, লেখায় "আরো জুম করুন" (জেলা/উপজেলা ভিউতে ভুল পিন ঠেকাতে)
  const minZ = opts.minZoom || 0;
  const paintTag = () => { tag.textContent = minZ && map.getZoom() < minZ ? (opts.zoomLabel || 'আরো জুম করে পিন বসান') : (opts.label || ''); };
  map.on('movestart', () => el.classList.add('up'));
  map.on('moveend', () => {
    el.classList.remove('up');
    paintTag();
    if (minZ && map.getZoom() < minZ) return;
    if (armed && typeof opts.onChange === 'function') opts.onChange(map.getCenter());
  });
  if (map._loaded) paintTag(); else map.once('load', paintTag);
  map._sfCenterPin = el;
  return {
    el,
    arm,
    setLabel(t) { opts.label = t || ''; paintTag(); },
    center: () => map.getCenter(),
  };
}

// ---------- ম্যাপ/স্যাটেলাইট টগল (ডিজাইনের মতো, সব ম্যাপে একই) ----------
// position: Leaflet কোণ ('topright' ইত্যাদি); offset: {top,right,bottom,left} px (উপরের বার এড়াতে)
export function sfSatToggle(L, map, opts = {}) {
  injectCss();
  const Ctl = L.Control.extend({
    options: { position: opts.position || 'topright' },
    onAdd() {
      const box = L.DomUtil.create('div', 'sf-seg');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'ম্যাপের ধরন');
      const off = opts.offset || {};
      ['top', 'right', 'bottom', 'left'].forEach((k) => { if (off[k] != null) box.style['margin' + k[0].toUpperCase() + k.slice(1)] = off[k] + 'px'; });
      const bm = L.DomUtil.create('button', '', box); bm.type = 'button'; bm.textContent = 'ম্যাপ';
      const bs = L.DomUtil.create('button', '', box); bs.type = 'button'; bs.textContent = 'স্যাটেলাইট';
      const paint = () => { const on = satPreferred(); bm.setAttribute('aria-pressed', String(!on)); bs.setAttribute('aria-pressed', String(on)); };
      bm.addEventListener('click', () => { toggleSatellite(L, map, false); paint(); });
      bs.addEventListener('click', () => { toggleSatellite(L, map, true); paint(); });
      L.DomEvent.disableClickPropagation(box);
      paint();
      return box;
    },
  });
  const c = new Ctl();
  map.addControl(c);
  return c;
}

// ---------- ম্যাপ ----------
export async function createSFMap(el, opts = {}) {
  const box = typeof el === 'string' ? document.getElementById(el) : el;
  let L;
  try {
    await loadLeaflet();
    L = window.L;
    removeMapRetryBox(box);
  } catch (_) {
    return new Promise((res) => { mapRetryBox(box, () => res(createSFMap(el, opts))); });
  }
  injectCss();
  const map = L.map(box, Object.assign({ zoomControl: false, attributionControl: true, zoomSnap: 0.25 }, opts.mapOptions || {}));
  map.setView(opts.center || SF_FENI_CENTER, opts.zoom || 13);
  const { base } = sfDecorate(L, map, opts);

  let geo = null, ov = null;
  if (opts.overlay !== false) {
    try {
      geo = await loadFeniGeo();
      ov = await addFeniOverlay(L, map, Object.assign({ geo }, opts.overlay && typeof opts.overlay === 'object' ? opts.overlay : {}));
    } catch (_) { geo = null; ov = null; }
  }

  const meLayer = L.layerGroup().addTo(map);
  let sat = satPreferred();
  return {
    L, map, geo, ov, base,
    satOn: () => sat,
    setSat(on) { sat = !!on; toggleSatellite(L, map, sat); },
    showMe(pt) {
      meLayer.clearLayers();
      if (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng)) {
        L.marker([pt.lat, pt.lng], { icon: sfIcon.me(L), interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(meLayer);
      }
    },
  };
}
