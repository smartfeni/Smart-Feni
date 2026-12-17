// ============================================================
// নতুন অ্যাডমিন অ্যাপের মেনু-ট্রি (SF অনুমোদিত, ২৬ নভে ২০২৬)
// কাজের ধরন অনুযায়ী বিভাগ; প্রতিটা অপশনে এক লাইনে "এখানে কী হয়"।
//
// আইটেমের ঘর:
//   name, desc, href      — দেখানো নাম, ব্যাখ্যা, লিংক
//   perm                  — অনুমতি যাচাইয়ের /admin পাথ (না দিলে href)
//   adminOnly / superOnly — শুধু সুপার অ্যাডমিন
//   soon                  — এখনো তৈরি হয়নি (মেনুতে "শীঘ্রই")
//   keys                  — খোঁজার বাড়তি শব্দ
// /admin/... লিংক = এখনো পুরনো প্যানেলে খোলে। নতুন পেজ তৈরি হলে href বদলাও।
// লাকি ড্র ইচ্ছাকৃতভাবে নেই (SF: একেবারে বাদ)।
// ============================================================

export const TODO_ITEMS = [
  { name: 'লিস্টিং অনুমোদন ও এডিট রিভিউ', desc: 'নতুন লিস্টিং ও লিস্টিংয়ের বদল অনুমোদন বা রিজেক্ট', href: '/console/listings', perm: '/admin/listings', keys: 'পোস্ট বিজ্ঞাপন', types: ['listing', 'listing_edit'] },
  { name: 'লিস্টিং রিপোর্ট', desc: 'ইউজারদের রিপোর্ট করা লিস্টিং দেখা', href: '/console/listings?tab=reports', perm: '/admin/listings', keys: 'অভিযোগ', types: ['listing_report'] },
  { name: 'ডেলিভারি হিরো ভেরিফিকেশন', desc: 'নতুন রাইডারের কাগজ দেখে অনুমোদন', href: '/console/riders?tab=pending', perm: '/admin/delivery-riders', keys: 'রাইডার আবেদন', types: ['rider'] },
  { name: 'লোকাল ড্রাইভার ভেরিফিকেশন', desc: 'সিএনজি/অটো ড্রাইভারের আবেদন যাচাই', href: '/console/drivers?tab=pending', perm: '/admin/local-drivers', keys: 'সিএনজি অটো', types: ['local_driver'] },
  { name: 'কাজের হিরো আবেদন', desc: 'দক্ষ কারিগরের NID ও তথ্য যাচাই, "অন্যান্য" স্কিল মেলানো', href: '/console/kajer-hero?tab=pending', perm: '/admin/kajer-hero', keys: 'মিস্ত্রি কারিগর গিগ', types: ['kajer_hero'] },
  { name: 'কাজের হিরো রিপোর্ট', desc: 'বুকিং নিয়ে কাস্টমার বা হিরোর অভিযোগ মীমাংসা', href: '/console/kajer-hero?tab=reports', perm: '/admin/kajer-hero', keys: 'অভিযোগ মিস্ত্রি', types: ['kh_report'] },
  { name: 'দোকানের আবেদন', desc: 'কুইক ডেলিভারিতে যুক্ত হতে চাওয়া দোকান', href: '/console/shop-apps', perm: '/admin/delivery-shop-applications', keys: 'শপ', types: ['shop_app'] },
  { name: 'অগ্রিম পেমেন্ট যাচাই', desc: 'কাস্টমারের বিকাশ/নগদ অগ্রিম মিলিয়ে দেখা', href: '/console/payments', perm: '/admin/delivery-orders', keys: 'বিকাশ নগদ টাকা TrxID', types: ['payment'] },
  { name: 'রাইডার ওয়ালেটের অনুরোধ', desc: 'রাইডারের অগ্রিম, টাকা জমা ও তোলার অনুরোধ', href: '/console/wallets?tab=requests', perm: '/admin/delivery-orders', keys: 'ওয়ালেট অগ্রিম জমা তোলা', types: ['wallet'] },
  { name: 'ক্লাব আবেদন', desc: 'নতুন ক্লাব খোলার আবেদন অনুমোদন', href: '/console/clubs', perm: '/admin/clubs', noLegacy: true, keys: 'সংগঠন', types: ['club'] },
  { name: 'ক্লিনিক প্রতিনিধির আবেদন', desc: 'ক্লিনিকের প্রতিনিধি হতে চাওয়া আবেদন', href: '/console/clinics', perm: '/admin/clinics', noLegacy: true, keys: 'রিপ্রেজেন্টেটিভ', types: ['clinic_rep'] },
  { name: 'ডাক্তারের সিরিয়াল রিকোয়েস্ট', desc: 'রোগীর সিরিয়াল অনুরোধ দেখা ও নিশ্চিত করা', href: '/console/doctors?tab=serials', perm: '/admin/doctors', keys: 'সিরিয়াল', types: ['serial'] },
  { name: 'ডেলিভারি ডিসপিউট', desc: 'কাস্টমার বা রাইডারের অভিযোগ মীমাংসা', href: '/console/disputes', perm: '/admin/delivery-disputes', keys: 'অভিযোগ সমস্যা', types: ['dispute'] },
  { name: 'লোকাল রাইড রিপোর্ট', desc: 'লোকাল রাইড নিয়ে আসা রিপোর্ট', href: '/console/local-rides?tab=reports', perm: '/admin/local-rides', keys: 'অভিযোগ', types: ['ride_report'] },
  { name: 'রেফারের উইথড্র', desc: 'পয়েন্ট তুলতে চাওয়া ইউজারকে টাকা পাঠানো', href: '/console/referrals', perm: '/admin/referrals', noLegacy: true, keys: 'পয়েন্ট বিকাশ', types: ['withdraw'] },
  { name: 'স্ক্রেচ কার্ড বিজয়ীর পেমেন্ট', desc: 'বিজয়ীর নম্বর যাচাই ও টাকা পাঠানো', href: '/console/scratch-cards', perm: '/admin/scratch-cards', noLegacy: true, keys: 'পুরস্কার', types: ['scratch'] },
];

