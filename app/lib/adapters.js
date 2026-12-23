// Tirekick — site adapters.
// Each adapter turns a results page into a list of listings in one shared shape:
//   { id, site, title, priceText, price, shipping, total, url, imageUrl, raw, el }
// shipping is a number when the card says (0 = free), null when it doesn't; total = price + shipping.
// Selectors are deliberately layered (newest layout first, then older ones,
// then a generic fallback) because both sites change their markup without notice.
// If a site stops working, this is the file to fix. See README "When it breaks".

(() => {
  const TK = (window.Tirekick = window.Tirekick || {});
  const Sites = window.TKSites; // lib/sites.js: names, addresses, keys and page types per site

  // ---------- shared helpers ----------

  TK.parsePrice = (text) => {
    if (!text) return null;
    // First money-looking number: "$1,249.99", "$45 to $60", "US $20.00"
    const m = text.replace(/\u00a0/g, " ").match(/\$\s?([\d,]+(?:\.\d{1,2})?)/);
    if (!m) return null;
    const n = parseFloat(m[1].replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };

  // eBay.com shows some sellers' prices in their own currency ("C $20.00", "AU $35.00", "£15.00"). Reading
  // those as US dollars would be wrong by a third or more, so such a price is treated as unknown, unless
  // the same text also gives eBay's US-dollar conversion ("Approximately US $14.60").
  TK.foreignCurrency = (text) => /(?:^|[^A-Za-z])(?:C|CA|AU|A|NZ|HK|S|SG)\s?\$|[£€¥]|\b(?:GBP|EUR|CAD|AUD|JPY)\b/.test((text || "").replace(/\u00a0/g, " "));
  // Only an amount that isn't a shipping cost ("+US $5.00 shipping" sits on the same card).
  TK.usdPrice = (priceText, context = "") => {
    if (!TK.foreignCurrency(priceText)) return TK.parsePrice(priceText);
    const us = (context || "").replace(/\u00a0/g, " ").match(/(?<!\+\s?)US\s?\$\s?([\d,]+(?:\.\d{1,2})?)(?![\d.,]|\s*(?:[A-Za-z]+\s+)?(?:shipping|delivery|postage))/);
    return us ? parseFloat(us[1].replace(/,/g, "")) : null;
  };
  // The currency a price is in when it isn't US dollars ("CA$", "C $", "AU $", "£", "€"), or "". Marketplace
  // shows each buyer's own currency ("CA$200" in Canada), and the typical price is from eBay.com sales in US
  // dollars, so such a price can be filtered and sorted but isn't compared with it.
  TK.currencyOf = (text) => {
    const t = (text || "").replace(/\u00a0/g, " ");
    if (!TK.foreignCurrency(t)) return "";
    return (t.match(/(?:^|[^A-Za-z])((?:C|CA|AU|A|NZ|HK|S|SG)\s?\$|[£€¥]|\b(?:GBP|EUR|CAD|AUD|JPY)\b)/)?.[1] || "").replace(/\s+/g, "");
  };
  // A price's amount whatever its currency: "CA$1,200", "£85", "€40.50".
  TK.parseAmount = (text) => {
    const m = (text || "").replace(/\u00a0/g, " ").match(/(?:\$|[£€¥]|\b(?:GBP|EUR|CAD|AUD|JPY))\s?([\d,]+(?:\.\d{1,2})?)/);
    const n = m ? parseFloat(m[1].replace(/,/g, "")) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  // "$45.00 to $60.00": a listing with several versions at different prices.
  TK.isPriceRange = (text) => /\$\s?[\d,.]+\s*(?:to|-|–)\s*(?:US\s?)?\$/.test(text || "");

  const firstText = (root, selectors) => {
    for (const sel of selectors) {
      const node = root.querySelector(sel);
      const t = node?.textContent?.trim();
      if (t) return t;
    }
    return "";
  };

  // Lazy-loaded cards often carry a 1x1 placeholder in src and the real photo in a data- attribute.
  const isPlaceholder = (u) => /^data:|\.gif(\?|$)/i.test(u);
  TK.isPlaceholder = isPlaceholder;
  const firstImage = (root) => {
    const img = root.querySelector("img");
    if (!img) return "";
    const urls = [img.getAttribute("src"), img.getAttribute("data-src"), img.getAttribute("data-defer-load")].filter(Boolean);
    return urls.find((u) => !isPlaceholder(u)) || urls[0] || "";
  };

  // One stable key per listing, used to remember what's been scored across re-scans and scrolling.
  TK.keyOf = (url) => Sites.keyOf(url);

  // eBay thumbnails on result cards are small (s-l140 to s-l500); a photo check needs the big one.
  TK.bigImage = (u) => (/ebayimg\.com/.test(u || "") ? u.replace(/s-l\d+\./, "s-l1600.") : u || "");

  // "+$12.35 delivery", "+$5 shipping estimate", "Free delivery", "Free International Shipping"
  // loose: for a listing page's own shipping line, where the amount comes without a "+" ("US $8.50 Standard
  // Shipping"). Not for cards, where a price sits right next to the words.
  TK.parseShipping = (text, loose = false) => {
    if (!text) return null;
    const t = text.replace(/\u00a0/g, " ");
    const paid = t.match(/\+\s?\$\s?([\d,]+(?:\.\d{1,2})?)\s*(?:delivery|shipping|postage)/i);
    if (paid) return parseFloat(paid[1].replace(/,/g, ""));
    if (/free\s+(?:[\w-]+\s+){0,2}(?:delivery|shipping)/i.test(t)) return 0; // "Free 2-4 day delivery"
    // A listing page's "Shipping: Free FedEx Ground / FedEx Home Delivery" or "Shipping: US $12.45 USPS Ground Advantage".
    if (loose && /shipping:\s*free/i.test(t)) return 0; // spaced text can run "Free" into the carrier: "Shipping:FreeFedEx"
    const labeled = loose && t.match(/shipping:\s*(?:US\s*)?\$\s?([\d,]+(?:\.\d{1,2})?)/i);
    if (labeled) return parseFloat(labeled[1].replace(/,/g, ""));
    const bare = loose && t.match(/\$\s?([\d,]+(?:\.\d{1,2})?)\s*(?:[A-Za-z]+\s+){0,2}(?:delivery|shipping|postage)/i);
    return bare ? parseFloat(bare[1].replace(/,/g, "")) : null;
  };
  const withTotal = (it) => ({ ...it, total: it.price == null ? null : Math.round((it.price + (it.shipping || 0)) * 100) / 100 });

  // ---------- facts read straight off a card (no AI) ----------
  // Auctions: the price is only the current bid. "3 bids · 2d 4h left", "Time left 4h 12m".
  const hoursLeft = (t) => {
    let h = 0;
    for (const [, n, u] of t.matchAll(/(\d+)\s*([dhms])/gi)) h += +n * { d: 24, h: 1, m: 1 / 60, s: 1 / 3600 }[u.toLowerCase()];
    return Math.round(h * 10) / 10;
  };
  // "1.2K" -> 1200
  const count = (n, k) => Math.round(parseFloat(n.replace(/,/g, "")) * (k ? { K: 1e3, M: 1e6 }[k.toUpperCase()] : 1));

  // Lots and bundles, only when the title says so outright: "lot of 6", "bundle of 12", "10 pc lot".
  TK.lotSize = (title) => {
    const m =
      title.match(/\b(?:lot|bundle|set|bulk lot)\s+of\s+(\d{1,3})\b/i) ||
      title.match(/\b(\d{1,3})\s*-?\s*(?:pc|pcs|piece|pieces|game|games|item|items|cart|carts|disc|discs)\s+(?:lot|bundle)\b/i) ||
      title.match(/\b(\d{1,3})\s*-?\s*lot\b/i) ||
      title.match(/\blot\s*\((\d{1,3})\)/i);
    const n = m ? +m[1] : 0;
    return n >= 2 && n <= 200 ? n : 0;
  };

  // Tirekick's own tag and chips sit inside the cards it marks. Read back as the listing's text, they fed
  // earlier verdicts ("Likely scam", "Typical price", "Code in title") into the next scan and the card checks.
  TK.OURS = ".tirekick-sticker, .tirekick-marks";
  // A card's visible text (one line per block), without ours.
  TK.ownText = (el) => {
    if (!el) return "";
    const ours = el.querySelectorAll(TK.OURS);
    if (!ours.length) return el.innerText || el.textContent || "";
    if (!el.getClientRects().length) {
      // not laid out (hidden, or a parsed page): innerText is the bare text, so take ours out of a copy
      const copy = el.cloneNode(true);
      copy.querySelectorAll(TK.OURS).forEach((n) => n.remove());
      return copy.textContent || "";
    }
    const drop = new Map(); // ours, line by line: each chip is a block of its own
    for (const n of ours) for (const l of (n.innerText || "").split("\n").map((x) => x.trim()).filter(Boolean)) drop.set(l, (drop.get(l) || 0) + 1);
    return (el.innerText || "")
      .split("\n")
      .filter((l) => {
        const k = drop.get(l.trim());
        if (k) drop.set(l.trim(), k - 1);
        return !k;
      })
      .join("\n");
  };

  // Every text piece with a space between, so neighbours like "3 bids" + "Ends in 2d" don't run
  // together ("3 bidsEnds in 2d") the way textContent joins them. Never ours.
  const skipOurs = { acceptNode: (n) => (n.parentElement?.closest(TK.OURS) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) };
  TK.spacedText = (el) => {
    if (!el) return "";
    const out = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, el.querySelector(TK.OURS) ? skipOurs : null);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) out.push(n.nodeValue);
    return out.join(" ").replace(/\s+/g, " ");
  };

  TK.cardFacts = (text, title = "") => {
    const t = (text || "").replace(/\u00a0/g, " ");
    const f = {};
    const bids = t.match(/\b(\d+)\s+bids?\b/i);
    const left = t.match(/\b(\d+[dhms](?:\s*\d+[hms]){0,2})\s+left\b/i) || t.match(/time left[:\s]+(\d+[dhms](?:\s*\d+[hms]){0,2})/i) || t.match(/\bends?\s+in\s+(\d+[dhms](?:\s*\d+[hms]){0,2})/i); // cards say "6d left", listing pages "Ends in 6d 20h"
    // "0 bids · 6d left"; and in case eBay rewords it, "Current bid", "Starting bid" and a "Place bid" button.
    if (bids || (left && /bid/i.test(t)) || /\b(?:current|starting|opening) bid\b|\bplace (?:a )?bid\b/i.test(t)) {
      f.auction = true;
      f.bids = bids ? +bids[1] : 0;
      if (left) {
        f.timeLeft = left[1].replace(/\s+/g, " ");
        f.hoursLeft = hoursLeft(left[1]);
      }
    }
    if (/\bor best offer\b|\bobo\b|\bor best\b|make (?:me )?an offer|open to offers/i.test(t + " " + title) && !/best offer accepted/i.test(t)) f.bestOffer = true;
    const lot = TK.lotSize(title);
    if (lot) f.lot = lot;
    // Seller rating: "99.5% positive (1.2K)" (2025 cards), "name (1,234) 99.5%" (older), or the listing page's seller card.
    // A seller with no ratings yet shows "0% positive (0)".
    const a = t.match(/(\d{1,3}(?:\.\d+)?)%\s*positive(?:\s*feedback)?\s*\(([\d,.]+)\s*([KM])?\)/i);
    const b = t.match(/\(([\d,.]+)\s*([KM])?\)\s*(\d{2,3}(?:\.\d+)?)%/);
    const pct = t.match(/(\d{1,3}(?:\.\d+)?)%\s*positive/i);
    // "0% positive (782)": eBay's percentage covers the last 12 months, so a seller with ratings but none this year
    // shows 0%. That says nothing about the seller (a real search had six of them); only the count is kept.
    if (a && +a[1] === 0 && count(a[2], a[3]) > 0) f.sellerCount = count(a[2], a[3]);
    else if (a) Object.assign(f, { sellerPct: +a[1], sellerCount: count(a[2], a[3]) });
    else if (b) Object.assign(f, { sellerPct: +b[3], sellerCount: count(b[1], b[2]) });
    else if (pct) f.sellerPct = +pct[1];
    const ratings = !a && !b && t.match(/\(([\d,.]+)\s*([KM])?\)\s*(?:feedback|ratings?)/i);
    if (ratings) f.sellerCount = count(ratings[1], ratings[2]);
    return f;
  };

  const squash = (s, max = 300) => (s || "").replace(/\s+/g, " ").trim().slice(0, max);

  // The year a seller's account was made, where the listing says ("Joined Facebook in 2019"); null otherwise.
  TK.joinedYear = (text) => {
    const y = Number(String(text || "").match(/\bjoined (?:facebook )?in (\d{4})\b/i)?.[1]);
    return y >= 2004 && y <= new Date().getFullYear() ? y : null;
  };
  // How many days ago a listing went up, from "Listed 3 weeks ago" (Marketplace) or "Listed on Oct 3, 2026"
  // (eBay); approximate for the relative kind. null when the page doesn't say.
  const AGO = { minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 };
  TK.listedDaysAgo = (text, now = Date.now()) => {
    const t = String(text || "");
    const rel = t.match(/\blisted (?:about |over )?(a|an|a few|\d+) (minute|hour|day|week|month|year)s? ago\b/i);
    if (rel) {
      const n = /^an?$/i.test(rel[1]) ? 1 : /few/i.test(rel[1]) ? 3 : Number(rel[1]);
      return Math.round(n * AGO[rel[2].toLowerCase()] * 10) / 10;
    }
    const on = t.match(/\blisted on:? ([a-z]{3,9} \d{1,2}, \d{4})\b/i);
    const at = on ? Date.parse(on[1]) : NaN;
    return Number.isFinite(at) && at <= now ? Math.floor((now - at) / 864e5) : null;
  };

  // ---------- scam patterns (Facebook) ----------
  // Bulk-posted fake listings end their titles with a short random code ("Game Boy Advance SP M2465",
  // "Halo Special Edition Xbox S1337", "... U2X503") so no two look identical. A real model number
  // can look the same ("Pentax K1000"), so on its own a code is a hint for the model; the same title
  // posted again with a different code is certain (see the page pass in panel.js). Nor is a card's or a processor's
  // own model or memory ("RTX 3060 Ti 8GB GDDR6", "Core i7 12700KF", "Ryzen 7 5800X3D", "LGA1700").
  const NOT_CODE =
    /^(?:\d+(?:GB|TB|MB|MHZ|GHZ|HZ|MM|CM|IN|W|V|MAH|P|K|X|PCS?|FT|LBS?|OZ)|XBOX\d+|PS\d\w*|[23]DS\w*|N64\w*|NDS\w*|GBA\w*|SNES\w*|DSI\w*|RTX\d+\w*|GTX\d+\w*|RX\d+\w*|GEN\d+|G?DDR\d\w?|LGA\d+|AM\d|\d{3,4}(?:TI|XTX?|GRE)|\d{4,5}(?:KF|KS|F|X3D|XT|GE?|H[SX]?|U|G\d|T)|MK\d+|USB\w*|HDMI\w*|4K\w*|1080P?|720P?)$/;
  // Shapes real model numbers take and the random codes don't (2026-12-20 tester review: "KitchenAid Artisan Stand
  // Mixer KSM150PS" and "Sony A7III" read as scam codes). The codes seen are a letter or two mixed with digits
  // ("M2465", "U2X503", "K7Q2", "K9F21"), or a word of the title cut short ("Peloton bike PELO77X").
  // - A version in Roman numerals after the digits: "A7III", "RX100VII", "A7RIV" (II to VII, not a lone V).
  // - Two to four letters, three or more digits, then at most three letters and a digit: "KSM150PS", "DCD771C2",
  //   "WH1000XM", "CFI1015B". Not when the letters start another word of the title, as "PELO" does "Peloton".
  TK.modelShaped = (code, words = []) => {
    if (/^[A-Z]{1,3}\d{1,4}[A-Z]?(?:II|III|IV|VI|VII)$/.test(code)) return true; // not a lone V: "Y8WV" is a code
    const m = code.match(/^([A-Z]{2,4})\d{3,}[A-Z]{0,3}\d?$/);
    if (!m) return false;
    const stem = m[1].toLowerCase();
    return !words.some((w) => w.toLowerCase().startsWith(stem) && w.length > stem.length);
  };
  TK.titleCode = (title) => {
    const words = (title || "").trim().split(/\s+/);
    if (words.length < 3) return "";
    const last = words.at(-1).replace(/^[#([]+|[)\].,!]+$/g, "");
    if (!/^[A-Z0-9]{4,8}$/.test(last) || !/[A-Z]/.test(last) || !/\d/.test(last) || NOT_CODE.test(last)) return "";
    if (TK.modelShaped(last, words.slice(0, -1))) return "";
    // Labeled as what it is: "Apple iPod Shuffle 2nd Gen 1GB Model A1204", "… P/N: 0F27003".
    if (/^(?:model|mpn|p\/n|pn|part|sku)[:#]?$/i.test(words.at(-2).replace(/^#$/, "") || "") || /^(?:model|part|p\/n)\s*#?:?$/i.test(words.slice(-3, -1).join(" "))) return "";
    return last;
  };
  // The title without its code, for spotting the same listing posted again under another code.
  TK.titleStem = (title, code) => (code ? title.trim().slice(0, -code.length) : title).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  // Moving the sale off the site is how these scams get paid. Returns { sure, why[] }: sure when
  // the contact is disguised to slip past Facebook's filters ("www . jmyzl . com", "remove the
  // spaces", "505_507__6507", "text me a screenshot"); a plain phone number or website is only a hint.
  // Addresses written to slip past a filter. Ordinary sentences must not match: "Works perfectly. Me and
  // my wife…" has the same shape as "name. me", so a gap after the dot alone only counts for endings no
  // sentence starts with, in lower case, and "polka dot top" needs a real ending too.
  const TLD = "(?:com|net|org|shop|store|top|xyz|site|online|club|vip|cc|co|us|io|me)";
  const REAL = "(?:com|net|org|shop|xyz|vip|cc|io)";
  const LABEL = "[a-z0-9-]{3,}";
  const WWW = String.raw`(?:w\s*w\s*w\s*(?:\.|\(dot\)|\[dot\]|\bdot\b)\s*)?`;
  const SPACED = [
    new RegExp(String.raw`\b${WWW}${LABEL}\s*(?:\(dot\)|\[dot\])\s*${TLD}\b`, "i"), // name [dot] shop
    new RegExp(String.raw`\b${WWW}${LABEL}\s+\.\s*${REAL}\b`, "i"), // www . name . com
    new RegExp(String.raw`\b${WWW}${LABEL}\s+dot\s+${REAL}\b`, "i"), // name dot com
    new RegExp(String.raw`\b[a-zA-Z0-9-]{3,}\.\s+${REAL}\b`), // name. com (lower case ending)
  ];
  const PLAIN_SITE = new RegExp(String.raw`\b(?:www\.)?${LABEL}\.${TLD}\b`, "i");
  const offSiteAnywhere = (text) => {
    const t = (text || "").replace(/\u00a0/g, " ");
    const why = [];
    let sure = false;
    let site = null;
    for (const re of SPACED) if ((site = t.match(re))) break;
    const hidden = !!site;
    site ||= t.match(PLAIN_SITE);
    if (site) {
      if (hidden) sure = true;
      if (!/facebook|ebay/i.test(site[0])) why.push(`${hidden ? "disguised " : ""}web address “${site[0].trim()}”`);
    }
    if (/remove (?:the |all )?(?:spaces|dots|symbols|underscores)|without (?:the )?spaces|no spaces/i.test(t)) {
      sure = true;
      why.push("says to remove the spaces");
    }
    const phone = t.match(/(?<![\d$])\(?(\d{3})\)?([\s_.*\/-]{0,3})(\d{3})([\s_.*\/-]{0,3})(\d{4})(?!\d)/);
    // Ten digits with nothing between them is more likely a serial or part number than a phone.
    if (phone && (phone[2] + phone[4] || /^\(/.test(phone[0]))) {
      const seps = phone[2] + phone[4];
      const odd = /[_*\/]/.test(seps) || phone[2].length > 1 || phone[4].length > 1;
      if (odd) sure = true;
      why.push(odd ? `disguised phone number “${phone[0].trim()}”` : "phone number in the listing");
    }
    const apps = t.match(/\b(whats\s?app|telegram|signal app|wechat|kik|cash\s?app|zelle|venmo|gift ?cards?|e-?mail me|text me|screenshot)\b/gi);
    if (apps) {
      const list = [...new Set(apps.map((a) => a.toLowerCase().replace(/\s+/g, " ")))];
      why.push(`mentions ${list.join(", ")}`);
      // "call or text" alone is ordinary, and so is "screenshot of the battery health" or "comes with a $20 gift
      // card": those only count when they ask you to send one, or ask to be paid with one.
      const asksScreenshot = /(?:text|send|dm|message|e-?mail)[^.\n]{0,40}screenshot|screenshot[^.\n]{0,30}(?:to me|to this|back to)/i.test(t);
      const giftPay = /(?:pay|payment|accept|take|only)[^.\n]{0,30}gift ?cards?|gift ?cards? (?:only|as payment|payment)/i.test(t);
      if (list.some((a) => /whats|telegram/.test(a)) || asksScreenshot || giftPay) sure = true;
    }
    return why.length ? { sure, why } : null;
  };
  // Signs a listing takes the deal off the site: per site, since what's normal differs (Craigslist's below).
  TK.offSite = (text, site) => (site === "craigslist" ? clScam(text) : offSiteAnywhere(text));

  // ---------- eBay ----------
  // 2025+ layout: li.s-card. Older layout: li.s-item. Both still appear in guides. Category pages
  // (/b/...) use their own cards, li.brwrvr__item-card with bsig__ parts.

  // strict: stop at eBay's "Results matching fewer words" divider (used for the sold-price median,
  // where those looser matches would skew the numbers).
  // div.su-item-card: browse (category) pages since November 2026 (live check, 2026-11-25).
  TK.EBAY_CARDS = "li.s-card, li.s-item, li.brwrvr__item-card, div.su-item-card";
  // Craigslist's card layouts (read below)
  TK.CL_CARDS = ".cl-search-result, li.cl-static-search-result, li.result-row";
  // When eBay renames its price class, the first dollar amount on the card can be the title's ("$1 no
  // reserve"), the shipping or a struck-through old price, and a price read that low is a "Likely scam" mark.
  // So the fallback is the first piece of the card whose whole text is one price ("$52.00", "C $40.00",
  // "$12.99 to $59.99"), outside the title, not struck through, and not labeled as something else ("Was",
  // "List price", "Save", "+… delivery"). None: the price stays unknown and the layout watch says so.
  const MONEY = String.raw`(?:(?:US|C|CA|AU|A|NZ|HK|S|SG)\s?\$|\$|[£€¥]|(?:GBP|EUR|CAD|AUD|JPY)\s)\s?[\d,]+(?:\.\d{1,2})?`;
  const PRICE_ONLY = new RegExp(String.raw`^${MONEY}(?:\s*(?:to|-|–)\s*${MONEY})?$`);
  const STRUCK = "s, del, strike, [class*=strike i]";
  const LABEL_BEFORE = /(?:\bwas|list price|original|msrp|previous price|\bsave|\boff|\+)\s*:?\s*$/i;
  const LABEL_AFTER = /^\s*(?:delivery|shipping|postage|off\b|savings)/i;
  const cardPrice = (card, titleEl) => {
    for (const el of card.querySelectorAll("span, div, strong, b, p")) {
      const t = squash(el.textContent, 80);
      if (!PRICE_ONLY.test(t) || titleEl?.contains(el) || el.closest(STRUCK) || el.querySelector(STRUCK)) continue;
      if (LABEL_BEFORE.test(el.previousSibling?.textContent || "") || LABEL_AFTER.test(el.nextSibling?.textContent || "")) continue;
      return t;
    }
    return "";
  };
  // The price as the card shows it. 2025 cards split a range over three pieces ("$139.99", "to", "$349.99"),
  // each with the price class: read them together, or the low end passes for the price.
  const EBAY_PRICE = ".s-card__price, .s-item__price, .su-item-card__price, .bsig__price";
  const ebayPrice = (card) => {
    const first = [...card.querySelectorAll(EBAY_PRICE)].find((n) => n.textContent.trim() && !n.closest(STRUCK));
    if (!first) return "";
    const row = first.parentElement ? [...first.parentElement.children].filter((n) => n.matches(EBAY_PRICE) && !n.matches(STRUCK)) : [first];
    return row.map((n) => n.textContent.trim()).join(" ");
  };
  // The condition eBay gives under the title ("Pre-Owned", "Parts Only", "Very Good - Refurbished"). The same
  // row can hold the seller's own blurb ("Like New Available, All Colors"), so only eBay's own words count.
  const EBAY_CONDITION = /^(?:brand new|new|new \(other\)|new (?:with|without) (?:tags|box)|new with defects|open box|pre-owned|used|parts only|for parts or not working|(?:certified|excellent|very good|good|seller|manufacturer) - refurbished|(?:seller|manufacturer) refurbished|refurbished|remanufactured)$/i;
  const ebayCondition = (card) =>
    [...card.querySelectorAll(".s-card__subtitle span, .s-card__subtitle, .su-item-card__subtitle span, .su-item-card__subtitle, .s-item__subtitle .SECONDARY_INFO, .s-item__subtitle, .bsig__listingCondition")]
      .map((n) => squash(n.textContent, 60))
      .find((t) => EBAY_CONDITION.test(t)) || "";
  // Browse cards (su-item-card) give paid shipping on a line of its own with no "+": "$4.99 shipping".
  const SHIP_LINE = /^(?:US\s?)?\$\s?([\d,]+(?:\.\d{1,2})?)\s+(?:shipping|delivery|postage)$/i;
  const ebayShipLine = (card) => {
    for (const n of card.querySelectorAll(".su-card-container__attributes span")) {
      const m = squash(n.textContent, 40).match(SHIP_LINE);
      if (m) return parseFloat(m[1].replace(/,/g, ""));
    }
    return null;
  };
  TK.extractEbay = (root = document, { strict = false } = {}) => {
    const cards = root.querySelectorAll(`${TK.EBAY_CARDS}, li.srp-river-answer`);
    const out = [];
    const seen = new Set();
    for (const card of cards) {
      if (card.classList.contains("srp-river-answer")) {
        if (strict && /fewer words/i.test(card.textContent)) break;
        continue;
      }
      const link = card.querySelector('a[href*="/itm/"]');
      if (!link) continue;
      const url = link.href || link.getAttribute("href");
      const key = TK.keyOf(url);
      if (seen.has(key)) continue;
      seen.add(key);

      const titleEl = [".s-card__title", ".s-item__title", ".su-item-card__title", ".bsig__title__text", ".bsig__title", '[role="heading"]', "h3"].map((sel) => card.querySelector(sel)).find((n) => n?.textContent.trim()) || link;
      let title = titleEl.textContent;
      title = squash(title.replace(/^New Listing/i, "").replace(/Opens in a new window or tab$/i, ""), 160);
      if (!title || /^shop on ebay$/i.test(title)) continue;

      const priceText = squash(ebayPrice(card) || cardPrice(card, titleEl), 60);
      const condition = ebayCondition(card);

      const text = TK.ownText(card);
      out.push(
        withTotal({
          site: "ebay",
          title,
          priceText,
          price: TK.usdPrice(priceText, text),
          // "$12.99 to $59.99": versions at different prices. The low end may not be the one searched for, so
          // it isn't compared with the typical price.
          ...(TK.isPriceRange(priceText) && { priceRange: true }),
          shipping: TK.parseShipping(text) ?? ebayShipLine(card),
          ...(condition && { condition }),
          url,
          imageUrl: firstImage(card),
          raw: squash(text),
          el: card,
          ...TK.cardFacts(TK.spacedText(card), title),
          // Titles only on eBay: card text has too many numbers to trust a phone check there.
          ...(TK.offSite(title) && { offSite: TK.offSite(title) }),
        })
      );
    }
    return out;
  };

  TK.ebayQuery = () => Sites.get("ebay").queryOf(location);
  // The links to listings in a site's result cards, per site: what the panel counts as "on the page".
  TK.LISTING_LINKS = {
    ebay: TK.EBAY_CARDS.split(", ").map((c) => `${c} a[href*="/itm/"]`).join(", "),
    facebook: 'a[href*="/marketplace/item/"]',
    craigslist: TK.CL_CARDS.split(", ").map((c) => `${c} a[href*="/view/"], ${c} a[href$=".html"]`).join(", "),
  };
  TK.listingLinks = () => TK.LISTING_LINKS[TK.currentSite()] || TK.LISTING_LINKS.ebay;
  // Every listing linked from the results, whatever card it sits in, counted once: what a page reader that
  // kept up with the site would find. Looks in the results area when there is one (eBay's "recently viewed"
  // and other carousels sit outside it), else the whole page. Used only to notice when the cards change.
  TK.linkedListings = (root = document) => {
    const area = ["#srp-river-results", ".srp-results", '[role="main"]'].map((s) => root.querySelector(s)).find(Boolean) || root;
    const keys = new Set();
    for (const a of area.querySelectorAll('a[href*="/itm/"], a[href*="/marketplace/item/"], a[href*="/view/"], a[href$=".html"]')) {
      const key = Sites.keyOf(new URL(a.getAttribute("href") || "", location.href).href);
      if (/^\w+:\w+$/.test(key)) keys.add(key);
    }
    return keys.size;
  };
  // A search the site itself says found nothing (eBay's "No exact matches found", Marketplace's "No listings
  // found"), so an empty page isn't mistaken for a layout the reader can't follow. Only asked when nothing
  // was read, and only when no listing is linked at all.
  TK.NO_RESULTS = /no exact matches found|\b0 results (found )?for\b|no (results|listings) found|couldn['\u2019]?t find any (results|listings)|no listings match/i;
  TK.saysNoResults = (root = document) => {
    if (TK.linkedListings(root) > 0) return false;
    const area = ["#srp-river-results", ".srp-results", '[role="main"]', "main"].map((s) => root.querySelector(s)).find(Boolean) || root.body || root;
    return TK.NO_RESULTS.test((area.innerText ?? area.textContent ?? "").slice(0, 5000));
  };
  // A listing's card on the page, found again from its key (per site: a new site adds its own). The first
  // link to an item can sit outside the results (a carousel, "recently viewed"), so prefer one in a card.
  TK.CARD_FINDERS = {
    ebay: (key, id) => {
      const links = [...document.querySelectorAll(`a[href*="/itm/"][href*="${id}"]`)].filter((a) => TK.keyOf(a.href) === key);
      return links.map((a) => a.closest(TK.EBAY_CARDS)).find(Boolean) || null;
    },
    facebook: (key, id) => {
      const links = [...document.querySelectorAll(`a[href*="/marketplace/item/${id}"]`)];
      return links.find((a) => a.closest("[data-tirekick-key]")) || links.find((a) => a.getClientRects().length) || links[0] || null;
    },
    craigslist: (key, id) => [...document.querySelectorAll(`a[href*="${id}"]`)].filter((a) => TK.keyOf(a.href) === key).map((a) => a.closest(TK.CL_CARDS)).find(Boolean) || null,
  };
  TK.cardFor = (key) => TK.CARD_FINDERS[Sites.ofKey(key).id](key, key.split(":")[1]);

  // ---------- Facebook Marketplace ----------
  // FB class names are generated and change constantly, so this adapter avoids
  // them entirely. Every listing card is a link to /marketplace/item/<id>; we read
  // the visible text lines inside that link instead.

  // A price line, in dollars or the buyer's own currency ("$165", "CA$200", "£85").
  const FB_PRICE = /^(?:CA|C|AU|A|NZ|US)?\$\s?[\d,]|^[£€]\s?[\d,]/;
  // "Free$40": a listing marked down to free, the old price struck through beside it.
  const FB_PRICE_ONLY = /^(?:(?:(?:CA|C|AU|A|NZ|US)?\$|[£€])\s?[\d,]+(?:\.\d\d)?){1,2}$|^free(?:\s*(?:(?:CA|C|AU|A|NZ|US)?\$|[£€])\s?[\d,]+(?:\.\d\d)?)?$/i;
  const FB_PLACE = /^\p{Lu}[\p{L} .'-]{1,30}, (?:[A-Z]{2}|\p{Lu}[\p{L} .'-]{2,30})$/u;
  // A price shown struck through (the old one, on a marked-down listing). Facebook styles a box around
  // the price, and a strike isn't inherited in computed style, so ask the browser for the price's box and
  // the few boxes around it.
  TK.isStruck = (el) => {
    for (let n = el, i = 0; n && n.nodeType === 1 && i < 6; n = n.parentElement, i++) {
      if (n.matches("s, del, strike")) return true;
      if (/line-through/.test(getComputedStyle(n).textDecorationLine || "")) return true;
    }
    return false;
  };
  // The bits of text in `root` that are one price on their own ("$165", "Free"), whatever box holds them,
  // as { el, price, struck }. Our own tags and chips are left out.
  const FB_ONE_PRICE = /^(?:(?:CA|C|AU|A|NZ|US)?\$|[£€])\s?[\d,]+(?:\.\d\d)?$|^free$/i;
  TK.priceBoxes = (root) => {
    const out = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.nodeValue.trim();
      const el = n.parentElement;
      if (!FB_ONE_PRICE.test(t) || !el || el.closest(".tirekick-sticker, .tirekick-marks")) continue;
      out.push({ el, text: t, price: /^free$/i.test(t) ? 0 : TK.parseAmount(t), struck: TK.isStruck(el) });
    }
    return out;
  };

  // Facebook's chat windows (Messenger pop-ups, the chats list) float over the page and hold links to the
  // listing being talked about. Those aren't cards on the page: no tags on them, and they aren't the listing
  // you're looking at. They float (fixed) outside the page's main area; two chats side by side can be wide.
  TK.inChatBox = (el) => {
    let top = el;
    while (top.offsetParent) top = top.offsetParent;
    if (top === document.body || top === document.documentElement) return false;
    // The feed itself is pinned in place under an open listing; that one holds the page's main area.
    return getComputedStyle(top).position === "fixed" && !top.querySelector('[role="main"]');
  };

  const FB_LABELS = /^(just listed|sponsored|price dropped|partner listing|new listing|shipping available|ships to you|free shipping|pending|sold)$/i;
  // A card that hasn't changed since it was last read (same link, same text) isn't read again: the feed is
  // read whenever more listings load, and reading every card each time made long feeds stutter. The photo
  // is looked up every time (Facebook swaps a placeholder for the real one without changing the text).
  const fbRead = new WeakMap(); // link element -> { href, text, item }
  TK.extractFacebook = (root = document) => {
    const links = root.querySelectorAll('a[href*="/marketplace/item/"]');
    const out = [];
    const seen = new Set();
    links.forEach((a) => {
      const href = a.getAttribute("href") || "";
      const itemId = (href.match(/\/marketplace\/item\/(\d+)/) || [])[1];
      if (!itemId || seen.has(itemId)) return;
      seen.add(itemId);
      const text = a.textContent;
      const hit = fbRead.get(a);
      if (hit && hit.href === href && hit.text === text) {
        if (hit.item) out.push({ ...hit.item, imageUrl: firstImage(a), el: a });
        return;
      }
      if (a.getClientRects().length && TK.inChatBox(a)) {
        seen.delete(itemId); // the same listing's real card, if it's on the page too, still counts
        fbRead.set(a, { href, text, item: null });
        return;
      }

      // innerText gives one line per text block, but only for cards being shown; a card we've hidden
      // (filtered, or hidden by you) falls back to its text pieces, which split the same way here.
      let lines = TK.ownText(a).split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2 && !a.getClientRects().length) {
        const walk = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
        lines = [];
        for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue.trim() && !n.parentElement.closest(TK.OURS)) lines.push(n.nodeValue.trim());
      }
      if (!lines.length) return;
      // A line that is only a price (or two: "$165$180", new and old side by side) before one that merely has a
      // dollar amount in it: should Facebook put the title first, "Switch OLED $200 firm" isn't the price.
      const priceLine = lines.find((l) => FB_PRICE_ONLY.test(l)) || lines.find((l) => /\$\s?[\d,]|^[£€]\s?[\d,]|^free$/i.test(l)) || "";
      // Facebook's own labels on the photo are lines too; they're never the title. Today a card is labels, price,
      // title, place. Should a new label appear before the price, or the title move above it, the title is still
      // the first line after the price that isn't a place ("Chicago, IL"), else the first one before it.
      const at = lines.indexOf(priceLine);
      const isText = (l) => l !== priceLine && !FB_PRICE.test(l) && !FB_LABELS.test(l);
      const named = (ls) => ls.find((l) => isText(l) && !FB_PLACE.test(l));
      const title = squash((at >= 0 && (named(lines.slice(at + 1)) || named(lines.slice(0, at)))) || lines.find(isText) || "", 160);
      if (!title) return;
      // A marked-down listing shows the new price and the old one struck through ("$165" "$180"), on the next line
      // or the same one. Which is which comes from the strike itself where the card can be measured, else from
      // the order (new first).
      const foreign = TK.currencyOf(priceLine);
      const boxes = a.getClientRects().length ? TK.priceBoxes(a) : [];
      const live = boxes.find((b) => !b.struck);
      const old = boxes.find((b) => b.struck);
      const free = /^free/i.test(priceLine);
      let now = free ? 0 : TK.parseAmount(priceLine);
      const sameLine = priceLine.match(/(?:(?:\$|[£€])\s?[\d,]+(?:\.\d\d)?|^free)\s*((?:CA|C|AU|A|NZ|US)?\$\s?[\d,]+(?:\.\d\d)?|[£€]\s?[\d,]+(?:\.\d\d)?)$/i)?.[1];
      let was = sameLine ? TK.parseAmount(sameLine) : lines.slice(at + 1).map((l) => (FB_PRICE.test(l) ? TK.parseAmount(l) : null)).find((n) => n != null);
      if (live && old) (now = live.price), (was = old.price);
      else if (old && !live) was = null;

      const item = withTotal({
          site: "facebook",
          title,
          priceText: live && old ? live.text : priceLine,
          price: now,
          shipping: TK.parseShipping(lines.join(" ")), // usually null: most Marketplace sales are local pickup
          ...(foreign && { foreign }),
          url: new URL(href, location.origin).href.split("?")[0],
          imageUrl: firstImage(a),
          raw: squash(lines.join(" | ")),
          el: a,
          ...TK.cardFacts(TK.spacedText(a), title),
          titleCode: TK.titleCode(title),
          // The title only, as on eBay: a phone number or app in it is visible before the listing is opened.
          ...(TK.offSite(title) && { offSite: TK.offSite(title) }),
          ...(was != null && now != null && was > now && { wasPrice: was }),
          ...(lines.some((l) => /^just listed$/i.test(l)) && { justListed: true }),
        });
      fbRead.set(a, { href, text, item });
      out.push(item);
    });
    return out;
  };

  TK.facebookQuery = () => Sites.get("facebook").queryOf(location);

  // ---------- Craigslist ----------
  // Today's pages are www.craigslist.org/search/area/<city>?cat=… with div.cl-search-result cards (gallery, list…) that
  // link to www.craigslist.org/view/d/<slug>/<code> (real saved pages, 2026-10). Older layouts still turn up: the
  // plain one a page carries before its script runs (li.cl-static-search-result), and li.result-row on a city host,
  // linking to …/<post number>.html. A card is found by its link to a post, and the title, price and place read from
  // its parts, by class where it has one and by text where it doesn't.
  const CL_POST = /\/view\/(?:d\/[^/]+\/)?[A-Za-z0-9]{16,40}\/?(?:[?#]|$)|\/\d{8,12}\.html(?:[?#]|$)/;
  // "$0" and "$1" are how Craigslist sellers leave the price out (Craigslist asks for one): no price.
  TK.clPrice = (text) => {
    const n = TK.parseAmount(text || "");
    return n == null || n <= 1 ? null : n;
  };
  TK.extractCraigslist = (root = document) => {
    const out = [];
    const seen = new Set();
    for (const card of root.querySelectorAll(TK.CL_CARDS)) {
      const a = [...card.querySelectorAll("a[href]")].find((x) => CL_POST.test(x.getAttribute("href")));
      if (!a) continue;
      const url = new URL(a.getAttribute("href"), location.origin).href.split(/[?#]/)[0];
      const id = Sites.get("craigslist").itemId(url);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const title = squash(card.getAttribute("title") || firstText(card, [".posting-title .label", ".posting-title", ".title", ".result-title", ".titlestring"]) || a.textContent, 160);
      if (!title) continue;
      const priceText = squash(firstText(card, [".priceinfo", ".price", ".result-price"]), 40);
      const place = squash(firstText(card, [".result-location", ".location", ".result-hood", ".supertitle"]), 80).replace(/^\((.*)\)$/, "$1");
      const text = TK.spacedText(card);
      out.push(withTotal({
        site: "craigslist",
        title,
        priceText,
        price: TK.clPrice(priceText),
        shipping: null, // local pickup
        url,
        imageUrl: firstImage(card),
        raw: squash([title, priceText, place].filter(Boolean).join(" | ")),
        el: card,
        ...(place && { place }),
        ...TK.cardFacts(text, title),
        ...(TK.offSite(title, "craigslist") && { offSite: TK.offSite(title, "craigslist") }),
      }));
    }
    return out;
  };
  // Craigslist's own scam signs (ROADMAP Brief 5). A phone number, "text me" or an email relay is how people deal
  // there, so none of those count. What does: a seller who is away and will ship it, escrow or a "payment
  // guarantee", gift cards as payment, and money before you see it. Sellers often warn against the same things
  // ("no shipping, no escrow, no cashier's checks"), so a sign right after a "no" or "not" doesn't count.
  const CL_SIGNS = [
    [/(?:out of (?:town|state|the country)|away (?:for|on|at)|deployed|overseas|on (?:a )?(?:work|business) trip|relocated)\b[^.\n!]{0,80}\bship|\bship\w*\b[^.\n!]{0,80}(?:out of (?:town|state|the country)|deployed|overseas)/i, "says they're away and will ship it", true],
    [/\b(?:shipping|ship) only\b|\bno local pick ?-?up\b|\bcan(?:no|')t meet\b/i, "won't meet, only ships", true],
    [/\bescrow\b|\b(?:ebay|amazon|paypal|google|facebook) (?:payments? )?(?:protection|guarantee|escrow|agent)\b/i, "talks of escrow or a payment guarantee", true],
    [/(?:pay|payment|accept|take|only|buy)[^.\n]{0,30}gift ?cards?|gift ?cards? (?:only|as payment|payment)/i, "asks to be paid in gift cards", true],
    [/\b(?:cashier'?s check|money order)\b[^.\n]{0,60}\b(?:more than|extra|difference|refund|change)\b|\boverpa(?:y|id|yment)\b/i, "an overpayment with a check", true],
    [/\b(?:deposit|pay(?:ment)?)\b[^.\n!]{0,30}\b(?:first|before (?:you |we )?(?:see|meet|pick)|in advance|up ?front|to hold)\b/i, "asks for money before you see it", false],
  ];
  const NOT_BEFORE = /\b(?:no|not|never|nor|don'?t|do not|won'?t|will not|without)\b[^.\n!]{0,25}$/i;
  const saysSign = (t, re) => {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of t.matchAll(g)) if (!NOT_BEFORE.test(t.slice(Math.max(0, m.index - 40), m.index))) return true;
    return false;
  };
  const clScam = (text) => {
    const t = (text || "").replace(/ /g, " ").replace(/[‘’]/g, "'");
    const why = [];
    let sure = false;
    // A web address written to dodge filters, and WhatsApp or Telegram, mean the same as anywhere
    const base = offSiteAnywhere(t);
    for (const w of base?.why || []) if (/^disguised web address|^says to remove/.test(w)) (why.push(w), (sure = true));
    if (/\b(?:whats\s?app|telegram)\b/i.test(t)) (why.push("asks for WhatsApp or Telegram"), (sure = true));
    for (const [re, w, certain] of CL_SIGNS) if (saysSign(t, re)) (why.push(w), (sure ||= certain));
    return why.length ? { sure, why, pay: true } : null;
  };

  // With no search, what is this page? Marketplace addresses look like /marketplace/ (home feed),
  // /marketplace/<city>/ or /marketplace/<city>/<category> (a category such as "videogames").
  const NOT_CATEGORY = /^(search|item|you|inbox|notifications|create|selling|buying|saved|category)$/i;
  // Per site (a new site adds its own); anything not listed is read as eBay's.
  TK.BROWSE_CONTEXT = {
    ebay: () => {
      const cat = location.pathname.match(/^\/b\/([^/]+)/);
      return cat ? `eBay category "${decodeURIComponent(cat[1]).replace(/-/g, " ")}" (no search)` : "eBay page with no search";
    },
    facebook: () => facebookContext(),
    // www.craigslist.org/search/area/albuquerque?cat=ela, or on a city's host /search/ela; sss is everything for sale
    craigslist: () => {
      const city = location.pathname.match(/^\/search\/area\/([^/]+)/)?.[1] || location.hostname.split(".")[0];
      const cat = new URLSearchParams(location.search).get("cat") || location.pathname.match(/^\/search\/(?!area\/)(?:[a-z]{3,4}\/)?([a-z]{3})\b/)?.[1];
      return `Craigslist ${decodeURIComponent(city).replace(/-/g, " ")} ${cat && cat !== "sss" ? `category "${cat}"` : "for sale"} (no search)`;
    },
  };
  TK.browseContext = () => (TK.BROWSE_CONTEXT[TK.currentSite()] || TK.BROWSE_CONTEXT.ebay)();
  const facebookContext = () => {
    const parts = location.pathname.split("/").filter(Boolean).slice(1); // after "marketplace"
    const cat = parts.find((p, i) => i > 0 && !NOT_CATEGORY.test(p) && !/^\d+$/.test(p)) || "";
    const pretty = cat && cat.replace(/[-_]/g, " ").replace(/([a-z])(games|consoles|electronics)$/i, "$1 $2");
    return pretty ? `Facebook Marketplace category "${pretty}" (no search)` : "Facebook Marketplace home feed: mixed items for sale near the buyer (no search)";
  };

  // ---------- single listing pages ----------
  // Layered the same way: site-specific selectors first, then generic page metadata
  // (og: tags) and the visible text of the main area as a fallback.

  const meta = (prop) =>
    document.querySelector(`meta[property="${prop}"], meta[name="${prop}"]`)?.getAttribute("content")?.trim() || "";

  const uniq = (arr) => [...new Set(arr.filter(Boolean))];

  // One listing's page, read per site (a new site adds its own). Any page that isn't eBay's is read the
  // Marketplace way: visible text and metadata, no class names.
  TK.ITEM_READERS = {
    ebay: () => {
      const site = "ebay";
      const title = squash(firstText(document, ["h1.x-item-title__mainTitle", '[data-testid="x-item-title"]', "h1"]) || meta("og:title"), 200);
      const priceText = squash(firstText(document, [".x-price-primary", '[data-testid="x-price-primary"]']), 60);
      const imgs = [...document.querySelectorAll('.ux-image-carousel img, [data-testid="ux-image-carousel"] img')].map(
        (i) => i.getAttribute("src") || i.getAttribute("data-src") || ""
      );
      const shippingText = squash(firstText(document, [".ux-labels-values--shipping", '[data-testid="x-shipping"]']), 300);
      const sellerEl = document.querySelector('.x-sellercard-atf, [data-testid="x-sellercard-atf"]');
      const sellerText = TK.spacedText(sellerEl);
      // "name (23718) 99.9% positive", without the links after it ("Seller's other items", "Message").
      const seller = squash(sellerText.replace(/\s*(?:Seller's other items|Contact seller|Visit store)\b[\s\S]*$/i, ""), 300);
      // Bids, time left and "or Best Offer" live in the buy box; fall back to the top of the page.
      const boxEl = document.querySelector('.x-buybox, [data-testid="x-buybox"], .x-price-section');
      const buyBox = boxEl ? TK.spacedText(boxEl) : TK.spacedText(document.querySelector("main, #mainContent") || document.body).slice(0, 4000);
      return withTotal({
        ...TK.cardFacts(`${buyBox} ${sellerText}`, title),
        site,
        title,
        priceText,
        price: TK.usdPrice(priceText, firstText(document, [".x-price-approx", '[data-testid="x-price-approx"]'])),
        ...(TK.isPriceRange(priceText) && { priceRange: true }),
        shipping: TK.parseShipping(shippingText, true),
        // the label sits in .ux-textspans (the text beside it repeats it for screen readers and adds a "More information" button)
        condition: squash(firstText(document, [".x-item-condition-text .ux-textspans", ".x-item-condition-text", '[data-testid="x-item-condition"]']), 120),
        seller,
        shippingText,
        details: squash(firstText(document, [".x-about-this-item", '[data-testid="x-about-this-item"]']) || meta("og:description"), 1200),
        imageUrls: uniq([...imgs, meta("og:image")]).filter((u) => /^(https?:|data:image)/.test(u)).map(TK.bigImage).slice(0, 4),
        url: location.href.split("?")[0],
        listedDays: TK.listedDaysAgo(TK.spacedText(document.querySelector("main, #mainContent") || document.body).slice(0, 20000)),
      });
    },
    facebook: () => {
      // Facebook Marketplace: class names are useless, so lean on visible text + metadata.
      // A listing opened from the feed is an overlay (a dialog) over the feed, with the feed still in
      // [role=main] and the page's og: tags still the feed's; opened directly, it's the main area.
      // Only a dialog you can see: Facebook keeps hidden ones (a "Notifications" flyout) in the page.
      // A Messenger pop-up about a listing is a small dialog too: the listing is the big one.
      const dialog = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.querySelector("h1") && d.getClientRects().length && d.getBoundingClientRect().width >= 560).at(-1);
      const main = dialog || document.querySelector('[role="main"]') || document.body;
      // The current price, not the old one struck through beside it on a marked-down listing.
      // Never the struck one, even when it's the only box that is just a price.
      let priceText = TK.priceBoxes(main).find((b) => !b.struck)?.text || "";
      // No box holds the price alone: the first line that starts with one ("$250 · In stock"), still not struck.
      if (!priceText) {
        const walk = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const m = n.nodeValue.trim().match(/^(?:(?:CA|C|AU|A|NZ|US)?\$|[£€])\s?[\d,]+(\.\d\d)?\b/);
          if (m && n.parentElement && !n.parentElement.closest(".tirekick-sticker, .tirekick-marks") && !TK.isStruck(n.parentElement)) {
            priceText = m[0];
            break;
          }
        }
      }
      const imgs = [...main.querySelectorAll("img")]
        .filter((i) => /scontent|fbcdn/.test(i.src) && (i.naturalWidth || i.width) >= 200)
        .map((i) => i.src);
      const title = squash(firstText(main, ["h1"]) || (dialog ? "" : meta("og:title")), 200);
      const text = main.innerText || "";
      return withTotal({
        ...TK.cardFacts(text, title),
        site: "facebook",
        title,
        priceText,
        price: /^free$/i.test(priceText) ? 0 : TK.parseAmount(priceText),
        ...(TK.currencyOf(priceText) && { foreign: TK.currencyOf(priceText) }),
        shipping: null,
        // "Condition" then the seller's pick from Marketplace's list, on a line of its own.
        condition: text.match(/(?:^|\n)\s*Condition\s*\n\s*(New|Used\s*-\s*(?:Like new|Good|Fair))\s*(?:\n|$)/i)?.[1] || "",
        seller: "",
        shippingText: "",
        details: squash(dialog ? text : meta("og:description") || text, 2500),
        imageUrls: uniq([dialog ? "" : meta("og:image"), ...imgs]).slice(0, 4),
        url: location.href.split("?")[0],
        titleCode: TK.titleCode(title),
        offSite: TK.offSite(text),
        sellerJoined: TK.joinedYear(text),
        listedDays: TK.listedDaysAgo(text),
      });
    },
  };
  // Craigslist's post page: the title bar (#titletextonly, .price, the place in brackets), the body, and the
  // attribute boxes ("condition: like new", "make / manufacturer: Nintendo"). No seller ratings.
  // "posted: 3 days ago", with the moment in its datetime
  const clPosted = (el) => {
    if (!el) return null;
    const said = TK.listedDaysAgo(`listed ${el.textContent.trim()}`);
    const at = Date.parse(el.getAttribute("datetime"));
    return said ?? (at <= Date.now() ? Math.floor((Date.now() - at) / 864e5) : null);
  };
  TK.ITEM_READERS.craigslist = () => {
    const title = squash(firstText(document, ["#titletextonly", ".postingtitletext"]) || meta("og:title"), 200);
    const priceText = squash(firstText(document, [".postingtitletext .price", ".price"]), 40);
    const bodyEl = document.querySelector("#postingbody");
    const body = squash((bodyEl ? TK.spacedText(bodyEl) : meta("og:description")).replace(/^\s*QR Code Link to This Post\s*/i, ""), 2500);
    const attrs = [...document.querySelectorAll(".attrgroup .attr, .attrgroup span")].map((el) => squash(el.textContent, 120)).filter(Boolean);
    const condition = attrs.map((a) => a.match(/^condition:?\s*(.+)$/i)?.[1]).find(Boolean) || "";
    const imgs = [...document.querySelectorAll("#thumbs a[href], .gallery img, .swipe img, .slide img")].map((el) => el.getAttribute("href") || el.getAttribute("src") || "");
    const text = `${title}\n${body}\n${attrs.join("\n")}`;
    return withTotal({
      ...TK.cardFacts(text, title),
      site: "craigslist",
      title,
      priceText,
      price: TK.clPrice(priceText),
      shipping: null,
      condition,
      seller: "",
      shippingText: "",
      details: squash([body, ...uniq(attrs)].join(" \u00b7 "), 2500),
      imageUrls: uniq([...imgs, meta("og:image")]).filter((u) => /^https:\/\/images\.craigslist\.org\//.test(u)).slice(0, 4),
      url: location.href.split(/[?#]/)[0],
      offSite: TK.offSite(text, "craigslist"),
      listedDays: clPosted(document.querySelector(".postinginfos time[datetime]")),
    });
  };
  TK.extractItem = () => (TK.ITEM_READERS[TK.currentSite()] || TK.ITEM_READERS.facebook)();

  // A short search phrase for the sold-price comparison, taken from a listing title. Condition and
  // fault words ("for parts", "untested", "blinking red light") would skew the sold search, so they go.
  const NOISE =
    /\b(for parts( or repair| only)?|not working|non[- ]?working|untested|tested|works?|working|broken|as[- ]is|read( description)?|please read|parts|repair|faulty|damaged|no power|powers on|blinking( red)?( light)?|red light|cracked|(great|good|nice) condition|great|good|nice|clean|excellent|mint|rare|vintage|lot|bundle|free shipping|fast shipping|l@@k|wow)\b/gi;
  // On Facebook a trailing code ("... U2X503") would only make the sold search come back empty.
  TK.titleToQuery = (title) =>
    (title || "")
      .slice(0, TK.site()?.titleCodes && TK.titleCode(title) ? -TK.titleCode(title).length : undefined)
      .replace(NOISE, " ")
      .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
      .split(/\s+/)
      .map((w) => w.replace(/^[-.]+|[-.]+$/g, "")) // keep "PSP-3001", drop a lone "-" (eBay reads it as "exclude")
      .filter((w) => w && !/^w$/i.test(w))
      .slice(0, 6)
      .join(" ");

  // ---------- pick the adapter for this page ----------

  // Every eBay page and every Marketplace page get the tab; what the panel can do depends on the page.
  TK.currentSite = () => Sites.here(location)?.id ?? null;
  // This page's site entry (lib/sites.js), or null.
  TK.site = () => Sites.here(location);

  // "results" = search results or a category, "item" = one listing, "home" = eBay's front page,
  // "sell" = the store's form for listing something, "other" = any other eBay page (the panel still has Saved),
  // null = not ours.
  TK.pageType = () => TK.site()?.pageType(location) ?? null;

  // ---------- the store's sell form ----------
  // A field on the listing form, found by what it's called rather than by the store's class names, which change:
  // its aria-label, a <label> around it or pointing at it, an aria-labelledby, then its name. `names` are the
  // field's names in lower case ("title"); the first field whose own name is one of them wins.
  TK.formField = (names, doc = document) => {
    const want = (t) => names.includes(String(t || "").replace(/\s+/g, " ").trim().toLowerCase());
    const fields = [...doc.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]), textarea")];
    const textOf = (id) => id.split(/\s+/).map((x) => doc.getElementById(x)?.textContent || "").join(" ");
    for (const f of fields) {
      if (want(f.getAttribute("aria-label")) || want(f.getAttribute("placeholder"))) return f;
      const lab = f.closest("label") || (f.id ? doc.querySelector(`label[for="${CSS.escape(f.id)}"]`) : null);
      // A label that wraps the field also holds the field's text: its first line is the name
      if (lab && (want(lab.textContent) || want(lab.querySelector("span")?.textContent))) return f;
      if (f.getAttribute("aria-labelledby") && want(textOf(f.getAttribute("aria-labelledby")))) return f;
    }
    return fields.find((f) => want(f.name)) || null;
  };
  // What the form says about the thing beyond its title, price and description (eBay fills these in itself:
  // brand, model, storage, category): each field's name and what's in it, by its label as TK.formField finds them.
  // A select gives its chosen option's text. [[name, value], …], at most 40, empty ones left out.
  const FORM_OWN = /^(title|item title|listing title|price|item price|buy it now price|buy it now|starting price|description|item description|location|zip code|zip|postal code|item location|search)$/;
  TK.formDetails = (doc = document) => {
    const out = [];
    const clean = (t) => String(t || "").replace(/\s+/g, " ").trim();
    const nameOf = (f) => {
      const lab = f.closest("label") || (f.id ? doc.querySelector(`label[for="${CSS.escape(f.id)}"]`) : null);
      const by = f.getAttribute("aria-labelledby");
      return clean(f.getAttribute("aria-label")) || clean(lab?.querySelector("span")?.textContent || lab?.textContent) || (by ? clean(by.split(/\s+/).map((x) => doc.getElementById(x)?.textContent || "").join(" ")) : "") || clean(f.name);
    };
    const add = (name, value) => {
      name = clean(name).slice(0, 60);
      value = clean(value).slice(0, 120);
      if (name && value && !FORM_OWN.test(name.toLowerCase()) && out.length < 40 && !out.some(([n]) => n === name)) out.push([name, value]);
    };
    // eBay's listing form (real pages, 2026-12): its category is a button (categoryId) with the path under it, and
    // each item specific is a menu button named attributes.<Name> showing the chosen value; an empty one shows none.
    const cat = doc.querySelector('button[name="categoryId"]');
    if (cat) add("Category", `${cat.textContent} ${cat.parentElement?.querySelector(".value-secondary")?.textContent || ""}`);
    for (const b of doc.querySelectorAll('button[name^="attributes."]')) add(b.name.slice(11), b.querySelector(".se-expand-button__button-text")?.textContent);
    for (const f of doc.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=password]), select, textarea")) {
      add(nameOf(f), f.tagName === "SELECT" ? f.selectedOptions?.[0]?.textContent : f.value);
    }
    return out;
  };
  // Whether typing into a box shows on the form: a box the page hides (eBay keeps its description's HTML in a hidden
  // box behind its own editor) is left alone, and its text is copied for you to paste instead.
  TK.plainBox = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  // The photos put on the form so far: the store's own image addresses or the page's own previews (blob:), in order.
  // eBay's form shows them as background pictures (uploader-thumbnails-ux__image, small sizes); those ask for eBay's
  // 1600-pixel size ($_57) instead.
  TK.formPhotos = (doc = document) => {
    const hosts = TK.site()?.imageHosts;
    const seen = new Set();
    const bg = [...doc.querySelectorAll('[style*="background-image"]')].map((e) => /url\(["']?([^"')]+)["']?\)/.exec(e.getAttribute("style") || "")?.[1] || "");
    return [...[...doc.querySelectorAll("img")].map((i) => i.currentSrc || i.src), ...bg]
      .map((u) => (/^https:\/\/i\.ebayimg\.com\//.test(u) ? u.replace(/\$_\d+\./, "$_57.") : u))
      .filter((u) => {
        if (!u || seen.has(u)) return false;
        seen.add(u);
        if (u.startsWith("blob:")) return true;
        try {
          return !!hosts && hosts.test(new URL(u).hostname);
        } catch {
          return false;
        }
      })
      .slice(0, 8);
  };
  // Types a value into a form field the way typing would, so the store's own page code (React on both stores) sees
  // it: the browser's own value setter, then input and change events. Only ever on your press.
  TK.fillField = (el, value) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  // The words of the title typed on the sell form, "" if there's none yet.
  TK.sellTitle = (doc = document) => String(TK.formField(["title", "item title", "listing title"], doc)?.value || "").replace(/\s+/g, " ").trim().slice(0, 200);

  // Each site's card reader, by site id: a new site adds its own here.
  TK.READERS = { ebay: (root) => TK.extractEbay(root), facebook: (root) => TK.extractFacebook(root), craigslist: (root) => TK.extractCraigslist(root) };
  TK.extract = () => {
    const read = TK.READERS[TK.currentSite()];
    const items = read ? read() : [];
    return items.map((it, i) => ({ ...it, id: i + 1 }));
  };

  TK.detectQuery = () => {
    if (TK.pageType() === "item") return TK.titleToQuery(TK.extractItem().title);
    return TK.site()?.queryOf(location) ?? "";
  };

  // The address for a suggested search, per site (a new site adds its own). The search words go in the
  // URL, which is sturdier than typing into the page's own search box. Price cap and sort are best-effort.
  TK.SEARCH_BUILDERS = {
    ebay: ({ query, maxPrice, newest }) => {
      const u = new URL("https://www.ebay.com/sch/i.html");
      u.searchParams.set("_nkw", query);
      if (maxPrice > 0) u.searchParams.set("_udhi", String(maxPrice));
      if (newest) u.searchParams.set("_sop", "10");
      return u.href;
    },
    facebook: ({ query, maxPrice, newest }) => {
      // Facebook search has no operators: drop minus terms, quotes and brackets so they aren't searched literally.
      query = query.replace(/(^|\s)-\S+/g, " ").replace(/["()]/g, "").replace(/\s+/g, " ").trim();
      const u = new URL(location.href); // keeps the city/location part of the Marketplace address
      u.search = "";
      if (!/\/search\/?$/.test(u.pathname)) u.pathname = "/marketplace/search";
      u.searchParams.set("query", query);
      if (maxPrice > 0) u.searchParams.set("maxPrice", String(maxPrice));
      if (newest) u.searchParams.set("sortBy", "creation_time_descend");
      return u.href;
    },
  };
  // Craigslist: the city you're on (www.craigslist.org/search/area/<city>, or a city's own host), everything for sale;
  // its search reads words and "-word" only.
  TK.SEARCH_BUILDERS.craigslist = ({ query, maxPrice, newest }) => {
    const area = location.pathname.match(/^\/search\/area\/[^/]+/)?.[0];
    const u = new URL(area || "/search/sss", location.origin);
    if (area) u.searchParams.set("cat", "sss");
    u.searchParams.set("query", query.replace(/["()]/g, "").replace(/\s+/g, " ").trim());
    if (maxPrice > 0) u.searchParams.set("max_price", String(Math.ceil(maxPrice)));
    if (newest) u.searchParams.set("sort", "date");
    return u.href;
  };
  TK.searchUrl = (opts) => (TK.SEARCH_BUILDERS[TK.currentSite()] || TK.SEARCH_BUILDERS.facebook)(opts);

  // ---------- market reference from eBay sold listings ----------

  const quantile = (sorted, q) => {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  };

  // eBay's condition filter: 3000 = used, 7000 = for parts or not working. "" = any condition.
  TK.SOLD_CONDITION = { used: "3000", parts: "7000", any: "" };
  TK.soldUrl = (query, condition = "") => {
    const u = new URL("https://www.ebay.com/sch/i.html");
    u.searchParams.set("_nkw", query);
    u.searchParams.set("LH_Sold", "1");
    u.searchParams.set("LH_Complete", "1");
    u.searchParams.set("_ipg", "60");
    u.searchParams.set("_sop", "13"); // most recently ended first: today's prices, not last season's
    if (condition) u.searchParams.set("LH_ItemCondition", condition);
    return u.href;
  };

  // Median of what buyers paid (price + shipping when the card shows it), plus the few sales
  // closest to the median so you can see what the number is made of. Only sales that are the thing
  // itself count:
  //  - "Best offer accepted": the card shows the asking price, not what was paid (always lower), so
  //    those would pull the median up. Left out.
  //  - lots and bundles: not one item's price.
  //  - for parts, not working, as is (when looking at working ones): sellers often list these under
  //    "used" anyway.
  //  - titles missing a model number from the search ("k1000", "ps2"): eBay matches loosely.
  //  - outliers: far outside the rest (a box alone, a mint boxed kit), by Tukey's fences on log prices,
  //    never nearer than 2.5x the median.
  // confidence says how far to trust the number: "good" (15+ sales, middle half within 2x),
  // "fair" (8+, within 3x), else "rough". ship: what buyers paid for shipping when they paid it (median),
  // a fair guess at what sending one on would cost you.
  const PARTSY = /\b(for parts|parts only|not working|non[- ]?working|doesn'?t work|does not work|as[- ]is|broken|untested|for repair|faulty|spares)\b/i;
  const alnum = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  // What a sold-price summary left out, as phrases for "Left out: …" (the panel and the hub page).
  TK.leftOutSold = (d) =>
    d
      ? [
          d.offers && `${d.offers} best-offer ${d.offers === 1 ? "sale" : "sales"} (the real price isn't shown)`,
          d.lots && `${d.lots} ${d.lots === 1 ? "lot" : "lots"}`,
          d.parts && `${d.parts} for parts`,
          d.unrelated && `${d.unrelated} without the model number`,
          d.outliers && `${d.outliers} far-off ${d.outliers === 1 ? "price" : "prices"}`,
          d.foreign && `${d.foreign} in another currency`,
          d.ranges && `${d.ranges} with a price range`,
        ].filter(Boolean)
      : [];
  TK.summarizeSold = (html, { query = "", condition = "" } = {}) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const read = TK.extractEbay(doc, { strict: true });
    const dropped = { offers: 0, lots: 0, parts: 0, unrelated: 0, outliers: 0, foreign: 0, ranges: 0 };
    // Another currency (no US price given) and price ranges (which version sold isn't shown) say nothing
    // reliable about what one sold for.
    const all = read.filter((it) => {
      const why = TK.foreignCurrency(it.priceText) && it.price == null ? "foreign" : TK.isPriceRange(it.priceText) ? "ranges" : "";
      if (why) dropped[why]++;
      return !why && it.total != null && it.total > 0;
    });
    // Model numbers in the search must be in the title: tokens with a digit and a letter, or 3+ digits.
    const codes = query.split(/\s+/).filter((w) => (/\d/.test(w) && /[a-z]/i.test(w)) || /^\d{3,}$/.test(w)).map(alnum).filter((w) => w.length >= 2);
    let sales = all.filter((it) => {
      const why = /best offer accepted/i.test(it.el?.textContent || it.raw || "") ? "offers" : it.lot ? "lots" : condition !== "parts" && PARTSY.test(it.title) ? "parts" : codes.length && !codes.every((c) => alnum(it.title).includes(c)) ? "unrelated" : "";
      if (why) dropped[why]++;
      return !why;
    });
    if (sales.length >= 8) {
      const logs = sales.map((it) => Math.log(it.total)).sort((a, b) => a - b);
      const q1 = quantile(logs, 0.25);
      const q3 = quantile(logs, 0.75);
      // Never closer than 2.5x either side of the median: when prices cluster tightly, the fences alone
      // would throw out ordinary sales.
      const mid = quantile(logs, 0.5);
      const lo = Math.min(q1 - 1.5 * (q3 - q1), mid - Math.log(2.5));
      const hi = Math.max(q3 + 1.5 * (q3 - q1), mid + Math.log(2.5));
      const kept = sales.filter((it) => Math.log(it.total) >= lo && Math.log(it.total) <= hi);
      dropped.outliers = sales.length - kept.length;
      sales = kept;
    }
    if (sales.length < 5) return null; // too few sales to trust
    const out = { ...TK.soldStats(sales), dropped, currency: "$" };
    const variants = TK.soldVariants(sales, query);
    return variants ? { ...out, variants } : out;
  };
  // The numbers for a set of sales ({ title, total, shipping?, url? }): median, spread, confidence, the typical
  // shipping and the five sales closest to the median.
  TK.soldStats = (sales) => {
    const totals = sales.map((it) => it.total).sort((a, b) => a - b);
    const r = (n) => Math.round(n);
    const median = quantile(totals, 0.5);
    const p25 = quantile(totals, 0.25);
    const p75 = quantile(totals, 0.75);
    const spread = p25 > 0 ? p75 / p25 : Infinity;
    const confidence = totals.length >= 15 && spread <= 2 ? "good" : totals.length >= 8 && spread <= 3 ? "fair" : "rough";
    const ships = sales.map((it) => it.shipping).filter((x) => x > 0).sort((a, b) => a - b);
    const samples = [...sales]
      .sort((a, b) => Math.abs(a.total - median) - Math.abs(b.total - median))
      .slice(0, 5)
      .sort((a, b) => a.total - b.total)
      .map((it) => ({ title: it.title, total: it.total, url: it.url }));
    return { n: totals.length, median: r(median), p10: r(quantile(totals, 0.1)), p25: r(p25), p75: r(p75), confidence, ship: ships.length >= 3 ? r(quantile(ships, 0.5)) : null, samples };
  };
  // A search that names no version ("nintendo switch", "iphone 13", "airpods pro") gets them all in its sales: Lites
  // at $95 beside OLEDs at $250, 128GB phones beside 512GB ones. Each kind of sale (TKRules.variantGroups: a tier, a
  // generation, a size, or a mix) with enough sales to trust (8+ not too spread out, or 5+ close together) gets its own numbers, so a
  // listing is compared with its own kind (TKRules.forVariant). _same: labels that are the thing itself (the search
  // names them, or most sales do). null when no kind stands apart from the whole.
  TK.VARIANT_MIN = 5;
  TK.VARIANT_TIGHT = 1.5; // the middle half within 1.5x, for a kind with fewer than 8 sales
  TK.soldVariants = (sales, query = "") => {
    const R = window.TKRules;
    if (!R?.variantGroups) return null;
    const { same, groups } = R.variantGroups(sales, query);
    const pick = ({ samples, ship, ...st }) => st; // what a card needs; keeps the cache entry small
    const out = {};
    // The more general groups first: one with the same sales as a group already kept ("/gen 2/*" when every plain
    // one is a V2) adds nothing.
    const kept = new Set();
    const wild = (p) => p.split("*").length;
    for (const [p, list] of Object.entries(groups).sort((a, b) => wild(b[0]) - wild(a[0]))) {
      if (list.length === sales.length || list.length < TK.VARIANT_MIN) continue; // the whole market, or too few
      const members = list.map((it) => sales.indexOf(it)).join(",");
      if (kept.has(members)) continue;
      kept.add(members);
      const st = TK.soldStats(list);
      // 5 to 7 of a kind count when they agree: one lookup has 60 sales at most, and after best offers, lots and
      // parts a version often has only that many. Six Lites at $88 to $102 say more than a mix at $200.
      if (st.n < 8 && st.p25 > 0 && st.p75 / st.p25 <= TK.VARIANT_TIGHT) st.confidence = "fair";
      if (st.confidence !== "rough") out[p] = pick(st);
    }
    if (!Object.keys(out).length) return null;
    if (same.length) out._same = same;
    return out;
  };
})();
