// Astro-র Worker-কে মুড়ে vercel.json-এর হেডার বসায় (SSR রেসপন্সে)।
import app from '../dist/_worker.js/index.js';
import vercel from '../vercel.json';

const RULES = vercel.headers.map((r) => ({ re: new RegExp('^' + r.source + '$'), headers: r.headers }));

export default {
  async fetch(request, env, ctx) {
    const res = await app.fetch(request, env, ctx);
    if (res.status === 101) return res;
    const url = new URL(request.url);
    const out = new Response(res.body, res);
    for (const rule of RULES) {
      if (!rule.re.test(url.pathname)) continue;
      for (const h of rule.headers) {
        if (h.key.toLowerCase() === 'cache-control' && out.headers.has('cache-control')) continue;
        out.headers.set(h.key, h.value);
      }
    }
    if (url.hostname.endsWith('.workers.dev')) out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  },
};
