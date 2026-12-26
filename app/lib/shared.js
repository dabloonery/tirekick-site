// Tirekick: small pieces shared by the background worker, the on-page panel (and its Home tab) and the settings page.
// No page access and no network: pure functions over what's kept in this browser.

(() => {
  const S = (self.TKShared ||= {});

  // Addresses kept in storage (saved listings and searches, which a restored backup can also fill) only
  // become links, or get opened, when they point at a site this works on (lib/sites.js). Anything else
  // ("javascript:", another host) gives the fallback.
  S.safeUrl = (u, fallback = "") => {
    try {
      const x = new URL(u);
      if (x.protocol === "https:" && TKSites.isSiteHost(x.hostname) && !x.port && !x.username && !x.password) return x.href;
    } catch {}
    return fallback;
  };

  // Where a saved listing or search leads. A stored address is checked first (a restored backup can hold
  // anything); a bad or missing one is rebuilt from the listing's key or the search words.
  S.itemUrl = (key) => TKSites.itemUrl(key);
  S.savedItemUrl = (key, r) => S.safeUrl(r?.u, S.itemUrl(key));
  S.searchUrl = (r) => S.safeUrl(r?.url, (TKSites.get(r?.site) || TKSites.get("ebay")).searchUrl(r?.q || ""));

  // A date as YYYY-MM-DD in your own time zone. Built by hand: toLocaleDateString("en-CA") gives another
  // format where the browser or runtime lacks that locale's data.
  S.localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // A short usage summary for the settings page's "Copy a usage summary" button: counts only, built from what this
  // browser already keeps, so a user who wants to help can paste it into an issue or an email. Nothing here names a
  // listing, a search or a seller, and nothing is sent anywhere. `all` is chrome.storage.local's contents.
  S.usageReport = (all = {}, version = "") => {
    const n = (o) => Object.keys(o && typeof o === "object" ? o : {}).length;
    const st = all.stats || {};
    const lookups = Object.values(all.soldCache || {}).filter((e) => e && typeof e === "object");
    const priced = lookups.filter((e) => e.market?.median > 0);
    const split = priced.filter((e) => e.market.variants);
    const groups = split.flatMap((e) => Object.entries(e.market.variants).filter(([k]) => !k.startsWith("_")).map(([, g]) => g));
    const health = Object.entries(all.siteHealth || {}).map(([site, h]) => `${site} ${h?.bad ? `looked off (${h.level || "warn"})` : "fine"}`);
    const on = (k) => (all[k] === true ? "on" : "off");
    return [
      `Tirekick ${version}`.trim(),
      `AI: ${on("useAI")}${all.useAI === true && all.provider ? ` (${all.provider})` : ""}; auto-scan: ${on("autoScan")}; Craigslist: ${on("onCraigslist")}; mode: ${all.lens === "project" ? "fix & flip" : "use"}`,
      `Scans: ${st.scans || 0}; sold-price lookups: ${st.soldLookups || 0}${st.since ? ` (counting since ${S.localDay(new Date(st.since))})` : ""}`,
      `Saved listings: ${n(all.saved)}; saved searches: ${n(all.savedSearches)}`,
      `Sold lookups kept now: ${lookups.length}; with a typical price: ${priced.length}; split by version: ${split.length} (${groups.length} versions, ${groups.filter((g) => g.n < 8).length} of them from 5 to 7 sales)`,
      `Page reading: ${health.length ? health.join(", ") : "no results pages yet"}`,
    ].join("\n");
  };

  // What the paid AI has cost (estimated, per day and model): today, this month and last month, and the
  // calls and models behind this month. `usage` is { days: { "2026-10-08": { usd, calls, models } } }.
  S.usageSummary = (usage, now = new Date()) => {
    const day = S.localDay(now);
    const month = day.slice(0, 7);
    const last = S.localDay(new Date(now.getFullYear(), now.getMonth() - 1, 15)).slice(0, 7);
    const sum = { today: 0, month: 0, last: 0, calls: 0, models: {} };
    for (const [d, v] of Object.entries(usage?.days || {})) {
      if (d === day) sum.today += v.usd;
      if (d.startsWith(last)) sum.last += v.usd;
      if (!d.startsWith(month)) continue;
      sum.month += v.usd;
      sum.calls += v.calls;
      for (const [m, mv] of Object.entries(v.models || {})) {
        const t = (sum.models[m] ||= { usd: 0, calls: 0 });
        t.usd += mv.usd;
        t.calls += mv.calls;
      }
    }
    return sum;
  };

  // A photo's fingerprint for spotting the same picture on other listings: a 64-bit difference hash of its
  // 9×8 grayscale pixels (72 brightness values, row by row). Each bit says whether a pixel is brighter than
  // the one to its right, so a resized or recompressed copy differs in a few bits at most. 16 hex digits,
  // or "" for a picture with almost no detail (a blank or placeholder), which would match every other one.
  S.dHash = (gray) => {
    if (!gray || gray.length < 72) return "";
    let hex = "";
    let ones = 0;
    for (let y = 0; y < 8; y++) {
      let byte = 0;
      for (let x = 0; x < 8; x++) {
        const bit = gray[y * 9 + x] > gray[y * 9 + x + 1] ? 1 : 0;
        byte = (byte << 1) | bit;
        ones += bit;
      }
      hex += byte.toString(16).padStart(2, "0");
    }
    return ones < 4 || ones > 60 ? "" : hex;
  };

  // Finding photos near one fingerprint without comparing it with every photo seen (20,000 at most): split the
  // 64 bits into near + 1 parts, and two fingerprints at most `near` bits apart must have one part the same.
  // photoIndex(seen) files every listing under its parts; .near(hash) gives the keys sharing one with it, a
  // short list to check the real way (TKRules.photoTwins). seen: key -> { h: 16 hex digits, … }.
  S.photoIndex = (seen, near = 4) => {
    const parts = near + 1;
    const cuts = Array.from({ length: parts + 1 }, (_, i) => Math.floor((64 * i) / parts));
    const bits = (h) => (/^[0-9a-f]{16}$/.test(h || "") ? parseInt(h.slice(0, 8), 16).toString(2).padStart(32, "0") + parseInt(h.slice(8), 16).toString(2).padStart(32, "0") : "");
    const pieces = (b) => cuts.slice(0, -1).map((c, i) => `${i}:${b.slice(c, cuts[i + 1])}`);
    const index = new Map();
    for (const [k, r] of Object.entries(seen || {})) {
      const b = bits(r?.h);
      if (b) for (const p of pieces(b)) (index.get(p) || index.set(p, []).get(p)).push(k);
    }
    return {
      near: (h) => {
        const b = bits(h);
        const out = new Set();
        if (b) for (const p of pieces(b)) for (const k of index.get(p) || []) out.add(k);
        return out;
      },
    };
  };

  // Photos worth sending to a model come from the sites' own image hosts (lib/sites.js). A listing page can point an
  // image anywhere (even at a service on this computer), so nothing else is fetched on its say-so.
  S.isListingImage = (u) => {
    try {
      const x = new URL(u);
      return x.protocol === "https:" && !x.port && !x.username && !x.password && TKSites.isImageHost(x.hostname);
    } catch {
      return false;
    }
  };

  // An OpenAI-style key goes only to the address it was entered for (oaiKeyFor, an origin). Switching services,
  // or a restored backup naming another address, would otherwise send one company's key to another.
  S.originOf = (u) => {
    try {
      return new URL(u).origin;
    } catch {
      return "";
    }
  };
  S.oaiKeyFits = ({ oaiKey, oaiKeyFor, oaiUrl } = {}) => !oaiKey || !oaiKeyFor || oaiKeyFor === S.originOf(oaiUrl);
  // Whether this month's spending can be counted, which is all a monthly budget can stop on: "free" for a model on
  // this computer (Ollama, LM Studio or another local address), true for Claude and OpenRouter (they say what a call
  // cost) and for another service once its prices are entered in settings, false otherwise (nothing is counted, so a
  // budget never stops anything).
  S.spendCounted = ({ provider, oaiUrl = "", oaiPriceIn = 0, oaiPriceOut = 0 } = {}) => {
    if (provider === "ollama") return "free";
    if (provider !== "openai") return true;
    if (/\/\/(?:localhost|127\.0\.0\.1)(?:[:/]|$)/.test(oaiUrl)) return "free";
    return /openrouter\.ai/.test(oaiUrl) || oaiPriceIn > 0 || oaiPriceOut > 0;
  };

  // Settings: what each one may hold. The settings page limits what you type with these, and a restored
  // backup (a file that can say anything) goes through the same limits: a value that doesn't fit is
  // left out instead of stored.
  const LIMITS = { // [lowest, highest, whole numbers only, value when it's not a number]
    feePct: [0, 50, false, 0], flipProfit: [0, 100000, false, 0], monthlyBudget: [0, 100000, false, 0], minSellerPct: [0, 100, false, 0], minSellerRatings: [0, 100000, true, 0],
    oaiPriceIn: [0, 1000, false, 0], oaiPriceOut: [0, 1000, false, 0], batchSize: [1, 30, true, 10], markLimit: [1, 3, true, 3],
  };
  const CHOICES = {
    provider: ["anthropic", "openai", "ollama"],
    oaiPreset: ["openrouter", "openai", "gemini", "deepseek", "mistral", "xai", "lmstudio", "custom"],
    theme: ["match", "dark", "light"],
  };
  const FLAGS = ["useSoldComps", "markScams", "markPrices", "markOther", "useAI", "showTab", "autoScan", "notifyGreat", "paused", "chatCheck"];
  const LONG = { interests: 4000, filterWords: 2000 };
  S.clampSetting = (f, n) => {
    const [lo, hi, whole, other] = LIMITS[f];
    return Math.min(hi, Math.max(lo, (whole ? Math.round(n) : n) || other));
  };
  S.isNumberSetting = (f) => f in LIMITS;
  S.cleanSetting = (f, raw) => {
    if (FLAGS.includes(f)) return typeof raw === "boolean" ? raw : undefined;
    if (f in LIMITS) return typeof raw === "number" && Number.isFinite(raw) ? S.clampSetting(f, raw) : undefined;
    if (f in CHOICES) return CHOICES[f].includes(raw) ? raw : undefined;
    if (typeof raw !== "string") return undefined;
    const v = raw.trim();
    // A US ZIP code (5 digits, or ZIP+4), or nothing
    if (f === "shipFrom") return v === "" || /^\d{5}(-\d{4})?$/.test(v) ? v : undefined;
    if (f === "ollamaUrl" || f === "oaiUrl") {
      try {
        const u = new URL(v);
        return /^https?:$/.test(u.protocol) && !u.username && !u.password ? v.replace(/\/+$/, "") : undefined;
      } catch {
        return undefined;
      }
    }
    return v.slice(0, LONG[f] || 300);
  };

  // The old "always hide" and "only show" lists (comma-separated) as one line in the filter bar's words:
  // each hide word becomes -word, each required word stays plain, and a phrase gets its quotes.
  S.filterFromLists = (hide = "", need = "") => {
    const words = (list, not) =>
      list.split(/[,\n]/).map((w) => w.trim()).filter(Boolean).map((w) => `${not ? "-" : ""}${/\s/.test(w) ? `"${w}"` : w}`);
    return [...words(hide, true), ...words(need, false)].join(" ");
  };

  // ---------- changes to what several tabs share ----------
  // Saved listings and searches, hidden listings, filters, scam codes, counters and the sold-price cache are
  // each one record in storage that any tab may change. A tab that read it, changed it and wrote it back
  // could undo another tab's change made in between, so tabs describe the change instead and the
  // background script applies them one at a time (storeEdit in background.js). An edit:
  //   set:    { key: value }   replace (null removes it)
  //   add:    { key: value }   only if there's nothing under that key yet
  //   patch:  { key: fields }  change some fields of an entry that's there (a removed entry stays removed)
  //   upsert: { key: fields }  the same, making the entry if needed; a field that is itself an object
  //                            is merged one level down too (a scam code's listings from two tabs)
  //   inc:    { key: n }       add to a counter
  //   cap:    { max, by, maxAge, keep }  keep the newest max entries by their `by` field, none older than maxAge ms;
  //                            entries whose `keep` field is set (a find's step: bought, listed, sold) are never
  //                            dropped to make room, so the oldest of the others go first (2026-11-28 audit item 6)
  //   clear:  true             start from nothing (storeEdit removes the record when nothing is left)
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  S.applyEdit = (stored, edit = {}, now = Date.now()) => {
    const out = isObj(stored) && !edit.clear ? { ...stored } : {};
    for (const [k, v] of Object.entries(edit.set || {})) v == null ? delete out[k] : (out[k] = v);
    for (const [k, v] of Object.entries(edit.add || {})) if (!(k in out)) out[k] = v;
    for (const [k, v] of Object.entries(edit.patch || {})) if (isObj(out[k]) && isObj(v)) out[k] = { ...out[k], ...v };
    for (const [k, v] of Object.entries(edit.upsert || {})) {
      if (!isObj(v)) continue;
      const old = isObj(out[k]) ? out[k] : {};
      out[k] = { ...old, ...Object.fromEntries(Object.entries(v).map(([f, x]) => [f, isObj(x) && isObj(old[f]) ? { ...old[f], ...x } : x])) };
    }
    for (const [k, n] of Object.entries(edit.inc || {})) if (Number.isFinite(n)) out[k] = (Number.isFinite(out[k]) ? out[k] : 0) + n;
    if (!edit.cap) return out;
    const { max = Infinity, by = "a", maxAge = 0, keep = "" } = edit.cap;
    const at = (r) => (isObj(r) && Number.isFinite(r[by]) ? r[by] : 0);
    const kept = (r) => !!keep && isObj(r) && !!r[keep];
    let rows = Object.entries(out);
    if (maxAge > 0) rows = rows.filter(([, r]) => kept(r) || now - at(r) < maxAge);
    if (rows.length > max) {
      const room = Math.max(0, max - rows.filter(([, r]) => kept(r)).length);
      const drop = new Set(rows.filter(([, r]) => !kept(r)).sort((a, b) => at(a[1]) - at(b[1])).slice(0, Math.max(0, rows.length - max)).map(([k]) => k));
      // with more kept entries than max, every one of the others goes but no kept one does
      if (!room) rows.forEach(([k, r]) => !kept(r) && drop.add(k));
      rows = rows.filter(([k]) => !drop.has(k));
    }
    return Object.fromEntries(rows);
  };

  // A turn at an eBay sold-price lookup, across every tab: none while eBay's browser check is cooling off,
  // at most perHour an hour, and gap ms apart. The turn is booked when it's given (log gets its time,
  // which may be a little ahead), so two tabs asking at once get two different turns.
  // For a day after a browser check (lastCheck), half as many and three times as far apart: eBay is
  // watching more closely then, and tripping it again pauses lookups for longer (soldCooldown).
  // key + pending: a search another tab is already looking up (pending[key] = until when) gets
  // { pending: ms } and no turn: that tab's answer lands in the shared cache, so one lookup serves both.
  // Returns { pausedUntil } | { pending } | { full: true, perHour } | { wait, log, perHour }.
  S.SOLD_WARY_MS = 24 * 60 * 60 * 1000;
  S.soldSlot = ({ log = [], cooldownUntil = 0, lastCheck = 0, key = "", pending = {} } = {}, now = Date.now(), { perHour = 8, gap = 5000 } = {}) => {
    if (now < cooldownUntil) return { pausedUntil: cooldownUntil };
    if (key && pending?.[key] > now) return { pending: pending[key] - now };
    if (lastCheck > 0 && now - lastCheck < S.SOLD_WARY_MS) (perHour = Math.ceil(perHour / 2)), (gap *= 3);
    const recent = (Array.isArray(log) ? log : []).filter((t) => Number.isFinite(t) && now - t < 60 * 60 * 1000);
    // full: when the next turn frees up (the hour's oldest that counts drops out), for the message to say
    if (recent.length >= perHour) return { full: true, perHour, freeAt: [...recent].sort((a, b) => a - b)[recent.length - perHour] + 60 * 60 * 1000 };
    const at = Math.max(now, recent.length ? Math.max(...recent) + gap : now);
    return { wait: at - now, log: [...recent, at], perHour };
  };

  // Whether a search may look up its typical price on its own, without a press (the panel's autoPriceTick).
  // Stricter than soldSlot, so lookups made on their own never crowd out a press or bring the check closer:
  // at most half the hour's turns, and none while lookups are paused or for a day after a browser check.
  S.SOLD_AUTO_PER_HOUR = 4;
  S.soldAutoOk = ({ log = [], cooldownUntil = 0, lastCheck = 0 } = {}, now = Date.now()) => {
    if (now < cooldownUntil || (lastCheck > 0 && now - lastCheck < S.SOLD_WARY_MS)) return false;
    const recent = (Array.isArray(log) ? log : []).filter((t) => Number.isFinite(t) && now - t < 60 * 60 * 1000);
    return recent.length < S.SOLD_AUTO_PER_HOUR;
  };

  // How long lookups stop after eBay's browser check: an hour the first time, then twice as long for each
  // check within a day of the last one (2 h, 4 h, at most 6 h), so a check that keeps coming back isn't asked
  // again every hour. A day without one starts over. strikes = { n, at } from the last time.
  // Returns { until, strikes }.
  S.soldCooldown = (strikes, now = Date.now(), { base = 60 * 60 * 1000, max = 6 * 60 * 60 * 1000 } = {}) => {
    const n = isObj(strikes) && Number.isFinite(strikes.n) && Number.isFinite(strikes.at) && now - strikes.at < S.SOLD_WARY_MS ? Math.max(0, strikes.n) + 1 : 1;
    return { until: now + Math.min(base * 2 ** (n - 1), max), strikes: { n, at: now } };
  };

  // ---------- a backup file, cleaned before anything in it is kept ----------
  // A backup is a file anyone can edit (or that got damaged), and what it holds is read by every page the
  // panel opens on. Each record goes through the shape the panel expects: the fields it uses, of the type
  // it uses, at a sensible length; anything else is left out and counted. Links go through safeUrl and
  // photos through isListingImage, as everywhere else.
  // Returns { sets: { name: cleaned record }, dropped: entries left out, links: addresses replaced }.
  // The records any tab may change, only ever through storeEdit in background.js (see applyEdit).
  // ---------- your own finds (the workbench on Tirekick's own page) ----------
  S.FIND_KEY = /^f[0-9a-z]{1,12}$/;
  S.FIND_MAX = 200; // finds kept, newest first
  S.newFindKey = () => `f${Date.now().toString(36)}`;
  // A find as it may be stored: the shapes the page uses, at sensible sizes; undefined when it has no words.
  S.cleanFind = (r) => {
    if (!isObj(r) || typeof r.t !== "string" || !r.t.trim()) return undefined;
    const n = (v, max) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : null);
    const note = typeof r.note === "string" ? r.note.slice(0, S.NOTE_MAX).trim() : "";
    return {
      t: r.t.trim().slice(0, 200), a0: n(r.a0, 1e13) || 0,
      ...(n(r.ask, 1e6) != null && { ask: n(r.ask, 1e6) }),
      ...(n(r.sold, 1e6) > 0 && { sold: n(r.sold, 1e6), ...(n(r.ship, 1e4) > 0 && { ship: n(r.ship, 1e4) }), ...(n(r.sa, 1e13) && { sa: n(r.sa, 1e13) }), ...(n(r.n, 1e5) && { n: Math.round(n(r.n, 1e5)) }), ...(r.r === true && { r: true }) }),
      ...(n(r.parts, 100000) != null && { parts: n(r.parts, 100000) }),
      ...(note && { note }),
      // st: where it stands ("bought", "listed", "sold"; none while you're weighing it up), paid: what you paid (none
      // for something of your own), out: what it sold for (the buyer's total), bt, lt and so: when. lp: the price it's
      // listed at; fp and lo: the sell helper's sell-fast and lowest prices; lc: sold for local pickup. u and k: the saved listing it came from.
      ...(["bought", "listed", "sold"].includes(r.st) && { st: r.st }),
      ...(n(r.lp, 1e6) > 0 && { lp: n(r.lp, 1e6) }),
      ...(n(r.fp, 1e6) > 0 && { fp: n(r.fp, 1e6) }),
      ...(n(r.lo, 1e6) > 0 && { lo: n(r.lo, 1e6) }),
      ...(n(r.lt, 1e13) && { lt: n(r.lt, 1e13) }),
      ...(r.lc === true && { lc: true }),
      ...(n(r.paid, 1e6) != null && { paid: n(r.paid, 1e6) }),
      ...(n(r.out, 1e6) != null && { out: n(r.out, 1e6) }),
      ...(n(r.bt, 1e13) && { bt: n(r.bt, 1e13) }),
      ...(n(r.so, 1e13) && { so: n(r.so, 1e13) }),
      ...(typeof r.k === "string" && LISTING_KEY_OF().test(r.k) && { k: r.k, u: S.savedItemUrl(r.k, r) }),
    };
  };
  const LISTING_KEY_OF = () => new RegExp(`^(?:${(self.TKSites?.all || []).map((x) => `${x.key}:(?:${x.idPattern || "\\d{1,24}"})`).join("|") || "(?:ebay|fb):\\d{1,24}"})$`);
  // What a sale leaves before what you paid: sold, what it sold for less fees, 40 cents, the shipping buyers paid (the
  // typical shipping kept with it) and the parts; bought or listed, the same at the listed price, or the typical price
  // (an estimate). What someone selling their own things gets. null while you're weighing it up, or without a price.
  // A local pickup sale (lc, from the sell helper) pays no fees, 40 cents or shipping.
  // The AI's answer when it names a thing to sell from a photo (background nameItem), made safe to show: search words
  // with any price or link taken out (prices come only from eBay sales), at most 4 short details, and how sure it was.
  S.photoName = (p) => {
    const clean = (t, max) => String(t ?? "").replace(/https?:\/\/\S+/gi, " ").replace(/(?:US\s*)?\$\s*\d[\d,.]*|\b\d[\d,.]*\s*(?:dollars|usd)\b/gi, " ").replace(/[\s"“”]+/g, " ").trim().slice(0, max).trim();
    const words = clean(p?.name, 80).split(" ").slice(0, 12).join(" ");
    const details = (Array.isArray(p?.details) ? p.details : []).map((d) => clean(d, 60)).filter(Boolean).slice(0, 4);
    const sure = ["yes", "partly", "no"].includes(p?.sure) ? p.sure : "no";
    return { words, details, sure: words ? sure : "no" };
  };

  S.findNet = (r, feePct = 13.6) => {
    if (!r?.st) return null;
    const at = r.st === "sold" ? r.out : r.lp > 0 ? r.lp : r.sold;
    if (!(at > 0)) return null;
    const parts = Number.isFinite(r.parts) ? r.parts : 0;
    return Math.round(r.lc ? at - parts : at * (1 - feePct / 100) - 0.4 - (r.ship || 0) - parts);
  };
  // What a find left, or will, after what you paid as well. null without what you paid (something of your own).
  S.findProfit = (r, feePct = 13.6) => {
    const net = S.findNet(r, feePct);
    return net == null || !Number.isFinite(r.paid) ? null : net - r.paid;
  };
  // The workbench's totals: finds sold and the profit they made (and, for things of your own with nothing paid, what
  // they brought in after fees), finds bought and listed and not sold yet, what's in them (paid and parts) and roughly
  // what they'd leave at their listed or typical prices.
  S.benchTotals = (finds = {}, feePct = 13.6) => {
    const t = { sold: 0, profit: 0, got: 0, own: 0, held: 0, listed: 0, inHeld: 0, heldProfit: 0, heldGot: 0, weighing: 0 };
    for (const r of Object.values(finds || {})) {
      if (!r || typeof r !== "object") continue;
      const paid = Number.isFinite(r.paid);
      if (r.st === "sold") {
        t.sold++;
        if (paid) t.profit += S.findProfit(r, feePct) ?? 0;
        else (t.own++, (t.got += S.findNet(r, feePct) ?? 0));
      } else if (r.st === "bought" || r.st === "listed") {
        t[r.st === "bought" ? "held" : "listed"]++;
        t.inHeld += (paid ? r.paid : 0) + (Number.isFinite(r.parts) ? r.parts : 0);
        if (paid) t.heldProfit += S.findProfit(r, feePct) ?? 0;
        else t.heldGot += S.findNet(r, feePct) ?? 0;
      } else t.weighing++;
    }
    return t;
  };
  // One workbench (2026-12-20 tester review): a saved listing's parts and note live on its find, not on the saved
  // record, so the panel's Saved (Reseller) and Tirekick's page show the same numbers. findFromSaved makes the find a
  // saved listing becomes (Add to workbench, in either place): its title, price, the free typical price kept on it
  // (savedSold), parts, note and the link back. benchOf finds a saved listing's find: [find key, find] or null.
  S.findFromSaved = (k, r = {}, at = Date.now()) => {
    const ref = S.savedSold(k, {}, r);
    return S.cleanFind({ t: r.t || self.TKSites?.nameOf(k) || "Saved listing", ask: r.p, parts: r.parts, note: r.note, ...(ref && { sold: ref.sold, ship: ref.ship, sa: ref.at || at }), k, u: r.u, a0: at });
  };
  S.benchOf = (k, finds = {}) => Object.entries(finds || {}).find(([, f]) => f?.k === k) || null;
  // Older storage and older backups kept parts and notes on saved listings (the panel's own workbench, before 0.59.1).
  // They move to the workbench: onto the listing's find when it has one (where the find has none of its own), or onto
  // a new find. Returns { saved, finds, moved }: saved without parts or note, finds with them. New keys from `at`.
  S.moveBenchNotes = (saved = {}, finds = {}, at = Date.now()) => {
    const outSaved = { ...(isObj(saved) ? saved : {}) };
    const outFinds = { ...(isObj(finds) ? finds : {}) };
    let moved = 0;
    for (const [k, r] of Object.entries(outSaved)) {
      if (!isObj(r) || (r.parts == null && !r.note)) continue;
      const { parts, note, ...rest } = r;
      const on = S.benchOf(k, outFinds);
      if (on) {
        const f = { ...on[1] };
        if (!Number.isFinite(f.parts) && Number.isFinite(parts)) f.parts = parts;
        if (!f.note && note) f.note = note;
        outFinds[on[0]] = f;
      } else {
        const f = S.findFromSaved(k, r, at);
        let key;
        for (let i = 0; !key || outFinds[key]; i++) key = `f${(at + moved + i).toString(36)}`;
        if (f) outFinds[key] = f;
      }
      outSaved[k] = rest;
      moved++;
    }
    return { saved: outSaved, finds: outFinds, moved };
  };
  // The typical price kept on a find, as the market TKRules.flipCall reads. null without one.
  S.findMarket = (r) => (r?.sold > 0 ? { median: r.sold, ship: r.ship || 0, n: r.n || 0, confidence: r.r ? "rough" : "fair" } : null);
  S.SHARED = ["saved", "savedSearches", "stats", "notInterested", "codeStems", "quickFilters", "panelBox", "siteHealth", "soldCache", "searchWants", "modePrefs", "photoSeen", "finds"];
  S.BACKUP_SETS = ["saved", "savedSearches", "quickFilters", "notInterested", "listingMemory", "codeStems", "usage", "stats", "modePrefs", "searchWants", "finds"];
  S.cleanBackup = (data) => {
    const num = (v, dflt = 0) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : dflt);
    const numOrNull = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
    const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
    const LISTING_KEY = LISTING_KEY_OF(); // "ebay:123…", "fb:456…", "cl:wVo8…"
    const tally = { dropped: 0, links: 0 };
    // One record: keep the entries clean() returns something for.
    const each = (rec, keyOk, clean) => {
      const out = {};
      for (const [k, v] of Object.entries(isObj(rec) ? rec : {})) {
        const c = typeof k === "string" && k.length <= 400 && keyOk(k) && isObj(v) ? clean(v, k) : undefined;
        if (c === undefined) tally.dropped++;
        else out[k] = c;
      }
      return out;
    };
    const sets = {};
    const d = isObj(data) ? data : {};
    if (isObj(d.saved)) sets.saved = each(d.saved, (k) => LISTING_KEY.test(k), (r, k) => {
      const u = S.savedItemUrl(k, r);
      if (r.u && u !== r.u) tally.links++;
      // parts and note: Reseller's own numbers on a saved listing (the Saved workbench); sold, ship and sa: the free
      // typical price last read for it (savedSold)
      const note = str(r.note, S.NOTE_MAX).trim();
      return { t: str(r.t, 300), u, img: typeof r.img === "string" && S.isListingImage(r.img) ? r.img : "", p0: numOrNull(r.p0), a0: num(r.a0), p: numOrNull(r.p), a: num(r.a), ...(numOrNull(r.parts) != null && { parts: Math.min(r.parts, 100000) }), ...(note && { note }), ...(numOrNull(r.sold) > 0 && { sold: Math.min(r.sold, 1e6), ...(numOrNull(r.ship) > 0 && { ship: Math.min(r.ship, 1e4) }), ...(num(r.sa) && { sa: num(r.sa) }) }) };
    });
    // Your own finds on the workbench (Tirekick's own page): a thrift shelf, a yard sale, a listing somewhere
    // Tirekick doesn't read. t: the words looked up; ask: the asking price; sold, ship, sa, n, r: the typical price
    // then (median, shipping, when, sales, rough); parts and note as on a saved listing.
    if (isObj(d.finds)) sets.finds = each(d.finds, (k) => S.FIND_KEY.test(k), (r) => S.cleanFind(r));
    if (isObj(d.savedSearches)) sets.savedSearches = each(d.savedSearches, () => true, (r) => {
      if (typeof r.q !== "string" || !r.q.trim()) return undefined;
      const site = self.TKSites?.get(r.site) ? r.site : "ebay";
      const url = S.searchUrl({ ...r, site });
      if (url !== r.url) tally.links++;
      const gk = (Array.isArray(r.gk) ? r.gk : []).filter((g) => isObj(g) && LISTING_KEY.test(String(g.k))).slice(0, S.GREAT_MAX)
        .map((g) => ({ k: String(g.k), t: str(g.t, 200), p: numOrNull(g.p), ref: numOrNull(g.ref), u: S.safeUrl(g.u) || "", at: num(g.at) }));
      return { site, q: r.q.slice(0, 300), url, a0: num(r.a0), v: num(r.v), n: num(r.n), fresh: num(r.fresh), deal: num(r.deal), deals: num(r.deals), ...(gk.length && { gk }) };
    });
    if (isObj(d.quickFilters)) sets.quickFilters = each(d.quickFilters, () => true, (r) => ({
      words: str(r.words, 500), min: num(r.min), max: num(r.max), fresh: r.fresh === true, broken: ["hide", "only"].includes(r.broken) ? r.broken : r.projects === true ? "only" : "", ...(typeof r.junk === "boolean" && { junk: r.junk }), ...(typeof r.parts === "boolean" && { parts: r.parts }), deal: num(r.deal), a: num(r.a),
      // the store's own filters (TKSites storeFilters choices): short names and values only
      ...(isObj(r.store) && { store: Object.fromEntries(Object.entries(r.store).filter(([k, v]) => /^[A-Za-z]{1,20}$/.test(k) && typeof v === "string" && /^[a-z0-9?]{0,20}$/.test(v)).slice(0, 12)) }),
    }));
    if (isObj(d.notInterested)) sets.notInterested = each(d.notInterested, (k) => LISTING_KEY.test(k), (r) => ({ t: str(r.t, 300), a: num(r.a) }));
    if (isObj(d.listingMemory)) sets.listingMemory = each(d.listingMemory, (k) => LISTING_KEY.test(k), (r) => {
      if (!num(r.a)) return undefined;
      const h = Array.isArray(r.h) ? r.h.filter((x) => Array.isArray(x) && numOrNull(x[0]) != null && numOrNull(x[1]) != null).map((x) => [x[0], x[1]]).slice(-5) : [];
      return { p: numOrNull(r.p), pa: num(r.pa), f: num(r.f), a: r.a, ...(num(r.o) && { o: r.o }), ...(h.length && { h }) };
    });
    if (isObj(d.codeStems)) sets.codeStems = each(d.codeStems, () => true, (r) => {
      const c = Object.fromEntries(Object.entries(isObj(r.c) ? r.c : {}).filter(([code, key]) => /^[A-Z0-9]{4,8}$/.test(code) && typeof key === "string" && LISTING_KEY.test(key)));
      return Object.keys(c).length ? { c, a: num(r.a) } : undefined;
    });
    if (isObj(d.modePrefs)) sets.modePrefs = each(d.modePrefs, (k) => ["use", "project"].includes(k), (r) => ({
      ...(typeof r.sort === "string" && /^[a-z]{1,20}$/.test(r.sort) && { sort: r.sort }), ...(["show", "dim", "hide"].includes(r.skip) && { skip: r.skip }),
    }));
    if (isObj(d.searchWants)) {
      sets.searchWants = {};
      for (const [k, v] of Object.entries(d.searchWants)) {
        if (typeof v === "string" && v.length <= 300 && k.length <= 400) sets.searchWants[k] = v.trim();
        else tally.dropped++;
      }
    }
    // Spending per day: the budget adds these up, so a day that isn't plainly a day of spending is left out.
    if (isObj(d.usage)) {
      sets.usage = { days: {} };
      for (const [day, v] of Object.entries(isObj(d.usage.days) ? d.usage.days : {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isObj(v) || !Number.isFinite(v.usd) || v.usd < 0 || !Number.isFinite(v.calls) || v.calls < 0) {
          tally.dropped++;
          continue;
        }
        const models = Object.fromEntries(Object.entries(isObj(v.models) ? v.models : {}).filter(([m, mv]) => m.length <= 80 && isObj(mv) && Number.isFinite(mv.usd) && mv.usd >= 0 && Number.isFinite(mv.calls) && mv.calls >= 0).map(([m, mv]) => [m, { usd: mv.usd, calls: mv.calls }]));
        sets.usage.days[day] = { usd: v.usd, calls: v.calls, models };
      }
    }
    if (isObj(d.stats)) sets.stats = Object.fromEntries(Object.entries(d.stats).filter(([k, n]) => k.length <= 40 && typeof n === "number" && Number.isFinite(n) && n >= 0));
    return { sets, ...tally };
  };

  // ---------- bringing older storage up to date ----------
  // What an update changes in storage, from everything stored (`all`). Older shapes are carried over, and
  // every shared record goes through cleanBackup's checks once, so something an older version (or an older
  // restore) left behind can't break the panel. Only what changes is written.
  // Returns { set, remove, changed: [what changed] }.
  S.STORAGE_VERSION = 6;
  // The old one switch for every mark on the cards, as the switches per kind of mark (an old backup has it too).
  // Off keeps the scam marks: only the price and other marks go.
  // Whether stored settings show an AI already set up: a key, a model for another service, or a service chosen.
  S.aiSetUp = (all = {}) => !!(all.anthropicKey || all.oaiKey || all.oaiModel || all.serviceChosen || (all.provider && all.provider !== "anthropic"));
  S.marksFromOld = (autoMarks) => (autoMarks === false ? { markPrices: false, markOther: false } : {});
  S.OLD_INTERESTS = "Electronics, older and retro tech, video games and consoles, anything with an active homebrew scene.";
  // The same record whatever order its fields come in (storage hands them back sorted).
  const same = (v) => JSON.stringify(v, (_, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
  S.upgradeStorage = (all = {}) => {
    const set = {};
    const remove = [];
    const changed = [];
    // 0.32: the always-hide and only-show lists became one line of filter words.
    if (all.filterWords === undefined && (all.hideWords !== undefined || all.needWords !== undefined)) {
      set.filterWords = S.filterFromLists(String(all.hideWords ?? ""), String(all.needWords ?? ""));
      changed.push("filter words");
    }
    if (all.hideWords !== undefined || all.needWords !== undefined) remove.push("hideWords", "needWords");
    // The old retro themes are gone.
    if (all.theme !== undefined && !["match", "dark", "light"].includes(all.theme)) remove.push("theme");
    // Fix and Flip are one mode now.
    if (all.lens === "fix" || all.lens === "flip") set.lens = "project";
    // Sold prices from before 0.35 were summed up differently and are never read again.
    if (isObj(all.soldCache) && Object.keys(all.soldCache).some((k) => !k.startsWith("v2:"))) {
      set.soldCache = Object.fromEntries(Object.entries(all.soldCache).filter(([k]) => k.startsWith("v2:")));
      changed.push("old sold prices");
    }
    // 0.44: a fresh install starts with no interests (the old default was one person's taste). An install
    // that was already using the old default keeps it, so its scores don't shift under it.
    if (all.storageVersion === 1 && all.interests === undefined) {
      set.interests = S.OLD_INTERESTS;
      changed.push("interests");
    }
    // 0.57: a key already in settings belongs to the address it's being used with (S.oaiKeyFits).
    if (all.oaiKey && all.oaiKeyFor === undefined) {
      set.oaiKeyFor = S.originOf(all.oaiUrl || "https://openrouter.ai/api/v1"); // the default address
      changed.push("which address the key is for");
    }
    // 0.58: "Mark cards before you scan" (autoMarks) became a switch per kind of mark. Off took the scam marks
    // off the cards too, while likely scams stayed grayed out with no reason, so scam marks come back on.
    if (all.autoMarks !== undefined) {
      Object.assign(set, S.marksFromOld(all.autoMarks));
      if (all.autoMarks === false) (set.marksBack = true), changed.push("scam marks back on cards");
      remove.push("autoMarks");
    }
    // 0.58: the AI became opt-in ("Use an AI" starts off). An install that already had an AI set up has opted in.
    if (all.useAI === undefined && S.aiSetUp(all)) {
      set.useAI = true;
      changed.push("AI kept on");
    }
    // 0.59.1: one workbench. Parts and notes on saved listings move to their finds (S.moveBenchNotes).
    let bench = null;
    if (isObj(all.saved) && Object.values(all.saved).some((r) => isObj(r) && (r.parts != null || r.note))) {
      bench = S.moveBenchNotes(all.saved, all.finds);
      changed.push("parts and notes moved to the workbench");
    }
    const present = Object.fromEntries(S.BACKUP_SETS.filter((k) => all[k] !== undefined || (bench && k === "finds")).map((k) => [k, bench && (k === "saved" || k === "finds") ? bench[k] : all[k]]));
    const { sets } = S.cleanBackup(present);
    for (const k of Object.keys(present)) {
      if (!sets[k]) {
        remove.push(k); // not a record at all
        changed.push(k);
      } else if (same(sets[k]) !== same(all[k])) { // all, not present: moved parts and notes count as a change
        set[k] = sets[k];
        changed.push(k);
      }
    }
    return { set, remove: [...new Set(remove)], changed };
  };

  // A saved listing now costs less than when it was saved (by at least 3%, or a dollar).
  S.dropped = (r) => r?.p != null && r?.p0 != null && r.p < r.p0 - Math.max(1, r.p0 * 0.03);

  // What's worth another look: saved listings that got cheaper, and saved searches that had listings at
  // your price when you last looked. Nothing here checks anything: it only reads what the panel
  // recorded the last time you had those listings on screen. `ack` holds what you've already seen
  // (the price, or the count), so an alert is new until you look at Home.
  S.alerts = (saved = {}, searches = {}, ack = {}) => {
    const out = [];
    for (const [key, r] of Object.entries(saved)) {
      if (!S.dropped(r)) continue;
      const id = `l:${key}`;
      out.push({ id, kind: "drop", key, title: r.t || "", from: r.p0, now: r.p, when: r.a, value: r.p, isNew: ack[id] !== r.p });
    }
    // A great find on a saved search (Brief 1): the newest one raises it again.
    for (const [key, r] of Object.entries(searches)) {
      const g = S.freshGreats(r?.gk);
      if (!g.length) continue;
      const id = `g:${key}`;
      out.push({ id, kind: "great", key, title: r.q || "", top: g[0], n: g.length, when: g[0].at, value: g[0].k, isNew: ack[id] !== g[0].k });
    }
    for (const [key, r] of Object.entries(searches)) {
      if (!(r?.deals > 0)) continue;
      const id = `s:${key}`;
      out.push({ id, kind: "deal", key, title: r.q || "", deal: r.deal, n: r.deals, when: r.v, value: r.deals, isNew: ack[id] !== r.deals });
    }
    return out.sort((a, b) => b.isNew - a.isNew || (b.when || 0) - (a.when || 0));
  };

  // Great finds kept on a saved search (gk), newest first: { k: listing key, t: title, p: price, ref: typical price,
  // u: address, at: when found }. A week at most and five at most; a listing found again keeps its first sighting.
  S.GREAT_DAYS = 7;
  S.GREAT_MAX = 5;
  S.freshGreats = (gk, now = Date.now()) => (Array.isArray(gk) ? gk : []).filter((g) => g && typeof g.k === "string" && now - (g.at || 0) < S.GREAT_DAYS * 864e5);
  S.mergeGreats = (gk, finds, now = Date.now()) => {
    const kept = S.freshGreats(gk, now);
    const known = new Set(kept.map((g) => g.k));
    const added = finds.filter((g) => g && typeof g.k === "string" && !known.has(g.k)).map((g) => ({ ...g, at: now }));
    return [...added, ...kept].slice(0, S.GREAT_MAX);
  };

  // One sentence for the toolbar icon's tooltip.
  S.alertSummary = (alerts) => {
    const drops = alerts.filter((a) => a.kind === "drop").length;
    const deals = alerts.filter((a) => a.kind === "deal").length;
    const greats = alerts.filter((a) => a.kind === "great").length;
    const bits = [greats && `${greats} saved search${greats === 1 ? "" : "es"} had a great deal`, drops && `${drops} saved listing${drops === 1 ? "" : "s"} got cheaper`, deals && `${deals} saved search${deals === 1 ? "" : "es"} had listings at your price`].filter(Boolean);
    return bits.join("; ");
  };

  // A small line of prices over time, with the latest one marked. points: [{ v: price, t: time }].
  // Drawn as an SVG element (never markup from a string) in whatever colors the page sets as
  // --ink, --muted, --accent and --paper. Returns null with fewer than two points.
  const SVGNS = "http://www.w3.org/2000/svg";
  S.spark = (points, { w = 132, h = 30, label = "" } = {}) => {
    const pts = (points || []).filter((p) => p && Number.isFinite(p.v));
    if (pts.length < 2) return null;
    const pad = 6; // room for the end dot and its ring
    const vs = pts.map((p) => p.v);
    const lo = Math.min(...vs);
    const hi = Math.max(...vs);
    const ts = pts.map((p) => p.t);
    const byTime = ts.every(Number.isFinite) && Math.max(...ts) > Math.min(...ts);
    const x = (p, i) => pad + ((w - 2 * pad) * (byTime ? (p.t - Math.min(...ts)) / (Math.max(...ts) - Math.min(...ts)) : i / (pts.length - 1)));
    const y = (p) => (hi === lo ? h / 2 : pad + (h - 2 * pad) * (1 - (p.v - lo) / (hi - lo)));
    const el = (name, attrs, css) => {
      const n = document.createElementNS(SVGNS, name);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      for (const [k, v] of Object.entries(css || {})) n.style.setProperty(k, v);
      return n;
    };
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: "img", "aria-label": label || `Price from ${vs[0]} to ${vs[vs.length - 1]}` });
    svg.style.display = "block";
    svg.append(
      el("polyline", { points: pts.map((p, i) => `${x(p, i).toFixed(1)},${y(p).toFixed(1)}`).join(" "), fill: "none", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }, { stroke: "var(--muted, #5B6780)" })
    );
    const last = pts[pts.length - 1];
    svg.append(el("circle", { cx: x(last, pts.length - 1).toFixed(1), cy: y(last).toFixed(1), r: 4, "stroke-width": 2 }, { fill: "var(--accent, #B04E0E)", stroke: "var(--paper, #FFFFFF)" }));
    return svg;
  };

  // ---------- spreadsheet export ----------
  // CSV that every spreadsheet opens the same way: every field quoted, inner quotes doubled, CRLF lines, and a
  // byte-order mark so Excel reads UTF-8. Titles come from web pages, so a field that starts like a formula
  // (= + - @, tab, return) gets a leading ' and stays text.
  S.csvField = (v) => {
    let t = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  S.toCsv = (rows, columns) => "\ufeff" + [columns.map((c) => S.csvField(c.label)), ...rows.map((r) => columns.map((c) => S.csvField(r[c.key])))].map((l) => l.join(",")).join("\r\n") + "\r\n";
  const ymd = (ts) => (ts ? new Date(ts).toISOString().slice(0, 10) : "");
  // Saved listings as spreadsheet rows, newest first, with the latest score kept for each (scans:
  // { key: { use|flip: snapshot } }, Buyer's first). Prices are what you've seen; nothing is looked up.
  S.NOTE_MAX = 140;
  // A saved listing's sold median, from its latest score (scans: { key: { use|flip: snapshot } }): only a real one for
  // this listing, not the model's estimate, not a search it wasn't part of, and on a browse feed only the listing's own
  // lookup. Without one, the typical price the panel last read for it for free (r.sold, r.ship, r.sa: kept on the saved
  // record, so Reseller's workbench and the CSV have a sold price with the AI off). Returns { sold, ship, at? } or null.
  S.savedSold = (key, scans = {}, r = null) => {
    const snaps = scans?.[key] || {};
    const sc = snaps.use || snaps.flip || null; // Buyer's first, as the CSV's score
    const sold = !sc ? null : sc.browse ? sc.sold?.median : sc.refIsEstimate || sc.related === false ? null : sc.refWorking;
    if (sold > 0) return { sold, ship: sc.browse ? 0 : sc.shipOut || 0 };
    return r?.sold > 0 ? { sold: r.sold, ship: r.ship > 0 ? r.ship : 0, at: r.sa || null } : null;
  };
  // What a saved listing would leave, bought at its price, fixed with the parts you put in (r.parts), and sold at its
  // sold median after fees, 40 cents and shipping: the Saved workbench's net. null without a price or a sold median.
  S.savedNet = (r, ref, feePct = 13.6) =>
    r && Number.isFinite(r.p) && ref?.sold > 0 ? Math.round(ref.sold * (1 - feePct / 100) - 0.4 - (ref.ship || 0) - r.p - (Number.isFinite(r.parts) ? r.parts : 0)) : null;
  S.SAVED_COLUMNS = [
    { key: "store", label: "Store" }, { key: "title", label: "Title" }, { key: "link", label: "Link" },
    { key: "p0", label: "Price when saved" }, { key: "p", label: "Price now" }, { key: "change", label: "Change" },
    { key: "saved", label: "Saved on" }, { key: "seen", label: "Last seen" },
    { key: "score", label: "Score" }, { key: "verdict", label: "Verdict" }, { key: "sold", label: "Typical price" },
    { key: "margin", label: "Profit after fees (Reseller)" }, { key: "parts", label: "Parts cost" },
    { key: "net", label: "Net after parts (Reseller)" }, { key: "note", label: "Notes" }, { key: "key", label: "Listing key" },
  ];
  // finds: the workbench, where a saved listing's parts and note live (S.benchOf).
  S.savedRows = (saved = {}, scans = {}, { feePct = 13.6, finds = {} } = {}) =>
    Object.entries(saved || {})
      .filter(([, r]) => r && typeof r === "object")
      .sort((a, b) => (b[1].a0 || 0) - (a[1].a0 || 0))
      .map(([key, r]) => {
        const snaps = scans?.[key] || {};
        const use = snaps.use, flip = snaps.flip;
        const sc = use || flip || null;
        const num = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : "");
        const f = S.benchOf(key, finds)?.[1];
        if (f) r = { ...r, parts: f.parts, note: f.note };
        return {
          store: TKSites.nameOf(key),
          title: r.t || "",
          link: S.itemUrl(key) || S.savedItemUrl(key, r), // the plain listing address, without the store's tracking
          p0: num(r.p0),
          p: num(r.p),
          change: Number.isFinite(r.p) && Number.isFinite(r.p0) ? num(r.p - r.p0) : "",
          saved: ymd(r.a0),
          seen: ymd(r.a),
          score: sc?.score ?? "",
          verdict: sc?.verdict ?? "",
          // Only a real sold median for this listing: not the model's estimate, not a search it wasn't part of,
          // and on a browse feed only the listing's own lookup (the feed's comparison isn't about it).
          sold: num(S.savedSold(key, scans, r)?.sold),
          margin: num(flip?.margin),
          parts: num(r.parts),
          net: num(S.savedNet(r, S.savedSold(key, scans, r), feePct)),
          note: r.note || "",
          key,
        };
      });
  // ---------- what's new after an update ----------
  // New features stay off until you turn them on, and the ones that need something from the browser (a site's pages,
  // notifications) ask for it as an optional permission, so an update never disables Tirekick. That also means an
  // update can bring things nobody finds: after an update the toolbar icon gets a dot and Home (and the popup) a
  // "New in this version" card listing what arrived since the version you had, each with a button that turns it on
  // right there. Add a feature here when it ships off by default, with the version it first goes to the store in.
  // - setting: the switch it turns on (background.js DEFAULTS); `ask` is what the browser has to allow first
  //   ({ site } for an opt-in store, resolved through lib/sites.js; { permissions } for an API).
  // - needs: another setting it's no use without (autoScan needs the AI on); it isn't listed while that's off.
  S.NEW_FEATURES = [
    { id: "chatCheck", since: "0.59.0", setting: "chatCheck", title: "Scam lines in Marketplace chats", text: "A warning above a Messenger chat that asks for a verification code, money first, or a payment trick. Read on your screen only; nothing in a chat is kept or sent anywhere." },
    { id: "onCraigslist", since: "0.59.0", setting: "onCraigslist", ask: { site: "onCraigslist" }, title: "Craigslist", text: "The same price checks and scam marks on the Craigslist searches and posts you open. Your browser asks once to let Tirekick read craigslist.org." },
    { id: "notifyGreat", since: "0.59.0", setting: "notifyGreat", ask: { permissions: ["notifications"] }, title: "Notifications for great deals", text: "A notification when a saved search you have open turns up a great price. Your browser asks once to allow notifications." },
    { id: "autoScan", since: "0.59.0", setting: "autoScan", needs: "useAI", title: "Scan new listings automatically", text: "New listings on a search you're looking at get their AI score as they load, up to your monthly budget." },
    { id: "soldAuto", since: "0.59.1", setting: "soldAuto", needs: "useSoldComps", title: "Typical prices on their own", text: "Tirekick now asks eBay for sold prices only when you press **Look up typical price**. Turn this on and a search you stay on gets its typical price by itself again, from an eBay search signed in as you." },
  ];
  // What an update brought that's on already, so it needs no Turn on and the card would never name it otherwise: an
  // "Also new" list under the features to turn on, for updates from before `since` (2026-11-28 audit). Add the big
  // things that ship on.
  S.ALSO_NEW = [
    { since: "0.59.0", title: "Workbench and flip check", text: "On Tirekick's page (the toolbar icon, away from a store): look a thing up for the most to pay for the profit you want, then keep track of what you bought, listed, and sold." },
    { since: "0.59.0", title: "Sell something", text: "Also on Tirekick's page: what to ask for something you're selling, your own or bought to resell, from what it sold for on eBay." },
    { since: "0.59.0", title: "Pause on store pages", text: "One switch clears Tirekick off eBay, Marketplace, and Craigslist: at the top of the toolbar popup, the pause button on the panel, or the icon's right-click menu." },
  ];
  // The ALSO_NEW entries an update from `from` to `to` brought.
  S.alsoNew = (from, to) => (from && S.versionCmp(from, to) < 0 ? S.ALSO_NEW.filter((f) => S.versionCmp(f.since, from) > 0 && S.versionCmp(f.since, to) <= 0) : []);
  // "0.59.0" against "0.58.12", part by part; anything that isn't a number counts as 0.
  S.versionCmp = (a, b) => {
    const pa = String(a || "").split("."), pb = String(b || "").split(".");
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  };
  // The features an update from `from` to `to` brought (since after `from`, up to `to`), kept with any still listed
  // from an update before (`kept`: ids) that wasn't dismissed. A reload of the same version, a downgrade or a first
  // install brings nothing. Returns the ids, in NEW_FEATURES order.
  S.newFeatureIds = (from, to, kept = []) => {
    const ids = new Set(Array.isArray(kept) ? kept : []);
    if (from && S.versionCmp(from, to) < 0) for (const f of S.NEW_FEATURES) if (S.versionCmp(f.since, from) > 0 && S.versionCmp(f.since, to) <= 0) ids.add(f.id);
    return S.NEW_FEATURES.filter((f) => ids.has(f.id)).map((f) => f.id);
  };
  // What the browser has to allow for a feature, as chrome.permissions takes it, or null.
  S.featureAsk = (f) => {
    if (!f?.ask) return null;
    if (f.ask.site) {
      const site = self.TKSites?.all.find((s) => s.setting === f.ask.site);
      return site ? { origins: TKSites.originsOf(site) } : null;
    }
    return { permissions: f.ask.permissions };
  };
  // Text for an element's children, with **button names** in bold: el.replaceChildren(...TKShared.strong(text)).
  S.strong = (text) =>
    String(text).split("**").map((t, i) => (i % 2 ? Object.assign(document.createElement("strong"), { textContent: t }) : t));
  // The listed features still waiting: not turned on, and not needing a setting that's off. `settings` holds the
  // stored values (a missing one is off: every feature here defaults to off).
  S.pendingFeatures = (ids, settings = {}) =>
    S.NEW_FEATURES.filter((f) => (ids || []).includes(f.id) && settings[f.setting] !== true && (!f.needs || settings[f.needs] === true));
})();
