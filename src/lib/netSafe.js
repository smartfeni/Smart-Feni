// path: src/lib/netSafe.js
// দুর্বল নেট: আপলোডে রিট্রাই, অফলাইনে অপেক্ষা, "নেট নেই" বার।
const NET_RE = /failed to fetch|networkerror|network request failed|load failed|fetch|timeout|timed out|aborted|\b50[234]\b/i;
const DELAYS = [2000, 4000, 8000];

export function isNetError(err) {
  if (!err) return false;
  const s = Number(err.status || err.statusCode);
  if (s === 502 || s === 503 || s === 504) return true;
  return NET_RE.test(String(err.message || err));
}

function waitOnline(maxMs = 120000) {
  if (navigator.onLine !== false) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); window.removeEventListener('online', done); resolve(); };
    const t = setTimeout(done, maxMs);
    window.addEventListener('online', done);
  });
}

async function pause(attempt, onRetry) {
  if (onRetry) onRetry(attempt + 1, DELAYS.length + 1);
  await new Promise((r) => setTimeout(r, DELAYS[attempt - 1]));
  await waitOnline();
}

export function retryText(n, total) {
  const bn = (x) => String(x).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
  return 'আবার চেষ্টা করছি (' + bn(n) + '/' + bn(total) + ')';
}

// supabase.storage.upload-এর মতোই { error } ফেরত দেয়
export async function storageUpload(supabase, bucket, path, blob, opts = {}, onRetry) {
  let error = null;
  for (let attempt = 0; attempt <= DELAYS.length; attempt += 1) {
    if (attempt) await pause(attempt, onRetry);
    try {
      ({ error } = await supabase.storage.from(bucket).upload(path, blob, opts));
    } catch (e) {
      error = e;
    }
    if (!error) return { error: null };
    // আগের চেষ্টায় ফাইল উঠে গিয়েছিল, শুধু রেসপন্স আসেনি
    if (attempt && /already exists|duplicate/i.test(String(error.message))) return { error: null };
    if (!isNetError(error)) break;
  }
  return { error };
}

// supabase কোয়েরি ({ data, error }) নেট-এররে আবার চালায়; শুধু বারবার চালালে ক্ষতি নেই এমন কাজে
export async function dbRetry(run) {
  let res = await run();
  for (let attempt = 1; attempt <= DELAYS.length && res.error && isNetError(res.error); attempt += 1) {
    await pause(attempt);
    res = await run();
  }
  return res;
}

export async function fetchRetry(url, init, onRetry) {
  for (let attempt = 0; ; attempt += 1) {
    if (attempt) await pause(attempt, onRetry);
    try {
      const res = await fetch(url, init);
      if (![502, 503, 504].includes(res.status) || attempt >= DELAYS.length) return res;
    } catch (e) {
      if (attempt >= DELAYS.length || !isNetError(e)) throw e;
    }
  }
}

export function initNetBar() {
  let bar = null;
  const paint = () => {
    const off = navigator.onLine === false;
    if (off && !bar) {
      bar = document.createElement('div');
      bar.setAttribute('role', 'status');
      bar.textContent = document.documentElement.lang === 'en'
        ? 'No internet. Waiting for the connection.'
        : 'নেট নেই। সংযোগ ফিরলে আবার চলবে।';
      bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:100000;padding:calc(env(safe-area-inset-top,0px) + 6px) 12px 6px;background:#1B2A4A;color:#fff;font-size:13px;font-weight:600;text-align:center;pointer-events:none';
      document.body.appendChild(bar);
    } else if (!off && bar) {
      bar.remove();
      bar = null;
    }
  };
  window.addEventListener('online', paint);
  window.addEventListener('offline', paint);
  document.addEventListener('astro:page-load', paint);
  paint();
}
