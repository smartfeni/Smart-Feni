// ============================================================
// অ্যাডমিন অনুমতির হেল্পার — কনসোল (src/lib/consoleApp.js) ব্যবহার করে।
// পুরনো /admin প্যানেল আর নেই; অনুমতির চাবি এখনো '/admin/<পেজ>' পাথ (adminAreaOfPath)।
// loadAccess(role): রোল-ভিত্তিক permission; adminAreaOfPath(): পাথ → এলাকা।
//
// রোল সিস্টেম (অক্টোবর ২০২৬):
//   - role='admin'          → সব পারে (সুপার অ্যাডমিন)
//   - role='moderator' + admin_staff রো থাকলে → শুধু রোলের permission (access.isStaff = true)
//   - role='moderator' কিন্তু রোল নেই        → আগের মতো পুরো অ্যাক্সেস (legacy)
//   - স্টাফের event.detail.role সবসময় 'moderator' (পেজের পুরনো admin-only অংশ লুকানো থাকে)
//   - my_admin_access() ফেইল করলে পুরনো আচরণে ফিরে যায়, কাউকে লক-আউট করে না
//   - স্টাফের জন্য ম্যাপে না থাকা পেজ (যেমন /admin/roles, /admin/moderators) ডিফল্টে বন্ধ
// ============================================================

import { supabase } from './supabase.js';

// /admin/<segment> → permission এলাকা (admin_permissions.area)
const AREA_BY_SEGMENT = {
  'listings': 'listings',
  'categories': 'categories',
  'images': 'images',
  'optimize-images': 'images',
  'notifications': 'notifications',
  'emergency-contacts': 'emergency',
  'users': 'users',
  'clubs': 'clubs',
  'shops': 'shops',
  'delivery-riders': 'riders',
  'delivery-shops': 'delivery_shops',
  'delivery-shop-applications': 'delivery_shops',
  'delivery-orders': 'delivery_orders',
  'delivery-market-payments': 'delivery_orders',
  'delivery-market-accounts': 'delivery_orders',
  'quick-delivery': 'delivery_orders',
  'blood-requests': 'blood',
  'shop-orders': 'shops',
  'delivery-disputes': 'disputes',
  'doctors': 'doctors',
  'clinics': 'clinics',
  'referrals': 'referrals',
  'analytics': 'analytics',
  'bot-chats': 'bot_chats',
  'errors': 'errors',
  'devices': 'devices',
  'manual-orders': 'manual_orders',
  'messenger-bot': 'messenger_bot', // শুধু অনুমতির চাবি (পেজ নেই): /console/messenger-এর "বটের জ্ঞান" ট্যাব
  'scratch-cards': 'scratch_card',
  'local-drivers': 'local_ride',
  'local-ride': 'local_ride',
  'local-rides': 'local_ride', // /admin/local-rides ও /console/local-rides (আগে ম্যাপে ছিল না, তাই রোলের স্টাফ ঢুকতে পারত না)
  'hisab': 'hisab',
  'kajer-hero': 'kajer_hero', // /console/kajer-hero (কাজের হিরো আবেদন ও তালিকা)
  // আগে শুধু সুপার অ্যাডমিন; এখন রোলের অনুমতিতে (ডিসেম্বর ২০২৬)
  'delivery-fare': 'delivery_fare',
  'seed-locations': 'delivery_fare',
  'shop-commission': 'market_config',
  'market-cats': 'delivery_shops',
  'tutorials': 'tutorials',
  'health': 'health',
  'support': 'support', // /console/support (রিপোর্ট ও সাপোর্ট চ্যাট, ডিসে ২০২৬)
};

// '/admin/doctors?x=1' বা '/admin/doctors/abc' → 'doctors'; অজানা পেজ → null
export function adminAreaOfPath(pathOrHref) {
  const m = String(pathOrHref || '').match(/^\/admin\/([^/?#]+)/);
  return m ? (AREA_BY_SEGMENT[m[1]] || null) : null;
}

function openAccess(role) {
  return {
    isAdmin: role === 'admin',
    isStaff: false,
    legacy: role === 'moderator',
    roleName: null,
    permissions: [],
    can: () => true,
  };
}

// /console (নতুন অ্যাডমিন অ্যাপ) থেকেও ব্যবহার হয়
export async function loadAccess(role) {
  const open = openAccess(role);
  if (role === 'admin') return open;
  try {
    const { data, error } = await supabase.rpc('my_admin_access');
    if (error || !data || !data.is_staff) return open;
    const perms = Array.isArray(data.permissions) ? data.permissions : [];
    const set = new Set(perms);
    const can = (key) => {
      if (set.has(key)) return true;
      // .manage থাকলে .view-ও আছে ধরা হয় (DB has_permission-এর নিয়ম)
      if (typeof key === 'string' && key.endsWith('.view')) {
        return set.has(key.slice(0, -5) + '.manage');
      }
      return false;
    };
    return {
      isAdmin: false,
      isStaff: true,
      legacy: false,
      roleName: data.role_name || null,
      permissions: perms,
      can,
    };
  } catch (_) {
    return open;
  }
}
