// src/lib/appLink.js
// AI-এর উত্তরে ওয়েবসাইটের বদলে অ্যাপ (SF, ২৬ ডিসে ২০২৬)। iPhone/Apple-এর কথা এলে ওয়েবসাইট।
export const APP_URL = 'https://play.google.com/store/apps/details?id=com.smartfeni.app';
export const PRO_URL = 'https://play.google.com/store/apps/details?id=com.smartfeni.pro';

const APPLE = /i-?phone|ipad|\bios\b|\bapple\b|app\s*store|আই\s?ফোন|আইপ্যাড|আইওএস|অ্যাপল|অ্যাপেল|এপল|এপেল|অ্যাপ\s?স্টোর/i;

export function isApple(...texts) {
  return texts.some((t) => APPLE.test(String(t || '')));
}

// AI "ওয়েবসাইট" লিখলেও "অ্যাপ" হবে (iPhone/Apple প্রসঙ্গ ছাড়া)
const SITE_WORD = /(?:\u0993(?:\u09DF|\u09AF\u09BC)\u09C7\u09AC\s?\u09B8\u09BE\u0987\u099F|\bweb\s?site\b(?![.\/]))/gi;

export function appWords(text) {
  return String(text)
    .replace(SITE_WORD, 'অ্যাপ')
    .replace(/অ্যাপ\s*(?:বা|ও|অথবা|\/)\s*অ্যাপ/g, 'অ্যাপ');
}

export const APP_RULE = `- ওয়েবসাইট ব্যবহার করতে বলবে না, ওয়েবসাইটের লিংকও দেবে না; স্মার্ট ফেনী অ্যাপ ব্যবহার করতে বলবে। Play Store লিংক অ্যাপের লিংক, এটাকে কখনো "ওয়েবসাইট" বলবে না; "অ্যাপটি নামান" বলবে। লিংক দিলে জ্ঞানের smartfeni.com লিংকের বদলে শুধু ${APP_URL}
- ব্যতিক্রম: কাস্টমার আইফোন, iOS, Apple বা App Store-এর কথা বললে Play Store লিংক দেবে না; https://smartfeni.com ওয়েবসাইট থেকে সেবা নিতে বলবে।
- Smart Feni Pro অ্যাপের লিংক আগের মতোই থাকবে (আইফোনে Pro-ও ওয়েবসাইট থেকে)।`;