// admin_todo() RPC-র ধরন → দেখানো নাম ও লিংক
export const TODO_TYPE = {
  listing: { name: 'নতুন লিস্টিং', href: '/console/listings' },
  listing_edit: { name: 'লিস্টিং এডিট', href: '/console/listings?tab=edits' },
  listing_report: { name: 'লিস্টিং রিপোর্ট', href: '/console/listings?tab=reports' },
  rider: { name: 'রাইডার আবেদন', href: '/console/riders?tab=pending' },
  local_driver: { name: 'লোকাল ড্রাইভার', href: '/console/drivers?tab=pending' },
  kajer_hero: { name: 'কাজের হিরো আবেদন', href: '/console/kajer-hero?tab=pending' },
  kh_report: { name: 'কাজের হিরো রিপোর্ট', href: '/console/kajer-hero?tab=reports' },
  ride_report: { name: 'রাইড রিপোর্ট', href: '/console/local-rides?tab=reports' },
  shop_app: { name: 'দোকানের আবেদন', href: '/console/shop-apps' },
  payment: { name: 'অগ্রিম পেমেন্ট', href: '/console/payments' },
  wallet: { name: 'রাইডার ওয়ালেট', href: '/console/wallets?tab=requests' },
  dispute: { name: 'ডিসপিউট', href: '/console/disputes' },
  serial: { name: 'সিরিয়াল রিকোয়েস্ট', href: '/console/doctors?tab=serials' },
  club: { name: 'ক্লাব আবেদন', href: '/console/clubs' },
  clinic_rep: { name: 'প্রতিনিধি আবেদন', href: '/console/clinics' },
  withdraw: { name: 'রেফার উইথড্র', href: '/console/referrals' },
  scratch: { name: 'স্ক্রেচ কার্ড পেমেন্ট', href: '/console/scratch-cards' },
};

