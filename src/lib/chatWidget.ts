// ============================================================
// স্মার্ট ফেনী হেল্প — AI চ্যাট উইজেটের মূল কোড (lazy)
// ChatWidget.astro বাবল, প্যানেল আর শুরুর স্বাগত মেসেজ/বিষয় দেখায়; এই ফাইল লোড হয় প্রথম ট্যাপে
// (বা ফোন ফাঁকা থাকলে কয়েক সেকেন্ড পরে)।
// ডিজাইন (ডিসে ২০২৬, bKash/Nagad হেল্প চ্যাটের ধাঁচে): সাদা/সবুজ বাবল, বটের উত্তরে হালকা ফরম্যাট
// (**বোল্ড**, "- " তালিকা), লিংক বাবলের ভেতরে "... ›" সারি (সর্বোচ্চ ২), শেষ উত্তরের নিচে
// পরের প্রশ্ন খাড়া বোতামে (সর্বোচ্চ ৩)।
// সার্ভার (/api/chat) দেয়: { reply, links:[{label,href}], suggestions:[], error? }
// অনুবাদ: বট/ইউজারের লেখা ও সাজেশনে data-no-i18n।
// নিরাপত্তা: মডেল/ইউজারের লেখা সবসময় textContent দিয়ে বসে, innerHTML-এ নয়;
//            লিংক শুধু সাইটের ভেতরের পাথ ("/..." কিন্তু "//" নয়)।
// কথোপকথন ২৪ ঘণ্টা মনে থাকে (localStorage, না পেলে মেমরিতে)।
// ============================================================

type Sender = "bot" | "user";
interface ChatLink { label: string; href: string }
interface StoredMsg {
  sender: Sender;
  text: string;
  time: number;
  links?: ChatLink[];
  suggestions?: string[];
  err?: boolean; // ব্যর্থ/সীমার উত্তর — AI-কে ইতিহাসে পাঠানো হয় না
}

const STORAGE_KEY = "sf_chat_v3";
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_STORED = 60;
const NET_ERROR = "দুঃখিত, ইন্টারনেট সংযোগে সমস্যা হচ্ছে। একটু পরে আবার চেষ্টা করুন।";
const BAD_REPLY = "দুঃখিত, উত্তর দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।";
const AVATAR = "/chat-avatar.png";

const APP_LINK = "https://play.google.com/store/apps/details?id=com.smartfeni.app";
const safeHref = (h: unknown) => typeof h === "string" && (h === APP_LINK || (h.startsWith("/") && !h.startsWith("//") && h.length < 120));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const SVG_NS = "http://www.w3.org/2000/svg";
function chevron() {
  const s = document.createElementNS(SVG_NS, "svg");
  s.setAttribute("width", "14");
  s.setAttribute("height", "14");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "2.5");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", "m9 6 6 6-6 6");
  s.appendChild(p);
  return s;
}
function avatar() {
  const a = el("span", "sfc-av");
  const img = el("img");
  img.src = AVATAR;
  img.alt = "";
  img.width = 26;
  img.height = 26;
  a.appendChild(img);
  return a;
}

// "**বোল্ড**" → <strong>, বাকি সব textContent
function appendInline(parent: HTMLElement, line: string) {
  line.split(/(\*\*[^*\n]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (/^\*\*[^*\n]+\*\*$/.test(part)) parent.appendChild(el("strong", "", part.slice(2, -2)));
    else parent.appendChild(document.createTextNode(part));
  });
}

// হালকা ফরম্যাট: "- "/"• "/"* "/"১." লাইন → তালিকা, বাকি লাইন → অনুচ্ছেদ
function renderRich(target: HTMLElement, text: string) {
  let ul: HTMLUListElement | null = null;
  let p: HTMLParagraphElement | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const m = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (m) {
      p = null;
      if (!ul) { ul = el("ul"); target.appendChild(ul); }
      const li = el("li");
      appendInline(li, m[1]);
      ul.appendChild(li);
    } else if (line) {
      ul = null;
      if (p) p.appendChild(document.createElement("br"));
      else { p = el("p"); target.appendChild(p); }
      appendInline(p, line);
    } else {
      ul = null;
      p = null;
    }
  }
}

