// path: src/lib/messengerFare.ts
// ============================================================
// Messenger বটের এলাকা চেনা (ধাপ ২ক)।
// - ঠিকানার লেখা থেকে ইউনিয়ন/পৌরসভা বা অন্তত উপজেলা খোঁজা (src/data/feniAreas.js-এর নাম)
// - ম্যাপ লিংক থেকে lat,lng বের করা
// - পিকআপ ফেনী শহরের বাইরে কিনা (বাইরে হলে বট নিজে প্রকাশ করে না, অ্যাডমিন দেখেন)
// - উপজেলা/ইউনিয়ন বাছার quick reply বাটন (Messenger-এ সর্বোচ্চ ১৩টা, লেখা ২০ অক্ষর)
// চার্জের হিসাব DB-তে: bot_quote_fare (ম্যাপ → দূরত্ব, না হলে messenger_union_fares)।
// ============================================================

import { UPAZILAS, UNION_BN, getUnionsOfUpazilaName } from '../data/feniAreas.js';

export const TOWN_UNION = 'ফেনী পৌরসভা';
export const TOWN_UPAZILA = 'ফেনী সদর';

type Area = { union?: string; upazila?: string };

const UPS: { name: string; unions: string[] }[] = UPAZILAS.map((u: any) => ({ name: u.name, unions: getUnionsOfUpazilaName(u.name) }));
const EN_OF: Record<string, string> = Object.fromEntries(Object.entries(UNION_BN as Record<string, string>).map(([en, bn]) => [bn, en]));

const norm = (s: string) => String(s || '').normalize('NFC').toLowerCase().replace(/[‌‍]/g, '');
const stemBn = (bn: string) => bn.replace(/\s*(পৌরসভা|সদর)$/, '').replace(/^চর\s+/, '').trim();
const stemEn = (en: string) => en.toLowerCase().replace(/\s*paurashava$/, '').replace(/^char\s+/, '').trim();
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasEn = (text: string, word: string) => word.length >= 4 && new RegExp('(^|[^a-z])' + escRe(word) + '([^a-z]|$)').test(text);

// ঠিকানা/দোকানের লেখা থেকে এলাকা। নিশ্চিত একটা ইউনিয়ন পেলে union; শুধু উপজেলা বোঝা গেলে upazila।
export function detectArea(raw: string | null | undefined): Area {
  const text = norm(raw || '');
  if (!text) return {};
  if (/ফেনী\s*(শহর|পৌর)|feni\s*(town|city|sohor|shohor|pourashava|paurashava)/.test(text)) return { union: TOWN_UNION, upazila: TOWN_UPAZILA };

  const unionHits = new Set<string>();
  const upHits = new Set<string>();
  for (const up of UPS) {
    if (text.includes(norm(up.name))) upHits.add(up.name);
    for (const bn of up.unions) {
      const st = stemBn(bn);
      const en = EN_OF[bn] || '';
      const keys = [norm(bn)];
      if (st !== up.name && st.length >= 3) keys.push(norm(st));
      const enHit = en && (hasEn(text, en.toLowerCase()) || (stemEn(en) !== stemEn(up.name) && hasEn(text, stemEn(en))));
      if (keys.some((k) => text.includes(k)) || enHit) unionHits.add(bn);
      // "সোনাগাজী সদর"/"... পৌরসভা" — শুধু উপজেলার নাম লিখলে কোনটা বোঝা যায় না
      if (st === up.name && text.includes(norm(st))) upHits.add(up.name);
    }
  }
  if (unionHits.size === 1) {
    const u = [...unionHits][0];
    return { union: u, upazila: UPS.find((x) => x.unions.includes(u))?.name };
  }
  const upsOfHits = new Set([...unionHits].map((u) => UPS.find((x) => x.unions.includes(u))?.name).filter(Boolean) as string[]);
  if (upsOfHits.size === 1) return { upazila: [...upsOfHits][0] };
  if (!unionHits.size && upHits.size === 1) return { upazila: [...upHits][0] };
  return {};
}

// দোকান ফেনী শহরের বাইরে মনে হলে true (নামে অন্য উপজেলা/ইউনিয়ন থাকলে)
export function pickupOutsideTown(pickup: string | null | undefined): boolean {
  const a = detectArea(pickup);
  if (a.union) return a.union !== TOWN_UNION;
  if (a.upazila) return a.upazila !== TOWN_UPAZILA;
  return false;
}

// গুগল ম্যাপ লিংক থেকে lat,lng (@23.01,91.39 / q=23.01,91.39 / ll= / query=)
export function coordsFromLink(link: string | null | undefined): { lat: number; lng: number } | null {
  const m = String(link || '').match(/(-?\d{1,2}\.\d{3,})\s*(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i);
  if (!m) return null;
  const lat = parseFloat(m[1]);
  const lng = parseFloat(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export const mapLink = (c: { lat: number; lng: number }) => 'https://maps.google.com/?q=' + c.lat.toFixed(6) + ',' + c.lng.toFixed(6);

// ---------- বাটন ----------
export const UPAZILA_NAMES = UPS.map((u) => u.name);

export function upazilaButtons(unknownLabel: string) {
  return [
    ...UPS.map((u, i) => ({ content_type: 'text', title: u.name.slice(0, 20), payload: 'SF_UP:' + i })),
    { content_type: 'text', title: unknownLabel, payload: 'SF_UN_NONE' },
  ];
}

export function unionButtons(upIndex: number, unknownLabel: string) {
  const up = UPS[upIndex];
  if (!up) return [];
  const list = up.unions.slice(0, 13).map((n, j) => ({ content_type: 'text', title: n.slice(0, 20), payload: 'SF_UN:' + upIndex + ':' + j }));
  if (list.length < 13) list.push({ content_type: 'text', title: unknownLabel, payload: 'SF_UN_NONE' });
  return list;
}

export function upazilaIndex(name: string | undefined): number {
  return name ? UPS.findIndex((u) => u.name === name) : -1;
}

// বাটনের payload → উপজেলা/ইউনিয়ন
export function parseAreaPayload(p: string | null): { kind: 'up'; up: number } | { kind: 'union'; union: string } | { kind: 'none' } | null {
  if (!p) return null;
  if (p === 'SF_UN_NONE') return { kind: 'none' };
  let m = p.match(/^SF_UP:(\d+)$/);
  if (m && UPS[+m[1]]) return { kind: 'up', up: +m[1] };
  m = p.match(/^SF_UN:(\d+):(\d+)$/);
  if (m && UPS[+m[1]]?.unions[+m[2]]) return { kind: 'union', union: UPS[+m[1]].unions[+m[2]] };
  return null;
}