export const MENU = [
  {
    id: 'todo', name: 'করণীয়', desc: 'অপেক্ষায় থাকা সব অনুমোদন এক জায়গায়',
    icon: '<path d="M9 11l2 2 4-4"/><rect x="4" y="4" width="16" height="16" rx="3"/>',
    items: [{ name: 'সব করণীয়', desc: 'অনুমোদন, যাচাই, অভিযোগ ও পেমেন্ট — এক তালিকায়', href: '/console/todo', always: true }],
  },
  {
    id: 'orders', name: 'অর্ডার', desc: 'সব ধরনের অর্ডার এক জায়গায়',
    icon: '<path d="M3 7h13v10H3z"/><path d="M16 10h3l2 3v4h-5"/><circle cx="7" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/>',
    items: [
      { name: 'ডেলিভারি অর্ডার', desc: 'নতুন, চলমান ও শেষ হওয়া অর্ডার, খোঁজা ও বিস্তারিত', href: '/console/orders', perm: '/admin/delivery-orders', keys: 'কুইক ডেলিভারি' },
      { name: 'প্রি-অর্ডার', desc: 'দোকানে যাওয়া আগাম অর্ডার ট্র্যাক করা', href: '/console/preorders', perm: '/admin/delivery-orders', keys: 'আগাম অর্ডার দোকান', watch: 'preorder' },
      { name: 'ম্যানুয়াল অর্ডার', desc: 'ফোন বা চ্যাটে আসা অর্ডার তোলা ও পাঠানো', href: '/console/manual-orders', perm: '/admin/manual-orders', keys: 'ফোন অর্ডার' },
      { name: 'Messenger', desc: 'ফেসবুক পেজের মেসেজ: বটের অর্ডার আর যেখানে মানুষ লাগবে', href: '/console/messenger', perm: '/admin/manual-orders', perm2: '/admin/messenger-bot', keys: 'ফেসবুক মেসেজ বট চ্যাট inbox' },
      { name: 'লোকাল রাইড', desc: 'সিএনজি/অটো রাইড: চলমান, কনফার্ম, সম্পন্ন, বাতিল', href: '/console/local-rides', perm: '/admin/local-rides', keys: 'রাইড', watch: 'ride' },
      { name: 'ম্যাজিক ম্যাপ বুকিং', desc: 'ম্যাপ থেকে সরাসরি গাড়ি/মিস্ত্রি: কে পাঠাল, কে নিল, দাম, অবস্থা', href: '/console/magic-bookings', perm: '/admin/local-rides', perm2: '/admin/kajer-hero', keys: 'ম্যাপ সরাসরি গাড়ি মিস্ত্রি বুকিং', watch: 'magic' },
      { name: 'লোকাল রাইড লাইভ ম্যাপ', desc: 'অনলাইন চালক, খোলা রিকোয়েস্ট ও চলমান ট্রিপ ম্যাপে', href: '/console/local-rides?tab=map', perm: '/admin/local-rides', keys: 'ম্যাপ চালক লাইভ লোকেশন' },
    ],
  },
  {
    id: 'market', name: 'মার্কেটপ্লেস', desc: 'কুইক ডেলিভারির দোকান ও মেনু',
    icon: '<path d="M4 9h16l-1.5-5h-13z"/><path d="M5 9v11h14V9"/><path d="M10 20v-6h4v6"/>',
    items: [
      { name: 'দোকান', desc: 'খোঁজা, চালু/লুকানো, জনপ্রিয়, কমিশন, মালিক-স্টাফ, মেনু, দোকানের ক্রম', href: '/console/shops', perm: '/admin/delivery-shops', keys: 'রেস্টুরেন্ট আইটেম মেনু দোকান ও মেনু' },
      { name: 'নতুন দোকান যোগ', desc: 'নাম, ছবি, লোকেশন, ক্যাটাগরি, সময়', href: '/console/shop-edit', perm: '/admin/delivery-shops', keys: 'আইটেম দাম ছবি মেনু' },
      { name: 'শপ ক্যাটাগরি', desc: 'মার্কেটের ক্যাটাগরি (খাবার, মুদি…): যোগ, নাম, আইকন, ক্রম, চালু/বন্ধ', href: '/console/market-cats', perm: '/admin/market-cats', noLegacy: true },
      { name: 'দোকানপ্রতি কমিশন', desc: 'কোন দোকান থেকে কত % কমিশন', href: '/console/shop-commission', perm: '/admin/shop-commission', noLegacy: true, keys: 'কমিশন' },
      { name: 'কুইক ডেলিভারির হিসাব', desc: 'অর্ডার, বাতিলের হার ও কারণ, গড় সময় (৭/৩০ দিন)', href: '/console/qd-stats', perm: '/admin/delivery-orders', keys: 'রিপোর্ট বাতিল মেট্রিক হিসাব পরিসংখ্যান' },
    ],
  },
  {
    id: 'riders', name: 'রাইডার', desc: 'ডেলিভারি হিরো ও লোকাল ড্রাইভার (সিএনজি/অটো)',
    icon: '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 17h4l3-6h4l1 6"/><path d="M13 11l-2-4H8"/>',
    items: [
      { name: 'ডেলিভারি হিরো', desc: 'সব রাইডার, যাচাই, অনলাইন, নিজস্ব রাইডার, কাজ ও রেটিং', href: '/console/riders', perm: '/admin/delivery-riders', keys: 'রাইডার নিজস্ব অনলাইন' },
      { name: 'লোকাল ড্রাইভার', desc: 'সিএনজি/অটো ড্রাইভার: তালিকা, অনলাইন, এলাকা, কাগজ ও যাচাই', href: '/console/drivers', perm: '/admin/local-drivers', keys: 'সিএনজি অটো' },
      { name: 'ম্যানুয়াল রাইডার ও লেনদেন', desc: 'নিজস্ব রাইডার যোগ ও তাদের টাকার হিসাব', href: '/console/manual-orders', perm: '/admin/manual-orders', keys: 'লেনদেন' },
      { name: 'রাইডার ওয়ালেট', desc: 'প্রতিটা রাইডারের ব্যালেন্স, খাতা, অগ্রিম/জমা/তোলার অনুরোধ', href: '/console/wallets', perm: '/admin/delivery-orders', keys: 'ক্যাশ হিসাব ওয়ালেট অগ্রিম জমা তোলা' },
    ],
  },
  {
    id: 'money', name: 'টাকা-পয়সা', desc: 'কোম্পানি ও মার্কেটপ্লেসের হিসাব',
    icon: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16" cy="14.5" r="1.5"/>',
    items: [
      { name: 'কোম্পানির হিসাব', desc: 'জমা, আয়, খরচ, দৈনিক হিসাব ও Excel; ওয়ালেট ও অগ্রিমের এন্ট্রি নিজে ওঠে', href: '/console/hisab', perm: '/admin/hisab', noLegacy: true, keys: 'আয় খরচ ব্যালেন্স হিসাব' },
      { name: 'রাইডার ওয়ালেট', desc: 'রাইডারের ব্যালেন্স ও অগ্রিম/জমা/তোলার অনুরোধ', href: '/console/wallets', perm: '/admin/delivery-orders', keys: 'ওয়ালেট ক্যাশ' },
      { name: 'অগ্রিম পেমেন্ট যাচাই', desc: 'কাস্টমারের বিকাশ/নগদ অগ্রিম: কোন নম্বরে, কে যাচাই করেছে', href: '/console/payments', perm: '/admin/delivery-orders', keys: 'TrxID বিকাশ নগদ' },
      { name: 'মার্কেটপ্লেসের হিসাব', desc: 'লাভ-লস ও চুক্তিবদ্ধ দোকানের পাওনা', href: '/console/money', perm: '/admin/delivery-orders', keys: 'পাওনা লাভ লস ক্ষতি' },
      { name: 'রেফার ও রিওয়ার্ড', desc: 'উইথড্র পেমেন্ট, রেফারের তালিকা ও লগ', href: '/console/referrals', perm: '/admin/referrals', noLegacy: true, keys: 'রেফার পয়েন্ট' },
    ],
  },
  {
    id: 'content', name: 'কনটেন্ট', desc: 'লিস্টিং ও সাইটের তথ্য',
    icon: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    items: [
      { name: 'লিস্টিং', desc: 'সব লিস্টিং খোঁজা, এডিট, এডিট রিভিউ ও রিপোর্ট', href: '/console/listings', perm: '/admin/listings', keys: 'পোস্ট বাসা টিউশন' },
      { name: 'জরুরি নম্বর', desc: 'পুলিশ, ফায়ার, হাসপাতালের নম্বর', href: '/console/emergency', perm: '/admin/emergency-contacts', keys: 'ইমার্জেন্সি' },
      { name: 'টিউটোরিয়াল ও ইনফো', desc: 'ইনফো বাটনের লেখা ও ভিডিও', href: '/console/tutorials', perm: '/admin/tutorials', noLegacy: true, keys: 'ভিডিও' },
    ],
  },
  {
    id: 'health', name: 'স্বাস্থ্য সেবা', desc: 'ডাক্তার, চেম্বার, ক্লিনিক ও রক্ত',
    icon: '<path d="M12 21s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.5-7 10-7 10z"/><path d="M12 9v5M9.5 11.5h5"/>',
    items: [
      { name: 'ডাক্তার ও চেম্বার', desc: 'ডাক্তার যোগ, চেম্বারের সময়, মার্জ, ছবি', href: '/console/doctors', perm: '/admin/doctors', keys: 'চেম্বার মার্জ' },
      { name: 'সিরিয়াল ও ডাক্তার সাজেশন', desc: 'অনুরোধ কার কাছে গেছে, কে দেখেছে, কে প্রসেস করছে', href: '/console/doctors?tab=serials', perm: '/admin/doctors', keys: 'সিরিয়াল সাজেশন প্রতিনিধি', watch: 'serial' },
      { name: 'ব্লাড রিকোয়েস্ট', desc: 'রক্তের অনুরোধ ও ডোনার সাড়া', href: '/console/blood-requests', perm: '/admin/blood-requests', keys: 'রক্ত ডোনার', watch: 'blood' },
      { name: 'ক্লিনিক ও প্রতিনিধি', desc: 'ক্লিনিক যোগ ও প্রতিনিধি নিয়োগ', href: '/console/clinics', perm: '/admin/clinics', noLegacy: true },
      { name: 'সিরিয়ালের পরিসংখ্যান', desc: 'কোন ডাক্তারে কত সিরিয়াল', href: '/console/doctors?tab=stats', perm: '/admin/doctors', keys: 'পরিসংখ্যান' },
    ],
  },
  {
    id: 'kajer', name: 'কাজের হিরো', desc: 'ঘণ্টা/দিন হিসেবে কাজ করা দক্ষ কারিগর',
    icon: '<path d="M14.7 6.3a4 4 0 0 1-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 1 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    items: [
      { name: 'কাজের হিরো', desc: 'আবেদন যাচাই, NID, স্কিল মেলানো, চালু ও সাসপেন্ড হিরো', href: '/console/kajer-hero', perm: '/admin/kajer-hero', keys: 'মিস্ত্রি কারিগর ইলেকট্রিশিয়ান প্লাম্বার গিগ' },
      { name: 'কাজের হিরো: চলমান কাজ', desc: 'প্রতিটা বুকিং: অনুরোধ → কনফার্ম → শুরু → শেষ, দেরি হলে লাল', href: '/console/kajer-hero?tab=bookings', perm: '/admin/kajer-hero', keys: 'বুকিং চলমান ট্র্যাক মিস্ত্রি', watch: 'kh' },
    ],
  },
  {
    id: 'community', name: 'কমিউনিটি', desc: 'ক্লাব ও সংগঠন',
    icon: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M2.5 20c.7-3 3-4.5 5.5-4.5s4.8 1.5 5.5 4.5"/><path d="M13.5 16c.8-.3 1.6-.5 2.5-.5 2.5 0 4.8 1.5 5.5 4.5"/>',
    items: [
      { name: 'ক্লাব', desc: 'ক্লাব তৈরি, ভেরিফাই, মালিক বদল ও ক্রম', href: '/console/clubs', perm: '/admin/clubs', noLegacy: true, keys: 'সংগঠন' },
    ],
  },
  {
    id: 'team', name: 'ইউজার ও টিম', desc: 'ইউজার, স্টাফ ও তাদের কাজের হিসাব',
    icon: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c.8-3.4 3.2-5 6-5s5.2 1.6 6 5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c1.6.6 2.6 2.1 3 5"/>',
    items: [
      { name: 'ইউজার', desc: 'ইউজার খোঁজা, ব্লক ও ডিলিটের অপেক্ষা', href: '/console/users', perm: '/admin/users', keys: 'ব্লক' },
      { name: 'স্টাফ, রোল ও পারমিশন', desc: 'কে কোন কাজ করতে পারবে', href: '/console/roles', adminOnly: true, keys: 'মডারেটর অনুমতি' },
      { name: 'অ্যাক্টিভিটি লগ', desc: 'কে কখন কী অনুমোদন, রিজেক্ট বা বদল করেছে', href: '/console/activity', superOnly: true, keys: 'লগ ইতিহাস' },
    ],
  },
  {
    id: 'marketing', name: 'মার্কেটিং', desc: 'নোটিফিকেশন ও ক্যাম্পেইন',
    icon: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>',
    items: [
      { name: 'নোটিফিকেশন পাঠান', desc: 'নির্দিষ্ট ইউজার, গ্রুপ বা সবাইকে; কে পড়েছে', href: '/console/notifications', perm: '/admin/notifications', keys: 'পুশ মেসেজ প্রমো' },
      { name: 'স্ক্রেচ কার্ড ক্যাম্পেইন', desc: 'পুরস্কার, সময়কাল, নিয়ম ও বিজয়ীর পেমেন্ট', href: '/console/scratch-cards', perm: '/admin/scratch-cards', noLegacy: true, keys: 'পুরস্কার' },
    ],
  },
  {
    id: 'settings', name: 'সেটিং', desc: 'সার্ভিস চালু/বন্ধ, চার্জ, কমিশন ও সাইটের চেহারা',
    icon: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    items: [
      { name: 'সার্ভিস, অর্ডার ও টাকার নিয়ম', desc: 'কোন সার্ভিস চালু, অটো-পাবলিশ টাইমার, রাইডারের এলাকা, কমিশন, বিকাশ/নগদ নম্বর, অগ্রিম কে নেবে', href: '/console/settings', perm: '/admin/delivery-orders', keys: 'চালু বন্ধ সুইচ টাইমার উপজেলা কমিশন বিকাশ নগদ অগ্রিম' },
      { name: 'লোকাল রাইডের ভাড়া', desc: 'গাড়ি অনুযায়ী বেস, প্রতি কিমি ও সর্বনিম্ন ভাড়া (সাজেস্টেড)', href: '/console/ride-fares', perm: '/admin/local-rides', keys: 'সিএনজি অটো ভাড়া রেট কিমি' },
      { name: 'ডেলিভারি চার্জ', desc: 'দূরত্ব অনুযায়ী চার্জ ও নির্দিষ্ট জায়গার চার্জ', href: '/console/delivery-fare', perm: '/admin/delivery-fare', noLegacy: true, keys: 'ভাড়া চার্জ' },
      { name: 'হোমপেজ ও ক্যাটাগরি', desc: 'হোমপেজের সেকশনের ক্রম, ক্যাটাগরির সিরিয়াল', href: '/console/categories', perm: '/admin/categories', keys: 'সিরিয়াল' },
      { name: 'ছবি', desc: 'ফিচার্ড ছবি, হেডার, ক্যাটাগরির ছবি, লোগো, ছবি ছোট করা', href: '/console/images', perm: '/admin/images', keys: 'লোগো ব্যানার' },
      { name: 'লোকেশন ইম্পোর্ট', desc: 'ম্যাপ থেকে জায়গার নাম যোগ (ডেলিভারির সাজেশন)', href: '/console/seed-locations', perm: '/admin/seed-locations', noLegacy: true, keys: 'OSM ম্যাপ' },
    ],
  },
  {
    id: 'system', name: 'রিপোর্ট ও সিস্টেম', desc: 'ব্যবহারের হিসাব ও প্রযুক্তিগত সমস্যা',
    icon: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    items: [
      { name: 'অ্যানালিটিক্স', desc: 'উপজেলা ও ক্যাটাগরি অনুযায়ী ব্যবহার', href: '/console/analytics', perm: '/admin/analytics', keys: 'রিপোর্ট' },
      { name: 'ইউজার হেলথ', desc: 'অ্যাপ ধীর বা আটকে যাওয়ার হিসাব', href: '/console/health', perm: '/admin/health', noLegacy: true, keys: 'স্পিড' },
      { name: 'রিপোর্ট ও সাপোর্ট', desc: 'ইউজারের রিপোর্ট ও প্রশ্নের চ্যাট, ছবি, বন্ধ করা', href: '/console/support', perm: '/admin/support', keys: 'চ্যাট অভিযোগ হেল্প সাহায্য' },
      { name: 'এরর লগ', desc: 'অ্যাপ ও সার্ভারের সমস্যা', href: '/console/errors', perm: '/admin/errors', noLegacy: true, keys: 'বাগ ক্র্যাশ' },
      { name: 'ডিভাইস ও আনইনস্টল', desc: 'কতজন অ্যাপ রেখেছে বা মুছেছে', href: '/console/devices', perm: '/admin/devices', noLegacy: true, keys: 'অ্যাপ' },
      { name: 'বট চ্যাট', desc: 'স্ক্রিনশট-ইম্পোর্ট বট', href: '/console/bot-chats', perm: '/admin/bot-chats', keys: 'বট' },
    ],
  },
];

