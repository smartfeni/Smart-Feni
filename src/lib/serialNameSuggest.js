// path: src/lib/serialNameSuggest.js
// ============================================================
// ডাক্তার সাজেশন কনফার্ম ফর্ম (Pro ও কনসোল): ডাক্তার/ক্লিনিকের নাম লেখার সময় মিলে যাওয়া নামের সাজেশন।
// শুধু সাজেশন প্রতিনিধি ও অ্যাডমিনের জন্য (RPC serial_name_suggestions)। তালিকা একবার এনে ফোনেই মেলানো হয়,
// তাই প্রতি অক্ষরে ডাটাবেস কল নেই। হাতে লেখাও চলে: তালিকায় না থাকলে কিছু আটকায় না।
// - ডাক্তারের নাম লিখলে: মিলে যাওয়া ডাক্তার (পদবি "সহঃ অধ্যাপক ডাঃ" ইত্যাদি বাদ দিয়ে নামের অংশ মেলে)
// - তালিকা থেকে বাছলে ডাক্তার ও ক্লিনিক দুটোই বসে যায়
// - আগে ক্লিনিক লিখলে/বাছলে ডাক্তারের তালিকায় ওই ক্লিনিকের ডাক্তার আগে আসে
// ============================================================

import { supabase } from './supabase.js';

let cache = null;
let pending = null;

function load() {
  if (cache) return Promise.resolve(cache);
  if (pending) return pending;
  pending = supabase
    .rpc('serial_name_suggestions')
    .then(({ data, error }) => {
      pending = null;
      if (error || !data) return null;
      cache = {
        pairs: Array.isArray(data.pairs) ? data.pairs : [],
        clinics: Array.isArray(data.clinics) ? data.clinics : [],
      };
      return cache;
    })
    .catch(() => {
      pending = null;
      return null;
    });
  return pending;
}

// পদবি/উপাধি, যেগুলো মেলানোর সময় ধরা হয় না
const TITLES = new Set(['ডা', 'ড', 'ডাক্তার', 'ডক্টর', 'dr', 'প্রফেসর', 'অধ্যাপক', 'সহ', 'সহকারী', 'সহযোগী']);

const clean = (s) =>
  String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.।ঃ:,()\-_\/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokens = (s, skipTitles) =>
  clean(s)
    .split(' ')
    .filter((t) => t && !(skipTitles && TITLES.has(t)));

function makeList(input) {
  const box = document.createElement('div');
  box.setAttribute('role', 'listbox');
  box.hidden = true;
  box.style.cssText =
    'margin:4px 0 8px;border:1.5px solid #E1E8F2;border-radius:12px;background:#fff;overflow:hidden;box-shadow:0 4px 14px rgba(27,42,74,.08);';
  input.insertAdjacentElement('afterend', box);
  return box;
}

function row(main, sub, onPick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'option');
  b.style.cssText =
    'display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-bottom:1px solid #F0F3F8;background:#fff;font:inherit;cursor:pointer;';
  const m = document.createElement('div');
  m.textContent = main;
  m.style.cssText = 'font-weight:600;color:#1B2A4A;font-size:14px;line-height:1.3;';
  b.appendChild(m);
  if (sub) {
    const s = document.createElement('div');
    s.textContent = sub;
    s.style.cssText = 'font-size:12px;color:#5A6E85;margin-top:2px;';
    b.appendChild(s);
  }
  // ইনপুটের ফোকাস না হারাতে
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', onPick);
  return b;
}

export function attachNameSuggest({ doctorInput, clinicInput }) {
  if (!doctorInput || !clinicInput) return;
  const dList = makeList(doctorInput);
  const cList = makeList(clinicInput);
  let data = null;
  let silent = false;
  load().then((d) => {
    data = d;
  });

  const hide = (l) => {
    l.hidden = true;
    l.textContent = '';
  };
  const setVal = (input, v) => {
    silent = true;
    input.value = v;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    silent = false;
  };

  function showDoctors() {
    hide(cList);
    if (!data || silent) return hide(dList);
    const raw = clean(doctorInput.value);
    const cq = clean(clinicInput.value);
    const toks = tokens(doctorInput.value, true);
    let rows;
    if (raw === '') {
      if (!cq) return hide(dList);
      rows = data.pairs.filter((p) => p.c && clean(p.c).includes(cq));
    } else {
      if (!toks.length || toks.join('').length < 2) return hide(dList);
      rows = data.pairs.filter((p) => {
        const n = clean(p.d);
        return toks.every((t) => n.includes(t));
      });
      if (cq) {
        const inClinic = (p) => (p.c && clean(p.c).includes(cq) ? 1 : 0);
        rows = rows.slice().sort((a, b) => inClinic(b) - inClinic(a));
      }
    }
    rows = rows.slice(0, 6);
    dList.textContent = '';
    if (!rows.length) return hide(dList);
    rows.forEach((p) => {
      dList.appendChild(
        row(p.d, p.c || '', () => {
          setVal(doctorInput, p.d);
          if (p.c) setVal(clinicInput, p.c);
          hide(dList);
          hide(cList);
        })
      );
    });
    dList.hidden = false;
  }

  function showClinics() {
    hide(dList);
    if (!data || silent) return hide(cList);
    const val = clean(clinicInput.value);
    if (val.length < 2) return hide(cList);
    const toks = tokens(clinicInput.value, false);
    const names = Array.from(new Set([...(data.clinics || []), ...data.pairs.map((p) => p.c).filter(Boolean)]));
    const rows = names.filter((n) => toks.every((t) => clean(n).includes(t))).slice(0, 6);
    cList.textContent = '';
    if (!rows.length || (rows.length === 1 && clean(rows[0]) === val)) return hide(cList);
    rows.forEach((n) => {
      cList.appendChild(
        row(n, '', () => {
          setVal(clinicInput, n);
          hide(cList);
          // ডাক্তারের ঘর ফাঁকা থাকলে ওই ক্লিনিকের ডাক্তার দেখাও
          if (!clean(doctorInput.value)) showDoctors();
        })
      );
    });
    cList.hidden = false;
  }

  const later = (fn) => setTimeout(fn, 250);
  doctorInput.addEventListener('input', showDoctors);
  doctorInput.addEventListener('focus', showDoctors);
  doctorInput.addEventListener('blur', () => later(() => hide(dList)));
  clinicInput.addEventListener('input', showClinics);
  clinicInput.addEventListener('focus', showClinics);
  clinicInput.addEventListener('blur', () => later(() => hide(cList)));
  [doctorInput, clinicInput].forEach((i) =>
    i.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hide(dList);
        hide(cList);
      }
    })
  );
}
