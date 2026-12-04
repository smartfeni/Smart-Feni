// ============================================================
// স্মার্ট ফেনী সহকারী — AI চ্যাট উইজেটের মূল কোড (lazy)
// ChatWidget.astro শুধু বাবল আর ফাঁকা কাঠামো দেখায়; এই ফাইল লোড হয় প্রথম ট্যাপে
// (বা ফোন ফাঁকা থাকলে কয়েক সেকেন্ড পরে)।
// নতুন ডিজাইন (ডিসে ২০২৬): শুরুর স্ক্রিনে বিষয়ের টাইল; বটের উত্তরে হালকা ফরম্যাট
// (**বোল্ড**, "- " তালিকা), লিংক কার্ড (সর্বোচ্চ ২), পরের প্রশ্নের চিপ, কপি ও 👍/👎।
// সার্ভার (/api/chat) দেয়: { reply, links:[{label,href}], suggestions:[], error? }
// অনুবাদ: বট/ইউজারের লেখা ও চিপে data-no-i18n; কপি/👍 ইত্যাদি UI লেখা en.js-এ।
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
  feedback?: "up" | "down" | null;
  err?: boolean; // ব্যর্থ/সীমার উত্তর — AI-কে ইতিহাসে পাঠানো হয় না
}

const STORAGE_KEY = "sf_chat_v3";
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_STORED = 60;
const NET_ERROR = "দুঃখিত, ইন্টারনেট সংযোগে সমস্যা হচ্ছে। একটু পরে আবার চেষ্টা করুন।";
const BAD_REPLY = "দুঃখিত, উত্তর দিতে সমস্যা হয়েছে। আবার চেষ্টা করুন।";

// লিংক কার্ডের আইকন — পাথের শুরু দেখে
const LINK_ICONS: [string, string][] = [
  ["/services/blood", "fa-droplet"],
  ["/services/doctor-directory", "fa-user-doctor"],
  ["/market", "fa-bag-shopping"],
  ["/online-shop", "fa-store"],
  ["/my-orders", "fa-receipt"],
  ["/ride", "fa-motorcycle"],
  ["/my-local-rides", "fa-motorcycle"],
  ["/kajer-hero", "fa-screwdriver-wrench"],
  ["/clubs", "fa-people-group"],
  ["/refer", "fa-gift"],
  ["/profile", "fa-circle-user"],
  ["/my-listings", "fa-list"],
  ["/delete-account", "fa-user-xmark"],
  ["/services/housing", "fa-house"],
  ["/services/job", "fa-briefcase"],
  ["/services/tuition", "fa-book-open"],
  ["/services/car-rental", "fa-car"],
  ["/become-", "fa-id-card"],
  ["/about", "fa-circle-info"],
];
const iconFor = (href: string) => (LINK_ICONS.find(([p]) => href.startsWith(p)) || ["", "fa-arrow-up-right-from-square"])[1];
const safeHref = (h: unknown) => typeof h === "string" && h.startsWith("/") && !h.startsWith("//") && h.length < 120;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function icon(cls: string) {
  const i = el("i", cls);
  i.setAttribute("aria-hidden", "true");
  return i;
}

// "**বোল্ড**" → <strong>, বাকি সব textContent
function appendInline(parent: HTMLElement, line: string) {
  line.split(/(\*\*[^*\n]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (/^\*\*[^*\n]+\*\*$/.test(part)) parent.appendChild(el("strong", "", part.slice(2, -2)));
    else parent.appendChild(document.createTextNode(part));
  });
}

