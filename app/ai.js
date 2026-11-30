// Your own AI on the phone (optional, off until you paste a Claude API key): a price estimate for something you're
// selling, and the words for it from a photo. This is the only file in the phone app that sends anything, and only
// to api.anthropic.com (the page's content policy allows nothing else), only when you press a button. The key is
// kept in this browser's storage and never goes in a saved copy. Plan: docs/ROADMAP.md, Brief 9, "Phones", step 2b.
//
// A website can't read eBay's sold listings, so the estimate is the AI's own idea of the price, always labeled as an
// estimate with one tap to the real sales to check it (dabloonery, 2026-11-30). Photos only ever give words.
(() => {
  const API = "https://api.anthropic.com/v1/messages";
  const MODEL = "claude-sonnet-5-5";
  const KEY = "tirekick.ai";

  const getKey = () => {
    try {
      const k = JSON.parse(localStorage.getItem(KEY) || "null")?.key;
      return typeof k === "string" && /^sk-ant-[\w-]{10,}$/.test(k) ? k : "";
    } catch {
      return "";
    }
  };
  const setKey = (k) => {
    try {
      if (k) localStorage.setItem(KEY, JSON.stringify({ key: k }));
      else localStorage.removeItem(KEY);
      return true;
    } catch {
      return false;
    }
  };

  async function ask(content, schema, maxTokens) {
    const key = getKey();
    if (!key) throw new Error("Add your Claude API key under Your AI first.");
    const body = { model: MODEL, max_tokens: maxTokens, messages: [{ role: "user", content }], output_config: { effort: "low", format: { type: "json_schema", schema } }, fallbacks: "default" };
    let res;
    try {
      res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true", "anthropic-beta": "server-side-fallback-2026-07-01" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout?.(90000),
      });
    } catch (e) {
      throw new Error(e?.name === "TimeoutError" ? "Your AI took too long. Try again." : "Can't reach your AI. Check your connection.");
    }
    if (res.status === 401) throw new Error("Your AI didn't accept that key. Check it under Your AI.");
    if (res.status === 429) throw new Error("Your AI needs a short break. Try again in a minute.");
    if (res.status === 529 || res.status >= 500) throw new Error("Your AI is busy right now. Try again in a minute.");
    if (!res.ok) {
      const msg = (await res.json().catch(() => null))?.error?.message || "";
      throw new Error(/credit balance|billing/i.test(msg) ? "Your Claude account is out of credit." : `Your AI said no (${res.status}).`);
    }
    const data = await res.json().catch(() => null);
    if (data?.stop_reason === "refusal") throw new Error("Your AI wouldn't answer that one.");
    const text = (data?.content || []).filter((b) => b?.type === "text").map((b) => b.text).join("");
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Your AI's answer couldn't be read. Try again.");
    }
  }

  const PRICE_SCHEMA = {
    type: "object",
    properties: { low: { type: "number" }, typical: { type: "number" }, high: { type: "number" }, sure: { type: "string", enum: ["yes", "partly", "no"] }, why: { type: "string" } },
    required: ["low", "typical", "high", "sure", "why"],
    additionalProperties: false,
  };
  const pricePrompt = (q) => `Someone in the US is selling this, used, and wants to know what it typically sells for on eBay (sold listings, not asking prices), in US dollars, before shipping:
"${q}"
typical: your best estimate of the middle sold price; low and high: the usual range of sold prices.
sure: yes = a common item whose sold prices you know well; partly = you know the kind of thing but not this exact version, or prices vary a lot; no = can't tell what it is, or you don't know its prices (then give 0 for all three).
why: one short sentence on what the price depends on most (e.g. storage size, working or not, the lens). Don't mention being an AI.`;

  // A price estimate. null when your AI doesn't know it.
  async function estimate(q) {
    const p = await ask([{ type: "text", text: pricePrompt(String(q).slice(0, 200)) }], PRICE_SCHEMA, 2000);
    const n = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e6 ? Math.round(v) : 0);
    const typical = n(p?.typical);
    if (!typical || p?.sure === "no") return null;
    const low = Math.min(n(p.low) || typical, typical), high = Math.max(n(p.high) || typical, typical);
    return { low, typical, high, sure: p.sure === "yes" ? "yes" : "partly", why: String(p.why || "").replace(/\s+/g, " ").trim().slice(0, 200) };
  }

  // Same words as From a photo on Tirekick's page (background.js NAME_PROMPT): never a price.
  const NAME_SCHEMA = {
    type: "object",
    properties: { name: { type: "string" }, details: { type: "array", items: { type: "string" } }, sure: { type: "string", enum: ["yes", "partly", "no"] } },
    required: ["name", "details", "sure"],
    additionalProperties: false,
  };
  const NAME_PROMPT = `Someone wants to sell the thing in this photo and needs to look up what it sold for on eBay.
name: the words to search for it, as a seller would title it: brand, model and the one or two specs that change the price (e.g. "Pentax K1000 35mm film camera", "iPhone 13 128GB"). Only what you can see or read in the photo (labels, logos, model numbers); if the brand or model can't be seen, the plain kind of thing (e.g. "film camera"). No price, no condition words, at most 10 words.
details: up to 4 short things a buyer would ask that the photo shows or can't show (e.g. "lens included", "storage size not visible", "scratches on the case").
sure: yes = the brand and model are readable in the photo; partly = the kind of thing is clear but not the exact model; no = can't tell what it is.
Never give or estimate a price.`;
  async function nameFromPhoto(dataUrl) {
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || "");
    if (!m) throw new Error("That photo couldn't be read.");
    const p = await ask([{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: m[1] } }, { type: "text", text: NAME_PROMPT }], NAME_SCHEMA, 2000);
    return self.TKShared.photoName(p);
  }

  self.TKPhoneAI = { getKey, setKey, estimate, nameFromPhoto };
})();
