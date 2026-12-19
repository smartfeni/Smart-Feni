// path: src/lib/backHome.js
// SF_BACK_HOME
// ============================================================
// "নতুন অর্ডার / রাইড রিকোয়েস্টের পর ব্যাক = হোম" (SF সিদ্ধান্ত, ডিসে ২০২৬)
// - অর্ডার/রিকোয়েস্ট হওয়ার পর পেজ URL-এ ?sfhome=1 যোগ করে (location.replace)।
// - সাকসেস স্ক্রিন (ট্রিপ/অর্ডার পেজ) লোডে armBackHome() ডাকলে:
//     বর্তমান হিস্ট্রি এন্ট্রিতে চিহ্ন (sfBackHomeBase) বসায়, ?sfhome সরায়, তার উপরে একটা গার্ড এন্ট্রি পুশ করে।
//     ব্যাক চাপলে (ফোনের ব্যাক বা ব্রাউজারের) চিহ্নিত এন্ট্রিতে নামলেই location.replace('/')।
// - পেজ রিফ্রেশ করলেও কাজ করে (হিস্ট্রি state টিকে থাকে)।
// - ?sfhome=1 ছাড়া খুললে (my-orders, নোটিফিকেশন ইত্যাদি) কিছুই করে না, ব্যাক আগের মতো।
// - ফেরত: গার্ড চালু হলে true (পেজের উপরের ব্যাক তীরও তখন হোমে নেবে)।
// ============================================================
export function armBackHome() {
  try {
    const u = new URL(location.href);
    const fresh = u.searchParams.get('sfhome') === '1';
    const st = history.state || {};
    if (!fresh && !st.sfBackHomeBase && !st.sfBackHomeGuard) return false;
    if (fresh) {
      u.searchParams.delete('sfhome');
      const clean = u.pathname + u.search + u.hash;
      history.replaceState({ ...st, sfBackHomeBase: 1 }, '', clean);
      history.pushState({ sfBackHomeGuard: 1 }, '', clean);
    }
    window.addEventListener('popstate', (e) => {
      if (e.state && e.state.sfBackHomeBase) location.replace('/');
    });
    return true;
  } catch (_) {
    return false;
  }
}