// হালকা ফরম্যাট: "- "/"• "/"* " লাইন → তালিকা, বাকি লাইন → অনুচ্ছেদ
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
    const backdrop = document.getElementById("sf-chat-backdrop")!;
    const panelClose = document.getElementById("sf-chat-panel-close")!;
    const resetBtn = document.getElementById("sf-chat-reset")!;
    const body = document.getElementById("sf-chat-body")!;
    const startScreen = document.getElementById("sf-chat-start")!;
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
    const lastBotIndex = () => { for (let i = store.length - 1; i >= 0; i--) if (store[i].sender === "bot") return i; return -1; };

    function renderBot(msg: StoredMsg, index: number, isLast: boolean) {
      const wrap = el("div", "sfc-bot");
      const row = el("div", "sfc-bwrap");
      row.appendChild(el("div", "sfc-mini", "স"));
      const bb = el("div", "sfc-bb" + (msg.err ? " err" : ""));
      bb.setAttribute("data-no-i18n", "");
      renderRich(bb, msg.text);
      (msg.links || []).filter((l) => l && safeHref(l.href) && l.label).slice(0, 2).forEach((l) => {
        const a = el("a", "sfc-lk");
        a.href = l.href;
        const li = el("span", "sfc-li");
        li.appendChild(icon(`fas ${iconFor(l.href)}`));
        a.appendChild(li);
        a.appendChild(el("span", "", l.label));
        a.appendChild(icon("fas fa-arrow-right sfc-arr"));
        bb.appendChild(a);
      });
      row.appendChild(bb);
      wrap.appendChild(row);

      const acts = el("div", "sfc-acts");
      if (!msg.err) {
        const copy = el("button", "sfc-act");
        copy.type = "button";
        copy.setAttribute("aria-label", "উত্তর কপি করুন");
        copy.appendChild(icon("far fa-copy"));
        copy.appendChild(el("span", "", "কপি"));
        copy.addEventListener("click", async () => {
          const text = [msg.text, ...(msg.links || []).map((l) => `${l.label}: ${location.origin}${l.href}`)].join("\n");
          try {
            await navigator.clipboard.writeText(text);
            (window as any).showToast?.("কপি হয়েছে");
          } catch {
            (window as any).showToast?.("কপি করা যায়নি", "error");
          }
        });
        acts.appendChild(copy);

        const mk = (kind: "up" | "down") => {
          const b = el("button", "sfc-act");
          b.type = "button";
          b.setAttribute("aria-label", kind === "up" ? "উত্তরটা কাজে লেগেছে" : "উত্তরটা কাজে লাগেনি");
          b.appendChild(icon(`${msg.feedback === kind ? "fas" : "far"} fa-thumbs-${kind}`));
          if (msg.feedback === kind) b.classList.add(`on-${kind}`);
          b.disabled = !!msg.feedback;
          b.setAttribute("aria-pressed", String(msg.feedback === kind));
          b.addEventListener("click", () => {
            if (msg.feedback) return;
            msg.feedback = kind;
            store[index] = msg;
            saveStore();
            renderAll();
          });
          return b;
        };
        acts.appendChild(mk("up"));
        acts.appendChild(mk("down"));
      }
      acts.appendChild(el("span", "sfc-time", formatTime(msg.time)));
      wrap.appendChild(acts);

      if (isLast && msg.suggestions && msg.suggestions.length) {
        const sug = el("div", "sfc-sug");
        sug.setAttribute("data-no-i18n", "");
        msg.suggestions.slice(0, 3).forEach((q) => {
          const c = el("button", "sfc-chip", q);
          c.type = "button";
          c.disabled = isSending;
          c.addEventListener("click", () => handleUserText(q));
          sug.appendChild(c);
        });
        wrap.appendChild(sug);
      }
      messages.appendChild(wrap);
    }

    function renderAll() {
      messages.textContent = "";
      startScreen.hidden = store.length > 0;
      const last = lastBotIndex();
      store.forEach((m, i) => {
        if (m.sender === "user") {
          const u = el("div", "sfc-u", m.text);
          u.setAttribute("data-no-i18n", "");
          messages.appendChild(u);
        } else {
          renderBot(m, i, i === last && i === store.length - 1);
        }
      });
      if (isSending) {
        const t = el("div", "sfc-typing");
        t.setAttribute("aria-label", "উত্তর লেখা হচ্ছে");
        for (let i = 0; i < 3; i++) t.appendChild(el("i"));
        messages.appendChild(t);
      }
      scrollEnd();
    }

    function push(msg: Omit<StoredMsg, "time">) {
      store.push({ ...msg, time: Date.now(), feedback: null });
      saveStore();
    }

    function setSending(next: boolean) {
      isSending = next;
      input.disabled = next;
      submitBtn.disabled = next;
      startScreen.querySelectorAll("button").forEach((b) => { (b as HTMLButtonElement).disabled = next; });
      renderAll();
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && opened) setOpen(false);
    }

    function setOpen(next: boolean) {
      if (opened === next) return;
      opened = next;
      panel.hidden = !next;
      panel.classList.toggle("sf-open", next); // native-bridge ব্যাক বাটন এই ক্লাস দেখে
      backdrop.hidden = !next;
      toggle.setAttribute("aria-expanded", String(next));
      document.body.classList.toggle("sf-chat-open", next);
      if (next) {
        renderAll();
        document.addEventListener("keydown", onKey);
        // মোবাইলে কিবোর্ড আপনা-আপনি না ওঠে, তাই শুধু বড় স্ক্রিনে ফোকাস
        if (window.matchMedia("(min-width: 641px)").matches) input.focus();
      } else {
        document.removeEventListener("keydown", onKey);
        toggle.focus();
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
          body: JSON.stringify({ message: text, history }),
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
        if (window.matchMedia("(min-width: 641px)").matches) input.focus();
      }
    }

    startScreen.querySelectorAll<HTMLButtonElement>("button[data-q]").forEach((b) => {
      b.addEventListener("click", () => handleUserText(b.dataset.q || ""));
    });

    toggle.addEventListener("click", () => setOpen(!opened));
    panelClose.addEventListener("click", () => setOpen(false));
    backdrop.addEventListener("click", () => setOpen(false));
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

    // হোম পেজ থেকে অন্য পেজে লিংক কার্ডে গেলে প্যানেল বন্ধ
    messages.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("a.sfc-lk")) setOpen(false);
    });

    return { open: () => setOpen(true) };
  })();
  return started;
}