function formatTime(ts: number) {
  try { return new Date(ts).toLocaleTimeString("bn-BD", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch { return ""; }
}

let started: { open: () => void } | null = null;

export function initChatWidget() {
  if (started) return started;
  started = (() => {
    const toggle = document.getElementById("sf-chat-toggle")!;
    const panel = document.getElementById("sf-chat-panel")!;
    const panelClose = document.getElementById("sf-chat-panel-close")!;
    const resetBtn = document.getElementById("sf-chat-reset")!;
    const body = document.getElementById("sf-chat-body")!;
    const startOpts = document.getElementById("sf-chat-start")!;
    const messages = document.getElementById("sf-chat-messages")!;
    const form = document.getElementById("sf-chat-form") as HTMLFormElement;
    const input = document.getElementById("sf-chat-input") as HTMLInputElement;
    const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement;

    let opened = false;
    let isSending = false;
    let memStore: StoredMsg[] = [];
    let store: StoredMsg[] = loadStore();

    function loadStore(): StoredMsg[] {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const o = JSON.parse(raw);
        if (!o || !Array.isArray(o.msgs) || Date.now() - Number(o.at || 0) > KEEP_MS) return [];
        return o.msgs.filter((m: any) => m && (m.sender === "user" || m.sender === "bot") && typeof m.text === "string");
      } catch {
        return memStore;
      }
    }
    function saveStore() {
      if (store.length > MAX_STORED) store = store.slice(-MAX_STORED);
      memStore = store;
      try {
        if (store.length) localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), msgs: store }));
        else localStorage.removeItem(STORAGE_KEY);
      } catch { /* স্টোরেজ বন্ধ — চ্যাট চলবে, শুধু মনে থাকবে না */ }
    }

    function buildHistoryPayload() {
      return store
        .filter((m) => !m.err && m.text.trim())
        .slice(-20)
        .map((m) => ({ role: m.sender === "user" ? "user" : "model", text: m.text }));
    }

    const scrollEnd = () => { body.scrollTop = body.scrollHeight; };

    function renderBot(msg: StoredMsg, isLast: boolean) {
      const row = el("div", "sfc-row");
      row.appendChild(avatar());
      const bw = el("div", "sfc-bw");
      const b = el("div", "sfc-b" + (msg.err ? " err" : ""));
      b.setAttribute("data-no-i18n", "");
      renderRich(b, msg.text);
      (msg.links || []).filter((l) => l && safeHref(l.href) && l.label).slice(0, 2).forEach((l) => {
        const a = el("a", "sfc-lk");
        a.href = l.href;
        a.appendChild(el("span", "", l.label));
        a.appendChild(chevron());
        b.appendChild(a);
      });
      bw.appendChild(b);
      bw.appendChild(el("span", "sfc-t", formatTime(msg.time)));
      row.appendChild(bw);
      messages.appendChild(row);

      if (isLast && msg.suggestions && msg.suggestions.length) {
        const opts = el("div", "sfc-opts");
        opts.setAttribute("data-no-i18n", "");
        msg.suggestions.slice(0, 3).forEach((q) => {
          const o = el("button", "sfc-op");
          o.type = "button";
          o.disabled = isSending;
          o.appendChild(el("span", "", q));
          o.appendChild(chevron());
          o.addEventListener("click", () => handleUserText(q));
          opts.appendChild(o);
        });
        messages.appendChild(opts);
      }
    }

    function renderAll() {
      messages.textContent = "";
      startOpts.hidden = store.length > 0;
      const lastIdx = store.length - 1;
      store.forEach((m, i) => {
        if (m.sender === "user") {
          const u = el("div", "sfc-u");
          const b = el("div", "sfc-b", m.text);
          b.setAttribute("data-no-i18n", "");
          u.appendChild(b);
          u.appendChild(el("span", "sfc-t", formatTime(m.time)));
          messages.appendChild(u);
        } else {
          renderBot(m, i === lastIdx);
        }
      });
      if (isSending) {
        const row = el("div", "sfc-row");
        row.appendChild(avatar());
        const t = el("div", "sfc-b sfc-typing");
        t.setAttribute("aria-label", "উত্তর লেখা হচ্ছে");
        for (let i = 0; i < 3; i++) t.appendChild(el("i"));
        row.appendChild(t);
        messages.appendChild(row);
      }
      scrollEnd();
    }

    function push(msg: Omit<StoredMsg, "time">) {
      store.push({ ...msg, time: Date.now() });
      saveStore();
    }

    function setSending(next: boolean) {
      isSending = next;
      input.disabled = next;
      submitBtn.disabled = next;
      startOpts.querySelectorAll("button").forEach((b) => { (b as HTMLButtonElement).disabled = next; });
      renderAll();
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && opened) setOpen(false);
    }

    const bigScreen = () => window.matchMedia("(min-width: 641px)").matches;

    function setOpen(next: boolean) {
      if (opened === next) return;
      opened = next;
      panel.hidden = !next;
      panel.classList.toggle("sf-open", next); // native-bridge ব্যাক বাটন এই ক্লাস দেখে
      toggle.setAttribute("aria-expanded", String(next));
      toggle.setAttribute("aria-label", next ? "চ্যাট বন্ধ করুন" : "সাহায্য চ্যাট খুলুন");
      if (next) {
        renderAll();
        document.addEventListener("keydown", onKey);
        // মোবাইলে কিবোর্ড আপনা-আপনি না ওঠে, তাই শুধু বড় স্ক্রিনে ফোকাস
        if (bigScreen()) input.focus();
      } else {
        document.removeEventListener("keydown", onKey);
      }
    }

    function resetChat() {
      store = [];
      saveStore();
      renderAll();
    }

    async function handleUserText(raw: string) {
      const text = raw.trim().slice(0, 500);
      if (!text || isSending) return;
      const history = buildHistoryPayload();
      push({ sender: "user", text });
      setSending(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, history, app: !!(window as any).Capacitor?.isNativePlatform?.() }),
        });
        const data = await res.json().catch(() => null);
        const reply = typeof data?.reply === "string" && data.reply.trim() ? data.reply : "";
        if (!reply) {
          push({ sender: "bot", text: BAD_REPLY, err: true });
        } else {
          push({
            sender: "bot",
            text: reply,
            err: !!data?.error,
            links: Array.isArray(data?.links)
              ? data.links
                  .filter((l: any) => l && typeof l.label === "string" && safeHref(l.href))
                  .slice(0, 2)
                  .map((l: any) => ({ label: l.label.slice(0, 40), href: l.href }))
              : [],
            suggestions: Array.isArray(data?.suggestions)
              ? data.suggestions.filter((s: any) => typeof s === "string" && s.trim()).slice(0, 3).map((s: string) => s.slice(0, 40))
              : [],
          });
        }
      } catch {
        push({ sender: "bot", text: NET_ERROR, err: true });
      } finally {
        setSending(false);
        if (bigScreen()) input.focus();
      }
    }

    startOpts.querySelectorAll<HTMLButtonElement>("button[data-q]").forEach((b) => {
      b.addEventListener("click", () => handleUserText(b.dataset.q || ""));
    });

    toggle.addEventListener("click", () => setOpen(!opened));
    panelClose.addEventListener("click", () => setOpen(false));
    resetBtn.addEventListener("click", () => {
      if (isSending) return;
      resetChat();
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value;
      if (!text.trim()) return;
      input.value = "";
      handleUserText(text);
    });

    // লিংকে গেলে প্যানেল বন্ধ
    messages.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a.sfc-lk")) setOpen(false);
    });

    return { open: () => setOpen(true) };
  })();
  return started;
}
