// The look, in one place: colors for both themes, the type, the score tire and the verdict glyphs.
// The on-page panel, the tags on listing cards and the settings page all read from here, so a color
// or shape changes once. No page access and no network.
//
// Token names are the ones the CSS already uses (--paper, --ink, --v-great ...); add new ones here
// first, then use them. Every text pair was measured: 4.5:1 or better, control borders 3:1 or better.

(() => {
  const T = (self.TKTheme ||= {});

  const NAVY = "#1A2B4C";
  const ORANGE = "#FF8F3A";
  const CREAM = "#FFF3E8";
  T.NAVY = NAVY;
  T.ORANGE = ORANGE;
  T.CREAM = CREAM;

  // dot-*: the score's fill. v-*: the verdict as text on the panel. good-/warn-/new-: chip fill and text.
  // Dark is a quiet slate navy ("the navy can be more subtle", 0.40.0) with an orange main button and bright
  // verdict colors: color is a cue, so it stays. Light keeps the same hues, calmer, and the same orange main
  // button (2026-10-15: one look in both themes).
  T.palette = {
    dark: {
      "color-scheme": "dark",
      paper: "#1C2433", "paper-2": "#161D29", raise: "#232D3F", ink: "#EDF0F5", "on-ink": "#1C2433", muted: "#A8B1C2", rule: "#2D3749", line: "#7B869A",
      accent: ORANGE, "on-accent": NAVY, btn: ORANGE, "on-btn": NAVY, danger: "#FF8A80", tire: ORANGE, wheel: CREAM, badge: "#FFFFFF", "on-badge": NAVY,
      "v-great": "#5FE39A", "v-good": "#C3EA6E", "v-fair": "#FFE16B", "v-pass": "#A9B5CB", "v-suspicious": "#FF8A80", "on-v": NAVY,
      "dot-great": "#3BDB7E", "dot-good": "#B6E35A", "dot-fair": "#FFE04A", "dot-pass": "#7D8BA6", "dot-suspicious": "#FF6A5E",
      "good-bg": "#3BDB7E", "good-fg": NAVY, "warn-bg": "#FF8A80", "warn-fg": NAVY, "new-bg": ORANGE, "new-fg": NAVY,
      shadow: "0 0 0 1px rgba(255,255,255,.04), 0 18px 44px -12px rgba(5,10,25,.75)",
    },
    light: {
      "color-scheme": "light",
      paper: "#FFFFFF", "paper-2": "#F4F6F9", raise: "#FFFFFF", ink: NAVY, "on-ink": "#FFFFFF", muted: "#5B6780", rule: "#E3E8F0", line: "#7A879E",
      accent: "#B04E0E", "on-accent": "#FFFFFF", btn: ORANGE, "on-btn": NAVY, danger: "#B42318", tire: NAVY, wheel: ORANGE, badge: NAVY, "on-badge": "#FFFFFF",
      "v-great": "#12703C", "v-good": "#4D6B05", "v-fair": "#7D5C00", "v-pass": "#5B6780", "v-suspicious": "#B42318", "on-v": "#FFFFFF",
      "dot-great": "#7CD3A2", "dot-good": "#C2DC86", "dot-fair": "#F2D472", "dot-pass": "#AEB8C9", "dot-suspicious": "#F28B81",
      "good-bg": "#E2F4E9", "good-fg": "#12703C", "warn-bg": "#FCE6E3", "warn-fg": "#B42318", "new-bg": "#FFEBDB", "new-fg": "#A8480B",
      shadow: "0 1px 2px rgba(26,43,76,.06), 0 18px 44px -14px rgba(26,43,76,.32)",
    },
  };

  // "--paper:#fff; --ink:...;" for one theme. prefix renames the custom properties (the card tags use --tk-*
  // for their own tokens, but keep the verdict and dot names), and pick limits which tokens are written.
  T.vars = (theme, { prefix = "--", keep = /^(v-|dot-|on-v$)/, pick } = {}) =>
    Object.entries(T.palette[theme])
      .filter(([k]) => !pick || pick.includes(k))
      .map(([k, v]) => (k === "color-scheme" ? `color-scheme:${v};` : `${keep.test(k) ? "--" : prefix}${k}:${v};`))
      .join(" ");

  // ---------- type ----------
  // One family, Bricolage Grotesque (bundled, OFL), registered twice from the same file: "TK Sans" for
  // everything you read and operate, "TK Display" for the wordmark, headings, scores and prices. The
  // display face is fixed at 85% width and at least weight 700, so the existing `font:600 ... var(--display)`
  // rules pick it up without each one setting width.
  T.FONT_FILE = "bricolage-grotesque.woff2";
  T.FONTS = [
    ["TK Sans", { weight: "200 800", stretch: "100%" }],
    ["TK Display", { weight: "700 800", stretch: "85%" }],
  ];
  T.UI = `"TK Sans", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Cantarell, sans-serif`;
  T.DISPLAY = `"TK Display", "Arial Narrow", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;

  // ---------- the score tire ----------
  // A score is a tire seen from the front (dabloonery's pick, 2026-12-25): a dark ring around the verdict's color with
  // 20 rounded chevrons, one per 5 points, lit up to the score. The worn part is smooth: a full ring of tread is a
  // great deal, a bald one isn't. It's the same drawing at every size (a simpler cut with 10 chevrons was tried and
  // looked worse). The chevrons are a CSS mask over a conic gradient.
  const svg = (body, vb = 100) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}">${body}</svg>`)}")`;
  const at = (r, a) => `${(50 + r * Math.sin((a * Math.PI) / 180)).toFixed(2)} ${(50 - r * Math.cos((a * Math.PI) / 180)).toFixed(2)}`;
  // n chevrons between radius r1 and r2, bent round the rim and pointing clockwise. point: how far the tip leads, thick: how thick, in degrees.
  // soft: a stroke with round joins, in the same color, that rounds every corner. The shape is drawn that much smaller to make room.
  T.tire = (n, r1, r2, point, thick, soft) => {
    const step = 360 / n, mid = (r1 + r2) / 2;
    const d = Array.from({ length: n }, (_, i) => {
      const a = i * step + (step - thick - point) / 2;
      return `M${at(r2, a)}L${at(mid, a + point)}L${at(r1, a)}L${at(r1, a + thick)}L${at(mid, a + point + thick)}L${at(r2, a + thick)}Z`;
    }).join("");
    return svg(`<path d="${d}" stroke="#000" stroke-width="${soft}" stroke-linejoin="round"/>`);
  };
  T.TREAD_MARKS = 20;
  T.TIRE = T.tire(T.TREAD_MARKS, 37.6, 46.4, 6.4, 5.2, 2.8);
  // Chevrons to light for a score: one per 5 points, rounded.
  T.lit = (score) => Math.round((Math.max(0, Math.min(100, Number(score) || 0)) / 100) * T.TREAD_MARKS);

  // ---------- verdict glyphs ----------
  // The second cue beside color: two arrows up, one up, level, down, a warning sign. Masks, so they take the text color.
  const G = {
    great: '<path d="M3 8.5l4-4 4 4M3 12.5l4-4 4 4"/>',
    good: '<path d="M3 9.5l4-4 4 4"/>',
    fair: '<path d="M3 5.5h8M3 9.5h8"/>',
    pass: '<path d="M3 5l4 4 4-4"/>',
    suspicious: '<path d="M7 2.5l5.5 9.5h-11z"/><path d="M7 6.5v2.4M7 10.6v.1"/>',
  };
  T.GLYPH = Object.fromEntries(
    Object.entries(G).map(([v, d]) => [v, svg(`<g fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</g>`, 14)])
  );

  // CSS for glyphs before a verdict word. `sel` is the word's selector; its verdict comes from the
  // nearest [data-v] (the element itself or an ancestor).
  T.glyphCss = (sel) =>
    `${sel}::before { content:""; display:inline-block; width:.85em; height:.85em; margin-right:.3em; vertical-align:-.06em; background:currentColor;
      -webkit-mask:var(--glyph) center/contain no-repeat; mask:var(--glyph) center/contain no-repeat; }
    ` +
    Object.keys(G)
      .map((v) => `[data-v="${v}"]${sel}::before, [data-v="${v}"] ${sel}::before { --glyph:${T.GLYPH[v]}; }`)
      .join("\n");

  // ---------- the score ----------
  // `sel` is the score's element (it holds the number in its first child); it needs --lit from T.lit(score) and a
  // [data-v] on itself or an ancestor. The verdict's color, the tire around it, its lit chevrons, then the number.
  // Skip is a gray, hollow tire so it recedes; Likely scam is nearly bald and carries a "!" badge nothing else has:
  // navy on light, white on dark, so its circle shows on either.
  // (--face is also the plain background color, so a contrast check can read what's behind the number.)
  T.dotCss = (sel, { paper = "var(--paper)", muted = "var(--muted)", badge = "var(--badge)", onBadge = "var(--on-badge)" } = {}) => `
    ${sel} { --d:var(--dot-fair); --face:var(--d); --rubber:color-mix(in srgb, ${muted} 32%, ${NAVY}); --lit:0; position:relative; border-radius:50%;
      background:var(--face) radial-gradient(closest-side, var(--face) 67%, var(--rubber) 69%); color:${NAVY}; }
    ${["great", "good", "fair", "pass", "suspicious"].map((v) => `[data-v="${v}"]${sel}, [data-v="${v}"] ${sel} { --d:var(--dot-${v}); }`).join(" ")}
    ${sel}::before { content:""; position:absolute; inset:0; pointer-events:none; background:conic-gradient(var(--d) calc(var(--lit) * ${360 / T.TREAD_MARKS}deg), transparent 0);
      -webkit-mask:${T.TIRE} center/100% 100% no-repeat; mask:${T.TIRE} center/100% 100% no-repeat; }
    ${sel} > * { position:relative; }
    [data-v="pass"]${sel}, [data-v="pass"] ${sel} { --face:${paper}; --rubber:var(--d); color:${muted}; }
    [data-v="pass"]${sel}::before, [data-v="pass"] ${sel}::before { --d:${paper}; }
    [data-v="suspicious"]${sel}::after, [data-v="suspicious"] ${sel}::after { content:"!"; position:absolute; top:-3px; right:-3px; width:15px; height:15px; border-radius:50%;
      background:${badge}; color:${onBadge}; box-shadow:0 0 0 2px ${paper}; font:800 11px/15px ${T.UI}; text-align:center; }
    @media (forced-colors: active) { ${sel} { background:none; border:2px solid CanvasText; } ${sel}::before { display:none; } }`;

  // ---------- the logo ----------
  // A tire seen at an angle: Phosphor's "tire" icon (MIT, phosphoricons.com; see NOTICE), adapted for Tirekick 1.0
  // (dabloonery picked it on 2026-12-25): the ground trail is removed and the wheel is filled cream. At toolbar size
  // (16-20px) a simpler cut is used: solid tread with two chevrons and a plain hub, so it stays clear.
  // The whole mark for a tire centered at (c, c) whose outline is r tall from the center, sized for how big it will
  // be shown. fg is the tire; the holes in the drawing show whatever is behind it, and bg draws the small cut's
  // chevrons. The toolbar and store icons are a navy tire on an orange tile (scripts/icons.mjs, the dabloonery icon
  // family); inside Tirekick the tire stands alone, see T.bareMark.
  const TIRE = "M152,128c0-22.09,7.16-40,16-40s16,17.91,16,40-7.16,40-16,40S152,150.09,152,128ZM92,236c-18.5,0-35.3-12.22-47.32-34.4C33.92,181.74,28,155.6,28,128s5.92-53.74,16.68-73.6C56.7,32.22,73.5,20,92,20h72c18.5,0,35.3,12.22,47.32,34.4C222.08,74.26,228,100.4,228,128s-5.92,53.74-16.68,73.6c-12.02,22.18-28.82,34.4-47.32,34.4ZM164,44c-18.92,0-40,34.5-40,84s21.08,84,40,84,40-34.5,40-84S182.92,44,164,44ZM54.33,155.59,73,142.24a12,12,0,0,1,13.94,0l14.66,10.46A186.77,186.77,0,0,1,100,128c0-3.61.11-7.2.31-10.75L80,102.75,52.09,122.68C52,124.44,52,126.21,52,128A160.1,160.1,0,0,0,54.33,155.59ZM56.54,90,73,78.24a12,12,0,0,1,13.94,0l16.91,12.07a134.79,134.79,0,0,1,12.8-35.91A95.07,95.07,0,0,1,123.19,44H92C78.44,44,63.77,61.73,56.54,90ZM92,212h31.19a95.07,95.07,0,0,1-6.51-10.4,115.79,115.79,0,0,1-6-12.91L80,166.75,61.14,180.22C69,200.08,80.88,212,92,212Z";
  const TIRE_SMALL = "M92,236c-18.5,0-35.3-12.22-47.32-34.4C33.92,181.74,28,155.6,28,128s5.92-53.74,16.68-73.6C56.7,32.22,73.5,20,92,20h72c18.5,0,35.3,12.22,47.32,34.4C222.08,74.26,228,100.4,228,128s-5.92,53.74-16.68,73.6c-12.02,22.18-28.82,34.4-47.32,34.4ZM164,44c-18.92,0-40,34.5-40,84s21.08,84,40,84,40-34.5,40-84S182.92,44,164,44Z";
  T.logoMark = (c, r, px, fg = ORANGE, bg = NAVY, wheel = CREAM) => {
    const k = r / 108, f = (x) => (+x.toFixed(4)).toString();
    const g = `transform="translate(${f(c)} ${f(c)}) scale(${f(k)}) translate(-128 -128)"`;
    if (px <= 20) {
      return `<g ${g}><ellipse cx="164" cy="128" rx="45" ry="89" fill="${wheel}"/>` +
        `<path fill="${fg}" fill-rule="evenodd" d="${TIRE_SMALL}"/><ellipse cx="166" cy="128" rx="15" ry="36" fill="${fg}"/>` +
        `<path fill="none" stroke="${bg}" stroke-width="20" d="M44 112L77 88L110 112M44 178L77 154L110 178"/></g>`;
    }
    return `<g ${g}><ellipse cx="164" cy="128" rx="45" ry="89" fill="${wheel}"/><path fill="${fg}" d="${TIRE}"/></g>`;
  };
  // The tire with no tile behind it, for the panel, its edge tab, the Home page and settings (dabloonery, 2026-12-25).
  // It takes the theme's colors: orange with a cream wheel on dark, navy with an orange wheel on light. Fills most of a
  // vb by vb viewBox.
  T.bareMark = (vb, px) => T.logoMark(vb / 2, vb * 0.46, px, "var(--tire)", "var(--paper)", "var(--wheel)");

  // ---------- the wordmark ----------
  // "tirekick" in lowercase display type, the i's dotted with brand-orange tread dots. Built from text
  // nodes (no HTML strings). `h` is the caller's element builder.
  T.wordmark = (h, cls = "wordmark") =>
    h("span", { class: cls, role: "img", "aria-label": "Tirekick" }, "t", h("span", { class: "wm-i", "aria-hidden": "true" }, "ı"), "rek", h("span", { class: "wm-i", "aria-hidden": "true" }, "ı"), "ck");
  T.wordmarkCss = (sel) => `${sel} .wm-i { position:relative; display:inline-block; }
    ${sel} .wm-i::after { content:""; position:absolute; left:50%; top:.075em; width:.19em; height:.19em; margin-left:-.095em; border-radius:50%; background:${ORANGE}; }`;

  // The settings page asks for its tokens and fonts with <script src="../lib/theme.js" data-root data-fonts="../fonts/">.
  const me = self.document?.currentScript;
  if (me && me.hasAttribute("data-root")) {
    const st = document.createElement("style");
    const fonts = me.dataset.fonts;
    st.textContent =
      (fonts ? T.FONTS.map(([fam, d]) => `@font-face { font-family:"${fam}"; src:url("${fonts}${T.FONT_FILE}") format("woff2"); font-weight:${d.weight}; font-stretch:${d.stretch}; font-display:swap; }`).join("\n") : "") +
      `
      :root { ${T.vars("dark")} --ui:${T.UI}; --display:${T.DISPLAY}; }
      @media (prefers-color-scheme: light) { :root { ${T.vars("light")} } }
      :root[data-theme="dark"] { ${T.vars("dark")} }
      :root[data-theme="light"] { ${T.vars("light")} }`;
    document.head.append(st);
  }
})();