// অনুমতি অনুযায়ী আইটেম দেখা যাবে কিনা (consoleApp.canOpenAdminPath ইনজেক্ট করা হয়)
export function visibleItem(item, data, canOpenAdminPath) {
  if (!data) return false;
  if (item.always) return true;
  if (item.superOnly) return data.isSuper;
  // noLegacy: পেজ শুধু সুপার অ্যাডমিন বা রোলের অনুমতিওয়ালা স্টাফ খোলে (রোলহীন পুরনো মডারেটর নয়, যেমন হিসাব/স্ক্র্যাচ কার্ড)
  if (item.noLegacy && !data.isSuper && !(data.access && data.access.isStaff)) return false;
  // perm2: বিকল্প অনুমতি (যেকোনো একটা থাকলেই দেখা যায়)
  return canOpenAdminPath(item.perm || item.href, data, !!item.adminOnly) || (!!item.perm2 && canOpenAdminPath(item.perm2, data, !!item.adminOnly));
}

// মেনুর একটা সারি (DOM, সব লেখা textContent দিয়ে)
export function itemEl(item) {
  const isOld = /^\/admin(\/|$)/.test(item.href);
  const tag = item.soon ? 'div' : 'a';
  const a = document.createElement(tag);
  a.className = 'cm-item' + (item.soon ? ' is-soon' : '');
  if (!item.soon) a.href = item.href;
  const t = document.createElement('span');
  t.className = 'cm-item-t';
  const b = document.createElement('b');
  b.textContent = item.name;
  const s = document.createElement('small');
  s.textContent = item.desc;
  t.appendChild(b);
  t.appendChild(s);
  a.appendChild(t);
  if (item.watch) {
    // নজরের ব্যাজ (admin_watch_counts, consoleApp.refreshWatchBadges ভরে)
    const wb = document.createElement('span');
    wb.className = 'cs-badge';
    wb.setAttribute('data-cs-watch', item.watch);
    wb.hidden = true;
    a.appendChild(wb);
  }
  if (item.soon) {
    const badge = document.createElement('span');
    badge.className = 'cm-badge';
    badge.textContent = 'শীঘ্রই';
    a.appendChild(badge);
  } else {
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrow.setAttribute('viewBox', '0 0 24 24');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.setAttribute('class', 'cm-arrow');
    arrow.innerHTML = isOld ? '<path d="M7 17 17 7M9 7h8v8"/>' : '<path d="m9 6 6 6-6 6"/>';
    a.appendChild(arrow);
    if (isOld) a.title = 'পুরনো প্যানেলে খুলবে';
  }
  return a;
}
