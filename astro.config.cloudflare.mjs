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

export default defineConfig({
  ...base,
  adapter: cloudflare({ imageService: 'passthrough' }),
  vite: { ...(base.vite || {}), plugins: [fcmHttp1] },
});
