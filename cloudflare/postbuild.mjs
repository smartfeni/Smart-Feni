// বিল্ডের পর: স্ট্যাটিক ফাইলের হেডার (dist/_headers) ও .assetsignore বানায়।
import fs from 'node:fs';

const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
const out = vercel.headers
  .map((r) => r.source.replace('(.*)', '*') + '\n' + r.headers.map((h) => '  ' + h.key + ': ' + h.value).join('\n'))
  .join('\n\n');
fs.writeFileSync('dist/_headers', out + '\n');
fs.writeFileSync('dist/.assetsignore', '_worker.js\n_routes.json\n');
console.log('OK: dist/_headers, dist/.assetsignore');
