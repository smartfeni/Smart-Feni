// Cloudflare Workers বিল্ডের কনফিগ। Vercel আগের মতোই astro.config.mjs ব্যবহার করে।
// চালানো: astro build --config astro.config.cloudflare.mjs
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import base from './astro.config.mjs';

// Workers-এ node:http2 নেই, তাই firebase-admin-কে HTTP/1.1 ট্রান্সপোর্টে রাখা হয়।
const fcmHttp1 = {
  name: 'sf-fcm-http1',
  enforce: 'pre',
  transform(code, id) {
    if (id.startsWith('\0') || !id.split('?')[0].endsWith('firebase-admin/lib/messaging/messaging.js')) return null;
    const from = 'this.useLegacyTransport = false;';
    if (!code.includes(from)) throw new Error('sf-fcm-http1: firebase-admin বদলেছে, প্যাচ মেলেনি');
    return { code: code.replace(from, 'this.useLegacyTransport = true;'), map: null };
  },
};

// firebase-admin-এর token ডাক node-fetch দিয়ে যায়; Workers-এ নিজস্ব fetch ব্যবহার করা হয়।
const nativeFetch = {
  name: 'sf-native-fetch',
  enforce: 'pre',
  resolveId(id) {
    return id === 'node-fetch' ? '\0sf-node-fetch' : null;
  },
  load(id) {
    return id === '\0sf-node-fetch' ? 'export default (u, o) => globalThis.fetch(u, o);' : null;
  },
};

// ট্রায়ালে FCM ব্যর্থ হলে আসল বার্তা Worker log-এ লেখে (শুধু Cloudflare বিল্ড)।
const fcmLog = {
  name: 'sf-fcm-log',
  enforce: 'pre',
  transform(code, id) {
    if (!id.split('?')[0].endsWith('/src/pages/api/push/send.ts')) return null;
    const i = code.indexOf('await messaging.send({');
    const mark = '} catch (err) {';
    const j = i < 0 ? -1 : code.indexOf(mark, i);
    if (j < 0) return null;
    const at = j + mark.length;
    return { code: code.slice(0, at) + " console.error('FCM detail:', String(err?.message).slice(0, 500));" + code.slice(at), map: null };
  },
};

export default defineConfig({
  ...base,
  adapter: cloudflare({ imageService: 'passthrough' }),
  vite: { ...(base.vite || {}), plugins: [fcmHttp1, nativeFetch, fcmLog] },
});
