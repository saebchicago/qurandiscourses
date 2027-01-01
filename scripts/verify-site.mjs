// verify-site.mjs — the automated form of the maintainer guide's §6
// "Verify before shipping" checklist, which every release previously
// walked by hand in a browser. One zero-npm-dependency script: it
// serves the repo itself (node:http), drives Chromium through the
// globally installed Playwright, and fails loudly. Playwright is a
// dev-machine tool, NOT a site or data-pipeline dependency — nothing
// this script needs ever ships.
//
// Checks (§6 numbering):
//   sitemap   every root *.html is in sitemap.xml and vice versa
//             (allowlist: embed.html, exercise-asr.html — deliberately
//             unlisted), enforcing the §4 "add a page" recipe
//   overflow  §6.1 zero horizontal overflow at 375px and 1280px
//   console   §6.2 zero console/page errors on every page — run with
//             api.alquran.cloud + cdn.islamic.network ABORTED, so the
//             offline degradation path is what's tested by default
//   links     §6.3 every internal href/src answers 200 from the local
//             server; unknown #fragments are warnings
//   features  reading-first home, save a surah offline, verse image,
//             memorization (repeat count, hide/reveal), grammar search
//             on Words, notes and pins merged from a saved copy
//   phonetabs below 768px, the tab bar (Read, Listen, Search, Menu)
//             replaces the nav row and the corner buttons; Menu holds
//             every nav link and the page tools; see the block below
//   navcurrent exactly one primary-nav link (or zero, on a page the
//             nav doesn't list) carries aria-current="page", and it is
//             the page actually open — checked against cleanPath, not
//             against nav.js's own logic
//   badges    §6.4 every data-source-ids value exists in
//             data/sources.json (hard fail), and the first badge on
//             each page opens by mouse AND Enter/Space, closes on
//             Escape
//   badgeretry a data/sources.json fetch failing on the first click
//             surfaces a toast, not silence; a retry once the network
//             recovers still opens the popover (sources.html)
//   pathribbon every study-path step's rendered Previous/Next hrefs
//             carry the step's real query params, checked against
//             data/paths.json independently of path-ribbon.js's own
//             concatenation logic
//   feedback  the footer correction form's fetch-failure fallback
//             surfaces zero page errors (index.html)
//   refretry  a data/roots-list.json fetch failing on the first root
//             popover open recovers a real count on the next open,
//             rather than staying blank forever (numbers.html)
//   provenance
//             open-questions.html's claim marks become real controls,
//             one card opens at a time, and Escape closes and returns
//             focus to the mark that opened it; plus the same page with
//             JavaScript DISABLED, where every card, source citation
//             and ribbon table fallback must still be present and
//             operable, because scripts/build-provenance.mjs renders
//             them at build time. Expected counts come from
//             data/provenance/claims.json, never typed.
//   keyboard  §6.5 the tab bar's Menu sheet at 375px (the details
//             row returns without JavaScript), dropdown menus at 1280px,
//             settings gear, Escape behavior (nav is identical on all
//             pages — check-nav-sync.mjs guards that — so interaction
//             runs on index.html and read.html only); focus-ring
//             presence is proxy-checked via computed outline/box-shadow
//             (warning level — visual appearance stays a human check)
//   palette   §6.6 every palette × light/dark actually changes the
//             body background (on index.html)
//   read      read.html specifics: with the API blocked, a previously
//             unvisited verse must degrade to the offline Arabic
//             fallback with a Try-again button; with the API stubbed
//             (fixtures in alquran.cloud v1 shape), verses render — and
//             a hostile payload planted in a fixture translation must
//             come out inert, making the §5 qdEsc invariant a permanent
//             regression test instead of a one-time audit
//   firstvisit index.html with empty storage shows the first-visit
//             flow without breaking overflow
//   a11y      hand-rolled WCAG 2.2 AA subset on the rendered DOM of
//             every page: exactly one h1 + an h2 page title (embed
//             surfaces exempt), img alt, a programmatic label on every
//             form control, no focusable content inside
//             aria-hidden="true"; heading-level skips are warnings
//             (stat-grid h4/h5 templates are the house pattern). Plus
//             a11y-contrast: every text token in every style.css
//             palette x mode block >= 4.5:1 on --bg and --card,
//             computed from the stylesheet so palette edits fail CI
//   askcorpus a fixed corpus of ~40 queries driven through the real
//             router (window.parseAsk) and, where it routes to
//             /search, the real matcher (window.qdSearch) over the
//             shipped index. Two invariants: every query containing a
//             letter or digit produces a route, and no /search route
//             comes back with zero hits. Named expectations pin
//             "juz 5", "surah 36", the theme words, and the
//             chapter-name/concept collisions ("light", "pilgrimage")
//             that must open the grouped search rather than guess
//   manifest  manifest.webmanifest's icons/screenshots exist at their
//             declared pixel sizes and every shortcut url is in scope,
//             resolves to a page, and (with a fragment) to a real id —
//             the install surface no page renders, so nothing else
//             would notice it rotting
//
// Still manual (§6.7 and friends): mixed Arabic/English reading order,
// high zoom, dark-mode visual review, focus-ring
// aesthetics, audio playback, the netlify.toml §6.10 header checks on a
// real deploy preview. --shots writes palette×theme screenshots of
// index.html to help the visual review.
//
// Run:  node scripts/verify-site.mjs
//       [--page=read.html] [--only=overflow,links,...] [--json]
//       [--live]   real network instead of abort/stub (nondeterministic)
//       [--shots]  dump palette×theme screenshots to /tmp
// Exit: 0 all checks pass · 1 failures · 2 harness problem.

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { resolveChromium, launchOptions } from "./lib/playwright.mjs";
import { startStaticServer } from "./lib/static-server.mjs";
import { cleanPath, canonicalUrl, NO_CANONICAL } from "./lib/site.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const LIVE = args.includes("--live");
const JSON_OUT = args.includes("--json");
const SHOTS = args.includes("--shots");
const ONLY = (args.find((a) => a.startsWith("--only=")) || "")
  .replace("--only=", "")
  .split(",")
  .filter(Boolean);
const PAGE_FILTER = (args.find((a) => a.startsWith("--page=")) || "").replace(
  "--page=",
  "",
);
const runCheck = (name) => !ONLY.length || ONLY.includes(name);

// ── Playwright resolution (global install, no package.json) ─────────
const chromium = await resolveChromium("verify-site");

// ── Results ─────────────────────────────────────────────────────────
const results = [];
function report(check, page, ok, detail, warn = false) {
  results.push({ check, page, ok, warn, detail });
  if (!JSON_OUT) {
    const tag = ok ? "PASS" : warn ? "WARN" : "FAIL";
    console.log(`${tag}  ${page} · ${check}${detail ? " · " + detail : ""}`);
  }
}

// ── Page set + sitemap sync ─────────────────────────────────────────
const SITEMAP_EXEMPT = new Set(["embed.html", "exercise-asr.html", "404.html"]);
const pages = readdirSync(ROOT)
  .filter((f) => f.endsWith(".html"))
  .sort();
// The sitemap lists clean paths (/read), not filenames, so both sides
// are compared in that form. cleanPath is the same function that wrote
// them (scripts/lib/site.mjs).
const sitemapLocs = new Set(
  [...readFileSync(join(ROOT, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
    m[1].replace(/^https?:\/\/[^/]+/, ""),
  ),
);
if (runCheck("sitemap") && !PAGE_FILTER) {
  const pathOf = new Map(pages.map((p) => [cleanPath(p), p]));
  for (const p of pages) {
    const loc = cleanPath(p);
    if (!sitemapLocs.has(loc) && !SITEMAP_EXEMPT.has(p)) {
      report("sitemap", p, false, `root page missing from sitemap.xml (${loc})`);
    }
    if (sitemapLocs.has(loc) && SITEMAP_EXEMPT.has(p)) {
      report("sitemap", p, false, "exempt page unexpectedly IS in sitemap.xml");
    }
  }
  for (const loc of sitemapLocs) {
    // Generated surah reference pages live one directory down.
    if (/^\/(surah|juz|root)\/[^/]+$/.test(loc) && existsSync(join(ROOT, loc.slice(1) + ".html"))) continue;
    if (!pathOf.has(loc)) {
      report("sitemap", loc, false, "sitemap entry has no file on disk");
    }
  }
  if (!results.some((r) => r.check === "sitemap")) {
    report("sitemap", "(all)", true, `${pages.length} pages ⇄ ${sitemapLocs.size} sitemap entries`);
  }
}

// ── Structured data (JSON-LD) ───────────────────────────────────────
// build-jsonld --check proves the blocks match the generator; this
// proves what the generator produced is what a consumer needs: valid
// JSON, schema.org context, and a WebPage node whose @id is the page's
// own canonical URL. A malformed block fails silently in every crawler,
// which is exactly the kind of rot that needs a loud check.
if (runCheck("jsonld") && !PAGE_FILTER) {
  const problems = [];
  let count = 0;
  for (const p of pages) {
    if (NO_CANONICAL.has(p)) continue;
    const html = readFileSync(join(ROOT, p), "utf8");
    const m = html.match(/<script type="application\/ld\+json">\n([\s\S]*?)\n\s*<\/script>/);
    if (!m) {
      problems.push(`${p}: no ld+json block`);
      continue;
    }
    count++;
    try {
      const doc = JSON.parse(m[1]);
      if (doc["@context"] !== "https://schema.org") throw new Error("bad @context");
      const webPage = (doc["@graph"] || []).find((n) => n["@type"] === "WebPage");
      if (!webPage) throw new Error("no WebPage node");
      if (webPage["@id"] !== canonicalUrl(p))
        throw new Error(`WebPage @id ${webPage["@id"]} != canonical ${canonicalUrl(p)}`);
    } catch (e) {
      problems.push(`${p}: ${e.message}`);
    }
  }
  report(
    "jsonld", "(all)", problems.length === 0,
    problems.length ? problems.slice(0, 3).join("; ") : `${count} pages parse with canonical WebPage nodes`,
  );
}

// ── Web app manifest ────────────────────────────────────────────────
// The install surface is the one part of the site no page renders, so
// nothing else would notice a shortcut pointing at a deleted page, a
// screenshot whose declared size stopped matching the file, or an icon
// that never shipped — all of which silently degrade or reject the
// install prompt rather than erroring.
if (runCheck("manifest") && !PAGE_FILTER) {
  const M = "manifest.webmanifest";
  let man;
  try {
    man = JSON.parse(readFileSync(join(ROOT, M), "utf8"));
  } catch (e) {
    report("manifest", M, false, `unparseable: ${e.message}`);
    man = null;
  }
  if (man) {
    // PNG dimensions from the IHDR chunk: 8-byte signature, 4-byte
    // length, 4-byte type, then width and height as big-endian uint32.
    const pngSize = (rel) => {
      const buf = readFileSync(join(ROOT, rel));
      if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
      return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
    };
    const images = [
      ...(man.icons || []).map((i) => ({ ...i, kind: "icon" })),
      ...(man.screenshots || []).map((s) => ({ ...s, kind: "screenshot" })),
    ];
    for (const img of images) {
      if (!existsSync(join(ROOT, img.src))) {
        report("manifest", M, false, `${img.kind} src has no file: ${img.src}`);
        continue;
      }
      const real = pngSize(img.src);
      if (img.sizes && real && img.sizes !== real) {
        report(
          "manifest",
          M,
          false,
          `${img.kind} ${img.src} declares sizes="${img.sizes}" but the file is ${real}`,
        );
      }
    }
    const scope = man.scope || "/";
    for (const sc of man.shortcuts || []) {
      const url = sc.url || "";
      if (!url.startsWith(scope)) {
        report("manifest", M, false, `shortcut "${sc.name}" url ${url} is outside scope ${scope}`);
        continue;
      }
      // Shortcuts name clean paths (/read), the address the site serves;
      // the file behind one is that path plus .html. See
      // scripts/lib/site.mjs.
      const path = url.replace(/[#?].*$/, "").replace(/^\//, "");
      const file = !path ? "index.html" : path.endsWith(".html") ? path : path + ".html";
      if (!existsSync(join(ROOT, file))) {
        report("manifest", M, false, `shortcut "${sc.name}" points at a missing page: ${file}`);
      }
      // A fragment in a shortcut url must resolve, or the shortcut
      // silently lands at the top of the page instead of the section.
      const frag = (url.match(/#([^?]+)$/) || [])[1];
      if (frag && !readFileSync(join(ROOT, file), "utf8").includes(`id="${frag}"`)) {
        report("manifest", M, false, `shortcut "${sc.name}" fragment #${frag} has no id in ${file}`);
      }
    }
    if (!results.some((r) => r.check === "manifest")) {
      report(
        "manifest",
        M,
        true,
        `${images.length} images resolve at declared sizes, ${(man.shortcuts || []).length} shortcuts in scope`,
      );
    }
  }
}

const testPages = PAGE_FILTER ? pages.filter((p) => p === PAGE_FILTER) : pages;
if (!testPages.length) {
  console.error(`verify-site: no page matches --page=${PAGE_FILTER}`);
  process.exit(2);
}

// ── Static server ───────────────────────────────────────────────────
const { server, base: BASE } = await startStaticServer(ROOT);

// ── Fixtures (alquran.cloud v1 shapes) with a hostile payload ───────
const XSS = '<img src=x onerror="window.__xss=1">hostile';
// The edition id is echoed into the display name on purpose: with every
// translation fixture called "Fixture Translation", a page that rendered
// the WRONG edition looked identical to one that rendered the right one,
// so no check could tell them apart. Naming each block after the edition
// it came from is what lets the transurl/comparetrans checks assert which
// translation actually reached the DOM.
// Right-to-left languages in assets/app.js's registry. The fixture needs
// these because read.html decides an edition's direction from
// edition.direction in the API response (read.html:1237, deliberately
// "not a hard-coded list, so any future RTL edition renders") — and this
// fixture never supplied the field, so no check had ever rendered a
// right-to-left translation. That is why a backwards RTL margin rule
// shipped in #116.
// Real juz 15 geometry, taken from data/juz.json (17:1-18:74) and the
// cumulative verse counts in data/surah-meta.json: 17:1 is global ayah
// 2030, al-Isra ends at 17:111 / global 2140, and al-Kahf opens at 18:1
// / global 2141. Four verses either side of the boundary is enough to
// prove the surah divider, the per-verse global numbering the Listen
// player keys on, and the translation pairing that must match on
// `number` and never on `numberInSurah`.
const JUZ_SPANS = {
  15: [
    { surah: 17, firstAyah: 1, firstGlobal: 2030, count: 4, englishName: "Al-Israa", englishNameTranslation: "The Night Journey" },
    { surah: 18, firstAyah: 1, firstGlobal: 2141, count: 4, englishName: "Al-Kahf", englishNameTranslation: "The Cave" },
  ],
};
const RTL_LANGS = new Set(["ar", "ur", "fa", "ps", "ku"]);
const langOf = (id) => (id === "quran-uthmani" ? "ar" : id.split(".")[0]);
const mkEdition = (id, en) => ({
  identifier: id,
  englishName: id === "quran-uthmani" ? en : `${en} ${id}`,
  name: id === "quran-uthmani" ? en : `${en} ${id}`,
  language: langOf(id),
  direction: RTL_LANGS.has(langOf(id)) ? "rtl" : "ltr",
});
function fixtureFor(url) {
  const single = url.match(/\/v1\/ayah\/(\d+):(\d+)\/editions\/(.+)$/);
  const surah = url.match(/\/v1\/surah\/(\d+)\/editions\/(.+)$/);
  if (single) {
    const eds = decodeURIComponent(single[3]).split(",");
    return {
      code: 200, status: "OK",
      data: eds.map((ed) => ({
        edition: mkEdition(ed, ed === "quran-uthmani" ? "Uthmani" : "Fixture Translation"),
        text: ed === "quran-uthmani" ? "نَصٌّ تَجْرِيبِيٌّ" : `FIXTURE ${XSS}`,
        number: 1,
        surah: { englishName: "Al-Faatiha", englishNameTranslation: "The Opening" },
      })),
    };
  }
  if (surah) {
    const n = parseInt(surah[1], 10);
    const eds = decodeURIComponent(surah[2]).split(",");
    const ayahs = (t) =>
      Array.from({ length: 5 }, (_, i) => ({ numberInSurah: i + 1, number: i + 1, text: t }));
    return {
      code: 200, status: "OK",
      data: eds.map((ed) => ({
        edition: mkEdition(ed, ed === "quran-uthmani" ? "Uthmani" : "Fixture Translation"),
        englishName: `Surah ${n}`, englishNameTranslation: "Fixture",
        ayahs: ayahs(ed === "quran-uthmani" ? "نَصٌّ تَجْرِيبِيٌّ" : `FIXTURE ${XSS}`),
      })),
    };
  }
  // Whole-juz shape: /v1/juz/{n}/{edition}, ONE edition per request
  // (alquran.cloud has no multi-edition juz endpoint — see
  // scripts/check-juz-endpoint.mjs). The fixture reproduces the thing
  // that makes a juz different from a surah: it crosses a surah
  // boundary, and its ayahs are addressed by a GLOBAL number that keeps
  // rising while numberInSurah restarts at 1. Juz 15 is 17:1-18:74,
  // global 2030-2214, which is what JUZ_SPANS encodes; the fixture
  // returns the first few verses on each side of the boundary rather
  // than all 185, because what is under test is the stitching, not the
  // length.
  const juz = url.match(/\/v1\/juz\/(\d+)\/([^/?]+)$/);
  if (juz) {
    const n = parseInt(juz[1], 10);
    const ed = decodeURIComponent(juz[2]);
    const span = JUZ_SPANS[n];
    if (!span) return null;
    const text = ed === "quran-uthmani" ? "نَصٌّ تَجْرِيبِيٌّ" : `FIXTURE ${XSS}`;
    const ayahs = [];
    for (const part of span) {
      for (let i = 0; i < part.count; i++) {
        ayahs.push({
          number: part.firstGlobal + i,
          numberInSurah: part.firstAyah + i,
          text,
          surah: {
            number: part.surah,
            englishName: part.englishName,
            englishNameTranslation: part.englishNameTranslation,
          },
        });
      }
    }
    return {
      code: 200,
      status: "OK",
      data: { number: n, edition: mkEdition(ed, ed === "quran-uthmani" ? "Uthmani" : "Fixture Translation"), ayahs },
    };
  }

  // Quran.com v4 word-by-word shape (assets/wordbw.js). Includes an
  // "end" pseudo-word (the ayah-number ornament) so the renderer's
  // char_type_name filter is exercised, and a hostile translation
  // string so the escaping path is regression-tested like every other
  // external text on the site.
  const wbw = url.match(/\/api\/v4\/verses\/by_chapter\/(\d+)\?/);
  if (wbw) {
    const n = parseInt(wbw[1], 10);
    return {
      verses: Array.from({ length: 3 }, (_, i) => ({
        verse_key: `${n}:${i + 1}`,
        words: [
          {
            char_type_name: "word",
            text_uthmani: "كَلِمَة",
            translation: { text: `FIXTURE ${XSS}` },
          },
          {
            char_type_name: "word",
            text_uthmani: "أُخْرَى",
            translation: { text: "another" },
          },
          { char_type_name: "end", text_uthmani: `${i + 1}` },
        ],
      })),
      pagination: { total_pages: 1 },
    };
  }
  return null;
}

// ── Browser plumbing ────────────────────────────────────────────────
const browser = await chromium.launch(launchOptions());
// The first-party analytics paths are blocked too: the audit must never send
// hits for localhost to the live analytics service.
const BLOCKED_HOSTS = /api\.alquran\.cloud|cdn\.islamic\.network|api\.quran\.com|\/_ah\/(?:t\.js|c)$/;

// savedTranslations: seed qd_state with a translation selection BEFORE
// the first navigation, i.e. make the context behave like a returning
// visitor rather than a first-ever one. This is not a convenience. Both
// translation checks originally ran in a default (empty-storage)
// context, which is the single state in which a saved selection cannot
// contradict anything — so they passed green over two real bugs: ?t=
// being overwritten by saved state on read.html, and compare.html
// fetching hard-coded default editions on a deep link. Any check about
// which translation a reader sees must start from a reader who has
// already chosen one.
async function newContext({
  apiMode = "abort",
  seenState = true,
  savedTranslations = null,
  javaScript = true,
} = {}) {
  // Blocked, not just ignored: sw.js (introduced alongside this option)
  // would otherwise intercept fetches in every check below, silently
  // bypassing the apiMode abort/stub routing and the offline-regression
  // test's assumptions about what a fresh page load actually does.
  //
  // javaScript:false is for checks that must prove a page works without
  // it. addInitScript never runs in such a context, so seenState is
  // moot there -- pass seenState:false to keep that explicit.
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    javaScriptEnabled: javaScript,
  });
  if (!LIVE) {
    await ctx.route(BLOCKED_HOSTS, (route) => {
      if (apiMode === "stub") {
        const fx = fixtureFor(route.request().url());
        if (fx) return route.fulfill({ contentType: "application/json", body: JSON.stringify(fx) });
      }
      return route.abort();
    });
  }
  if (seenState) {
    await ctx.addInitScript((translations) => {
      try {
        if (!localStorage.getItem("qd_state")) {
          const seed = { seen: true };
          if (translations) seed.translations = translations;
          localStorage.setItem("qd_state", JSON.stringify(seed));
        }
      } catch (e) {}
    }, savedTranslations);
  }
  return ctx;
}

function attachConsoleCollector(page, errors) {
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const url = (m.location() || {}).url || "";
    // Match only the resource URL, not the message text — a future
    // console.error() that happens to mention "api.alquran.cloud" in
    // its own text (e.g. a parse-failure message) must still fail the
    // build; only errors FROM the deliberately blocked hosts are exempt.
    if (!LIVE && BLOCKED_HOSTS.test(url)) return;
    errors.push((url + " " + m.text()).trim().slice(0, 200));
  });
}

const sourcesIds = new Set(
  (JSON.parse(readFileSync(join(ROOT, "data", "sources.json"), "utf8")).sources || []).map((s) => s.id),
);

// ── Main per-page sweep ─────────────────────────────────────────────
const VIEWPORTS = [
  { name: "375px", width: 375, height: 812 },
  { name: "1280px", width: 1280, height: 800 },
];
const KEYBOARD_PAGES = new Set(["index.html", "read.html"]);
// Pages whose citation popover is exercised by a targeted check further
// down rather than by the generic per-page sweep, because their badges
// only render after an interaction or a deep link.
const DEDICATED_POPOVER_CHECK = new Set(["compare.html"]);
const linkStatus = new Map(); // resolved URL -> status (crawl cache)

const ctx = await newContext();
for (const pageFile of testPages) {
  const errors = [];
  const page = await ctx.newPage();
  attachConsoleCollector(page, errors);

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    if (vp === VIEWPORTS[0]) {
      await page.goto(`${BASE}/${pageFile}`, { waitUntil: "load", timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
    } else {
      await page.waitForTimeout(150);
    }
    if (runCheck("overflow")) {
      let ok = await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
      if (!ok) {
        await page.waitForTimeout(500); // fonts/layout settle retry
        ok = await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        );
      }
      const widths = await page.evaluate(
        () => `${document.documentElement.scrollWidth}>${document.documentElement.clientWidth}`,
      );
      report("overflow", pageFile, ok, ok ? vp.name : `${vp.name} ${widths}`);
    }
  }

  // Internal link/src crawl (viewport-independent).
  if (runCheck("links")) {
    const { hrefs, fragments } = await page.evaluate(() => {
      const sel = "a[href], link[href], script[src], img[src], source[src], audio[src], video[src], iframe[src]";
      const hrefs = new Set();
      const fragments = new Set();
      for (const el of document.querySelectorAll(sel)) {
        const raw = el.getAttribute("href") ?? el.getAttribute("src");
        if (!raw || raw.startsWith("mailto:") || raw.startsWith("data:")) continue;
        // Bare href="#" is the deliberate JS-driven-link pattern here
        // (continue-reading card, compare.html preset pairs) — only
        // named fragments must resolve.
        if (raw.startsWith("#")) { if (raw.length > 1) fragments.add(raw.slice(1)); continue; }
        if (/^https?:\/\//.test(raw) && !raw.startsWith(location.origin)) continue;
        if (raw.includes("${")) continue; // template literal inside inline script
        hrefs.add(new URL(raw, location.href).href.split("#")[0]);
      }
      return { hrefs: [...hrefs], fragments: [...fragments] };
    });
    let bad = 0;
    for (const url of hrefs) {
      if (!linkStatus.has(url)) {
        try {
          const r = await fetch(url);
          linkStatus.set(url, r.status);
          if (r.body) await r.body.cancel();
        } catch (e) {
          linkStatus.set(url, 0);
        }
      }
      if (linkStatus.get(url) !== 200) {
        bad++;
        report("links", pageFile, false, `${linkStatus.get(url)} ${url.replace(BASE, "")}`);
      }
    }
    if (!bad) report("links", pageFile, true, `${hrefs.length} internal targets OK`);
    for (const frag of fragments) {
      const exists = await page.evaluate((f) => !!document.getElementById(f), frag);
      if (!exists) report("fragments", pageFile, false, `#${frag} has no element`, true);
    }
  }

  // assets/nav.js's aria-current="page" marking: exactly one nav link
  // (or zero, on a page absent from the nav) should carry it, and it
  // must be the page actually open. Deliberately does not reimplement
  // nav.js's own path-normalizing logic — it uses cleanPath (the same
  // helper the sitemap/canonical checks trust) as independent ground
  // truth, so a shared bug in both places can't pass silently.
  if (runCheck("navcurrent")) {
    const hasNav = await page.evaluate(() => !!document.querySelector("nav.primary"));
    if (hasNav) {
      const expected = cleanPath(pageFile);
      const marked = await page.evaluate(() =>
        [...document.querySelectorAll("nav.primary .nav-menu a[aria-current='page']")].map((a) =>
          (a.getAttribute("href") || "").split("#")[0].toLowerCase(),
        ),
      );
      if (marked.length > 1) {
        report("navcurrent", pageFile, false, `${marked.length} links carry aria-current="page": ${marked.join(", ")}`);
      } else if (marked.length === 1) {
        report(
          "navcurrent",
          pageFile,
          marked[0] === expected,
          marked[0] === expected
            ? `aria-current correctly marks ${expected}`
            : `aria-current marks ${marked[0]}, expected ${expected}`,
        );
      } else {
        const navHrefs = await page.evaluate(() =>
          [...document.querySelectorAll("nav.primary .nav-menu a")].map((a) =>
            (a.getAttribute("href") || "").split("#")[0].toLowerCase(),
          ),
        );
        const shouldMatch = navHrefs.includes(expected);
        report(
          "navcurrent",
          pageFile,
          !shouldMatch,
          shouldMatch
            ? `no link marked aria-current="page" but ${expected} exists in nav`
            : `no nav entry for ${expected}; correctly unmarked`,
        );
      }
    }
  }

  // Badge registry integrity + interaction.
  if (runCheck("badges")) {
    const ids = await page.evaluate(() =>
      [...document.querySelectorAll("[data-source-ids]")].flatMap((el) =>
        el.getAttribute("data-source-ids").split(/\s+/).filter(Boolean),
      ),
    );
    const unknown = [...new Set(ids.filter((id) => !sourcesIds.has(id)))];
    if (unknown.length) {
      report("badges", pageFile, false, `unknown source id(s): ${unknown.join(", ")}`);
    } else if (ids.length) {
      report("badges", pageFile, true, `${ids.length} source-id references valid`);
    }
    // A Verified dot that names no source is unfalsifiable — every
    // visible .badge.ok must carry data-source-ids, except explicit
    // legend/demo chrome marked data-legend. Hidden badges (runtime-
    // populated provenance shells) are exempt until shown.
    const naked = await page.evaluate(() =>
      [...document.querySelectorAll(".badge.ok")]
        .filter((el) => el.offsetParent !== null)
        .filter((el) => !el.hasAttribute("data-source-ids") && !el.hasAttribute("data-legend"))
        .map((el) => (el.parentElement?.textContent || "").trim().slice(0, 60)),
    );
    if (naked.length) {
      report("badge-ids", pageFile, false, `${naked.length} Verified badge(s) without data-source-ids: "${naked[0]}…"`);
    }
    // handleBadgeClick awaits a sources.json fetch, so the popover
    // appears asynchronously — poll rather than sample.
    const popShown = () =>
      page.locator(".cite-popover")
        .waitFor({ state: "visible", timeout: 3000 })
        .then(() => true, () => false);
    const popGone = () =>
      page.locator(".cite-popover")
        .waitFor({ state: "detached", timeout: 3000 })
        .then(() => true, () => false);
    // The first VISIBLE cited badge, not simply the first in DOM order:
    // a page whose first badge sits inside a closed disclosure, a depth
    // gate, or a panel that appears only after a selection would
    // otherwise skip this regression entirely.
    const badge = page.locator(".badge[data-source-ids]:visible").first();
    if ((await badge.count()) > 0 && (await badge.isVisible())) {
      await badge.click();
      const openByMouse = await popShown();
      await page.keyboard.press("Escape");
      const closedByEsc = await popGone();
      await badge.focus();
      await page.keyboard.press("Enter");
      const openByEnter = await popShown();
      await page.keyboard.press("Escape");
      await popGone();
      await badge.focus();
      await page.keyboard.press(" ");
      const openBySpace = await popShown();
      await page.keyboard.press("Escape");
      await popGone();
      const ok = openByMouse && closedByEsc && openByEnter && openBySpace;
      report(
        "badge-popover", pageFile, ok,
        ok ? "opens by mouse/Enter/Space, Escape closes"
           : `mouse=${openByMouse} esc=${closedByEsc} enter=${openByEnter} space=${openBySpace}`,
      );
    } else if (
      (await page.locator(".badge[data-source-ids]").count()) > 0 &&
      !DEDICATED_POPOVER_CHECK.has(pageFile)
    ) {
      // The page cites sources but none of its badges is visible in
      // this state, so the interaction above cannot run. Say so rather
      // than skipping silently: an untested popover reads like a
      // passing one in the summary line. Pages listed in
      // DEDICATED_POPOVER_CHECK are exempt because a targeted check
      // below exercises them in a state where badges do render.
      if (pageFile === "read.html") {
        report("badge-popover", pageFile, true, "no badge before a passage loads; covered by read-badge-popover after one does");
      } else
      report(
        "badge-popover", pageFile, false,
        "no source badge visible in the default state; popover interaction untested on this page",
        true,
      );
    }
  }

  // Keyboard interaction (nav is nav-sync-guaranteed identical; two pages).
  if (runCheck("keyboard") && KEYBOARD_PAGES.has(pageFile)) {
    // Desktop dropdowns. The groups are <details>, so "open" is the
    // element's own state, not an aria-expanded attribute the script
    // maintains: the browser exposes the expanded semantics.
    await page.setViewportSize({ width: 1280, height: 800 });
    const grpBtn = page.locator(".nav-group-btn").first();
    if ((await grpBtn.count()) > 0) {
      const grpDetails = page.locator(".nav-details").first();
      await grpBtn.focus();
      await page.keyboard.press("Enter");
      const opened = await grpDetails.evaluate((d) => d.open);
      await page.keyboard.press("Escape");
      const closed = !(await grpDetails.evaluate((d) => d.open));
      report("keyboard", pageFile, opened && closed, `dropdown Enter/Escape (open=${opened} close=${closed})`);
      const ring = await grpBtn.evaluate((el) => {
        el.focus();
        const cs = getComputedStyle(el);
        return cs.outlineStyle !== "none" || cs.boxShadow !== "none";
      });
      if (!ring) report("focus-ring", pageFile, false, ".nav-group-btn has no outline/box-shadow when focused", true);
    }
    // Settings gear.
    const gear = page.locator("#gearBtn");
    if ((await gear.count()) > 0) {
      await gear.click();
      const openedGear = (await gear.getAttribute("aria-expanded")) === "true";
      await page.keyboard.press("Escape");
      const closedGear = (await gear.getAttribute("aria-expanded")) === "false";
      report("keyboard", pageFile, openedGear && closedGear, `settings gear open/Escape (open=${openedGear} close=${closedGear})`);
    }
    // Mobile: the nav row gives way to the tab bar (assets/nav.js), and
    // every group's links are in its Menu sheet. Keyboard: Enter on
    // Menu opens the sheet with focus inside; Escape closes it and
    // returns focus to Menu. (Without JavaScript nav.js never adds
    // html.qd-tabs, so the <details> row stays: no reader is left with
    // no navigation.)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(150);
    const rowVisible = await page.locator("nav.primary").isVisible();
    const menuTab = page.locator('.qd-tab[data-tab="menu"]');
    if (!rowVisible && (await menuTab.count()) === 1 && (await menuTab.isVisible())) {
      await menuTab.focus();
      await page.keyboard.press("Enter");
      const openedM = await page.evaluate(() => {
        const sh = document.getElementById("qdMenuSheet");
        return !!sh && !sh.hidden && sh.contains(document.activeElement);
      });
      await page.keyboard.press("Escape");
      const closedM = await page.evaluate(() => {
        const sh = document.getElementById("qdMenuSheet");
        return !!sh && sh.hidden && document.activeElement && document.activeElement.getAttribute("data-tab") === "menu";
      });
      report("keyboard", pageFile, openedM && closedM, `375px tab bar Menu: Enter opens with focus inside=${openedM}, Escape closes and returns focus=${closedM}`);
    } else {
      report("keyboard", pageFile, false, `375px: nav row visible=${rowVisible}, Menu tab present=${await menuTab.count()}`);
    }
  }

  // Hand-rolled WCAG subset on the RENDERED DOM (the pages are
  // JS-composed, so only a browser sees the real markup). Deliberately
  // no vendored checker: the no-dependency invariant covers the test
  // harness's fixtures too. Heading-level skips are warning-level —
  // stat-grid h4/h5 blocks inside JS templates are the house pattern.
  if (runCheck("a11y")) {
    // embed.html and exercise-asr.html are chromeless embed/iframe
    // surfaces with no site header, so the document-outline rules
    // (one h1, an h2 page title) do not apply to them; every other
    // assertion still does.
    const CHROMELESS = new Set(["embed.html", "exercise-asr.html"]);
    const a = await page.evaluate((skipOutline) => {
      const problems = [];
      const warns = [];
      const h1s = document.querySelectorAll("h1").length;
      if (!skipOutline && h1s !== 1) problems.push(`${h1s} h1 elements (want exactly 1)`);
      const imgs = [...document.querySelectorAll("img")].filter(
        (img) => !(img.getAttribute("alt") || "").trim() && img.getAttribute("role") !== "presentation",
      );
      if (imgs.length) problems.push(`${imgs.length} img without alt`);
      // Programmatic labels: label[for], a wrapping label, aria-label,
      // aria-labelledby, or title. Hidden inputs and buttons with text
      // content need none.
      for (const el of document.querySelectorAll("input, select, textarea")) {
        if (el.type === "hidden" || el.closest("[hidden]")) continue;
        const labeled =
          el.getAttribute("aria-label") ||
          el.getAttribute("aria-labelledby") ||
          el.getAttribute("title") ||
          el.closest("label") ||
          (el.id && document.querySelector(`label[for="${el.id}"]`));
        if (!labeled)
          problems.push(`unlabeled ${el.tagName.toLowerCase()}#${el.id || "(no id)"} name=${el.name || "-"}`);
      }
      // Focusable content inside aria-hidden (WCAG 4.1.2): reachable by
      // tab but invisible to assistive tech.
      for (const hidden of document.querySelectorAll('[aria-hidden="true"]')) {
        for (const f of hidden.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")) {
          if (f.getAttribute("tabindex") === "-1" || f.disabled || f.type === "hidden") continue;
          problems.push(`focusable ${f.tagName.toLowerCase()} inside aria-hidden`);
        }
      }
      // Heading order (warn only).
      let prev = 0;
      for (const h of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
        const lvl = +h.tagName[1];
        if (prev && lvl > prev + 1)
          warns.push(`h${prev} -> h${lvl} skip at "${(h.textContent || "").trim().slice(0, 40)}"`);
        prev = lvl;
      }
      return { problems, warns: warns.slice(0, 3) };
    }, CHROMELESS.has(pageFile));
    if (!CHROMELESS.has(pageFile)) {
      const h2s = await page.locator("h2").count();
      if (!h2s) a.problems.push("no h2 (page title heading missing)");
    }
    report(
      "a11y", pageFile, a.problems.length === 0,
      a.problems.length ? a.problems.slice(0, 4).join(" | ") : "h1/labels/aria-hidden/alt clean",
    );
    for (const w of a.warns) report("a11y-headings", pageFile, false, w, true);
  }

  if (runCheck("console")) {
    report("console", pageFile, errors.length === 0, errors.length ? errors.slice(0, 3).join(" | ") : "clean (API blocked)");
  }
  await page.close();
}
await ctx.close();

// ── Color-token contrast (computed once from assets/style.css) ──────
// The six palette x mode token blocks must keep every text token at
// WCAG AA 4.5:1 against both --bg and --card. Parsed from the
// stylesheet, not the DOM, so a palette edit fails CI before a human
// ever squints at it. Non-text tokens (--accent-soft, --chart-*) are
// out of scope by design.
if (runCheck("a11y") && !PAGE_FILTER) {
  const css = readFileSync(join(ROOT, "assets/style.css"), "utf8");
  const lum = (hex) => {
    const c = hex.replace("#", "");
    const [r, g, b] = [0, 2, 4].map((i) => {
      const v = parseInt(c.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // Selector -> token map for each block that (re)defines --bg.
  const blocks = [];
  const blockRe = /(:root[^{]*|@media[^{]+\{\s*:root[^{]*)\{([^}]+)\}/g;
  for (const m of css.matchAll(blockRe)) {
    const tokens = {};
    for (const t of m[2].matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) tokens[t[1]] = t[2];
    if (tokens.bg && tokens.ink) blocks.push({ sel: m[1].trim().slice(0, 60), tokens });
  }
  const TEXT_TOKENS = ["ink", "muted", "link", "ok", "pending", "nuanced"];
  const failuresC = [];
  for (const { sel, tokens } of blocks) {
    for (const name of TEXT_TOKENS) {
      if (!tokens[name]) continue;
      for (const bgName of ["bg", "card"]) {
        if (!tokens[bgName]) continue;
        const r = ratio(tokens[name], tokens[bgName]);
        if (r < 4.5)
          failuresC.push(`${sel}: --${name} on --${bgName} = ${r.toFixed(2)}:1 (< 4.5)`);
      }
    }
  }
  report(
    "a11y-contrast", "assets/style.css", failuresC.length === 0,
    failuresC.length
      ? failuresC.slice(0, 4).join(" | ")
      : `${blocks.length} token blocks x ${TEXT_TOKENS.length} text tokens all >= 4.5:1 on bg and card`,
  );
}

// ── Palette × theme (index.html) ────────────────────────────────────
if (runCheck("palette") && (!PAGE_FILTER || PAGE_FILTER === "index.html")) {
  const pctx = await newContext();
  const page = await pctx.newPage();
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  const palettes = await page.evaluate(() =>
    [...document.querySelectorAll("#setPalette option")].map((o) => o.value),
  );
  if (!palettes.length) {
    report("palette", "index.html", false, "#setPalette select not found or empty");
  }
  const bgs = new Map();
  for (const pal of palettes) {
    for (const theme of ["light", "dark"]) {
      const bg = await page.evaluate(
        ([p, t]) => {
          document.documentElement.setAttribute("data-palette", p);
          document.documentElement.setAttribute("data-theme", t);
          return getComputedStyle(document.body).backgroundColor;
        },
        [pal, theme],
      );
      bgs.set(`${pal}/${theme}`, bg);
      if (SHOTS) {
        await page.screenshot({ path: `/tmp/qd-shot-${pal}-${theme}.png`, fullPage: false });
      }
    }
    const differs = bgs.get(`${pal}/light`) !== bgs.get(`${pal}/dark`);
    report("palette", "index.html", differs, `${pal}: light ${bgs.get(`${pal}/light`)} vs dark ${bgs.get(`${pal}/dark`)}`);
  }
  const lightBgs = new Set(palettes.map((p) => bgs.get(`${p}/light`)));
  if (palettes.length > 1 && lightBgs.size === 1) {
    report("palette", "index.html", false, "all palettes share one light background (select broken?)", true);
  }
  await pctx.close();
}

// ── replay.html: the guided replay's transport and highlighting ─────
// Characterization first: this page had no coverage at all, and it is
// about to be moved onto the shared audio engine. These assert what it
// DOES, so the move can be proved not to change it. The CDN is aborted
// like every other outside host, so this is the manual-stepping path —
// which is also the path a reader on a bad connection gets.
if (runCheck("replay") && (!PAGE_FILTER || PAGE_FILTER === "replay.html") && !LIVE) {
  // apiMode "abort", not "stub": this page reassembles its Arabic from the
  // BUNDLED Leeds morphology when the API is unreachable, and that is the
  // path where recurrence highlighting is meaningful. Stub fixtures would
  // replace the real text with placeholder tokens that no longer line up
  // with the morphology the highlighting is computed from.
  const rctx = await newContext({ apiMode: "abort" });
  const page = await rctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  // al-'Asr: three verses, small enough to step end to end.
  await page.goto(`${BASE}/replay.html?s=103`, { waitUntil: "load" });
  await page.waitForFunction(
    () => /Verse 1 of/.test((document.getElementById("posLabel") || {}).textContent || ""),
    null,
    { timeout: 20000 },
  ).catch(() => {});

  const read = () =>
    page.evaluate(() => ({
      pos: (document.getElementById("posLabel") || {}).textContent || "",
      active: (document.querySelector("#verseStack .is-current") ||
        document.querySelector('#verseStack [aria-current="true"]') || {}).id || "",
      verses: document.querySelectorAll("#verseStack > *").length,
      live: (document.getElementById("replayLive") || {}).textContent || "",
      transportHidden: (document.getElementById("transport") || {}).hidden,
      reciter: (document.getElementById("reciterName") || {}).textContent || "",
    }));

  const start = await read();
  report(
    "replay-load", "replay.html",
    /Verse 1 of 3/.test(start.pos) && start.verses >= 3 && start.transportHidden === false,
    `posLabel="${start.pos.trim()}"; ${start.verses} verse nodes; transport shown=${!start.transportHidden}; reciter="${start.reciter.trim()}"`,
  );

  await page.click("#btnNext");
  await page.click("#btnNext");
  const stepped = await read();
  await page.click("#btnNext"); // past the end: must clamp, not run off
  const clamped = await read();
  await page.click("#btnRestart");
  const restarted = await read();
  report(
    "replay-step", "replay.html",
    /Verse 3 of 3/.test(stepped.pos) && /Verse 3 of 3/.test(clamped.pos) &&
      /Verse 1 of 3/.test(restarted.pos),
    `two Next -> "${stepped.pos.trim()}"; a third (past the end) -> "${clamped.pos.trim()}" (must clamp); Restart -> "${restarted.pos.trim()}"`,
  );

  const keys = await page.evaluate(async () => {
    const pos = () => (document.getElementById("posLabel") || {}).textContent || "";
    const press = async (key) => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      return pos();
    };
    return { right: await press("ArrowRight"), left: await press("ArrowLeft") };
  });
  report(
    "replay-keys", "replay.html",
    /Verse 2 of 3/.test(keys.right) && /Verse 1 of 3/.test(keys.left),
    `ArrowRight -> "${keys.right.trim()}", ArrowLeft -> "${keys.left.trim()}"`,
  );

  // Recurrence highlighting is this page's whole reason for existing and
  // is computed from the bundled Leeds morphology, so it works with the
  // network down.
  const roots = await page.evaluate(() => ({
    marked: document.querySelectorAll("#verseStack [class*='rg-']").length,
    strip: !document.getElementById("rootStrip").hidden,
    prov: !!document.querySelector('#replayProv .badge[data-source-ids]'),
  }));
  report(
    "replay-roots", "replay.html",
    roots.marked > 0 && roots.prov,
    `${roots.marked} recurring-root words marked; root strip shown=${roots.strip}; provenance badge present=${roots.prov}`,
  );

  // Play must start at the verse THIS page highlights. Before the fix,
  // Play went straight to engine.toggle() and the engine, never told
  // about ?v= or the stepping above, played from its own index and
  // snapped the highlight back to it. The CDN is aborted here, so the
  // observable is the highlight after Play: it must stay put.
  await page.click("#btnNext");
  await page.click("#btnNext");
  const atThree = await read();
  await page.click("#btnPlay").catch(() => {});
  await page.waitForTimeout(400);
  const afterPlay = await read();
  report(
    "replay-play-at-verse", "replay.html",
    /Verse 3 of 3/.test(atThree.pos) && /Verse 3 of 3/.test(afterPlay.pos),
    `stepped to "${atThree.pos.trim()}", pressed Play -> "${afterPlay.pos.trim()}" (must not snap back to verse 1)`,
  );

  // With the CDN aborted, play must fall back to manual stepping rather
  // than leaving a dead button.
  await page.click("#btnPlay").catch(() => {});
  await page.waitForTimeout(1200);
  const manual = await page.evaluate(() => ({
    note: !document.getElementById("audioNote").hidden,
    playHidden: document.getElementById("btnPlay").hidden,
    stillSteps: !document.getElementById("btnNext").disabled,
  }));
  report(
    "replay-manual-fallback", "replay.html",
    manual.note && manual.stillSteps,
    `audio unavailable note shown=${manual.note}; play button hidden=${manual.playHidden}; stepping still available=${manual.stillSteps}`,
  );
  // What moving onto the shared engine bought this page. Before it, the
  // transport was play/prev/next/restart and Arabic only, with its own
  // Audio element and its own hard-coded bitrate.
  const shared = await page.evaluate(() => {
    const pl = window.qdListenPlayer || null; // not set on this page
    const hasEngine = !!window.qdAudioEngine;
    const btn = (id) => document.getElementById(id);
    return {
      hasEngine,
      controls: ["btnPlay", "btnPrev", "btnNext", "btnRestart", "btnRepeat", "btnSpeed"]
        .filter((id) => !!btn(id)),
      // The English toggle must stay hidden while no English clip has
      // loaded — here the CDN is aborted, so it never will.
      langHidden: btn("btnLang") ? btn("btnLang").hidden : "missing",
      leaked: pl,
    };
  });
  report(
    "replay-shared-engine", "replay.html",
    shared.hasEngine && shared.controls.length === 6 && shared.langHidden === true,
    `qdAudioEngine present=${shared.hasEngine}; controls=${shared.controls.join(",")}; English toggle hidden while no clip loaded=${shared.langHidden}`,
  );

  // Speed and repeat are new here and must actually reach the engine,
  // not just repaint a button.
  const transport = await page.evaluate(async () => {
    // The page keeps its engine private; reach it through the control.
    const speed = document.getElementById("btnSpeed");
    const repeat = document.getElementById("btnRepeat");
    const before = speed.textContent;
    speed.click();
    repeat.click();
    await new Promise((r) => setTimeout(r, 150));
    return {
      before,
      after: speed.textContent,
      repeatPressed: repeat.getAttribute("aria-pressed"),
    };
  });
  report(
    "replay-transport-extras", "replay.html",
    transport.before === "1×" && transport.after === "1.25×" && transport.repeatPressed === "true",
    `speed ${transport.before} -> ${transport.after} (want 1× -> 1.25×); repeat aria-pressed=${transport.repeatPressed} (want true)`,
  );

  report("replay-console", "replay.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await rctx.close();
}

// ── Every page renders its own content (the sweep only proved it loads) ─
// Twenty pages had nothing but the generic eight checks — overflow,
// links, nav, badges, a11y, console — none of which asks whether the
// page did its job. Each row here names the element that IS the page
// and how much of it must be there, against the bundled data, with
// outside hosts aborted. A page that leaves "Loading…" behind after it
// settles has failed at that job whatever the row says.
if (runCheck("renders") && !PAGE_FILTER && !LIVE) {
  const RENDERS = [
    { url: "/dossier.html", sel: "#surahPicker li", min: 114, what: "114-surah picker" },
    { url: "/roots.html", sel: "#rootBody tr, #rootBody li, #rootBody .root-row", min: 20, what: "root list rows" },
    { url: "/words.html", sel: "#wordResults tr", min: 3, what: "word rows for the page's own example 'r-h-m'", type: ["#wordSearch", "r-h-m"] },
    { url: "/patterns.html", sel: "#structureTestList *", min: 5, what: "structure-test detail (Study depth, rendered on open)", press: "2", open: "#structureTestDetails summary" },
    { url: "/formulas.html", sel: "#formulaList > *", min: 10, what: "formula rows" },
    { url: "/themes.html", sel: "#themeSections section, #themeSections > *", min: 10, what: "theme sections" },
    { url: "/glossary.html", sel: "dl dt", min: 40, what: "glossary terms" },
    { url: "/search.html?q=fatihah", sel: "#searchResults > *, #searchPassage > *", min: 1, what: "search results for 'fatihah'" },
    { url: "/paths.html", sel: "#pathCards > *", min: 3, what: "study-path cards" },
    { url: "/export.html", sel: "a[download], #previewBody tr", min: 5, what: "export downloads or preview rows" },
    { url: "/datasets.html", sel: "a[download]", min: 8, what: "dataset download links" },
    { url: "/exercises.html", sel: "#exerciseGrid > *", min: 5, what: "exercise cards" },
    { url: "/exercise.html?id=asr-outline", sel: "#verseStack > *", min: 3, what: "al-'Asr verses in the exercise" },
    { url: "/exercise-roots.html", sel: "#surahPicker button", min: 20, what: "surah picker buttons" },
    { url: "/coverage.html", sel: "#morphChart *", min: 1, what: "morphology chart marks" },
    { url: "/validation.html", sel: "pre, code", min: 5, what: "verification prompts" },
    { url: "/about.html", sel: "#privacy, #trust, #accessibility, #cite", min: 4, what: "privacy/trust/accessibility/cite sections" },
    { url: "/how-it-works.html", sel: "#sources li, #sources ~ ul li", min: 3, what: "source list items" },
    { url: "/how-to-use.html", sel: ".badge", min: 1, what: "label examples" },
    { url: "/contribute.html", sel: "#corrections, #hypotheses, #translate, #review", min: 4, what: "the four contribution routes" },
    { url: "/watch.html", sel: "#videoList", min: 1, what: "video list container" },
    { url: "/changelog.html", sel: "[id^='2026-'], [id^='2025-']", min: 50, what: "dated changelog entries" },
    { url: "/navigate.html", sel: ".verse-count-btn", min: 114, what: "per-surah verse-count buttons" },
    { url: "/numbers.html", sel: "[data-num]", min: 10, what: "data-bound figures" },
  ];
  for (const r of RENDERS) {
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}${r.url}`, { waitUntil: "load" });
    // Some pages render on an action, not on load: a query typed, a
    // disclosure opened. The row says which.
    // A listener that attaches once data has loaded must exist before
    // the query is typed; `ready` names an element whose text proves it.
    if (r.ready)
      await page.waitForFunction((sel) => ((document.querySelector(sel) || {}).textContent || "").trim().length > 0, r.ready, { timeout: 15000 }).catch(() => {});
    if (r.type) await page.fill(r.type[0], r.type[1]).catch(() => {});
    // Depth-gated content (.study-only) is display:none at Simple; the
    // 1/2/3 keys are the page's own way up, so use them rather than
    // reaching into state.
    if (r.press) { await page.keyboard.press(r.press); await page.waitForTimeout(300); }
    if (r.open) await page.click(r.open).catch(() => {});
    await page.waitForFunction(
      ([sel, min]) => document.querySelectorAll(sel).length >= min,
      [r.sel, r.min],
      { timeout: 15000 },
    ).catch(() => {});
    await page.waitForTimeout(400);
    const got = await page.evaluate(
      (sel) => ({
        count: document.querySelectorAll(sel).length,
        // A residual spinner is the one universal symptom of a render
        // that never finished, whatever the page.
        loading: [...document.querySelectorAll("main *")]
          .filter((el) => el.children.length === 0 && /^Loading[.…]*$/.test((el.textContent || "").trim()))
          .filter((el) => el.offsetParent !== null).length,
      }),
      r.sel,
    );
    const pageFile = r.url.split("?")[0].slice(1);
    report(
      "renders", pageFile, got.count >= r.min && got.loading === 0,
      `${r.what}: ${got.count} (want ≥${r.min}); residual "Loading…"=${got.loading}`,
    );
    report("renders-console", pageFile, errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
}

// ── Touch targets at phone width (WCAG 2.2 AA 2.5.8, and the site's 44) ─
// Two tiers. Everything interactive must clear 24×24 (the AA minimum),
// with the inline-in-text exemption the criterion itself grants for
// links and marks that sit inside running prose. The site's own controls
// — buttons, transport, nav entries, form fields, disclosures — hold to
// 44, which is what the maintainer guide already asks of them.
if (runCheck("targets") && !PAGE_FILTER && !LIVE) {
  const TARGET_PAGES = ["index", "read", "navigate", "dossier", "roots", "numbers", "glossary", "search", "sources", "paths", "exercises", "replay", "surah/36", "juz/4", "root/qwl", "vocabulary"];
  const CONTROL_44 = ".button, .btn-primary, .btn-secondary, .btn-utility, nav.primary .nav-menu a, .nav-group-btn, .listen-btn, .verse-listen-btn, .verse-more-btn, .verse-note-mark, .verse .meta .vref, .read-context-ref, .verse-count-btn, .depth-toggle button, .qd-chip, .method-note summary, input[type=text], input[type=search], input[type=number], select, .replay-transport button";
  for (const p of TARGET_PAGES) {
    const tctx = await newContext({ apiMode: "stub" });
    const page = await tctx.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE}/${p}.html${p === "read" ? "?s=103&a=1-3" : p === "dossier" ? "?s=103" : ""}`, { waitUntil: "load" });
    await page.waitForTimeout(600);
    const r = await page.evaluate((CONTROL_44) => {
      const under24 = {}, under44 = {};
      const key = (el) => (el.id ? "#" + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""));
      const all = [...document.querySelectorAll("a,button,[role=button],input:not([type=hidden]),select,summary")];
      const visible = (el) => {
        const b = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        if (!b.width || !b.height || cs.visibility === "hidden" || el.closest("[hidden]")) return null;
        if (el.classList.contains("skip")) return null; // off-screen until focused, by design
        // Not a target: unreachable by design (the correction form's honeypot).
        if (el.getAttribute("tabindex") === "-1") return null;
        // Content of a CLOSED <details> is unreachable, whatever rect the
        // engine reports for it (Chromium lays out the nav menu's absolute
        // panel at 41px wide while closed). The summary itself stays in.
        const closedHost = el.closest("details:not([open])");
        if (closedHost && !el.matches("summary")) return null;
        return b;
      };
      const rects = all.map((el) => ({ el, b: visible(el) })).filter((x) => x.b);
      const intersects = (r1, r2) => r1.left < r2.right && r1.right > r2.left && r1.top < r2.bottom && r1.bottom > r2.top;
      for (const { el, b } of rects) {
        const cs = getComputedStyle(el);
        if (b.height < 24 || b.width < 24) {
          // WCAG 2.2 SC 2.5.8 grants three exceptions this sweep applies
          // mechanically, in the criterion's own terms:
          //   inline   the target sits in a sentence or block of text and
          //            its size is constrained by that text's line-height;
          //   spacing  a 24×24 box centred on the target intersects no
          //            other target — the small link in a spaced list;
          // (equivalent-control and essential are judgment calls, not
          // measured here.) What is left is a genuinely crowded small
          // control, which is the defect the criterion exists to name.
          // "In a block of text" means the nearest BLOCK ancestor carries
          // other text; an <em> or <strong> wrapping the target is not
          // the block, it is part of the sentence.
          const own = (el.textContent || "").trim().length;
          let block = el.parentElement;
          while (block && /^inline/.test(getComputedStyle(block).display)) block = block.parentElement;
          const around = (block && block.textContent || "").trim().length;
          const inline = /^inline/.test(cs.display) && around > own + 3;
          const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
          const box = { left: cx - 12, right: cx + 12, top: cy - 12, bottom: cy + 12 };
          // A target in the page and one in a fixed overlay (the listening
          // bar) only meet at one scroll offset; scrolling separates them,
          // so they are not neighbours in the criterion's sense. Which
          // content happens to sit under the bar at load depends on text
          // length, not on spacing.
          const fixedHost = (n) => {
            for (let a = n; a && a !== document.body; a = a.parentElement)
              if (getComputedStyle(a).position === "fixed") return a;
            return null;
          };
          const fx = fixedHost(el);
          const crowded = rects.some((o) => o.el !== el && !el.contains(o.el) && !o.el.contains(el) && fixedHost(o.el) === fx && intersects(box, o.b));
          if (!inline && crowded) under24[key(el)] = (under24[key(el)] || 0) + 1;
        }
        if (el.matches(CONTROL_44) && (b.height < 44 || b.width < 44)) under44[key(el)] = (under44[key(el)] || 0) + 1;
      }
      const fmt = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(", ");
      return { n24: Object.values(under24).reduce((a, b) => a + b, 0), n44: Object.values(under44).reduce((a, b) => a + b, 0), s24: fmt(under24), s44: fmt(under44) };
    }, CONTROL_44);
    report(
      "targets", `${p}.html`, r.n24 === 0 && r.n44 === 0,
      `375px — under 24×24: ${r.n24}${r.s24 ? " (" + r.s24 + ")" : ""}; site controls under 44: ${r.n44}${r.s44 ? " (" + r.s44 + ")" : ""}`,
    );
    await tctx.close();
  }
}

// Home needs verse text, not the much larger word-level morphology payload.
// A long-surah fixture also proves Arabic remains available without translations.
if (runCheck("home-arabic") && (!PAGE_FILTER || PAGE_FILTER === "index.html") && !LIVE) {
  for (const fixtureSurah of [2, 4]) {
  const hctx = await newContext({ apiMode: "abort" });
  const referenceDay = Math.floor(Date.UTC(2026, 9, 25, 12) / 86400000);
  const fixtureDay = referenceDay - ((referenceDay - (fixtureSurah - 1)) % 114 + 114) % 114;
  const fixtureNow = fixtureDay * 86400000 + 12 * 3600000;
  await hctx.addInitScript((now) => { Date.now = () => now; }, fixtureNow);
  const page = await hctx.newPage();
  const morphologyRequests = [];
  const textRequests = [];
  page.on("request", (r) => {
    if (/\/data\/morphology\//.test(r.url())) morphologyRequests.push(r.url());
    if (/\/data\/quran-text\//.test(r.url())) textRequests.push(r.url());
  });
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  const day = Math.floor(fixtureNow / 86400000);
  const firstSurah = 1 + day % 114;
  const expected = (surah, shift = 0) => {
    const data = JSON.parse(readFileSync(join(ROOT, "data/quran-text", `${surah}.json`), "utf8"));
    return data.ayahs[(day + shift) % data.numberOfAyahs].text;
  };
  const matches = (text) => page.waitForFunction(
    (wanted) => document.getElementById("dailyVerseAr").textContent === wanted,
    text, { timeout: 10000 },
  ).then(() => true, () => false);
  report("home-arabic", "index.html", await matches(expected(firstSurah)),
    "long-surah day renders the reader's bundled Arabic without translation access");
  await page.locator("#dailyNextVerse").click();
  report("home-arabic-next-verse", "index.html", await matches(expected(firstSurah, 1)),
    "Another verse renders the corresponding bundled text");
  await page.locator("#dailyNextSurah").click();
  report("home-arabic-next-surah", "index.html", await matches(expected(firstSurah % 114 + 1)),
    "Another surah renders the corresponding bundled text");
  report("home-arabic-payload", "index.html", morphologyRequests.length === 0,
    `${morphologyRequests.length} unnecessary morphology requests (want 0)`);
  const initialRequests = textRequests.filter((url) => url.endsWith(`/quran-text/${firstSurah}.json`)).length;
  report("home-arabic-shared-loader", "index.html", initialRequests === 1,
    `surah ${firstSurah}: ${initialRequests} Arabic text requests (want 1)`);
  await hctx.close();
  }
}

// ── Performance budgets (lab: bytes, requests, DOM nodes per template) ─
// The prior excellence review's R01 asked for per-template budgets and
// none existed, so a heavier page never failed anything. These are
// measured on the local server with outside hosts aborted, at 375px, so
// they capture what the SITE ships — transfer weight, request count and
// DOM size — and deliberately not latency, which a local server cannot
// stand in for. Budgets sit above today's measured figures (recorded in
// docs/maintainer-guide.md) with headroom; a change that crosses one is
// a change worth a look, not necessarily a change to refuse.
if (runCheck("budgets") && !PAGE_FILTER && !LIVE) {
  const BUDGETS = [
    // Measured 2026-09-16 with the API stubbed (a full render), 375px:
    // index 1037 KB / 32 req / 361 nodes · read(103:1-3) <1000 / <45 / <1200
    // roots 1165 / 35 / 2910 · numbers 760 / 31 / 6668 · navigate 852 / 27 / 2010
    // dossier(103) 1638 / 42 / 371. The DOM counts on numbers and roots and
    // the weight of a dossier are the findings here; the budgets hold the
    // line at them rather than pretending they are smaller.
    // 2026-09-26: roots gained the static list of 411 root pages (about
    // 1,650 nodes, links a crawler needs without JavaScript): 4566 nodes.
    { path: "/index.html", bytesKB: 1250, requests: 40, domNodes: 800 },
    // 2026-10-04: +1 request, the Google Analytics loader on every page.
    // 2026-10-17: +1 request, assets/ah-init.js on every page (the /_ah/ tracker itself is blocked in the audit).
    // 2026-10-21: -1 request, the Google Analytics loader removed; ah-init.js is now the only analytics script (46 before any analytics, 47 now).
    { path: "/read.html?s=103&a=1-3", bytesKB: 1000, requests: 47, domNodes: 1200 },
    { path: "/roots.html", bytesKB: 1400, requests: 45, domNodes: 5000 },
    { path: "/numbers.html", bytesKB: 950, requests: 40, domNodes: 8000 },
    { path: "/navigate.html", bytesKB: 1050, requests: 40, domNodes: 2500 },
    { path: "/dossier.html?s=103", bytesKB: 2000, requests: 52, domNodes: 1000 },
  ];
  for (const b of BUDGETS) {
    const bctx = await newContext({ apiMode: "stub" });
    const page = await bctx.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    let bytes = 0, requests = 0;
    page.on("response", async (r) => {
      try { const body = await r.body(); bytes += body.length; requests++; } catch {}
    });
    await page.goto(`${BASE}${b.path}`, { waitUntil: "load" });
    await page.waitForTimeout(500);
    const dom = await page.evaluate(() => document.getElementsByTagName("*").length);
    const kb = Math.round(bytes / 1024);
    const ok = kb <= b.bytesKB && requests <= b.requests && dom <= b.domNodes;
    report(
      "budget", b.path.split("?")[0].slice(1), ok,
      `${kb} KB (≤${b.bytesKB}), ${requests} requests (≤${b.requests}), ${dom} DOM nodes (≤${b.domNodes})`,
    );
    await bctx.close();
  }
}

// ── read.html: offline fallback + stubbed render + XSS regression ───
if (runCheck("read") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  {
    const rctx = await newContext({ apiMode: "abort" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForFunction(
      () =>
        document.querySelector("#verseContainer #retryLoad") ||
        /Offline view/.test(document.getElementById("verseContainer").innerText),
      null,
      { timeout: 15000 },
    ).catch(() => {});
    const state = await page.evaluate(() => ({
      retry: !!document.querySelector("#verseContainer #retryLoad"),
      offlineNote: /Offline view/.test(document.getElementById("verseContainer").innerText),
      translationNote: !!document.querySelector("#verseContainer [data-translation-error]"),
      arCards: document.querySelectorAll("#verseContainer .verse .ar").length,
      arText: (document.querySelector("#verseContainer .verse .ar") || {}).textContent || "",
    }));
    // The Arabic ships with the site (data/quran-text/), so with the text
    // service unreachable the passage still renders all three verses from
    // the bundle, and says the translations are missing.
    const ok = (state.retry || state.offlineNote || state.translationNote) && state.arCards >= 1;
    report("read-offline", "read.html", ok, `retry=${state.retry} offlineNote=${state.offlineNote} translationNote=${state.translationNote} arabicCards=${state.arCards}`);
    report(
      "read-bundled-arabic", "read.html",
      state.translationNote && state.arCards === 3 && /[\u0600-\u06FF]/.test(state.arText),
      `API unreachable: ${state.arCards} verses rendered from data/quran-text/, translation note ${state.translationNote}`,
    );
    report("read-offline-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
  {
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForSelector(".verse .translation .text", { timeout: 15000 }).catch(() => {});
    const state = await page.evaluate(() => ({
      verses: document.querySelectorAll(".verse").length,
      xss: window.__xss,
      hostileVisible: (document.querySelector(".verse .translation .text") || {}).textContent?.includes("hostile"),
      injectedImg: !!document.querySelector('.verse .translation img[src="x"]'),
    }));
    report("read-stubbed", "read.html", state.verses === 3, `${state.verses} verses rendered from stubbed API`);
    const inert = state.xss === undefined && !state.injectedImg && state.hostileVisible === true;
    report("read-xss", "read.html", inert, `__xss=${state.xss} injectedImg=${state.injectedImg} payloadShownAsText=${state.hostileVisible}`);
    report("read-stubbed-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");

    // The measure. This site caps prose at 62ch elsewhere (.lede,
    // .section-heading) and the reading surface was the one place it
    // was never applied — it ran at 96 characters per line at 1280px.
    // Asserted in ch rather than px so it stays true when the reader
    // changes text size, which is the reason the CSS uses ch too.
    for (const scale of ["1", "1.25"]) {
      await page.evaluate((v) => document.documentElement.style.setProperty("--read-scale", v), scale);
      const m = await page.evaluate(() => {
        const el = document.querySelector(".verse .translation .text");
        if (!el) return null;
        const cs = getComputedStyle(el);
        const probe = document.createElement("span");
        probe.textContent = "0".repeat(100);
        probe.style.cssText = "position:absolute;visibility:hidden;white-space:pre;font:" + cs.font;
        document.body.appendChild(probe);
        const ch = Math.round(el.clientWidth / (probe.getBoundingClientRect().width / 100));
        probe.remove();
        return ch;
      });
      report(
        `read-measure-${scale}`,
        "read.html",
        m !== null && m >= 45 && m <= 75,
        `translation line length ${m} characters at --read-scale ${scale} (want 45-75)`,
      );
    }
    await page.evaluate(() => document.documentElement.style.removeProperty("--read-scale"));
    await rctx.close();
  }
  {
    // Where a capped RTL translation SITS, which the measure checks above
    // cannot see: they assert characters per line and pass with the box
    // anywhere on the page.
    //
    // The cap shipped in #116 with `margin-inline-start: auto`, which is
    // backwards — on an element whose own direction is rtl, inline-start
    // is the right edge, so it resolved to margin-right and left the box
    // flush LEFT, in exactly the position an uncapped LTR box takes,
    // with its right-aligned Urdu text stranded mid-column. Nothing
    // caught it because the fixture never marked an edition rtl, so no
    // check had ever rendered one.
    const rctx = await newContext({ apiMode: "stub", savedTranslations: ["ur.jalandhry"] });
    const page = await rctx.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForSelector('.verse .translation .text[dir="rtl"]', { timeout: 15000 }).catch(() => {});
    const m = await page.evaluate(() => {
      const el = document.querySelector('.verse .translation .text[dir="rtl"]');
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const parent = el.parentElement.getBoundingClientRect();
      const ps = getComputedStyle(el.parentElement);
      return {
        gapLeft: Math.round(box.left - (parent.left + parseFloat(ps.paddingLeft || 0))),
        gapRight: Math.round(parent.right - parseFloat(ps.paddingRight || 0) - box.right),
        capped: box.width < parent.width - 1,
      };
    });
    // Flush right: the spare width is all on the left. Capped: the box is
    // narrower than its container, or there is no spare width to place
    // and the assertion would be vacuous.
    const ok = m !== null && m.capped && m.gapRight <= 1 && m.gapLeft > 1;
    report(
      "read-measure-rtl", "read.html", ok,
      m === null
        ? "no RTL translation rendered"
        : `capped=${m.capped} spare width left=${m.gapLeft}px right=${m.gapRight}px (want all on the left)`,
    );
    await rctx.close();
  }
  {
    // Listen mode (assets/listen.js) on a juz read. Two things are being
    // proved here and they fail in different ways:
    //
    //   the passage   a juz crosses a surah boundary, so every verse has
    //                 to carry the GLOBAL ayah number the audio CDN is
    //                 keyed by. data-ayah alone restarts at 1 in al-Kahf
    //                 and would send the player back to the start of the
    //                 Qur'an mid-sitting.
    //   the transport the Arabic/English/next-verse sequencing. Headless
    //                 Chromium decodes no audio here (the CDN is aborted
    //                 like every other outside host), so the state
    //                 machine is driven directly through the seam the
    //                 player exposes rather than by waiting for an
    //                 "ended" event that will never fire.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    // ?juz=15, the spelled-out alias, not the canonical ?j=15: this
    // asserts the alias resolves AND that it is normalised away.
    await page.goto(`${BASE}/read.html?juz=15`, { waitUntil: "load" });
    await page.waitForSelector("#listenPanel [data-listen-play]", { timeout: 15000 }).catch(() => {});

    const passage = await page.evaluate(() => {
      const verses = [...document.querySelectorAll("#verseContainer .verse")];
      const dividers = [...document.querySelectorAll(".juz-surah-divider")].map((d) =>
        d.textContent.trim(),
      );
      return {
        verses: verses.length,
        dividers,
        surahs: verses.map((v) => v.getAttribute("data-surah")),
        globals: verses.map((v) => parseInt(v.getAttribute("data-ar-number"), 10)),
        ayahs: verses.map((v) => parseInt(v.getAttribute("data-ayah"), 10)),
        search: location.search,
      };
    });
    const ascending = passage.globals.every((n, i) => i === 0 || n > passage.globals[i - 1]);
    const crosses = new Set(passage.surahs).size === 2;
    // numberInSurah restarts; the global number must not.
    const restarts = passage.ayahs.filter((a) => a === 1).length === 2;
    report(
      "listen-passage", "read.html",
      passage.verses > 0 && crosses && ascending && restarts && passage.dividers.length === 2,
      `${passage.verses} verses across ${new Set(passage.surahs).size} surahs; dividers=${JSON.stringify(passage.dividers)}; global ${passage.globals[0]}..${passage.globals[passage.globals.length - 1]} ascending=${ascending}; numberInSurah restarts twice=${restarts}`,
    );
    report(
      "listen-alias", "read.html",
      /[?&]j=15\b/.test(passage.search) && !/juz=/.test(passage.search),
      `?juz=15 normalised to "${passage.search}" (want j=15, no juz=)`,
    );

    // Repeat and speed live in the transport's sheet, opened from the
    // bar; open it so their tap targets are measured as a reader meets them.
    await page.evaluate(() => {
      const more = document.querySelector("#listenPanel [data-listen-more]");
      if (more && more.getAttribute("aria-expanded") !== "true") more.click();
    });
    const panel = await page.evaluate(() => {
      const p = document.getElementById("listenPanel");
      const btn = (n) => p.querySelector(`[data-listen-${n}]`);
      return {
        hidden: p.hidden,
        controls: ["play", "prev", "next", "repeat", "speed"].filter((n) => !!btn(n)),
        // The CDN is aborted in this context, so the English probe must
        // fail and the Arabic+English toggle must NOT be offered.
        englishOffered: !!btn("mode"),
        tapTargets: ["play", "prev", "next", "repeat", "speed"]
          .map((n) => btn(n))
          .filter(Boolean)
          .every((b) => b.getBoundingClientRect().height >= 44),
      };
    });
    report(
      "listen-panel", "read.html",
      !panel.hidden && panel.controls.length === 5 && !panel.englishOffered && panel.tapTargets,
      `controls=${panel.controls.join(",")}; english toggle offered with no reachable edition=${panel.englishOffered} (want false); all controls >=44px=${panel.tapTargets}`,
    );

    // The transport, driven through the seam. urlFor/nextStep are the
    // whole sequencing contract: what plays, and what plays after it.
    const seq = await page.evaluate(() => {
      const pl = window.qdListenPlayer;
      if (!pl) return null;
      const out = { arUrl: pl.urlFor(pl.items[0], "ar") };
      // Arabic-only: verse 1 is followed by verse 2, never an English leg.
      out.arOnlyNext = pl.nextStep(0, "ar");
      // With an English edition present, verse 1's Arabic is followed by
      // verse 1's English, and only then by verse 2.
      pl.english = { edition: "en.walk", bitrate: 128 };
      pl.mode = "ar-en";
      out.arEnNext = pl.nextStep(0, "ar");
      out.afterEnglish = pl.nextStep(0, "en");
      out.enUrl = pl.urlFor(pl.items[0], "en");
      // The last verse ends the sitting rather than wrapping.
      out.atEnd = pl.nextStep(pl.items.length - 1, "en");
      // Repeat holds the VERSE, not the clip: in Arabic+English mode the
      // Arabic must still hand off to the English leg, and only the step
      // that would leave the verse wraps back to its Arabic. A repeat
      // that pinned the Arabic leg would never play the English at all.
      pl.repeat = true;
      pl.idx = 0;
      pl.leg = "ar";
      pl.advance();
      out.repeatAfterAr = { idx: pl.idx, leg: pl.leg };
      pl.advance();
      out.repeatAfterEn = { idx: pl.idx, leg: pl.leg };
      // Speed is applied to the element, not just remembered.
      pl.cycleSpeed();
      out.rate = pl.rate;
      out.audioRate = pl.audio.playbackRate;
      // Highlight and next/prev move the active verse and nothing else.
      pl.repeat = false;
      pl.mode = "ar";
      pl.english = null;
      pl.armed = true;
      pl.go(1);
      out.idxAfterNext = pl.idx;
      out.highlighted = [...document.querySelectorAll(".verse.is-listening")].map((v) =>
        v.getAttribute("data-ar-number"),
      );
      pl.go(-1);
      out.idxAfterPrev = pl.idx;
      pl.go(-1);
      out.idxClampedLow = pl.idx;
      return out;
    });
    const seqOk =
      seq &&
      seq.arUrl === "https://cdn.islamic.network/quran/audio/128/ar.husary/2030.mp3" &&
      seq.enUrl === "https://cdn.islamic.network/quran/audio/128/en.walk/2030.mp3" &&
      seq.arOnlyNext && seq.arOnlyNext.idx === 1 && seq.arOnlyNext.leg === "ar" &&
      seq.arEnNext && seq.arEnNext.idx === 0 && seq.arEnNext.leg === "en" &&
      seq.afterEnglish && seq.afterEnglish.idx === 1 && seq.afterEnglish.leg === "ar" &&
      seq.atEnd === null &&
      seq.repeatAfterAr && seq.repeatAfterAr.idx === 0 && seq.repeatAfterAr.leg === "en" &&
      seq.repeatAfterEn && seq.repeatAfterEn.idx === 0 && seq.repeatAfterEn.leg === "ar" &&
      seq.rate === 1.25 && seq.audioRate === 1.25 &&
      seq.idxAfterNext === 1 && seq.idxAfterPrev === 0 && seq.idxClampedLow === 0 &&
      seq.highlighted.length === 1 && seq.highlighted[0] === String(passage.globals[1]);
    report(
      "listen-sequence", "read.html", !!seqOk,
      seq === null
        ? "the player exposed no seam (window.qdListenPlayer missing)"
        : `ar=${seq.arUrl.split("/").slice(-2).join("/")} en=${seq.enUrl.split("/").slice(-2).join("/")}; ar-only next=${JSON.stringify(seq.arOnlyNext)}; ar+en next=${JSON.stringify(seq.arEnNext)} then ${JSON.stringify(seq.afterEnglish)}; end=${JSON.stringify(seq.atEnd)}; repeat ar->${JSON.stringify(seq.repeatAfterAr)} en->${JSON.stringify(seq.repeatAfterEn)}; speed ${seq.rate}x applied=${seq.audioRate}; idx next/prev/clamped=${seq.idxAfterNext}/${seq.idxAfterPrev}/${seq.idxClampedLow}; highlighted=${JSON.stringify(seq.highlighted)}`,
    );

    // What a failed clip does to a sitting. A clip that never LOADED
    // must stop the transport where it is (advancing on every load error
    // walks the whole passage in silence, one verse per 403); a clip
    // that failed MID-sitting is skipped so one dead file does not end
    // the sitting. And the last step played out must be reported as
    // ended, distinctly from a pause, so a page can mark the passage
    // finished — a bug found by review: /replay never learned a surah
    // had completed once the engine took over its `ended` event.
    const fail = await page.evaluate(() => {
      const pl = window.qdListenPlayer;
      if (!pl) return null;
      const out = {};
      pl.mode = "ar"; pl.english = null; pl.repeat = false;
      pl.seek(0);
      pl.playing = true; pl._started = false;
      pl.audio.dispatchEvent(new Event("error"));
      out.loadFail = { idx: pl.idx, playing: pl.playing };
      pl.playing = true; pl._started = true;
      pl.audio.dispatchEvent(new Event("error"));
      out.midFail = { idx: pl.idx, playing: pl.playing };
      pl.playing = false;
      pl.seek(pl.items.length - 1);
      out.endedBefore = pl.state().ended;
      pl.advance();
      out.endedAfter = pl.state().ended;
      out.playingAfterEnd = pl.playing;
      pl.seek(0);
      out.endedCleared = pl.state().ended;
      return out;
    });
    report(
      "listen-failure-semantics", "read.html",
      !!fail && fail.loadFail.idx === 0 && fail.loadFail.playing === false &&
        fail.midFail.idx === 1 && fail.midFail.playing === true &&
        fail.endedBefore === false && fail.endedAfter === true &&
        fail.playingAfterEnd === false && fail.endedCleared === false,
      fail === null
        ? "no seam"
        : `load failure: idx ${fail.loadFail.idx}, playing=${fail.loadFail.playing} (want 0, false); mid-sitting failure: idx ${fail.midFail.idx}, playing=${fail.midFail.playing} (want 1, true); ended ${fail.endedBefore}->${fail.endedAfter} after the last step (want false->true), playing=${fail.playingAfterEnd}; seek clears ended=${!fail.endedCleared}`,
    );

    // A translation clip that fails is not the Arabic reciter's fault.
    // In Arabic + translation it is skipped to the next verse's Arabic
    // (one missing file used to stop the recitation); in translation-
    // only it stops. Either way the status names translation audio, not
    // "choose another Arabic reciter".
    const tfail = await page.evaluate(() => {
      const pl = window.qdListenPlayer;
      if (!pl || pl.items.length < 2) return null;
      const status = () => {
        const el = document.querySelector("#listenPanel [data-listen-status]");
        return el && !el.hidden ? el.textContent.trim() : "";
      };
      const english = pl.english || { edition: "en.walk", bitrate: 192 };
      const out = {};
      pl.english = english; pl.repeat = false;
      pl.mode = "ar-en"; pl.seek(0); pl.leg = "en";
      pl.playing = true; pl._started = false;
      pl.audio.dispatchEvent(new Event("error"));
      out.arEn = { idx: pl.idx, leg: pl.leg, playing: pl.playing, status: status() };
      pl.playing = false;
      pl.mode = "en"; pl.seek(0);
      pl.playing = true; pl._started = false;
      pl.audio.dispatchEvent(new Event("error"));
      out.en = { idx: pl.idx, playing: pl.playing, status: status() };
      pl.playing = false; pl.mode = "ar"; pl.seek(0);
      return out;
    });
    report(
      "listen-translation-failure", "read.html",
      !!tfail &&
        tfail.arEn.idx === 1 && tfail.arEn.leg === "ar" && tfail.arEn.playing === true &&
        /^Translation audio for \d+:\d+ did not load; continuing with the Arabic\.$/.test(tfail.arEn.status) &&
        tfail.en.idx === 0 && tfail.en.playing === false &&
        /^Translation audio could not load/.test(tfail.en.status),
      tfail === null
        ? "no seam"
        : `Arabic+translation: idx ${tfail.arEn.idx}, leg ${tfail.arEn.leg}, playing=${tfail.arEn.playing} (want 1, ar, true), says "${tfail.arEn.status}"; translation only: idx ${tfail.en.idx}, playing=${tfail.en.playing} (want 0, false), says "${tfail.en.status}"`,
    );

    // Leaving the juz for a verse range must REBIND the transport, not
    // retire it: the reader's unit of listening is whatever they asked to
    // read. (This check asserted the opposite while Listen mode was
    // juz-only.)
    await page.evaluate(() => {
      document.getElementById("surahInput").value = "103";
      document.getElementById("ayahInput").value = "1-3";
      document.getElementById("loadBtn").click();
    });
    await page.waitForFunction(() => /s=103/.test(location.search), null, { timeout: 15000 }).catch(() => {});
    await page.waitForFunction(
      () => window.qdListenPlayer && window.qdListenPlayer.items.length === 3,
      null,
      { timeout: 15000 },
    ).catch(() => {});
    const after = await page.evaluate(() => ({
      hidden: document.getElementById("listenPanel").hidden,
      title: (document.querySelector(".listen-title") || {}).textContent || "",
      verses: window.qdListenPlayer ? window.qdListenPlayer.items.length : 0,
      globals: window.qdListenPlayer
        ? window.qdListenPlayer.items.map((i) => i.arNumber)
        : [],
      // Nothing from the juz may still be highlighted.
      stale: document.querySelectorAll(".verse.is-listening").length,
      search: location.search,
    }));
    report(
      "listen-rebind", "read.html",
      !after.hidden && after.verses === 3 && after.stale === 0 && !/[?&]j=/.test(after.search),
      `after loading 103:1-3 — panel hidden=${after.hidden} (want false); title="${after.title.trim()}"; ${after.verses} verses bound (want 3) globals=${JSON.stringify(after.globals)}; stale highlights=${after.stale} (want 0); url="${after.search}"`,
    );
    report("listen-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
  {
    // The passages Listen mode was gated away from until now: a single
    // verse, and a range. A reader's unit of listening is whatever they
    // asked to read, not one division of the mushaf.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);

    await page.goto(`${BASE}/read.html?s=1&a=1`, { waitUntil: "load" });
    await page.waitForSelector("#listenPanel [data-listen-play]", { timeout: 15000 }).catch(() => {});
    const single = await page.evaluate(() => ({
      verses: window.qdListenPlayer ? window.qdListenPlayer.items.length : 0,
      title: (document.querySelector(".listen-title") || {}).textContent || "",
      // A one-verse passage has nowhere to advance to.
      next: window.qdListenPlayer ? window.qdListenPlayer.nextStep(0, "ar") : "no player",
    }));
    report(
      "listen-single-verse", "read.html",
      single.verses === 1 && single.next === null,
      `one-verse passage — ${single.verses} verse bound (want 1); title="${single.title.trim()}"; nextStep=${JSON.stringify(single.next)} (want null)`,
    );

    // "Listen from here" on a verse starts the transport AT that verse.
    // This is what replaced the native per-verse <audio> controls.
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForFunction(
      () => window.qdListenPlayer && window.qdListenPlayer.items.length === 3,
      null,
      { timeout: 15000 },
    ).catch(() => {});
    const seek = await page.evaluate(() => {
      const btns = [...document.querySelectorAll("[data-listen-from]")];
      const before = window.qdListenPlayer.idx;
      // Third verse's button.
      if (btns[2]) btns[2].click();
      return {
        buttons: btns.length,
        nativePlayers: document.querySelectorAll(".verse audio").length,
        before,
        after: window.qdListenPlayer.idx,
        armed: window.qdListenPlayer.armed,
        highlighted: [...document.querySelectorAll(".verse.is-listening")].map((v) =>
          v.getAttribute("data-ayah"),
        ),
      };
    });
    report(
      "listen-seek-from-verse", "read.html",
      seek.buttons === 3 && seek.nativePlayers === 0 && seek.before === 0 && seek.after === 2 &&
        seek.highlighted.length === 1 && seek.highlighted[0] === "3",
      `${seek.buttons} per-verse buttons (want 3), ${seek.nativePlayers} native <audio> left (want 0); clicking verse 3 moved idx ${seek.before}->${seek.after} (want 0->2); highlighted=${JSON.stringify(seek.highlighted)} (want ["3"])`,
    );

    // Changing translation re-renders the whole passage. A reader forty
    // verses in must not be thrown back to verse 1 with the audio
    // stopped, so the transport carries its position across a re-render
    // of the SAME passage.
    const carried = await page.evaluate(async () => {
      window.qdListenPlayer.seek(1);
      window.qdListenPlayer.cycleSpeed();
      window.qdListenPlayer.setRepeat(true);
      const before = {
        idx: window.qdListenPlayer.idx,
        rate: window.qdListenPlayer.rate,
        repeat: window.qdListenPlayer.repeat,
        audio: window.qdListenPlayer.audio,
        engine: window.qdListenPlayer,
      };
      document.dispatchEvent(new CustomEvent("qd:translations-changed"));
      await new Promise((r) => setTimeout(r, 1200));
      const pl = window.qdListenPlayer;
      let toggle = null;
      if (pl) {
        // The English toggle can only appear once the probe resolves,
        // which may be after a restored sitting already set ar-en: the
        // control must paint from state, not from its default.
        pl.english = { edition: "en.walk", bitrate: 192 };
        pl.mode = "ar-en";
        window.qdListenPanel.addEnglishToggle();
        const b = document.querySelector("#listenPanel [data-listen-mode]");
        toggle = b ? { pressed: b.getAttribute("aria-pressed"), text: b.textContent } : null;
      }
      return {
        before: { idx: before.idx, rate: before.rate, repeat: before.repeat },
        // One media element for the page session: a re-render must reuse
        // it (iOS keeps its gesture grant on the element, never on a new
        // one), and the retired engine must be dead, not merely dropped.
        sameElement: !!pl && pl.audio === before.audio,
        oldEngineDead: before.engine.dead === true,
        newEngine: !!pl && pl !== before.engine,
        toggle,
        after: pl
          ? { idx: pl.idx, rate: pl.rate, repeat: pl.repeat, verses: pl.items.length }
          : null,
      };
    });
    const c = carried.after;
    report(
      "listen-carry-position", "read.html",
      !!c && c.idx === carried.before.idx && c.rate === carried.before.rate &&
        c.repeat === carried.before.repeat && c.verses === 3,
      c === null
        ? "the transport did not survive a translation change at all"
        : `across a translation re-render: idx ${carried.before.idx}->${c.idx}, speed ${carried.before.rate}->${c.rate}, repeat ${carried.before.repeat}->${c.repeat}, ${c.verses} verses still bound`,
    );
    report(
      "listen-shared-element", "read.html",
      carried.sameElement && carried.oldEngineDead && carried.newEngine,
      `re-render reused the page's one <audio>=${carried.sameElement}; retired engine dead=${carried.oldEngineDead}; fresh engine bound=${carried.newEngine}`,
    );
    report(
      "listen-mode-toggle-sync", "read.html",
      !!carried.toggle && carried.toggle.pressed === "true" && /English/.test(carried.toggle.text),
      carried.toggle
        ? `English toggle added while the engine was already in ar-en: aria-pressed=${carried.toggle.pressed}, label="${carried.toggle.text}" (want true, Arabic + English)`
        : "no toggle was added",
    );
    report("listen-passages-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
  {
    // Per-reciter bitrate. cdn.islamic.network serves each edition from
    // one or more bitrate directories and names none of them, so a URL
    // built with the wrong number is a 403 — and an <audio> element does
    // not surface a 403, it just never plays. Three of the five reciters
    // sat at 64 while every player asked for 128, so Abdul Basit, Sudais
    // and Shuraim were silent on /read, /replay and Listen mode at once,
    // with nothing reporting it. This asserts the registered bitrate
    // reaches the URL on every surface that builds one.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForSelector("#listenPanel [data-listen-play]", { timeout: 15000 }).catch(() => {});

    const urls = await page.evaluate(async () => {
      const out = { builder: !!window.qdReciteUrl, registry: [], rendered: {} };
      if (!window.qdReciteUrl) return out;
      // Every registered reciter, straight through the one URL builder.
      out.registry = (window.qdReciters || []).map((r) => ({
        id: r.id,
        bitrate: r.bitrate,
        url: window.qdReciteUrl(r.id, 1),
      }));
      // And what the live transport actually resolves, for one 128 and
      // one 64 reciter. The per-verse <audio> elements are gone — one
      // transport serves the passage — so the URL that matters is the
      // one the engine builds for the verse it is about to play.
      const render = async (id) => {
        window.qdState.reciter = id;
        document.getElementById("loadBtn").click();
        await new Promise((r) => setTimeout(r, 900));
        const pl = window.qdListenPlayer;
        return pl && pl.items.length ? pl.urlFor(pl.items[0], "ar") : null;
      };
      out.rendered["ar.husary"] = await render("ar.husary");
      out.rendered["ar.abdulbasitmurattal"] = await render("ar.abdulbasitmurattal");
      return out;
    });

    // Every reciter must declare a bitrate, and the builder must use it.
    const everyDeclared =
      urls.registry.length === 5 &&
      urls.registry.every((r) => Number.isFinite(r.bitrate));
    const builderHonoursIt = urls.registry.every((r) =>
      r.url.includes(`/quran/audio/${r.bitrate}/${r.id}/`),
    );
    // The 64kbps three are the whole reason this exists.
    const sixtyFours = urls.registry.filter((r) => r.bitrate === 64).map((r) => r.id);
    const renderedOk =
      /\/audio\/128\/ar\.husary\//.test(urls.rendered["ar.husary"] || "") &&
      /\/audio\/64\/ar\.abdulbasitmurattal\//.test(
        urls.rendered["ar.abdulbasitmurattal"] || "",
      );
    report(
      "audio-bitrate-registry", "read.html",
      urls.builder && everyDeclared && builderHonoursIt && renderedOk,
      !urls.builder
        ? "window.qdReciteUrl is missing — some surface is still building its own recitation URL"
        : `${urls.registry.length} reciters, all declare a bitrate=${everyDeclared}, builder honours it=${builderHonoursIt}; 64kbps: ${sixtyFours.join(", ") || "none"}; transport resolves husary="${(urls.rendered["ar.husary"] || "").split("/audio/")[1]}" abdulbasit="${(urls.rendered["ar.abdulbasitmurattal"] || "").split("/audio/")[1]}"`,
    );
    report("audio-bitrate-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
  {
    // The transport must not wait on the English probe. That probe walks
    // four candidate bitrates and each miss can cost a timeout, so a
    // build that awaited it would leave a juz reader with no play button
    // for that whole window — to settle a question that only adds an
    // optional toggle. Here the CDN hangs rather than failing fast, which
    // is the case a route.abort() cannot reproduce.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    let probes = 0;
    // A page route takes precedence over the context route, so the CDN
    // hangs here while everything else keeps the stub behaviour.
    await page.route(/cdn\.islamic\.network/, () => {
      probes++;
      // Never fulfilled, never aborted: the probe stays outstanding.
    });
    await page.goto(`${BASE}/read.html?j=15`, { waitUntil: "load" });
    const t0 = Date.now();
    const appeared = await page
      .waitForSelector("#listenPanel [data-listen-play]", { timeout: 8000 })
      .then(() => Date.now() - t0)
      .catch(() => null);
    const state = await page.evaluate(() => ({
      seam: !!window.qdListenPlayer,
      // Still outstanding, so no toggle may exist yet.
      toggle: !!document.querySelector("#listenPanel [data-listen-mode]"),
      verses: window.qdListenPlayer ? window.qdListenPlayer.items.length : 0,
    }));
    report(
      "listen-probe-nonblocking", "read.html",
      appeared !== null && state.seam && !state.toggle && state.verses > 0,
      appeared === null
        ? `no play button within 8s while the CDN hung (${probes} outstanding request(s)) — the build is waiting on the English probe`
        : `play button in ${appeared}ms with the CDN hung (${probes} outstanding request(s)); ${state.verses} verses bound; English toggle absent while unresolved=${!state.toggle}`,
    );
    report("listen-probe-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
  {
    // The transport is a phone control before it is anything else, and
    // it has to survive Focus mode: a reader who hides the chrome to
    // listen must not lose pause along with it. 375px because that is
    // the narrowest viewport this audit holds the site to.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE}/read.html?j=15`, { waitUntil: "load" });
    await page.waitForSelector("#listenPanel [data-listen-play]", { timeout: 15000 }).catch(() => {});
    const m = await page.evaluate(() => {
      const p = document.getElementById("listenPanel");
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      // Fixed to the foot of the viewport (see the note on .listen-panel
      // in assets/style.css): it was sticky at the top, where it held 39%
      // of a phone screen.
      // On a phone the foot is the top of the tab bar (assets/nav.js):
      // the bar rides on it as a mini-player.
      const pos = getComputedStyle(p).position;
      const r = p.getBoundingClientRect();
      const tabs = document.querySelector(".qd-tabbar");
      const foot = tabs && tabs.getClientRects().length ? tabs.getBoundingClientRect().top : window.innerHeight;
      return { overflow, pos, atFoot: Math.abs(r.bottom - foot) <= 1, wide: r.width };
    });
    // Focus mode hides the page chrome; the transport is not chrome.
    await page.keyboard.press("f");
    const focused = await page.evaluate(() => ({
      on: document.documentElement.hasAttribute("data-focus"),
      // Focus hides the tab bar too, and the transport drops to the foot.
      atFoot: Math.abs(document.getElementById("listenPanel").getBoundingClientRect().bottom - window.innerHeight) <= 1,
      // offsetParent is always null for a fixed element; measure instead.
      panelVisible: (() => {
        const r = document.getElementById("listenPanel").getBoundingClientRect();
        return r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
      })(),
      playVisible: !!document
        .querySelector("#listenPanel [data-listen-play]")
        ?.getBoundingClientRect().height,
    }));
    report(
      "listen-mobile", "read.html",
      m.overflow <= 0 && m.pos === "fixed" && m.atFoot && focused.on && focused.panelVisible && focused.playVisible && focused.atFoot,
      `375px horizontal overflow=${m.overflow}px (want 0); panel ${Math.round(m.wide)}px, position=${m.pos}, on the tab bar (or the viewport's foot)=${m.atFoot}; in Focus mode panel visible=${focused.panelVisible} play reachable=${focused.playVisible} at the foot=${focused.atFoot}`,
    );
    await rctx.close();
  }
  {
    // The citation badge on a rendered passage. The generic per-page
    // sweep loads a bare read.html, where no badge is visible yet (the
    // provenance line arrives with the verses), so it has only ever
    // WARNed here. This is the check that sweep could not make.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForSelector("#verseContainer .badge[data-source-ids]", { timeout: 15000 }).catch(() => {});
    const badge = page.locator("#verseContainer .badge[data-source-ids]:visible").first();
    const present = (await badge.count()) > 0;
    let opened = false, closed = false, ids = "";
    if (present) {
      ids = (await badge.getAttribute("data-source-ids")) || "";
      await badge.click();
      opened = await page.locator(".cite-popover").waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false);
      await page.keyboard.press("Escape");
      closed = await page.locator(".cite-popover").waitFor({ state: "detached", timeout: 3000 }).then(() => true, () => false);
    }
    report(
      "read-badge-popover", "read.html", present && opened && closed,
      present ? `badge [${ids}] on the rendered passage opens=${opened}, Escape closes=${closed}` : "no cited badge rendered with the passage",
    );
    report("read-badge-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
  {
    // Word-by-word meanings (assets/wordbw.js): renders at the default
    // Simple depth, escapes the API's text like every other external
    // string, and drops the "end" ayah-marker pseudo-word.
    const rctx = await newContext({ apiMode: "stub" });
    const page = await rctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
    await page.waitForSelector(".wbw-strip .wbw-en", { timeout: 15000 }).catch(() => {});
    const state = await page.evaluate(() => {
      const strips = [...document.querySelectorAll(".wbw-strip")];
      const shown = strips.filter((el) => el.offsetParent !== null);
      const words = [...document.querySelectorAll(".wbw-strip .wbw-word")];
      return {
        depth: document.documentElement.getAttribute("data-depth"),
        shown: shown.length,
        words: words.length,
        endMarker: words.some((w) => /^\d+$/.test(w.textContent.trim())),
        xss: window.__xss,
        injectedImg: !!document.querySelector('.wbw-strip img[src="x"]'),
        payloadAsText: (document.querySelector(".wbw-en") || {}).textContent?.includes("hostile"),
        cite: !!document.querySelector('.wbw-strip .badge[data-source-ids="qcf-wbw-en"]'),
        credits: [...document.querySelectorAll(".wbw-credit")].map((el) => el.textContent.trim()),
        cache: (() => {
          try {
            const c = JSON.parse(localStorage.getItem("qd_wbwcache"));
            return { v: c.v, dated: Object.values(c.entries).every((e) => Date.now() - e.t < 60000) };
          } catch (e) {
            return null;
          }
        })(),
      };
    });
    const ok =
      state.depth === "simple" &&
      state.shown === 3 &&
      state.words === 6 &&
      !state.endMarker &&
      state.cite;
    report("read-wbw", "read.html", ok, `depth=${state.depth} strips=${state.shown} words=${state.words} endMarkerRendered=${state.endMarker} cited=${state.cite}`);
    const inert = state.xss === undefined && !state.injectedImg && state.payloadAsText === true;
    report("read-wbw-xss", "read.html", inert, `__xss=${state.xss} injectedImg=${state.injectedImg} payloadShownAsText=${state.payloadAsText}`);
    // Quran Foundation's terms: "Quran data provided by Quran Foundation"
    // wherever its content shows (once per passage here), and no caching
    // past one week (every entry dated; an older one refetched).
    report("read-wbw-credit", "read.html",
      state.credits.length === 1 && state.credits[0].includes("Quran data provided by Quran Foundation"),
      `credit lines ${state.credits.length}: "${(state.credits[0] || "").slice(0, 70)}"`);
    await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem("qd_wbwcache"));
      const k = c.order[0];
      c.entries[k] = { t: Date.now() - 8 * 24 * 3600 * 1000, d: { "103:1": [["وَٱلْعَصْرِ", "STALE-ENTRY"]] } };
      localStorage.setItem("qd_wbwcache", JSON.stringify(c));
    });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".wbw-strip .wbw-en", { timeout: 15000 }).catch(() => {});
    const stale = await page.evaluate(() => document.body.textContent.includes("STALE-ENTRY"));
    report("read-wbw-cache-week", "read.html", !!state.cache && state.cache.v === 2 && state.cache.dated && !stale,
      `cache v${state.cache && state.cache.v}, entries dated ${state.cache && state.cache.dated}; an 8-day-old entry shown ${stale}`);
    report("read-wbw-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await rctx.close();
  }
}

// ── read.html: the root-detail panel opens the root you clicked ─────
// This shipped resolving the clicked word's Buckwalter root against
// roots-index.json (keyed by canonical Latin) with a substring match.
// Digraphs collapse under that comparison, so 76 of 1642 roots opened a
// DIFFERENT root's Arabic, frequency, occurrences and derived forms --
// under the green Verified badge. Nothing caught it because no check had
// ever clicked one of these buttons.
//
// Surah 114:4 is the sharpest case available in a short surah: the word
// is from kh-n-s (خ ن س, "to withdraw"), and the old matcher resolved it
// to k-h-n (ك ه ن, "soothsayer"). The assertion is on the Arabic the
// panel renders, not just the title, because the title and the body read
// from different places and only the body carries the statistics.
if (runCheck("rootdetail") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const rctx = await newContext({ apiMode: "stub" });
  const page = await rctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  // The word table needs morphology (study depth or deeper), and it lives
  // inside <details class="xref-panel">, which only renders open at
  // encyclopedic. Both conditions are met by asking for encyclopedic.
  await page.addInitScript(() => {
    try {
      const s = JSON.parse(localStorage.getItem("qd_state") || "{}");
      s.seen = true;
      s.depth = "encyclopedic";
      localStorage.setItem("qd_state", JSON.stringify(s));
    } catch (e) {}
  });
  await page.goto(`${BASE}/read.html?s=114&a=1-5`, { waitUntil: "load" });
  const btn = 'button.root-detail-btn[data-root="xns"]';
  await page.waitForSelector(btn, { timeout: 15000 }).catch(() => {});
  const found = await page.locator(btn).count();
  if (!found) {
    report("read-rootdetail", "read.html", false, "no root-detail button for kh-n-s at 114:4 -- word table did not render");
  } else {
    const label = await page.locator(btn).first().textContent();
    await page.locator(btn).first().click();
    // The settings panel is also role="dialog", so match the root modal by
    // its aria-label prefix. A wrong root still produces "Root: ...", so
    // this narrowing cannot mask the regression it is here to catch.
    await page
      .waitForSelector('[role="dialog"][aria-label^="Root:"]', { timeout: 5000 })
      .catch(() => {});
    const shown = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"][aria-label^="Root:"]');
      if (!d)
        return {
          title: [...document.querySelectorAll('[role="dialog"]')]
            .map((x) => x.getAttribute("aria-label"))
            .join(", ") || "(no dialog)",
          arabic: "",
        };
      return {
        title: d.getAttribute("aria-label") || "",
        arabic: (d.querySelector(".ar") || {}).textContent?.trim() || "",
      };
    });
    // خ ن س is kh-n-s; ك ه ن is k-h-n, what the substring matcher returned.
    const ok =
      !!shown &&
      (label || "").trim() === "kh-n-s" &&
      shown.title === "Root: kh-n-s" &&
      shown.arabic === "خ ن س";
    report(
      "read-rootdetail",
      "read.html",
      ok,
      shown
        ? `button="${(label || "").trim()}" title="${shown.title}" arabic="${shown.arabic}" (want kh-n-s / خ ن س)`
        : "clicking the root opened no dialog",
    );
  }
  report("read-rootdetail-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await rctx.close();
}

// ── read.html: translation picker (assets/trans-picker.js) ──────────
// Search, apply as one batched commit (not per-checkbox), Escape closes
// and restores focus, and a change made inside the dialog without
// confirming must not silently persist.
if (runCheck("transpicker") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const tctx = await newContext({ apiMode: "stub" });
  const page = await tctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
  await page.waitForSelector(".trans-open-btn", { timeout: 15000 }).catch(() => {});
  // read.html's own deep-link ("hasParams") path renders twice on a
  // fresh load -- once from app.js's unconditional qd:depth-changed
  // dispatch on DOMContentLoaded, again from its documented "load +
  // 200ms" idle fallback -- and the second pass replaces the verse
  // markup, which would detach a trigger clicked in that window before
  // this check ever touches it. Pre-existing on main, independent of
  // the picker; settling past it here tests the picker in the steady
  // state a reader actually interacts in, not that unrelated race.
  await page.waitForTimeout(500);
  // The translations control lives in Options now; with a passage on
  // screen that is folded behind the context bar, as a reader finds it.
  const optionsBtn = page.locator('.read-context [data-ctx="options"]');
  if (await optionsBtn.isVisible().catch(() => false)) await optionsBtn.click();
  const trigger = page.locator(".trans-open-btn").first();
  const before = await trigger.textContent().catch(() => null);
  await trigger.click();
  await page.waitForSelector(".qd-picker-overlay .qd-list-row", { timeout: 5000 }).catch(() => {});
  const totalRows = await page.locator(".qd-picker-overlay .qd-list-row").count();
  await page.fill(".qd-picker-q", "asad");
  await page.waitForTimeout(150);
  const filteredRows = await page.locator(".qd-picker-overlay .qd-list-row").count();
  await page.fill(".qd-picker-q", "");
  await page.waitForTimeout(150);
  // Check a box, then abandon via Escape (not confirm) -- this must not
  // persist, the same contract every other unsaved-edit dialog on the
  // site honors.
  await page.locator('.qd-picker-overlay [data-item="en.asad"]').check();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  const overlayGoneOnEscape = (await page.locator(".qd-picker-overlay").count()) === 0;
  const focusRestored = await page.evaluate(
    () => document.activeElement && document.activeElement.classList.contains("trans-open-btn"),
  );
  const abandonedState = await page.evaluate(() =>
    (JSON.parse(localStorage.getItem("qd_state") || "{}").translations || []).includes("en.asad"),
  );
  report(
    "read-transpicker-search",
    "read.html",
    totalRows > 0 && filteredRows > 0 && filteredRows < totalRows,
    `${totalRows} rows unfiltered, ${filteredRows} rows for "asad"`,
  );
  report(
    "read-transpicker-escape",
    "read.html",
    overlayGoneOnEscape && focusRestored && !abandonedState,
    `overlayGone=${overlayGoneOnEscape} focusRestored=${focusRestored} abandonedEditPersisted=${abandonedState} (want false)`,
  );
  // Reopen and actually apply -- one batched commit, not a reload per
  // checkbox: the button label, the qd_state, and the URL's ?t= must
  // all reflect the FULL new set after a single confirm.
  await trigger.click();
  await page.waitForSelector(".qd-picker-overlay .qd-list-row", { timeout: 5000 }).catch(() => {});
  await page.locator('.qd-picker-overlay [data-item="en.asad"]').check();
  await page.click(".qd-picker-confirm");
  await page.waitForTimeout(400);
  const after = await trigger.textContent().catch(() => null);
  const appliedState = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("qd_state") || "{}").translations || [],
  );
  const url = new URL(page.url());
  const tParam = (url.searchParams.get("t") || "").split(",");
  const ok =
    before !== after &&
    appliedState.includes("en.asad") &&
    tParam.includes("en.asad");
  report(
    "read-transpicker-apply",
    "read.html",
    ok,
    `before="${(before || "").trim()}" after="${(after || "").trim()}" qd_state=${JSON.stringify(appliedState)} ?t=${tParam.join(",")}`,
  );
  report("read-transpicker-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await tctx.close();
}

// ── read.html: the Listen experience a first-time visitor meets ──────
// Everything here was found by walking the page at 375px with the audio
// CDN unreachable, which is also the state of every offline reader and
// of this audit itself.
if (runCheck("listennav") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  // sessionStorage pre-seeded with a RESOLVED MISS: the probe walks four
  // candidates at 8s each, so waiting it out would add half a minute to
  // the suite to reach the state every offline reader reaches anyway.
  const seedMiss = (ctx, mode) =>
    ctx.addInitScript(([m]) => {
      try {
        sessionStorage.setItem("qd_listen_tr_v1:en.walk", JSON.stringify({ edition: null }));
        if (m) localStorage.setItem("qd_listen_mode_v2", m);
      } catch (e) {}
    }, [mode]);

  for (const mode of ["ar", "en", "ar-en"]) {
    const lctx = await newContext({ apiMode: "stub" });
    await seedMiss(lctx, mode);
    const page = await lctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${BASE}/read.html?s=1&a=1-7`, { waitUntil: "load" });
    await page.waitForSelector("#listenPanel [data-listen-play]", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);

    // A probe that has finished and found nothing must SAY so. The note
    // shipped in the markup promises the choices are still coming, which
    // is true only while the probe runs; it used to stand forever,
    // leaving an offline reader unable to tell waiting from absent.
    const note = ((await page.locator("[data-listen-english-status]").textContent()) || "").trim();
    const namesFallback =
      mode === "ar" ||
      (mode === "en" && /plays Arabic instead/i.test(note)) ||
      (mode === "ar-en" && /Arabic legs only/i.test(note));
    report(
      `listen-english-miss-${mode}`,
      "read.html",
      /unavailable/i.test(note) && !/appear after/i.test(note) && namesFallback,
      `saved mode "${mode}" sees: "${note}"`,
    );
    if (mode === "ar") {
      // The transport is a bar fixed to the foot of the viewport. As a
      // card it sat ~1,200px down a phone screen with nothing above it
      // saying the passage could be heard; then, stuck to the top under
      // the nav, it took 39% of the screen.
      const bar = await page.evaluate(() => {
        const play = document.querySelector("#listenPanel [data-listen-play]").getBoundingClientRect();
        const host = document.getElementById("listenPanel").getBoundingClientRect();
        return {
          playTop: Math.round(play.top),
          playBottom: Math.round(play.bottom),
          playH: Math.round(play.height),
          hostBottom: Math.round(host.bottom),
          hostH: Math.round(host.height),
          vh: window.innerHeight,
          // The phone tab bar's top, where the bar rides; else the foot.
          foot: (() => {
            const t = document.querySelector(".qd-tabbar");
            return Math.round(t && t.getClientRects().length ? t.getBoundingClientRect().top : window.innerHeight);
          })(),
          transports: document.querySelectorAll("[data-listen-play]").length,
        };
      });
      report(
        "listen-bar-in-first-screen",
        "read.html",
        bar.playBottom <= bar.vh && bar.playTop > bar.vh / 2 && bar.playH >= 44 &&
          Math.abs(bar.hostBottom - bar.foot) <= 1 && bar.transports === 1,
        `Play at y=${bar.playTop}-${bar.playBottom} of ${bar.vh}, ${bar.playH}px; bar ${bar.hostH}px tall, bottom at ${bar.hostBottom} (want ${bar.foot}); transports=${bar.transports} (want 1)`,
      );

      // The recited verse must fit between the passage's sticky context
      // bar and the transport. With the old top panel the band was 445px
      // and no verse card fitted, so the translation being recited was
      // always off-screen.
      const band = await page.evaluate(async () => {
        const pl = window.qdListenPlayer;
        const out = [];
        pl.armed = true;
        for (const i of [1, pl.items.length - 1]) {
          pl.point ? pl.point(i) : (pl.idx = i);
          pl.emit();
          await new Promise((r) => setTimeout(r, 700));
          const v = pl.items[i].el.getBoundingClientRect();
          const ctx = document.querySelector(".read-context").getBoundingClientRect();
          const barTop = document.querySelector("#listenPanel").getBoundingClientRect().top;
          out.push({ i, top: Math.round(v.top), bottom: Math.round(v.bottom), ctxBottom: Math.round(ctx.bottom), barTop: Math.round(barTop) });
        }
        pl.armed = false;
        pl.emit();
        return out;
      });
      report(
        "listen-verse-fits-band",
        "read.html",
        band.every((b) => b.top >= b.ctxBottom - 1 && b.bottom <= b.barTop + 1),
        band.map((b) => `verse ${b.i + 1}: ${b.top}-${b.bottom} within ${b.ctxBottom}-${b.barTop}`).join("; "),
      );

      // Nothing floating in the corners may cover the bar.
      const cover = await page.evaluate(() => {
        const barTop = document.querySelector("#listenPanel").getBoundingClientRect().top;
        return [".settings", ".back-to-top", "#notebookToggle"]
          .map((sel) => {
            const el = document.querySelector(sel);
            if (!el || !el.getClientRects().length) return null;
            const r = el.getBoundingClientRect();
            // An empty box (the corner stack on a phone, its buttons
            // moved into the Menu tab) covers nothing.
            if (!r.width || !r.height) return null;
            return { sel, bottom: Math.round(r.bottom), barTop: Math.round(barTop) };
          })
          .filter(Boolean);
      });
      report(
        "listen-bar-uncovered",
        "read.html",
        cover.every((c) => c.bottom <= c.barTop + 1),
        cover.map((c) => `${c.sel} bottom ${c.bottom} vs bar top ${c.barTop}`).join("; ") || "no floating controls",
      );

      // The sheet: opened from the bar, focus into it, Escape closes it
      // and returns focus to the button that opened it.
      await page.click("#listenPanel [data-listen-more]");
      await page.waitForTimeout(250);
      const opened = await page.evaluate(() => ({
        visible: !document.querySelector("[data-listen-sheet]").hidden,
        expanded: document.querySelector("[data-listen-more]").getAttribute("aria-expanded"),
        focusInSheet: !!(document.activeElement && document.activeElement.closest("[data-listen-sheet]")),
      }));
      // Listening time: the sheet names how long the passage's Arabic
      // takes with the chosen reciter, summed from the measured verse
      // durations for exactly the verses on the page.
      await page.waitForSelector("[data-listen-time]:not([hidden])", { timeout: 5000 }).catch(() => {});
      const lt = await page.evaluate(async () => {
        const line = document.querySelector("[data-listen-time]");
        const pl = window.qdListenPlayer;
        const id = (window.qdState && window.qdState.reciter) || "ar.husary";
        let expected = null;
        try {
          const secs = await (await fetch("/data/recitation/verse-seconds/" + id + ".json")).json();
          expected = pl.items.reduce((a, it) => a + secs[it.arNumber - 1], 0);
        } catch (e) {}
        return { shown: !!line && !line.hidden, text: line ? line.textContent : "", expected };
      });
      const mins = lt.expected == null ? null : lt.expected / 60;
      const want = mins == null ? null : mins < 1 ? "under a minute" : `about ${Math.round(mins)} min`;
      report(
        "listen-time",
        "read.html",
        lt.shown && want != null && lt.text.includes(want) && /Arabic recitation/.test(lt.text),
        `"${lt.text}" (measured sum ${lt.expected == null ? "unavailable" : lt.expected.toFixed(1) + " s"}, want "${want}")`,
      );

      // Reflect is not transport: it lives in the sheet's options, not
      // the group a screen reader announces as "Recitation transport".
      const shape = await page.evaluate(() => {
        const r = document.querySelector("[data-listen-reflect]");
        return {
          inTransport: !!document.querySelector(".listen-controls [data-listen-reflect]"),
          inOptions: !!document.querySelector(".listen-options [data-listen-reflect]"),
          reflectH: r ? Math.round(r.getBoundingClientRect().height) : 0,
          reflectW: r ? Math.round(r.getBoundingClientRect().width) : 0,
        };
      });
      report(
        "listen-reflect-out-of-transport",
        "read.html",
        !shape.inTransport && shape.inOptions && shape.reflectH >= 44 && shape.reflectW < 375,
        `Reflect in .listen-controls=${shape.inTransport}, in .listen-options=${shape.inOptions}, ${shape.reflectW}x${shape.reflectH}px`,
      );

      // Repeat cycles off -> verse -> passage -> off, and a looped
      // passage starts again at its first verse instead of ending.
      const rep = await page.evaluate(() => {
        const btn = document.querySelector("[data-listen-repeat]");
        const pl = window.qdListenPlayer;
        const seen = [];
        for (let k = 0; k < 4; k++) {
          seen.push((pl.repeat ? "verse" : pl.loop ? "passage" : "off") + "/" + btn.getAttribute("aria-pressed"));
          btn.click();
        }
        pl.repeat = false;
        pl.setLoop(true);
        pl.seek(pl.items.length - 1);
        pl.leg = "ar";
        pl.mode = "ar";
        pl.playing = true;
        pl.advance();
        const wrapped = { idx: pl.idx, ended: pl.ended };
        pl.setLoop(false);
        pl.seek(pl.items.length - 1);
        pl.playing = true;
        pl.advance();
        const stopped = { ended: pl.ended };
        pl.playing = false;
        return { seen, wrapped, stopped };
      });
      report(
        "listen-repeat-cycles",
        "read.html",
        rep.seen.join(",") === "off/false,verse/true,passage/true,off/false" &&
          rep.wrapped.idx === 0 && rep.wrapped.ended === false && rep.stopped.ended === true,
        `states ${rep.seen.join(" -> ")}; looped passage after its last verse: idx ${rep.wrapped.idx}, ended=${rep.wrapped.ended} (want 0, false); unlooped: ended=${rep.stopped.ended} (want true)`,
      );

      // Sleep timer: one press arms 15 minutes; when it fires, playback
      // pauses and the bar says why.
      const sleep = await page.evaluate(async () => {
        const btn = document.querySelector("[data-listen-sleep]");
        btn.click();
        const armed = { pressed: btn.getAttribute("aria-pressed"), label: btn.textContent };
        const panel = window.qdListenPanel;
        const pl = window.qdListenPlayer;
        pl.playing = true;
        panel.setSleep(Date.now() + 60);
        await new Promise((r) => setTimeout(r, 300));
        const status = document.querySelector("[data-listen-status]");
        return {
          armed,
          playingAfter: pl.playing,
          said: status && !status.hidden ? status.textContent : "",
          pressedAfter: btn.getAttribute("aria-pressed"),
        };
      });
      report(
        "listen-sleep-timer",
        "read.html",
        sleep.armed.pressed === "true" && /15 min/.test(sleep.armed.label) &&
          sleep.playingAfter === false && /sleep timer/i.test(sleep.said) && sleep.pressedAfter === "false",
        `armed: "${sleep.armed.label}" pressed=${sleep.armed.pressed}; on expiry playing=${sleep.playingAfter}, status "${sleep.said}", pressed=${sleep.pressedAfter}`,
      );

      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      const closed = await page.evaluate(() => ({
        hidden: document.querySelector("[data-listen-sheet]").hidden,
        focusOnMore: !!(document.activeElement && document.activeElement.hasAttribute("data-listen-more")),
      }));
      report(
        "listen-sheet",
        "read.html",
        opened.visible && opened.expanded === "true" && opened.focusInSheet && closed.hidden && closed.focusOnMore,
        `open: visible=${opened.visible} aria-expanded=${opened.expanded} focus inside=${opened.focusInSheet}; Escape: closed=${closed.hidden} focus back on the button=${closed.focusOnMore}`,
      );
    }
    report(`listen-nav-console-${mode}`, "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
    await lctx.close();
  }

  // With the audio feature switched off there is no bar, no per-verse
  // play button, and no space reserved at the foot of the page.
  const offctx = await newContext({ apiMode: "stub" });
  await offctx.addInitScript(() => {
    try {
      localStorage.setItem("qd_state", JSON.stringify({ seen: true, features: { showAudio: false } }));
    } catch (e) {}
  });
  const off = await offctx.newPage();
  await off.goto(`${BASE}/read.html?s=1&a=1-7`, { waitUntil: "load" });
  await off.waitForTimeout(1200);
  const audioOff = await off.evaluate(() => ({
    panel: document.getElementById("listenPanel").hidden,
    playFrom: document.querySelectorAll("[data-listen-from]").length,
    reserved: document.documentElement.classList.contains("qd-has-listen"),
    verses: document.querySelectorAll("#verseContainer .verse").length,
  }));
  report(
    "listen-absent-without-audio",
    "read.html",
    audioOff.panel === true && audioOff.playFrom === 0 && audioOff.reserved === false && audioOff.verses > 0,
    `audio off over ${audioOff.verses} verses: bar hidden=${audioOff.panel}, per-verse play buttons=${audioOff.playFrom} (want 0), foot reserved=${audioOff.reserved} (want false)`,
  );
  await offctx.close();
}

// ── Phones: chrome, reflection in place, and coming back ─────────────
// Measured before this work at 375x667: header + nav 249px on every
// page, first verse at y=670 (a full iPhone SE screen down), a two-row
// context bar, verse permalinks 16x17px, Reflect sending the reader
// ~6,700px away from the verse, a saved note leaving no trace on it,
// and a bare /read opening al-Fatihah whatever was read last.
if (runCheck("mobile") && !PAGE_FILTER && !LIVE) {
  // Every page asks iOS to draw under the home indicator, which is what
  // makes env(safe-area-inset-*) mean anything.
  const noFit = readdirSync(ROOT)
    .filter((f) => f.endsWith(".html"))
    .filter((f) => {
      const html = readFileSync(join(ROOT, f), "utf8");
      const m = html.match(/<meta\s+name="viewport"\s+content="([^"]*)"/);
      return m && !/viewport-fit=cover/.test(m[1]);
    });
  report("mobile-viewport-fit", "all pages", noFit.length === 0, noFit.length ? `missing viewport-fit=cover: ${noFit.join(", ")}` : "every page's viewport meta has viewport-fit=cover");

  const mctx = await newContext({ apiMode: "stub" });
  const page = await mctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`${BASE}/read.html?s=1&a=1-7`, { waitUntil: "load" });
  await page.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
  const chrome = await page.evaluate(() => {
    const h = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    const rows = new Set([...document.querySelectorAll("nav.primary .nav-group-btn")].map((b) => Math.round(b.getBoundingClientRect().top)));
    const v = document.querySelector("#verseContainer .verse").getBoundingClientRect();
    return {
      header: h("header.site"),
      nav: h("nav.primary"),
      navRows: rows.size,
      ctx: h(".read-context"),
      firstVerse: Math.round(v.top + window.scrollY),
      vh: window.innerHeight,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  report(
    "mobile-chrome-compact",
    "read.html",
    chrome.header + chrome.nav <= 130 && chrome.navRows === 1 && chrome.ctx <= 60 && chrome.firstVerse < chrome.vh && chrome.overflow <= 0,
    `header ${chrome.header}px + nav ${chrome.nav}px (want <=130), nav rows=${chrome.navRows}, context bar ${chrome.ctx}px (want <=60), first verse at y=${chrome.firstVerse} of ${chrome.vh}, overflow ${chrome.overflow}px`,
  );

  // Reflection opens under the verse, keeps both on screen, and leaves
  // a mark that survives a reload and reopens the note.
  const v3 = page.locator("#verseContainer .verse").nth(2);
  await v3.locator(".verse-more-btn").click();
  await v3.locator('[data-act="reflect"]').click();
  await page.waitForTimeout(500);
  const inPlace = await page.evaluate(() => {
    const ed = document.querySelector(".verse-note");
    const v = ed && ed.closest(".verse");
    const er = ed && ed.getBoundingClientRect();
    // On a 667px screen a full verse card plus the editor does not fit,
    // so what has to stay visible is the verse's own text (Arabic or its
    // translation) directly above the editor, not all of it.
    const texts = v ? [...v.querySelectorAll(".ar, .translation .text")] : [];
    const onScreen = texts.some((t) => {
      const r = t.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight && r.height > 0;
    });
    const area = document.getElementById("verseNoteArea");
    return {
      verse: v && v.getAttribute("data-ayah"),
      focused: document.activeElement === area,
      editorOnScreen: !!er && er.top >= 0 && er.bottom <= window.innerHeight,
      verseOnScreen: onScreen,
      font: area ? parseFloat(getComputedStyle(area).fontSize) : 0,
      editors: document.querySelectorAll(".verse-note").length,
    };
  });
  report(
    "mobile-reflect-in-place",
    "read.html",
    inPlace.verse === "3" && inPlace.focused && inPlace.editorOnScreen && inPlace.verseOnScreen && inPlace.font >= 16 && inPlace.editors === 1,
    `editor under verse ${inPlace.verse} (want 3), focused=${inPlace.focused}, editor on screen=${inPlace.editorOnScreen}, verse text on screen beside it=${inPlace.verseOnScreen}, textarea ${inPlace.font}px (want >=16, or iOS zooms), editors on page=${inPlace.editors}`,
  );
  await page.fill("#verseNoteArea", "A reflection on this verse");
  await page.waitForTimeout(600);
  await page.click(".verse-note-done");
  await page.waitForTimeout(300);
  const marked = await page.evaluate(() => !!document.querySelector('#verseContainer .verse[data-ayah="3"] .verse-note-mark'));
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  const markAfter = await page.evaluate(() => !!document.querySelector('#verseContainer .verse[data-ayah="3"] .verse-note-mark'));
  if (markAfter) await page.click('#verseContainer .verse[data-ayah="3"] .verse-note-mark');
  await page.waitForTimeout(300);
  const reopened = await page.evaluate(() => (document.getElementById("verseNoteArea") || {}).value || "");
  report(
    "mobile-note-mark",
    "read.html",
    marked && markAfter && reopened === "A reflection on this verse",
    `mark after Done=${marked}, after reload=${markAfter}, reopened with "${reopened}"`,
  );
  report("mobile-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await mctx.close();

  // Coming back: a bare /read reopens the last passage at the verse the
  // reader had reached, and the home page offers that first.
  const rctx = await newContext({ apiMode: "stub", seenState: false });
  await rctx.addInitScript(() => {
    try {
      localStorage.setItem(
        "qd_state",
        JSON.stringify({
          seen: true,
          progress: { lastRead: { s: 2, a: "1-5" }, lastVerse: { s: 2, a: 4 }, methodStripDismissed: true, exercises: {}, paths: {} },
        }),
      );
    } catch (e) {}
  });
  const rp = await rctx.newPage();
  await rp.setViewportSize({ width: 375, height: 667 });
  await rp.goto(`${BASE}/read.html`, { waitUntil: "load" });
  await rp.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
  await rp.waitForTimeout(1200);
  const back = await rp.evaluate(() => {
    const v = document.querySelector('#verseContainer .verse[data-ayah="4"]');
    const r = v && v.getBoundingClientRect();
    return {
      search: location.search,
      scrolled: window.scrollY > 0,
      verseOnScreen: !!r && r.top < window.innerHeight && r.bottom > 0,
    };
  });
  report(
    "mobile-resume",
    "read.html",
    /[?&]s=2(&|$)/.test(back.search) && back.scrolled && back.verseOnScreen,
    `bare /read opened ${back.search}; scrolled=${back.scrolled}; saved verse 2:4 on screen=${back.verseOnScreen}`,
  );
  await rp.goto(`${BASE}/index.html`, { waitUntil: "load" });
  await rp.waitForTimeout(800);
  const home = await rp.evaluate(() => {
    const main = document.getElementById("main");
    const first = [...main.children].find((c) => c.getClientRects().length && c.getBoundingClientRect().height > 0);
    const link = document.getElementById("continueLink");
    return {
      firstId: first && first.id,
      text: (document.getElementById("continueText") || {}).textContent || "",
      href: link && link.getAttribute("href"),
    };
  });
  report(
    "mobile-continue-first",
    "index.html",
    home.firstId === "continueSection" && /al-Baqarah 2:4/.test(home.text) && /#resume$/.test(home.href || ""),
    `first visible block #${home.firstId}; "${home.text}"; link ${home.href}`,
  );
  await rctx.close();

  // A juz is remembered too.
  const jctx = await newContext({ apiMode: "stub", seenState: false });
  await jctx.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("jseeded")) {
        sessionStorage.setItem("jseeded", "1");
        localStorage.setItem("qd_state", JSON.stringify({ seen: true, progress: { lastRead: { j: 15 }, exercises: {}, paths: {} } }));
      }
    } catch (e) {}
  });
  const jp = await jctx.newPage();
  await jp.goto(`${BASE}/read.html`, { waitUntil: "load" });
  await jp.waitForTimeout(1500);
  const juzBack = await jp.evaluate(() => location.search);
  report("mobile-resume-juz", "read.html", /[?&]j=15\b/.test(juzBack), `bare /read with a juz last read opened ${juzBack}`);
  await jctx.close();
}

// ── /read holds still while the passage arrives ─────────────────────
if (runCheck("readshift") && !PAGE_FILTER && !LIVE) {
  for (const [width, height] of [[390, 844], [1350, 940]]) {
    for (const path of ["/read.html", "/read.html?s=1&a=1-7"]) {
      const ctx = await newContext({ apiMode: "stub" });
      await ctx.addInitScript(() => {
        window.__cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
        }).observe({ type: "layout-shift", buffered: true });
      });
      const page = await ctx.newPage();
      await page.setViewportSize({ width, height });
      await page.goto(`${BASE}${path}`, { waitUntil: "load" });
      await page.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const cls = await page.evaluate(() => window.__cls);
      const verses = await page.locator("#verseContainer .verse").count();
      report(
        "read-layout-shift",
        "read.html",
        verses > 0 && cls < 0.1,
        `${path} at ${width}px: layout shift ${cls.toFixed(3)} (want <0.1), ${verses} verses`,
      );
      await ctx.close();
    }
  }
}

// The same, on a connection that stalls mid-document: the page must not
// paint before the script that lays it out has run (link rel=expect).
if (runCheck("readshift") && !PAGE_FILTER && !LIVE) {
  const { createServer } = await import("node:http");
  const html = readFileSync(join(ROOT, "read.html"), "utf8");
  const cut = html.lastIndexOf("<script>", html.indexOf("maybeShowMethodStrip"));
  const slow = createServer(async (req, res) => {
    if (req.url === "/read.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.write(html.slice(0, cut));
      setTimeout(() => res.end(html.slice(cut)), 1500);
      return;
    }
    const up = await fetch(`${BASE}${req.url}`);
    res.writeHead(up.status, { "content-type": up.headers.get("content-type") || "text/plain" });
    res.end(Buffer.from(await up.arrayBuffer()));
  });
  await new Promise((ready) => slow.listen(0, "127.0.0.1", ready));
  const ctx = await newContext({ apiMode: "stub" });
  await ctx.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${slow.address().port}/read.html`, { waitUntil: "load" });
  await page.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const cls = await page.evaluate(() => window.__cls);
  const verses = await page.locator("#verseContainer .verse").count();
  report(
    "read-layout-shift",
    "read.html",
    verses > 0 && cls < 0.1,
    `stalled mid-document at 390px: layout shift ${cls.toFixed(3)} (want <0.1), ${verses} verses`,
  );
  await ctx.close();
  slow.closeAllConnections();
  slow.close();
}

// ── Remaining audit items: load order, keeping data, Replay, home ────
if (runCheck("finish") && !PAGE_FILTER && !LIVE) {
  // /read loads its study-only scripts after the page has finished, so
  // the first verse does not wait for them (~5.7s -> ~4.1s on a
  // throttled phone when this landed). They must still arrive and work.
  const LAZY = ["ask-routes", "ask", "glossary", "lenses", "discovery-worksheet", "cite-page", "feedback", "path-data", "path-ribbon", "issue-url"];
  const readSrc = readFileSync(join(ROOT, "read.html"), "utf8");
  const eager = LAZY.filter((n) => new RegExp(`<script src="assets/${n}\\.js"`).test(readSrc));
  const fctx = await newContext({ apiMode: "stub" });
  const page = await fctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
  await page.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const late = await page.evaluate((names) => ({
    loaded: names.filter((n) => [...document.scripts].some((s) => (s.getAttribute("src") || "") === `assets/${n}.js`)),
    lensMounted: !!(document.getElementById("lensSection") || {}).firstChild,
    worksheetMounted: !!(document.getElementById("discoveryWorksheetSection") || {}).firstChild,
  }), LAZY);
  report(
    "lazy-study-scripts",
    "read.html",
    eager.length === 0 && late.loaded.length === LAZY.length && late.lensMounted && late.worksheetMounted,
    `in the page's own markup: ${eager.join(", ") || "none"} (want none); loaded after the page: ${late.loaded.length}/${LAZY.length}; lens panel mounted=${late.lensMounted}, worksheet mounted=${late.worksheetMounted} (both catch up on the passage that loaded before them)`,
  );

  // Read's listening sheet links to Replay for the passage's surah.
  const replayHref = await page.evaluate(() => (document.querySelector("#listenPanel [data-listen-replay]") || {}).getAttribute
    ? document.querySelector("#listenPanel [data-listen-replay]").getAttribute("href") : null);
  report("read-links-replay", "read.html", replayHref === "/replay?s=103&v=1", `sheet link: ${replayHref} (want /replay?s=103&v=1)`);

  // One file out, and back in.
  await page.evaluate(() => {
    localStorage.setItem("qd_notes", JSON.stringify({ "103:2": { text: "Kept across devices", updated: "2026-09-26T00:00:00Z" } }));
    localStorage.setItem("qd_listen_voice_v1", "fr.leclerc");
  });
  await page.click("#gearBtn");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 5000 }).catch(() => null),
    page.click("#exportData"),
  ]);
  let backup = null;
  if (download) {
    const path = await download.path();
    try { backup = JSON.parse(readFileSync(path, "utf8")); } catch (e) {}
  }
  const exported = !!backup && backup.format === "divine-discourses-backup" &&
    typeof backup.data.qd_notes === "string" && backup.data.qd_listen_voice_v1 === "fr.leclerc" &&
    !("qd_apicache" in backup.data);
  report(
    "data-export",
    "read.html",
    exported,
    backup ? `format=${backup.format}; keys ${Object.keys(backup.data).join(", ")}` : "no download",
  );
  if (backup) {
    await page.evaluate(() => {
      localStorage.removeItem("qd_notes");
      localStorage.removeItem("qd_listen_voice_v1");
    });
    backup.data.evil_key = "x";
    page.once("dialog", (d) => d.accept());
    const reloaded = page.waitForNavigation({ waitUntil: "load", timeout: 10000 }).catch(() => null);
    await page.setInputFiles("#importData", {
      name: "divine-discourses-backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(backup)),
    });
    await reloaded;
    await page.waitForTimeout(800);
  }
  const restored = await page.evaluate(() => ({
    note: (JSON.parse(localStorage.getItem("qd_notes") || "{}")["103:2"] || {}).text || "",
    voice: localStorage.getItem("qd_listen_voice_v1"),
    evil: localStorage.getItem("evil_key"),
  }));
  report(
    "data-import",
    "read.html",
    restored.note === "Kept across devices" && restored.voice === "fr.leclerc" && restored.evil === null,
    `restored note "${restored.note}", voice ${restored.voice}; unknown key written=${restored.evil !== null} (want false)`,
  );
  report("finish-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await fctx.close();

  // Replay uses the voice chosen on Read.
  const rctx = await newContext({ apiMode: "stub" });
  await rctx.addInitScript(() => {
    try {
      localStorage.setItem("qd_listen_voice_v1", "ur.khan");
      sessionStorage.setItem("qd_listen_tr_v1:ur.khan", JSON.stringify({ edition: "ur.khan", bitrate: 64 }));
    } catch (e) {}
  });
  const rp = await rctx.newPage();
  await rp.goto(`${BASE}/replay.html?s=103`, { waitUntil: "load" });
  await rp.waitForTimeout(2000);
  const rv = await rp.evaluate(() => ({
    note: (document.getElementById("englishAudioNote") || {}).textContent || "",
    lang: (document.getElementById("btnLang") || {}).textContent || "",
  }));
  report(
    "replay-shares-voice",
    "replay.html",
    /ur\.khan/.test(rv.note) && /Arabic|Urdu/.test(rv.lang),
    `note names ur.khan=${/ur\.khan/.test(rv.note)}; mode button "${rv.lang}"`,
  );
  await rctx.close();

  // Home: the install offer follows the reading, not the other way round.
  const hctx = await newContext({ apiMode: "stub" });
  const hp = await hctx.newPage();
  await hp.goto(`${BASE}/index.html`, { waitUntil: "load" });
  const order = await hp.evaluate(() => {
    const top = (id) => { const e = document.getElementById(id); return e ? Math.round(e.getBoundingClientRect().top + window.scrollY) : null; };
    return { begin: top("beginSection"), daily: top("dailySection"), install: top("installSection") };
  });
  report(
    "home-install-after-begin",
    "index.html",
    order.install > order.begin && order.begin > order.daily,
    `Today's discourse at ${order.daily}, Begin at ${order.begin}, install at ${order.install}`,
  );
  await hctx.close();
}

// ── read.html: translation voices ─────────────────────────────────────
// Listen mode's translation leg in any language the engine registers.
// Probe results are seeded in sessionStorage (the CDN is aborted here):
// Urdu as found at its CI-observed bitrate, Kazakh as absent.
if (runCheck("voices") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const vctx = await newContext({ apiMode: "stub" });
  await vctx.addInitScript(() => {
    try {
      sessionStorage.setItem("qd_listen_tr_v1:en.walk", JSON.stringify({ edition: null }));
      sessionStorage.setItem("qd_listen_tr_v1:ur.khan", JSON.stringify({ edition: "ur.khan", bitrate: 64 }));
      sessionStorage.setItem("qd_listen_tr_v1:kk.khalifahaltai-audio", JSON.stringify({ edition: null }));
    } catch (e) {}
  });
  const page = await vctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${BASE}/read.html?s=1&a=1-7`, { waitUntil: "load" });
  await page.waitForSelector("#listenPanel [data-listen-voice]", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const list = await page.evaluate(() => {
    const sel = document.querySelector("#listenPanel [data-listen-voice]");
    return sel
      ? { values: [...sel.options].map((o) => o.value), selected: sel.value }
      : null;
  });
  const expected = ["en.walk", "ur.khan", "fr.leclerc", "ru.kuliev-audio", "zh.chinese", "kk.khalifahaltai-audio", "uz.sodik-audio"];
  report(
    "voices-offered",
    "read.html",
    !!list && list.values.join(",") === expected.join(",") && list.selected === "en.walk",
    list ? `${list.values.length} voices: ${list.values.join(", ")}; default ${list.selected}` : "no voice picker",
  );

  // Choosing Urdu while listening to Arabic alone: the Urdu recording is
  // confirmed, the sitting becomes Arabic then Urdu, and the choice
  // persists.
  await page.click("#listenPanel [data-listen-more]");
  await page.selectOption("#listenPanel [data-listen-voice]", "ur.khan");
  await page.waitForTimeout(400);
  const urdu = await page.evaluate(() => {
    const pl = window.qdListenPlayer;
    const mode = document.querySelector("#listenPanel [data-listen-mode]");
    return {
      mode: pl.mode,
      modeOptions: mode ? [...mode.options].map((o) => o.textContent) : [],
      url: pl.urlFor(pl.items[0], "en"),
      note: (document.querySelector("[data-listen-english-status]") || {}).textContent || "",
      link: (document.querySelector("[data-listen-english-status] a") || {}).getAttribute
        ? document.querySelector("[data-listen-english-status] a").getAttribute("href")
        : "",
      saved: localStorage.getItem("qd_listen_voice_v1"),
    };
  });
  report(
    "voices-choose-urdu",
    "read.html",
    urdu.mode === "ar-en" && urdu.modeOptions.includes("Arabic + Urdu") &&
      urdu.url === "https://cdn.islamic.network/quran/audio/64/ur.khan/1.mp3" &&
      /ur\.khan/.test(urdu.note) && urdu.link === "/sources#translation-audio-source" &&
      urdu.saved === "ur.khan",
    `mode=${urdu.mode}; options=${urdu.modeOptions.join(" | ")}; translation clip ${urdu.url}; note names ur.khan=${/ur\.khan/.test(urdu.note)}; source link ${urdu.link}; saved=${urdu.saved}`,
  );

  // A voice whose recording cannot be confirmed: its mode choice is
  // withdrawn and the note says so, by language.
  await page.selectOption("#listenPanel [data-listen-voice]", "kk.khalifahaltai-audio");
  await page.waitForTimeout(400);
  const kazakh = await page.evaluate(() => ({
    modeControl: !!document.querySelector("#listenPanel [data-listen-mode]"),
    note: (document.querySelector("[data-listen-english-status]") || {}).textContent || "",
    english: window.qdListenPlayer.english,
  }));
  report(
    "voices-unavailable",
    "read.html",
    !kazakh.modeControl && /Kazakh audio is unavailable/.test(kazakh.note) && kazakh.english === null,
    `mode choice offered=${kazakh.modeControl} (want false); note "${kazakh.note}"`,
  );

  // The choice survives a reload.
  await page.selectOption("#listenPanel [data-listen-voice]", "ur.khan");
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("#listenPanel [data-listen-voice]", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(500);
  const kept = await page.evaluate(() => ({
    selected: (document.querySelector("#listenPanel [data-listen-voice]") || {}).value,
    engine: window.qdListenPlayer && window.qdListenPlayer.translationId,
  }));
  report(
    "voices-persist",
    "read.html",
    kept.selected === "ur.khan" && kept.engine === "ur.khan",
    `after reload: picker=${kept.selected}, engine=${kept.engine}`,
  );
  report("voices-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await vctx.close();
}

// ── read.html: the reading state ──────────────────────────────────────
// With a passage on screen: setup folds behind "Options", the passage's
// context bar carries the ONE translations control, and each verse
// carries one play button and one "more" button instead of the
// translations row, reciter row, reciter name, provenance line and four
// utility links it used to repeat 286 times on al-Baqarah.
if (runCheck("reading") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const rctx = await newContext({ apiMode: "stub" });
  const page = await rctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${BASE}/read.html?s=1&a=1-7`, { waitUntil: "load" });
  await page.waitForSelector("#verseContainer .verse", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
  const st = await page.evaluate(() => {
    const verses = [...document.querySelectorAll("#verseContainer .verse")];
    const v0 = verses[0];
    const nav = document.querySelector("nav.primary");
    return {
      verses: verses.length,
      setupHidden: document.getElementById("readSetup").hidden,
      navSticky: getComputedStyle(nav).position === "sticky",
      firstVerseTop: Math.round(v0.getBoundingClientRect().top + window.scrollY),
      vh: window.innerHeight,
      transInVerses: document.querySelectorAll("#verseContainer .trans-open-btn").length,
      transInBar: document.querySelectorAll("#readSetup .trans-open-btn").length,
      reciterInVerses: document.querySelectorAll("#verseContainer .reciter-open-btn, #verseContainer .verse-reciter-name").length,
      playPerVerse: verses.every((v) => v.querySelectorAll("[data-listen-from]").length === 1),
      morePerVerse: verses.every((v) => v.querySelectorAll(".verse-more-btn").length === 1),
      actionsFolded: verses.every((v) => { const a = v.querySelector(".verse-actions"); return a && a.hidden; }),
      provPerVerse: document.querySelectorAll("#verseContainer .verse .prov").length,
      provOnce: document.querySelectorAll("#verseContainer .passage-prov").length,
    };
  });
  report(
    "reading-setup-folded",
    "read.html",
    st.verses > 0 && st.setupHidden && !st.navSticky && st.firstVerseTop < st.vh,
    `setup hidden=${st.setupHidden}, nav sticky=${st.navSticky} (want false), first verse at y=${st.firstVerseTop} of a ${st.vh}px screen`,
  );
  report(
    "reading-verse-card-light",
    "read.html",
    st.transInVerses === 0 && st.transInBar === 1 && st.reciterInVerses === 0 &&
      st.playPerVerse && st.morePerVerse && st.actionsFolded && st.provPerVerse === 0 && st.provOnce === 1,
    `translations buttons in verses=${st.transInVerses} (want 0), in Options=${st.transInBar} (want 1); reciter controls in verses=${st.reciterInVerses} (want 0); one play and one more button per verse=${st.playPerVerse && st.morePerVerse}; actions folded=${st.actionsFolded}; provenance lines per verse=${st.provPerVerse}, per passage=${st.provOnce} (want 0, 1)`,
  );

  // The more button opens that verse's actions, including Reflect.
  const more = await page.evaluate(() => {
    const v = document.querySelector("#verseContainer .verse");
    const b = v.querySelector(".verse-more-btn");
    b.click();
    const row = v.querySelector(".verse-actions");
    return {
      open: !row.hidden,
      expanded: b.getAttribute("aria-expanded"),
      controls: b.getAttribute("aria-controls") === row.id,
      acts: [...row.querySelectorAll("[data-act], a")].map((a) => a.getAttribute("data-act") || "link"),
    };
  });
  report(
    "reading-verse-more",
    "read.html",
    more.open && more.expanded === "true" && more.controls && more.acts.includes("reflect") && more.acts.includes("ref"),
    `open=${more.open} aria-expanded=${more.expanded} aria-controls wired=${more.controls} actions=${more.acts.join(",")}`,
  );

  // Options reopens setup; the passage name opens the chooser.
  await page.click('.read-context [data-ctx="options"]');
  await page.waitForTimeout(250);
  const opt = await page.evaluate(() => ({
    open: !document.getElementById("readSetup").hidden,
    expanded: document.querySelector('.read-context [data-ctx="options"]').getAttribute("aria-expanded"),
  }));
  await page.click('.read-context [data-ctx="options"]');
  await page.click(".read-context-ref");
  await page.waitForSelector(".qd-picker-overlay", { timeout: 5000 }).catch(() => {});
  const chooser = (await page.locator(".qd-picker-overlay").count()) > 0;
  await page.keyboard.press("Escape");
  report(
    "reading-options-and-change",
    "read.html",
    opt.open && opt.expanded === "true" && chooser,
    `Options opened setup=${opt.open} aria-expanded=${opt.expanded}; passage name opened the chooser=${chooser}`,
  );

  // The reciter is chosen once, from the transport's sheet.
  await page.click("#listenPanel [data-listen-more]");
  await page.click("#listenPanel [data-listen-reciter]");
  await page.waitForSelector(".reciter-option", { timeout: 5000 }).catch(() => {});
  const options = await page.locator(".reciter-option").count();
  if (options) await page.locator('.reciter-option[data-reciter="ar.minshawi"]').click();
  await page.waitForTimeout(300);
  const reciter = await page.evaluate(() => ({
    saved: (JSON.parse(localStorage.getItem("qd_state") || "{}") || {}).reciter,
    label: (document.querySelector("#listenPanel [data-listen-reciter]") || {}).textContent || "",
  }));
  report(
    "reading-reciter-from-sheet",
    "read.html",
    options >= 5 && reciter.saved === "ar.minshawi" && /Minshawi/.test(reciter.label),
    `${options} reciters offered; saved=${reciter.saved}; sheet button reads "${reciter.label.trim()}"`,
  );
  report("reading-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await rctx.close();
}

// ── read.html: the navigation a reader who knows no verse counts uses ─
if (runCheck("readnav") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const nctx = await newContext({ apiMode: "stub" });
  const page = await nctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.goto(`${BASE}/read.html`, { waitUntil: "load" });
  await page.waitForSelector("#pickerEntry:not([hidden])", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);

  // The entry button has to name juz. It used to read "Choose a surah",
  // which is the only label a reader sees before the dialog opens, so
  // the juz half of the dialog was unreachable by anyone not already
  // guessing it was in there.
  const entryLabel = ((await page.locator("#openPicker").textContent()) || "").trim();
  report(
    "read-nav-entry-names-juz",
    "read.html",
    /juz/i.test(entryLabel),
    `entry button reads "${entryLabel}"`,
  );

  // The verse count belongs on screen, not in the reader's memory: the
  // typed form asks for a verse number and no page told them how many
  // the surah has.
  const hint = ((await page.locator("#ayahHint").textContent()) || "").trim();
  report(
    "read-nav-shows-verse-count",
    "read.html",
    /\b7\b/.test(hint) && /verse/i.test(hint),
    `hint reads "${hint}"`,
  );

  // With the picker proven live the typed form folds, so the two
  // selection controls do not stack and push the better one off a
  // phone screen. Prev/Next stay out of the fold.
  const typedFolded = await page.evaluate(() => {
    const d = document.getElementById("typeRef");
    return d ? !d.open : null;
  });
  // /read opens on al-Fatihah, so setup has folded behind the context
  // bar; previous/next stay one tap away there.
  const prevVisible =
    (await page.locator("#prevBtn").isVisible().catch(() => false)) ||
    (await page.locator('.read-context [data-ctx="prev"]').isVisible().catch(() => false));
  report(
    "read-nav-typed-folded-with-js",
    "read.html",
    typedFolded === true && prevVisible,
    `#typeRef open=${!typedFolded} prevVisible=${prevVisible}`,
  );

  // An empty verse box means the whole surah. It used to arrive holding
  // "1", so Load handed back a single verse of whatever surah the
  // reader named -- the opposite of what the picker beside it does.
  if (await page.locator('.read-context [data-ctx="options"]').isVisible().catch(() => false))
    await page.click('.read-context [data-ctx="options"]');
  await page.evaluate(() => {
    const d = document.getElementById("typeRef");
    if (d) d.open = true;
  });
  await page.fill("#surahInput", "103");
  await page.fill("#ayahInput", "");
  await page.click("#loadBtn");
  await page.waitForTimeout(500);
  const loadedRange = new URL(page.url()).searchParams.get("a");
  report(
    "read-nav-empty-verse-box-is-whole-surah",
    "read.html",
    loadedRange === "1-3",
    `surah 103 with an empty verse box loaded ?a=${loadedRange} (al-ʿAsr has 3 verses)`,
  );

  // Juz cells carry the surah names. They read "1 / 1:1 to 2:141",
  // which asks the reader to know the surah numbers by heart to tell
  // one cell from the next.
  // A passage is on screen now, so setup has folded; the chooser opens
  // from the passage's name in the context bar, as a reader reaches it.
  await page.click(".read-context-ref");
  await page.waitForSelector(".qd-picker-overlay", { timeout: 5000 }).catch(() => {});
  await page.click('.qd-picker-overlay .qd-chip[data-filter="juz"]');
  await page.waitForSelector(".qd-picker-overlay .qd-juz", { timeout: 5000 }).catch(() => {});
  const firstJuz = await page.locator(".qd-picker-overlay .qd-juz").first().innerText().catch(() => "");
  report(
    "read-nav-juz-cells-named",
    "read.html",
    /Juz\s*1/i.test(firstJuz) && /fatihah/i.test(firstJuz) && /baqarah/i.test(firstJuz),
    `first juz cell reads ${JSON.stringify(firstJuz.replace(/\s+/g, " ").trim())}`,
  );
  await page.keyboard.press("Escape");
  report("read-nav-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await nctx.close();

  // Without JavaScript the typed form is the whole interface, so it
  // must arrive open and the picker entry must stay hidden.
  const nojs = await newContext({ apiMode: "stub", javaScript: false });
  const plain = await nojs.newPage();
  await plain.goto(`${BASE}/read.html`, { waitUntil: "load" });
  const typedOpenNoJs = await plain.evaluate(() => {
    const d = document.getElementById("typeRef");
    return d ? d.open : null;
  }).catch(() => null);
  const surahVisible = await plain.locator("#surahInput").isVisible().catch(() => false);
  const entryHidden = await plain.evaluate(() => {
    const e = document.getElementById("pickerEntry");
    return e ? e.hidden : null;
  }).catch(() => null);
  report(
    "read-nav-typed-open-without-js",
    "read.html",
    typedOpenNoJs === true && surahVisible && entryHidden === true,
    `#typeRef open=${typedOpenNoJs} surahInputVisible=${surahVisible} #pickerEntry hidden=${entryHidden}`,
  );
  await nojs.close();
}

// ── read.html: ?t= URL parameter selects translations on load ───────
if (runCheck("transurl") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  // Seeded as a RETURNING visitor whose own saved selection differs from
  // the link's. That is the whole point of the check: with empty storage
  // there is nothing for ?t= to win against, and this check passed for a
  // release while ?t= was in fact being discarded for every visitor who
  // had ever used the site.
  const uctx = await newContext({
    apiMode: "stub",
    savedTranslations: ["en.sahih", "en.yusufali"],
  });
  const page = await uctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.goto(`${BASE}/read.html?s=103&a=1-3&t=en.pickthall`, { waitUntil: "load" });
  await page.waitForSelector(".verse .translation .text", { timeout: 15000 }).catch(() => {});
  const state = await page.evaluate(() => ({
    verses: document.querySelectorAll(".verse").length,
    // One translation per verse, not one for the whole page -- surah
    // 103 has 3 verses, so 3 total .translation divs is correct as long
    // as each verse carries exactly one.
    perVerseCounts: [...document.querySelectorAll(".verse")].map(
      (v) => v.querySelectorAll(".translation").length,
    ),
    // The credit line names the edition the API actually returned (the
    // fixture echoes the id), so this catches "rendered the saved
    // edition instead of the requested one" -- which a bare count
    // cannot.
    credits: [...document.querySelectorAll(".verse .translation .label")].map((el) =>
      el.textContent.trim(),
    ),
    effective: (window.qdState && window.qdState.translations) || [],
    label: (document.querySelector(".trans-open-btn") || {}).textContent || "",
    saved: JSON.parse(localStorage.getItem("qd_state") || "{}").translations || [],
    url: location.search,
  }));
  const ok =
    state.verses > 0 &&
    state.perVerseCounts.every((n) => n === 1) &&
    state.credits.length > 0 &&
    state.credits.every((c) => /en\.pickthall/.test(c)) &&
    state.effective.join(",") === "en.pickthall" &&
    /Pickthall/.test(state.label) &&
    state.saved.join(",") === "en.pickthall" &&
    // The write-back must preserve the sender's ids, not replace them
    // with the visitor's own.
    /t=en\.pickthall(&|$)/.test(state.url);
  report(
    "read-transurl",
    "read.html",
    ok,
    `saved=[en.sahih,en.yusufali] + ?t=en.pickthall -> effective=${JSON.stringify(state.effective)}, per-verse ${JSON.stringify(state.perVerseCounts)} (want all 1), credits=${JSON.stringify(state.credits.slice(0, 1))}, button="${state.label.trim()}", url="${state.url}"`,
  );
  report("read-transurl-console", "read.html", errors.length === 0, errors.slice(0, 3).join(" | ") || "clean");
  await uctx.close();
}

// ── read.html: no ?t= means the reader's saved selection is honoured ──
// The other half of the contract above. A fix that made the URL always
// win would break this, and a fix that made saved state always win would
// break the check above; both must hold at once.
if (runCheck("transurl") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const sctx = await newContext({
    apiMode: "stub",
    savedTranslations: ["en.asad", "en.maududi"],
  });
  const page = await sctx.newPage();
  await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
  await page.waitForSelector(".verse .translation .text", { timeout: 15000 }).catch(() => {});
  const st = await page.evaluate(() => ({
    effective: (window.qdState && window.qdState.translations) || [],
    perVerseCounts: [...document.querySelectorAll(".verse")].map(
      (v) => v.querySelectorAll(".translation").length,
    ),
  }));
  report(
    "read-saved-translations",
    "read.html",
    st.effective.join(",") === "en.asad,en.maududi" &&
      st.perVerseCounts.length > 0 &&
      st.perVerseCounts.every((n) => n === 2),
    `no ?t= -> effective=${JSON.stringify(st.effective)} (want en.asad,en.maududi), per-verse ${JSON.stringify(st.perVerseCounts)} (want all 2)`,
  );
  await sctx.close();
}

// ── read.html: an edition that left the registry cannot get stuck ─────
// A retired id sitting in a visitor's localStorage used to be
// unremovable: it counted toward the picker's "N selected" with no row
// to untick, was re-committed on every Apply, and rendered as a raw
// machine id in every summary.
if (runCheck("transurl") && (!PAGE_FILTER || PAGE_FILTER === "read.html") && !LIVE) {
  const gctx = await newContext({
    apiMode: "stub",
    savedTranslations: ["en.sahih", "en.thiseditionwasretired"],
  });
  const page = await gctx.newPage();
  await page.goto(`${BASE}/read.html?s=103&a=1-3`, { waitUntil: "load" });
  await page.waitForSelector(".verse .translation .text", { timeout: 15000 }).catch(() => {});
  const st = await page.evaluate(() => ({
    effective: (window.qdState && window.qdState.translations) || [],
    label: (document.querySelector(".trans-open-btn") || {}).textContent || "",
  }));
  report(
    "read-stale-edition-dropped",
    "read.html",
    !st.effective.includes("en.thiseditionwasretired") &&
      st.effective.includes("en.sahih") &&
      !/thiseditionwasretired/.test(st.label),
    `saved contained a retired id -> effective=${JSON.stringify(st.effective)}, button="${st.label.trim()}"`,
  );
  await gctx.close();
}

// ── compare.html: renders every selected translation, not just one ──
// fetchPassageText/render used to keep only the first non-mismatched
// edition; this drives two saved translations through an actual
// ?mode=passages deep link and checks all four resulting blocks (2
// passages x 2 translations) render, each with its own translator
// credit and dir/lang/script-class, at both a narrow and a wide
// viewport (the narrow one also catching a reintroduced overflow).
if (runCheck("comparetrans") && (!PAGE_FILTER || PAGE_FILTER === "compare.html") && !LIVE) {
  for (const width of [375, 1280]) {
    // Seeded with two NON-default editions. Previously this ran with
    // empty storage, so the page fell back to the hard-coded defaults
    // (en.sahih + en.yusufali) and the check asserted exactly those --
    // it could not distinguish "honoured the reader's choice" from
    // "ignored it and used the defaults", which is what compare.html
    // was actually doing on every deep link.
    const cctx = await newContext({
      apiMode: "stub",
      savedTranslations: ["en.asad", "en.maududi"],
    });
    const page = await cctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${BASE}/compare.html?mode=passages&p1=1:1-3&p2=1:4-7`, {
      waitUntil: "load",
    });
    await page.waitForSelector(".cmp-trans", { timeout: 15000 }).catch(() => {});
    const state = await page.evaluate(() => ({
      blocks: document.querySelectorAll(".cmp-trans").length,
      credited: [...document.querySelectorAll(".cmp-trans p")].every((p) =>
        p.textContent.trim().length > 0,
      ),
      // Which editions actually rendered, read off the credit lines the
      // fixture stamps with the edition id.
      creditText: [...document.querySelectorAll(".cmp-trans")]
        .map((el) => el.textContent)
        .join(" "),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }));
    const honouredSaved =
      /en\.asad/.test(state.creditText) &&
      /en\.maududi/.test(state.creditText) &&
      !/en\.yusufali/.test(state.creditText);
    const ok = state.blocks === 4 && state.credited && honouredSaved && !state.overflow;
    report(
      "compare-translations",
      `compare.html@${width}`,
      ok,
      `saved=[en.asad,en.maududi] -> ${state.blocks} .cmp-trans blocks (want 4), credited=${state.credited}, honouredSaved=${honouredSaved}, overflow=${state.overflow}`,
    );
    report(
      `compare-translations-console`,
      `compare.html@${width}`,
      errors.length === 0,
      errors.slice(0, 3).join(" | ") || "clean",
    );
    await cctx.close();
  }
}

// ── compare.html: citation popover in a populated state ─────────────
// The page renders no provenance until a comparison runs, so the
// per-page sweep above finds no visible badge and reports that the
// popover is untested. Drive it with its own ?roots= deep link and
// run the interaction there, so this page is covered like the rest.
if (runCheck("comparepopover") && (!PAGE_FILTER || PAGE_FILTER === "compare.html")) {
  const cctx = await newContext();
  const page = await cctx.newPage();
  const errors = [];
  attachConsoleCollector(page, errors);
  await page.goto(`${BASE}/compare.html?roots=rHm,gfr`, { waitUntil: "load" });
  await page
    .locator(".badge[data-source-ids]:visible")
    .first()
    .waitFor({ state: "visible", timeout: 15000 })
    .catch(() => {});
  const badge = page.locator(".badge[data-source-ids]:visible").first();
  if ((await badge.count()) > 0) {
    const popShown = () =>
      page.locator(".cite-popover").waitFor({ state: "visible", timeout: 3000 }).then(() => true, () => false);
    const popGone = () =>
      page.locator(".cite-popover").waitFor({ state: "detached", timeout: 3000 }).then(() => true, () => false);
    await badge.click();
    const openByMouse = await popShown();
    await page.keyboard.press("Escape");
    const closedByEsc = await popGone();
    await badge.focus();
    await page.keyboard.press("Enter");
    const openByEnter = await popShown();
    await page.keyboard.press("Escape");
    await popGone();
    const ok = openByMouse && closedByEsc && openByEnter;
    report(
      "compare-popover", "compare.html", ok,
      ok ? "opens by mouse/Enter, Escape closes (via ?roots= deep link)"
         : `mouse=${openByMouse} esc=${closedByEsc} enter=${openByEnter}`,
    );
  } else {
    report("compare-popover", "compare.html", false, "?roots= deep link rendered no cited badge");
  }
  await cctx.close();
}

// ── cite-badge.js: a failed sources.json fetch must not stay broken ─
// Regression test for the silent-permanent-failure bug: the first
// data/sources.json request fails, so the click must surface a toast
// rather than doing nothing; the SECOND click, with the network now
// fine, must still open the popover — proving the failure wasn't
// cached forever the way it used to be.
if (runCheck("badgeretry") && (!PAGE_FILTER || PAGE_FILTER === "sources.html")) {
  const bctx = await newContext();
  const page = await bctx.newPage();
  let failedOnce = false;
  await page.route("**/data/sources.json", (route) => {
    if (!failedOnce) {
      failedOnce = true;
      return route.fulfill({ status: 500, body: "error" });
    }
    return route.continue();
  });
  await page.goto(`${BASE}/sources.html`, { waitUntil: "load" });
  const badge = page.locator(".badge[data-source-ids]:visible").first();
  if ((await badge.count()) > 0) {
    await badge.click();
    const toastShown = await page
      .locator(".qd-toast.show")
      .waitFor({ state: "visible", timeout: 3000 })
      .then(() => true, () => false);
    const popoverAfterFailure = (await page.locator(".cite-popover").count()) > 0;
    await badge.click();
    const popoverAfterRetry = await page
      .locator(".cite-popover")
      .waitFor({ state: "visible", timeout: 3000 })
      .then(() => true, () => false);
    const ok = toastShown && !popoverAfterFailure && popoverAfterRetry;
    report(
      "badge-retry", "sources.html", ok,
      ok ? "fetch failure shows a toast; retry on the next click opens the popover"
         : `toast=${toastShown} popoverAfterFailure=${popoverAfterFailure} popoverAfterRetry=${popoverAfterRetry}`,
    );
  } else {
    report("badge-retry", "sources.html", false, "no visible cited badge on sources.html to test");
  }
  await bctx.close();
}

// ── path-ribbon.js: Previous/Next hrefs carry the step's real query ─
// Regression test for the dropped-query-param bug: renders every step
// of every path and compares the ribbon's ACTUAL Previous/Next hrefs
// against a value computed independently from data/paths.json (never
// by importing path-ribbon.js, which is a private IIFE) — so a future
// bug in how the two fields get concatenated would be caught even
// though check-paths.mjs's static check already guarantees the JSON
// itself can't drift from the authored html. Steps whose ADJACENT step
// has page: null are skipped: that step's real href depends on
// whatever page it happens to render on, a distinct, out-of-scope
// defect from the one this fix addresses (noted in the PR).
if (runCheck("pathribbon") && !PAGE_FILTER) {
  const pathsReg = JSON.parse(readFileSync(join(ROOT, "data/paths.json"), "utf8")).paths;
  const fileForClean = (p) => (p === "/" ? "index.html" : p.replace(/^\//, "") + ".html");
  const expectedHref = (step, pathId, stepNum) =>
    step.page +
    "?" +
    (step.query ? step.query + "&" : "") +
    "path=" +
    encodeURIComponent(pathId) +
    "&step=" +
    stepNum;

  const rctx2 = await newContext();
  for (const p of pathsReg) {
    for (const [i, step] of p.steps.entries()) {
      const n = i + 1;
      if (!step.page) continue; // this step's own page renders it in-place; not visitable in isolation
      const page = await rctx2.newPage();
      await page.goto(`${BASE}/${fileForClean(step.page)}?path=${p.id}&step=${n}`, {
        waitUntil: "load",
      });

      const prevStep = n > 1 ? p.steps[n - 2] : null;
      if (prevStep && prevStep.page) {
        const expected = expectedHref(prevStep, p.id, n - 1);
        const actual = await page
          .locator(".path-ribbon-nav a", { hasText: "Previous" })
          .getAttribute("href")
          .catch(() => null);
        report(
          "pathribbon", `${p.id} step ${n} (prev)`, actual === expected,
          actual === expected ? `matches ${expected}` : `got ${actual}, want ${expected}`,
        );
      }

      const nextStep = n < p.steps.length ? p.steps[n] : null;
      if (nextStep && nextStep.page) {
        const expected = expectedHref(nextStep, p.id, n + 1);
        const actual = await page
          .locator("#pathRibbonNext")
          .getAttribute("href")
          .catch(() => null);
        report(
          "pathribbon", `${p.id} step ${n} (next)`, actual === expected,
          actual === expected ? `matches ${expected}` : `got ${actual}, want ${expected}`,
        );
      }

      await page.close();
    }
  }
  await rctx2.close();
}

// ── assets/feedback.js: a fetch failure must not crash the handler ──
// Regression test for a strict-mode arguments.callee crash inside the
// .catch() fallback: the throw made the WHOLE fallback (native form
// submission, re-enabling the button) unreachable, and — since nothing
// downstream catches it — surfaces as an unhandled promise rejection,
// which Playwright reports as a pageerror. Forcing the first POST to
// fail and asserting zero pageerrors is a direct test of the fix,
// independent of whatever the native-submission navigation does next.
if (runCheck("feedback") && (!PAGE_FILTER || PAGE_FILTER === "index.html")) {
  const fctx = await newContext();
  const page = await fctx.newPage();
  // pageerror only, not the generic console collector: forcing a 500
  // deliberately logs a browser-level "resource failed to load" console
  // message that is expected noise here, not a bug. An uncaught
  // exception or unhandled promise rejection (what the real defect
  // produced) surfaces as pageerror regardless.
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let postCount = 0;
  await page.route("**/", (route) => {
    if (route.request().method() === "POST") {
      postCount++;
      if (postCount === 1) return route.fulfill({ status: 500, body: "error" });
    }
    return route.continue();
  });
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  await page.locator("details.footer-feedback summary").click();
  await page.locator('form.feedback-form textarea[name="message"]').fill("test correction");
  await page
    .locator('form.feedback-form button[type="submit"]')
    .click()
    .catch(() => {}); // the native-submission fallback navigates away; a resulting navigation error is not what this check tests
  await page.waitForTimeout(500);
  report(
    "feedback", "index.html", errors.length === 0,
    errors.length === 0 ? "fetch failure handled without a page error" : `page error(s): ${errors.join(" | ")}`,
  );
  await fctx.close();
}

// ── assets/refs.js: a failed roots-list fetch must not stay broken ──
// Regression test for the permanent-null-cache bug: the first
// data/roots-list.json request fails, so the popover's occurrence
// count should show nothing rather than crash; the SECOND popover
// open, with the network now fine, must show a real count — proving
// the failure wasn't cached forever.
if (runCheck("refretry") && (!PAGE_FILTER || PAGE_FILTER === "numbers.html")) {
  const rrctx = await newContext();
  const page = await rrctx.newPage();
  let failedOnce = false;
  await page.route("**/data/roots-list.json", (route) => {
    if (!failedOnce) {
      failedOnce = true;
      return route.fulfill({ status: 500, body: "error" });
    }
    return route.continue();
  });
  await page.goto(`${BASE}/numbers.html`, { waitUntil: "load" });
  const ref = page.locator(".qd-ref[data-kind='root']").first();
  if ((await ref.count()) > 0) {
    await ref.click();
    await page.waitForTimeout(400);
    const countAfterFailure = await page
      .locator(".qd-ref-count")
      .first()
      .textContent()
      .catch(() => "");
    await ref.click(); // close
    await ref.click(); // reopen — retry
    await page.waitForTimeout(400);
    const countAfterRetry = await page
      .locator(".qd-ref-count")
      .first()
      .textContent()
      .catch(() => "");
    const ok = /×/.test(countAfterRetry || "");
    report(
      "refretry", "numbers.html", ok,
      ok
        ? `after failure="${(countAfterFailure || "").trim()}", after retry="${(countAfterRetry || "").trim()}"`
        : `retry never recovered a count: after failure="${(countAfterFailure || "").trim()}", after retry="${(countAfterRetry || "").trim()}"`,
    );
  } else {
    report("refretry", "numbers.html", false, "no .qd-ref[data-kind='root'] found on numbers.html to test");
  }
  await rrctx.close();
}

// ── Root-density heatmap ────────────────────────────────────────────
// The 4,560 cells carry no per-cell markup: their values are shown by
// one delegated tooltip (qdViz.attachDelegatedTooltip), reading two
// index attributes off the hovered cell. Before that, each cell owned a
// <title> child, and those 4,560 elements were 9,719 of the page's
// 11,225 DOM nodes.
//
// The assertion is against data/network/heatmap.json, not against a
// previous rendering: the tooltip names a root, a surah and a value, and
// all three must be the ones the data file holds for that cell's own
// row and column indices. Nothing here re-derives the page's column
// sort — the surah is read out of the sentence and looked up — so the
// check cannot pass by repeating the renderer's own mistake.
// Surah reference pages (surah/<n>.html, build-surah-pages.mjs): the
// facts a crawler or answer engine reads must be in the HTML itself,
// match the data files, and survive with JavaScript off; the page must
// run clean under its script-free CSP.
if (runCheck("surahpages") && !LIVE) {
  const prof = JSON.parse(readFileSync(join(ROOT, "data/surah-profiles.json"), "utf8")).surahs;
  const paceData = JSON.parse(readFileSync(join(ROOT, "data/recitation/pace.json"), "utf8"));
  for (const n of [1, 36, 114]) {
    const html = readFileSync(join(ROOT, `surah/${n}.html`), "utf8");
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/g)].length;
    const styleEls = (html.match(/<style\b/g) || []).length;
    const verses = (html.match(/class="surah-verse"/g) || []).length;
    const ok =
      inline === 0 && styleEls === 0 &&
      verses === prof[String(n)].verseCount &&
      html.includes(`<link rel="canonical" href="https://divinediscourses.org/surah/${n}" />`) &&
      new RegExp(`It has\\s+${prof[String(n)].verseCount.toLocaleString("en-US")} verses`).test(html);
    report("surah-page-static", `surah/${n}.html`, ok, `inline scripts ${inline}, <style> ${styleEls}, verses in HTML ${verses} (want ${prof[String(n)].verseCount})`);
  }
  const sctx = await newContext({ javaScript: false });
  const page = await sctx.newPage();
  await page.goto(`${BASE}/surah/36`, { waitUntil: "load" });
  const nojs = await page.evaluate(() => ({
    title: (document.querySelector(".surah-title") || {}).textContent || "",
    reciters: document.querySelectorAll("#listening ~ table tbody tr").length,
    facts: document.querySelectorAll(".surah-facts tr").length,
    prev: !!document.querySelector('.surah-pager a[rel="prev"][href="/surah/35"]'),
    next: !!document.querySelector('.surah-pager a[rel="next"][href="/surah/37"]'),
  }));
  report(
    "surah-page-nojs", "surah/36.html",
    /Yasin/.test(nojs.title) && nojs.reciters === paceData.reciters.length && nojs.facts >= 10 && nojs.prev && nojs.next,
    `JS off: title "${nojs.title.trim()}", ${nojs.reciters} reciter rows (want ${paceData.reciters.length}), ${nojs.facts} fact rows, pager ${nojs.prev && nojs.next}`,
  );
  await sctx.close();
  const jctx = await newContext();
  const jp = await jctx.newPage();
  const errs = [];
  attachConsoleCollector(jp, errs);
  await jp.goto(`${BASE}/surah/36`, { waitUntil: "load" });
  await jp.waitForTimeout(400);
  const listed = await (async () => {
    const nav = await jctx.newPage();
    await nav.goto(`${BASE}/navigate`, { waitUntil: "load" });
    const c = await nav.evaluate(() => document.querySelectorAll('.surah-page-list a[href^="/surah/"]').length);
    await nav.close();
    return c;
  })();
  report("surah-page-console", "surah/36.html", errs.length === 0, errs.slice(0, 3).join(" | ") || "clean");

  // Juz and root families: content in the HTML, clean console, linked
  // from their index pages.
  const juzData = JSON.parse(readFileSync(join(ROOT, "data/juz.json"), "utf8")).juz;
  const j4 = juzData[3];
  const juzHtml = readFileSync(join(ROOT, "juz/4.html"), "utf8");
  report(
    "juz-page-static", "juz/4.html",
    juzHtml.includes(`${j4.startSurah}:${j4.startAyah} to`) && (juzHtml.match(/<tr><td>/g) || []).length >= paceData.reciters.length && !/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/.test(juzHtml),
    `juz 4 starts ${j4.startSurah}:${j4.startAyah} in data/juz.json and on the page; reciter rows present; no inline script`,
  );
  const rootHtml = readFileSync(join(ROOT, "root/qwl.html"), "utf8");
  report(
    "root-page-static", "root/qwl.html",
    /occurs 1,722 times in the Qur'an/.test(rootHtml) && /href="\/surah\/\d+"/.test(rootHtml) && !/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>/.test(rootHtml),
    "q-w-l count, surah links, no inline script",
  );
  for (const path of ["/juz/4", "/root/qwl"]) {
    const e2 = [];
    const pg = await jctx.newPage();
    attachConsoleCollector(pg, e2);
    await pg.goto(`${BASE}${path}`, { waitUntil: "load" });
    await pg.waitForTimeout(300);
    report("family-page-console", path.slice(1) + ".html", e2.length === 0, e2.slice(0, 3).join(" | ") || "clean");
    await pg.close();
  }
  const idx = await jctx.newPage();
  await idx.goto(`${BASE}/navigate`, { waitUntil: "load" });
  const juzLinks = await idx.evaluate(() => document.querySelectorAll('.surah-page-list a[href^="/juz/"]').length);
  await idx.goto(`${BASE}/roots`, { waitUntil: "load" });
  const rootLinks = await idx.evaluate(() => document.querySelectorAll('.root-page-list a[href^="/root/"]').length);
  const rootFiles = readdirSync(join(ROOT, "root")).filter((f) => f.endsWith(".html")).length;
  report("family-pages-linked", "navigate.html + roots.html", juzLinks === 30 && rootLinks === rootFiles, `${juzLinks} juz links (want 30), ${rootLinks} root links (want ${rootFiles})`);
  await idx.close();

  // On paper: chrome gone, facts and the Tanzil notice present.
  const pr = await jctx.newPage();
  await pr.emulateMedia({ media: "print" });
  await pr.goto(`${BASE}/surah/112`, { waitUntil: "load" });
  const printed = await pr.evaluate(() => {
    const vis = (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== "none"; };
    const notice = document.querySelector(".tanzil-notice");
    return { nav: vis("nav.primary"), footer: vis("footer.site"), facts: vis(".surah-facts"), notice: !!notice && notice.getBoundingClientRect().height > 20 };
  });
  report("surah-page-print", "surah/112.html", !printed.nav && !printed.footer && printed.facts && printed.notice, `print: nav ${printed.nav}, footer ${printed.footer}, facts ${printed.facts}, Tanzil notice shown ${printed.notice}`);
  await pr.close();
  report("surah-pages-linked", "navigate.html", listed === 114, `${listed} links to /surah/<n> on Navigate (want 114)`);
  await jctx.close();
}

// ── Reading-first home, offline save, verse image, memorization,
// grammar search, notes and pins import ──────────────────────────────
// Each is driven the way a reader would, with the translation service
// stubbed (fixtures carry an XSS payload, so escaping is exercised too).
if (runCheck("features") && !LIVE) {
  const fctx = await newContext({ apiMode: "stub" });
  const fp = await fctx.newPage();
  const ferr = [];
  fp.on("pageerror", (e) => ferr.push(e.message));

  // Home: today's verse with its translation, and Read this surah as the
  // main action right under it; the old exercise buttons are gone.
  await fp.goto(`${BASE}/`, { waitUntil: "load" });
  await fp.waitForFunction(() => { const t = document.getElementById("dailyVerseTr"); return t && !t.hidden; }, null, { timeout: 8000 }).catch(() => {});
  const home = await fp.evaluate(() => {
    const tr = document.getElementById("dailyVerseTr");
    const row = document.querySelector(".daily-primary");
    const first = row && row.querySelector("a");
    const actions = document.querySelector(".hero-actions");
    return {
      tr: tr && !tr.hidden ? tr.textContent : "",
      xss: !!window.__xss,
      primary: first ? first.getAttribute("href") + "|" + first.classList.contains("btn-primary") : "",
      afterTr: !!(tr && row && tr.nextElementSibling === row),
      heroHidden: !actions || !actions.getClientRects().length,
    };
  });
  report("home-reading-first", "index.html", /FIXTURE/.test(home.tr) && !home.xss && /^\/read\?s=\d+&a=1-\d+\|true$/.test(home.primary) && home.afterTr && home.heroHidden,
    `translation "${home.tr.slice(0, 30)}"; primary ${home.primary}; directly under the translation ${home.afterTr}; old hero buttons hidden ${home.heroHidden}; script injection ${home.xss}`);

  // Save for offline: the Arabic, word data and translation response go
  // into the dd-saved cache the service worker never prunes.
  await fp.goto(`${BASE}/read?s=103`, { waitUntil: "load" });
  await fp.waitForSelector("#saveOfflineBtn", { timeout: 10000 }).catch(() => {});
  await fp.click("#saveOfflineBtn").catch(() => {});
  await fp.waitForFunction(() => /saved for offline/.test((document.querySelector(".offline-save") || {}).textContent || ""), null, { timeout: 8000 }).catch(() => {});
  const saved = await fp.evaluate(async () => (await (await caches.open("dd-saved")).keys()).map((r) => r.url.replace(location.origin, "")).sort());
  report("offline-save", "read.html", saved.includes("/data/quran-text/103.json") && saved.includes("/data/morphology/103.json") && saved.some((u) => /api\.alquran\.cloud\/v1\/surah\/103\//.test(u)),
    `dd-saved holds ${saved.length}: ${saved.map((u) => u.replace(/^https:\/\/api\.alquran\.cloud/, "api")).join(", ")}`);

  // Credits: the footer names and links both bundled sources; the
  // Listen options name the audio source.
  const credits = await fp.evaluate(() => ({
    tanzil: !!document.querySelector('footer.site .footer-license a[href="https://tanzil.net"]'),
    corpus: !!document.querySelector('footer.site .footer-license a[href="https://corpus.quran.com"]'),
    audio: ((document.querySelector(".listen-credit") || {}).textContent || "").includes("Islamic Network"),
  }));
  report("credits-visible", "read.html", credits.tanzil && credits.corpus && credits.audio,
    `footer Tanzil link ${credits.tanzil}, corpus link ${credits.corpus}; Listen audio credit ${credits.audio}`);

  // Verse image: a PNG preview, with the basmala left off 103:1, and the
  // text's sources named on the card.
  await fp.evaluate(() => {
    window.__cardText = [];
    const real = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t) {
      window.__cardText.push(String(t));
      return real.apply(this, arguments);
    };
  });
  await fp.locator(".verse-more-btn").first().click();
  await fp.locator('.verse-actions:not([hidden]) [data-act="image"]').first().click();
  await fp.waitForSelector(".verse-card-dialog img", { timeout: 8000 }).catch(() => {});
  const card = await fp.evaluate(() => {
    const img = document.querySelector(".verse-card-dialog img");
    const save = document.querySelector('.verse-card-dialog a[download]');
    return {
      png: !!img && img.src.startsWith("data:image/png"),
      name: save ? save.getAttribute("download") : "",
      credit: (window.__cardText || []).filter((t) => t.includes("tanzil.net"))[0] || "",
    };
  });
  await fp.click('[data-card="close"]').catch(() => {});
  report("verse-image", "read.html", card.png && card.name === "divine-discourses-103-1.png" && /^Arabic: Tanzil Project, tanzil\.net · Translation: /.test(card.credit),
    `PNG preview ${card.png}; file ${card.name}; credit "${card.credit}"`);

  // Memorization: each verse played N times, then the next; text hidden
  // until tapped.
  const mem = await fp.evaluate(() => {
    const e = window.qdListenPlayer;
    if (!e) return null;
    e.mode = "ar"; e.setRepeat(true); e.setRepeatTimes(3); e.seek(0); e.playing = false;
    const seen = [];
    const real = e.playCurrent;
    e.playCurrent = function () { seen.push(e.idx); };
    for (let i = 0; i < 5; i++) e.advance();
    e.playCurrent = real; e.setRepeat(false); e.setRepeatTimes(0); e.seek(0);
    document.querySelector("[data-listen-hide]").click();
    const v = document.querySelector(".verse");
    const blurred = getComputedStyle(v.querySelector("p.ar")).filter;
    v.querySelector("p.ar").click();
    const revealed = getComputedStyle(v.querySelector("p.ar")).filter;
    document.querySelector("[data-listen-hide]").click();
    return { seen: seen.join(","), blurred, revealed, off: !document.documentElement.hasAttribute("data-memorize") };
  });
  report("memorize", "read.html", !!mem && mem.seen === "0,0,1,1,1" && /blur/.test(mem.blurred) && mem.revealed === "none" && mem.off,
    mem ? `×3 repeat plays ${mem.seen} (want 0,0,1,1,1: three plays each); hidden ${mem.blurred}, tapped ${mem.revealed}; toggled off ${mem.off}` : "no player");

  // Notes and pins from a saved copy: merged, never replacing.
  const merged = await fp.evaluate(async () => {
    localStorage.setItem("qd_notes", JSON.stringify({ "103:1": { text: "mine", updated: "2026-01-01T00:00:00Z" } }));
    localStorage.setItem("qd_notebook_v1", JSON.stringify([{ id: "a", type: "verse", ref: "103:1", label: "103:1" }]));
    const copy = { format: "divine-discourses-backup", version: 1, data: {
      qd_notes: JSON.stringify({ "103:1": { text: "older", updated: "2025-01-01T00:00:00Z" }, "103:2": { text: "theirs", updated: "2026-02-01T00:00:00Z" } }),
      qd_notebook_v1: JSON.stringify([{ id: "b", type: "verse", ref: "103:1", label: "103:1" }, { id: "c", type: "root", ref: "rHm", label: "r-h-m" }]) } };
    const r = await window.qdBackup.restore(new File([JSON.stringify(copy)], "c.json", { type: "application/json" }), "merge");
    const notes = JSON.parse(localStorage.getItem("qd_notes"));
    const pins = JSON.parse(localStorage.getItem("qd_notebook_v1")).map((p) => p.ref);
    return { r, mine: notes["103:1"].text, theirs: notes["103:2"] && notes["103:2"].text, pins: pins.join(","), importBtn: !!document.getElementById("notesImport") };
  });
  report("import-merge", "read.html", merged.r && merged.r.notes === 1 && merged.r.pins === 1 && merged.mine === "mine" && merged.theirs === "theirs" && merged.pins === "103:1,rHm" && merged.importBtn,
    `added notes ${merged.r && merged.r.notes}, pins ${merged.r && merged.r.pins}; kept newer "${merged.mine}"; pins ${merged.pins}; notes section offers import ${merged.importBtn}`);

  // Grammar search: every verb, with no text typed.
  await fp.goto(`${BASE}/words?pos=V`, { waitUntil: "load" });
  await fp.waitForFunction(() => /lemmas? match/.test(document.getElementById("wordCount").textContent), null, { timeout: 8000 }).catch(() => {});
  const words = await fp.evaluate(() => ({ count: document.getElementById("wordCount").textContent, rows: document.querySelectorAll("#wordResults tr").length }));
  const wantVerbs = JSON.parse(readFileSync(join(ROOT, "data/word-index.json"), "utf8")).lemmas.filter((l) => l.pos === "V").length;
  report("words-by-grammar", "words.html", words.count.startsWith(wantVerbs.toLocaleString("en-US") + " lemma") && words.rows > 0,
    `"${words.count}" (want ${wantVerbs.toLocaleString("en-US")} verbs, counted from data/word-index.json); ${words.rows} rows shown`);
  report("features-console", "read.html", ferr.length === 0, ferr.slice(0, 3).join(" | ") || "clean");
  await fctx.close();
}

// ── Phone chrome: tab bar and Menu sheet (assets/nav.js) ────────────
// Below 768px one bar at the foot replaces the five-pill nav row and
// the corner buttons. Checked at 390px: the bar shows and the nav row
// does not; nothing else floats over the page; Menu lists every nav
// link (counted from the nav itself, never typed) plus the page's
// tools, and its Display proxies to the real settings panel; the
// current tab tapped again scrolls to the top; on Read, Listen opens
// the player's options sheet and the Listen bar sits on the tab bar,
// not under it; a verse's ⋯ holds Pin. At 1280px none of it shows.
if (runCheck("phonetabs") && !LIVE) {
  const tctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await tctx.addInitScript(() => localStorage.setItem("qd_state", JSON.stringify({ seen: true, progress: { methodStripDismissed: true, lastRead: null, exercises: {}, paths: {} } })));
  await tctx.route(/api\.(quran\.com|alquran\.cloud)|islamic\.network/, (r) => r.abort());
  const tp = await tctx.newPage();
  const visible = (sel) => tp.evaluate((q) => [...document.querySelectorAll(q)].some((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"), sel);
  await tp.goto(`${BASE}/surah/36`, { waitUntil: "load" });
  const bar = await tp.evaluate(() => {
    const b = document.querySelector(".qd-tabbar");
    const r = b && b.getBoundingClientRect();
    return b ? { tabs: [...b.querySelectorAll(".qd-tab")].map((t) => t.textContent.trim()), bottom: Math.round(r.bottom), vh: innerHeight, listen: b.querySelector('[data-tab="listen"]').getAttribute("href"), read: b.querySelector('[data-tab="read"]').getAttribute("href") } : null;
  });
  const navRow = await visible("nav.primary");
  report("phonetabs-bar", "surah/36.html", !!bar && bar.tabs.join(",") === "Read,Listen,Search,Menu" && bar.bottom === bar.vh && !navRow && bar.listen === "/read?s=36#listen" && bar.read === "/read?s=36", bar ? `tabs ${bar.tabs.join(",")} at bottom ${bar.bottom}/${bar.vh}; nav row visible ${navRow}; Read → ${bar.read} (want /read?s=36); Listen → ${bar.listen}` : "no tab bar");
  const floaters = [];
  for (const sel of [".settings .gear", ".share-fab", ".tour-fab", ".notebook-toggle", ".back-to-top"]) if (await visible(sel)) floaters.push(sel);
  report("phonetabs-no-floaters", "surah/36.html", floaters.length === 0, floaters.length ? `still floating: ${floaters.join(", ")}` : "no corner buttons over the page");
  await tp.click('.qd-tab[data-tab="menu"]');
  const menu = await tp.evaluate(() => {
    const sh = document.getElementById("qdMenuSheet");
    const want = [...document.querySelectorAll("nav.primary .nav-menu a")].map((a) => a.getAttribute("href"));
    const got = sh ? [...sh.querySelectorAll(".qd-menu-groups a")].map((a) => a.getAttribute("href")) : [];
    return { open: !!sh && !sh.hidden, same: want.join("|") === got.join("|"), n: got.length, tools: sh ? [...sh.querySelectorAll(".qd-menu-tool")].map((b) => b.textContent.trim()) : [], focus: document.activeElement && document.activeElement.className };
  });
  report("phonetabs-menu", "surah/36.html", menu.open && menu.same && menu.n > 0 && menu.tools.includes("Display") && menu.tools.includes("Share"), `open ${menu.open}; ${menu.n} links, identical to the nav ${menu.same}; tools ${menu.tools.join(", ")}`);
  await tp.click('.qd-menu-tool:text-is("Display")');
  const display = await tp.evaluate(() => ({ panel: !document.getElementById("settingsPanel").hidden, sheet: document.getElementById("qdMenuSheet").hidden }));
  report("phonetabs-display", "surah/36.html", display.panel && display.sheet, `Display opened the settings panel ${display.panel}; Menu closed ${display.sheet}`);
  await tp.keyboard.press("Escape");
  // Read tapped again on Read (a long passage) returns to the top and
  // does not reload into Read's default passage.
  await tp.goto(`${BASE}/read?s=36`, { waitUntil: "load" });
  await tp.waitForSelector(".verse", { timeout: 15000 }).catch(() => {});
  await tp.evaluate(() => window.scrollTo(0, 3000));
  const before = await tp.evaluate(() => window.scrollY);
  await tp.click('.qd-tab[data-tab="read"]');
  await tp.waitForFunction(() => window.scrollY === 0, null, { timeout: 3000 }).catch(() => {});
  const after = await tp.evaluate(() => ({ y: window.scrollY, s: new URLSearchParams(location.search).get("s") }));
  report("phonetabs-retap-top", "read.html", before > 0 && after.y === 0 && after.s === "36", `scrolled ${before} → ${after.y}; still on s=${after.s}`);
  await tp.goto(`${BASE}/read?s=103`, { waitUntil: "load" });
  await tp.waitForSelector("#listenPanel [data-listen-play]", { timeout: 15000 }).catch(() => {});
  const stack = await tp.evaluate(() => {
    const lp = document.getElementById("listenPanel").getBoundingClientRect();
    const tb = document.querySelector(".qd-tabbar").getBoundingClientRect();
    return { gap: Math.round(tb.top - lp.bottom) };
  });
  await tp.click('.qd-tab[data-tab="listen"]');
  const sheetOpen = await tp.evaluate(() => { const s = document.getElementById("listenSheet"); return !!s && !s.hidden; });
  report("phonetabs-listen", "read.html", stack.gap === 0 && sheetOpen && new URL(tp.url()).searchParams.get("s") === "103", `Listen bar ends ${stack.gap}px above the tab bar (want 0); Listen tab opened the options sheet ${sheetOpen}; stayed on ${new URL(tp.url()).search}`);
  await tp.click("[data-listen-close]").catch(() => {});
  await tp.locator(".verse-more-btn").first().click();
  const pinShown = await visible(".verse-actions:not([hidden]) .va-pin");
  const headerPin = await visible(".verse .meta .notebook-pin-btn");
  await tp.locator(".verse-actions:not([hidden]) .va-pin").first().click().catch(() => {});
  const pinned = await tp.evaluate(() => ({ n: window.qdNotebook ? window.qdNotebook.list().length : -1, tray: !document.getElementById("notebookPanel").hidden }));
  report("phonetabs-pin", "read.html", pinShown && !headerPin && pinned.n === 1 && pinned.tray, `Pin in ⋯ ${pinShown}; 📌 in the header row ${headerPin}; pinned ${pinned.n}, tray open ${pinned.tray}`);

  // The Search tab answers a verse or a root directly (it used to list
  // help pages for "2:255" and "رحم"), from the Ask box's own router.
  const direct = {};
  for (const [q, want] of [["2:255", "/read?s=2&a=255"], ["رحم", "/roots?q="]]) {
    await tp.goto(`${BASE}/search?q=${encodeURIComponent(q)}`, { waitUntil: "load" });
    await tp.waitForSelector("#searchDirect a", { timeout: 5000 }).catch(() => {});
    direct[q] = await tp.evaluate(() => { const a = document.querySelector("#searchDirect a"); return a ? a.getAttribute("href") : null; });
    direct[q + ":ok"] = !!direct[q] && direct[q].startsWith(want);
  }
  report("search-direct-answer", "search.html", direct["2:255:ok"] && direct["رحم:ok"], `2:255 → ${direct["2:255"]}; رحم → ${direct["رحم"]}`);

  // Sharing from Read: a whole surah hands out its preview page that
  // opens the reader (not the Dossier); a narrower range keeps its own
  // URL, so 2:1-5 is not widened to all of al-Baqarah.
  const shareFor = async (q) => {
    await tp.goto(`${BASE}/read?${q}`, { waitUntil: "load" });
    await tp.waitForSelector(".verse", { timeout: 15000 }).catch(() => {});
    await tp.waitForTimeout(300);
    return tp.evaluate(() => { const f = document.querySelector(".share-fab"); return f ? f.getAttribute("data-share-url") : "no fab"; });
  };
  const wholeShare = await shareFor("s=103");
  const rangeShare = await shareFor("s=2&a=1-5");
  report("read-share-target", "read.html", /\/s\/read\/103\.html$/.test(wholeShare || "") && rangeShare === null, `whole surah shares ${wholeShare} (want s/read/103.html); 2:1-5 shares ${rangeShare === null ? "the live URL" : rangeShare} (want the live URL)`);
  await tctx.close();
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  await dctx.route(/api\.(quran\.com|alquran\.cloud)|islamic\.network/, (r) => r.abort());
  const dp = await dctx.newPage();
  await dp.goto(`${BASE}/surah/36`, { waitUntil: "load" });
  const desk = await dp.evaluate(() => ({ bar: [...document.querySelectorAll(".qd-tabbar")].some((e) => e.getClientRects().length), nav: document.querySelector("nav.primary").getClientRects().length > 0, gear: document.querySelector(".settings .gear").getClientRects().length > 0 }));
  report("phonetabs-desktop", "surah/36.html", !desk.bar && desk.nav && desk.gear, `1280px: tab bar ${desk.bar}, nav row ${desk.nav}, Display button ${desk.gear}`);
  await dctx.close();
}

// ── Word highlighting during recitation (assets/word-follow.js) ─────
// The CDN is stubbed with ten seconds of silent WAV, so the recitation
// really plays and currentTime really advances. Which reciter(s) pass
// build-word-timings.mjs's fit test is an empirical result of real
// audio, not a fixed site fact — it can change from one run of that
// generator to the next (it has: a methodology fix once removed every
// bundled reciter). So the "should highlight" and "should not" cases
// below are chosen from the report's own `bundled` list at check time,
// never a hardcoded reciter id; and a moment where nothing currently
// passes is reported as a visible status, not a crash or a silent skip.
const ALL_CANDIDATE_RECITERS = ["ar.husary", "ar.minshawi", "ar.abdulbasitmurattal", "ar.abdurrahmaansudais", "ar.saoodshuraym"];
if (runCheck("wordfollow") && !LIVE) {
  const timingsReport = JSON.parse(readFileSync(join(ROOT, "data/recitation/word-timings-report.json"), "utf8"));
  const bundled = timingsReport.bundled || [];
  const passReciter = bundled[0];
  const failReciter = ALL_CANDIDATE_RECITERS.find((r) => !bundled.includes(r));
  if (!passReciter) {
    report(
      "wordfollow-status",
      "read.html",
      true,
      `0 of ${ALL_CANDIDATE_RECITERS.length} candidate reciters currently pass build-word-timings.mjs (see data/recitation/word-timings-report.json) — word highlighting is site-wide inactive right now; skipping the playback checks below until a reciter passes`,
    );
  } else {
    const rate = 8000;
    const wav = Buffer.alloc(44 + rate * 10);
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + rate * 10, 4); wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
    wav.write("data", 36); wav.writeUInt32LE(rate * 10, 40); wav.fill(128, 44);
    const words = JSON.parse(readFileSync(join(ROOT, `data/recitation/words/${passReciter}/1.json`), "utf8"))["1"];
    const seg = words.find((w) => w[2] <= 1100 && 1100 < w[3]);
    const want = seg && JSON.parse(readFileSync(join(ROOT, "data/quran-text/1.json"), "utf8")).ayahs[0].text.split(/\s+/)[seg[0]];
    for (const reciter of failReciter ? [passReciter, failReciter] : [passReciter]) {
      const wctx = await browser.newContext({ serviceWorkers: "block" });
      await wctx.addInitScript((r) => localStorage.setItem("qd_state", JSON.stringify({ seen: true, reciter: r })), reciter);
      await wctx.route(/cdn\.islamic\.network/, (r) => r.fulfill({ contentType: "audio/wav", body: wav }));
      await wctx.route(/api\.(alquran\.cloud|quran\.com)/, (r) => r.abort());
      const errors = [];
      const page = await wctx.newPage();
      attachConsoleCollector(page, errors);
      await page.goto(`${BASE}/read?s=1`, { waitUntil: "load" });
      await page.waitForSelector("[data-listen-play]", { timeout: 15000 }).catch(() => {});
      await page.click("[data-listen-play]").catch(() => {});
      await page.waitForFunction(() => window.qdListenPlayer && window.qdListenPlayer.audio.currentTime >= 1.1, null, { timeout: 8000 }).catch(() => {});
      const got = await page.evaluate(() => ({
        t: window.qdListenPlayer ? window.qdListenPlayer.audio.currentTime : -1,
        supported: !!(window.CSS && CSS.highlights),
        text: window.CSS && CSS.highlights && CSS.highlights.has("qd-word") ? [...CSS.highlights.get("qd-word")][0].toString() : "",
      }));
      await page.click("[data-listen-more]").catch(() => {});
      await page.waitForFunction(() => { const e = document.querySelector("[data-listen-follow]"); return e && !e.hidden && e.textContent; }, null, { timeout: 4000 }).catch(() => {});
      const note = await page.evaluate(() => { const e = document.querySelector("[data-listen-follow]"); return e && !e.hidden ? e.textContent : ""; });
      const ok = reciter === passReciter
        ? got.supported && got.text === want && /CC BY 4\.0/.test(note)
        : got.text === "" && /did not fit/.test(note);
      report(`word-follow-${reciter.slice(3)}`, "read.html", ok && errors.length === 0,
        `t=${got.t.toFixed(2)}s, highlighted "${got.text}" (want "${reciter === passReciter ? want : ""}"), note "${note.slice(0, 60)}…"${errors.length ? ", errors: " + errors.join(" | ") : ""}`);
      await wctx.close();
    }
  }
}

// ── Reproduced figures (validation.html) ────────────────────────────
if (runCheck("replications") && !LIVE) {
  const reps = JSON.parse(readFileSync(join(ROOT, "data/replications.json"), "utf8")).cards;
  const rctx = await newContext({ javaScript: false, seenState: false });
  const page = await rctx.newPage();
  await page.goto(`${BASE}/validation`, { waitUntil: "load" });
  const got = await page.evaluate(() =>
    [...document.querySelectorAll(".replication")].map((el) => ({ id: el.id, text: el.textContent.replace(/\s+/g, " ") })),
  );
  const ok = got.length === reps.length && reps.every((c) => got.some((g) => g.id === `rep-${c.id}` && g.text.includes(c.quote)));
  report("replication-cards", "validation.html", ok, `JS off: ${got.length} cards (want ${reps.length}), each quote present ${ok}; ${got.filter((g) => /Reproduced/.test(g.text)).length} reproduced`);
  await rctx.close();
}

// ── Core vocabulary (vocabulary.html) ───────────────────────────────
// The list is static; the practice cards fetch one word's meaning from
// api.quran.com. Stubbed here from our own morphology: the served
// Arabic at the example position is our form (a match) or, in the
// second pass, a different word (the page must then show no meaning).
if (runCheck("vocab") && !LIVE) {
  const vocab = JSON.parse(readFileSync(join(ROOT, "data/vocabulary.json"), "utf8"));
  const col = Object.fromEntries(vocab.columns.map((c, i) => [c, i]));
  const first = vocab.lemmas[0];
  const nctx = await newContext({ javaScript: false, seenState: false });
  const npage = await nctx.newPage();
  await npage.goto(`${BASE}/vocabulary`, { waitUntil: "load" });
  const nojs = await npage.evaluate(() => ({
    rows: document.querySelectorAll(".vocab-table tbody tr").length,
    lede: (document.querySelector(".lede") || {}).textContent || "",
    practiceHidden: document.getElementById("vocabPractice").hidden,
  }));
  report(
    "vocab-static", "vocabulary.html",
    nojs.rows === vocab.lemmas.length && nojs.lede.includes(vocab.lemmatized.toLocaleString("en-US")) && nojs.practiceHidden,
    `JS off: ${nojs.rows} list rows (want ${vocab.lemmas.length}), lede names ${vocab.lemmatized.toLocaleString("en-US")}: ${nojs.lede.includes(vocab.lemmatized.toLocaleString("en-US"))}, practice hidden ${nojs.practiceHidden}`,
  );
  await nctx.close();

  for (const match of [true, false]) {
    const vctx = await newContext();
    await vctx.route(/api\.quran\.com/, (route) => {
      const url = new URL(route.request().url());
      const surah = +url.pathname.split("/").pop();
      const pageNo = +url.searchParams.get("page");
      const m = JSON.parse(readFileSync(join(ROOT, `data/morphology/${surah}.json`), "utf8"));
      const verses = Object.keys(m)
        .filter((k) => /^\d+$/.test(k) && Math.ceil(+k / 50) === pageNo)
        .map((a) => ({
          verse_key: `${surah}:${a}`,
          words: m[a]
            .map((w) => ({ char_type_name: "word", text_uthmani: match ? w.ar : "كلمة", translation: { text: `gloss-${surah}-${a}-${w.w}` } }))
            .concat([{ char_type_name: "end", text_uthmani: "", translation: { text: "" } }]),
        }));
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ verses }) });
    });
    const errors = [];
    const page = await vctx.newPage();
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/vocabulary`, { waitUntil: "load" });
    await page.waitForSelector("#vocabPractice:not([hidden])", { timeout: 5000 }).catch(() => {});
    const form = await page.evaluate(() => document.getElementById("vocabForm").textContent);
    const gradeHidden = await page.evaluate(() => ["vocabKnew", "vocabAgain"].every((id) => getComputedStyle(document.getElementById(id)).display === "none"));
    await page.click("#vocabShow");
    const [s, a, w] = first[col.at].split(":");
    const want = match ? `gloss-${s}-${a}-${w}` : "No meaning shown";
    await page.waitForFunction((t) => document.getElementById("vocabMeaning").textContent.includes(t), want, { timeout: 5000 }).catch(() => {});
    const meaning = await page.evaluate(() => document.getElementById("vocabMeaning").textContent);
    if (match) {
      await page.click("#vocabKnew");
      const after = await page.evaluate(() => ({
        form: document.getElementById("vocabForm").textContent,
        progress: document.getElementById("vocabProgress").textContent,
      }));
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("#vocabPractice:not([hidden])", { timeout: 5000 }).catch(() => {});
      const kept = await page.evaluate(() => document.getElementById("vocabProgress").textContent);
      report(
        "vocab-practice", "vocabulary.html",
        gradeHidden && form === first[col.form] && meaning.includes(want) && after.form === vocab.lemmas[1][col.form] &&
          /Marked known: 1 of 475/.test(after.progress) && /Marked known: 1 of 475/.test(kept),
        `grade buttons hidden before reveal ${gradeHidden}, card 1 ${form === first[col.form]}, meaning "${meaning.trim().slice(0, 60)}", next card ${after.form === vocab.lemmas[1][col.form]}, progress "${after.progress}", after reload "${kept}"`,
      );
    } else {
      report("vocab-mismatch", "vocabulary.html", meaning.includes(want), `mismatched Arabic at the example position: "${meaning.trim().slice(0, 80)}"`);
    }
    report(`vocab-console${match ? "" : "-mismatch"}`, "vocabulary.html", errors.length === 0, errors.length ? errors.join(" | ") : "clean");
    await vctx.close();
  }
}

// Recitation pace: one row per reciter the reader can choose on /read,
// each with a listening time and pace, matching data/recitation/pace.json.
if (runCheck("pace") && (!PAGE_FILTER || PAGE_FILTER === "numbers.html")) {
  const pace = JSON.parse(readFileSync(join(ROOT, "data/recitation/pace.json"), "utf8"));
  const pctx = await newContext();
  const page = await pctx.newPage();
  await page.goto(`${BASE}/numbers.html#recitation-pace`, { waitUntil: "load" });
  await page.waitForSelector("#recitationPaceTable tbody tr", { timeout: 15000 }).catch(() => {});
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#recitationPaceTable tbody tr")].map((tr) =>
      [...tr.children].map((td) => td.textContent.trim()),
    ),
  );
  const ok =
    rows.length === pace.reciters.length &&
    rows.every((r, i) => r[0] === pace.reciters[i].name && r[3] === pace.reciters[i].wordUnitsPerMinute.toFixed(1) && /^\d+:\d{2}$/.test(r[1]));
  report("recitation-pace", "numbers.html", ok, `${rows.length} rows (want ${pace.reciters.length}); first: ${JSON.stringify(rows[0] || [])}`);
  await pctx.close();
}

if (runCheck("heatmap") && (!PAGE_FILTER || PAGE_FILTER === "numbers.html")) {
  const heat = JSON.parse(readFileSync(join(ROOT, "data/network/heatmap.json"), "utf8"));
  const hctx = await newContext();
  const page = await hctx.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("qd_state", JSON.stringify({ seen: true, depth: "encyclopedic" }));
    } catch (e) {}
  });
  await page.goto(`${BASE}/numbers.html`, { waitUntil: "load" });
  const cellCount = heat.roots.length * heat.surahs.length;
  try {
    await page.waitForFunction(
      (n) => document.querySelectorAll("#heatmapChart rect.heatmap-cell").length === n,
      cellCount,
      { timeout: 30000 },
    );
  } catch (e) {
    report("heatmap", "numbers.html", false, `chart never rendered ${cellCount} cells`);
  }

  const weight = await page.evaluate(() => ({
    titles: document.querySelectorAll("#heatmapChart title").length,
    chart: document.querySelectorAll("#heatmapChart *").length,
  }));
  // A regrown <title> per cell is the specific regression this guards.
  report(
    "heatmap-weight", "numbers.html", weight.titles === 0 && weight.chart < 6000,
    `${weight.chart} nodes in #heatmapChart, ${weight.titles} per-cell <title> (want 0)`,
  );

  for (const order of ["canonical", "revelation"]) {
    if (order === "revelation") {
      await page.click("#heatmapOrderRevelation");
      await page.waitForTimeout(400);
    }
    const probes = [0, 1, Math.floor(cellCount / 2), cellCount - 1];
    const seen = await page.evaluate((idxs) => {
      const cells = [...document.querySelectorAll("#heatmapChart rect.heatmap-cell")];
      return idxs.map((i) => {
        const c = cells[i];
        const r = c.getBoundingClientRect();
        c.dispatchEvent(
          new MouseEvent("mousemove", {
            bubbles: true,
            clientX: r.left + r.width / 2,
            clientY: r.top + r.height / 2,
          }),
        );
        const tip = document.querySelector(".qd-chart-tip");
        return {
          ri: Number(c.getAttribute("data-ri")),
          text: tip && !tip.hidden ? tip.textContent : null,
        };
      });
    }, probes);

    const bad = [];
    for (const { ri, text } of seen) {
      const m = /^(.+?) in surah (\d+)(?: \(([^)]*)\))?: ([\d.]+) per 1,000 word-units$/.exec(text || "");
      if (!m) {
        bad.push(`unreadable tooltip: ${JSON.stringify(text)}`);
        continue;
      }
      const root = heat.roots[ri];
      const col = heat.surahs.findIndex((x) => x.surah === Number(m[2]));
      if (!root || col === -1) {
        bad.push(`row ${ri} / surah ${m[2]} not in the data file`);
        continue;
      }
      const want = heat.matrix[ri][col].toFixed(2);
      if (m[1] !== root.rootLatin) bad.push(`root "${m[1]}" want "${root.rootLatin}"`);
      if (m[4] !== want) bad.push(`${root.rootLatin} surah ${m[2]}: "${m[4]}" want "${want}"`);
    }
    report(
      "heatmap-tooltip", "numbers.html", bad.length === 0,
      bad.length === 0
        ? `${order}: ${seen.length} cells, root/surah/value all match data/network/heatmap.json`
        : `${order}: ${bad.join("; ")}`,
    );
  }

  // The keyboard-reachable alternative, which is where these values were
  // reachable before the titles went too: the cells have never been
  // focusable.
  const table = await page.evaluate(() => {
    const d = document.querySelector("#heatmapChart details.chart-fallback");
    if (!d) return null;
    return {
      options: d.querySelectorAll("select option").length,
      rows: d.querySelectorAll("table.data tbody tr").length,
    };
  });
  const tok =
    table && table.options === heat.roots.length && table.rows === heat.surahs.length;
  report(
    "heatmap-table", "numbers.html", !!tok,
    table
      ? `${table.options} roots x ${table.rows} surahs in the table fallback`
      : "no table fallback under the chart",
  );
  await hctx.close();
}

// ── "On this page" lists ────────────────────────────────────────────
// scripts/build-page-toc.mjs generates these from the authored headings.
// The assertion that matters is that every entry resolves IN THE
// RENDERED DOM, not in the file: validation.html authors seven worked
// examples that assets/case-studies.js deletes and rebuilds from
// data/case-studies.json, so a generator reading the markup could
// happily list headings no reader will ever have. Nothing but a browser
// can catch that.
//
// The second context has JavaScript disabled. The list is generated
// markup, so that is the real implementation rather than a fallback, and
// it must be present and complete with scripts off.
if (runCheck("pagetoc")) {
  const tocPages = pages.filter((f) =>
    readFileSync(join(ROOT, f), "utf8").includes("<!-- static:page-toc -->"),
  );
  if (!tocPages.length) {
    report("pagetoc", "site", false, "no page carries a static:page-toc region");
  }
  const tctx = await newContext();
  const tpage = await tctx.newPage();
  for (const file of tocPages) {
    if (PAGE_FILTER && PAGE_FILTER !== file) continue;
    await tpage.goto(`${BASE}/${file}`, { waitUntil: "load" });
    const res = await tpage.evaluate(() => {
      const nav = document.querySelector("nav.page-toc");
      if (!nav) return { n: 0, missing: ["no nav.page-toc"] };
      const links = [...nav.querySelectorAll('a[href^="#"]')];
      const missing = links
        .map((a) => decodeURIComponent(a.getAttribute("href").slice(1)))
        .filter((id) => !document.getElementById(id));
      return { n: links.length, missing };
    });
    const ok = res.n > 0 && res.missing.length === 0;
    report(
      "pagetoc", file, ok,
      ok
        ? `${res.n} entries, all resolve`
        : `${res.n} entries, unresolved: ${res.missing.join(", ")}`,
    );
  }
  await tctx.close();

  // Visibility parity at every depth level. numbers.html and
  // patterns.html hide sections behind the reader's depth, so a visible
  // entry pointing at a hidden section is a link that scrolls nowhere.
  // Measured before the fix: at the default "simple" depth, 9 of
  // numbers.html's 22 entries and 5 of patterns.html's 8 were dead.
  const dctx = await newContext();
  const dpage = await dctx.newPage();
  for (const file of tocPages) {
    if (PAGE_FILTER && PAGE_FILTER !== file) continue;
    const dead = [];
    let shown = 0;
    for (const depth of ["simple", "study", "encyclopedic"]) {
      await dpage.goto(`${BASE}/${file}`, { waitUntil: "load" });
      const r = await dpage.evaluate((d) => {
        document.documentElement.setAttribute("data-depth", d);
        const nav = document.querySelector("nav.page-toc");
        const out = { shown: 0, dead: [] };
        for (const a of nav.querySelectorAll('a[href^="#"]')) {
          const li = a.closest("li");
          if (!li.getClientRects().length) continue;
          out.shown++;
          const el = document.getElementById(decodeURIComponent(a.getAttribute("href").slice(1)));
          if (!el || !el.getClientRects().length) out.dead.push(d + ": " + a.textContent.trim());
        }
        return out;
      }, depth);
      shown += r.shown;
      dead.push(...r.dead);
    }
    const ok = dead.length === 0;
    report(
      "pagetoc-depth", file, ok,
      ok
        ? `${shown} visible entries across simple/study/encyclopedic, all point at visible sections`
        : `${dead.length} visible entries point at hidden sections — ${dead.slice(0, 3).join(" | ")}`,
    );
  }
  await dctx.close();

  const nojs = await newContext({ seenState: false, javaScript: false });
  const npage = await nojs.newPage();
  for (const file of tocPages) {
    if (PAGE_FILTER && PAGE_FILTER !== file) continue;
    await npage.goto(`${BASE}/${file}`, { waitUntil: "load" });
    const n = await npage.locator('nav.page-toc a[href^="#"]').count();
    const ok = n > 0;
    report("pagetoc-nojs", file, ok, ok ? `${n} entries without JavaScript` : "no list without JavaScript");
  }
  await nojs.close();
}

// ── Claim permalinks ────────────────────────────────────────────────
// Every claim in data/claims.json must be addressable as
// /validation#<claim-id>: the articles are JS-rendered, so only a
// browser check can prove the anchors exist. One deep-link journey also
// proves the fragment scrolls to its target after the async render.
if (runCheck("claims") && (!PAGE_FILTER || PAGE_FILTER === "validation.html")) {
  const ledger = JSON.parse(readFileSync(join(ROOT, "data/claims.json"), "utf8")).claims;
  const cctx = await newContext();
  const page = await cctx.newPage();
  const probe = ledger[ledger.length - 1].id;
  await page.goto(`${BASE}/validation.html#${probe}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".verify-example", { timeout: 10000 });
  const state = await page.evaluate(
    (ids) => ({
      missing: ids.filter((id) => !document.getElementById(id)),
      anchors: document.querySelectorAll(".verify-example .claim-anchor").length,
      targetVisible: (() => {
        const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.top >= -1 && r.top < window.innerHeight;
      })(),
    }),
    ledger.map((c) => c.id),
  );
  const ok = !state.missing.length && state.anchors === ledger.length && state.targetVisible;
  report(
    "claims", "validation.html", ok,
    ok
      ? `${ledger.length} claim ids addressable, deep link scrolls to its target`
      : `missing=[${state.missing}] anchors=${state.anchors}/${ledger.length} targetVisible=${state.targetVisible}`,
  );
  await cctx.close();
}

// ── Related-content panels ──────────────────────────────────────────
// build-related --check proves data/related.json matches its inputs;
// this proves the panels actually render from it: the dossier's
// See-also card lists sibling surahs, and a theme card grows its
// Related-themes line after the async theme render — both paths only
// a browser can exercise.
if (runCheck("related") && (!PAGE_FILTER || PAGE_FILTER === "dossier.html")) {
  const rctx = await newContext();
  const page = await rctx.newPage();
  await page.goto(`${BASE}/dossier.html?s=2`, { waitUntil: "networkidle" });
  let links = 0;
  try {
    await page.waitForSelector("#relatedHost .related-list li a", { timeout: 10000 });
    links = await page.locator('#relatedHost a[href^="/dossier?s="]').count();
  } catch {
    links = 0;
  }
  report(
    "related", "dossier.html?s=2", links >= 2,
    `${links} sibling-surah links in the See-also panel (want >= 2)`,
  );
  await rctx.close();
}
// Computed section structure panel: a multi-section surah must render
// its section links and per-test results; a one-section surah must
// render the "no shift cleared" branch, not collapse to nothing. Both
// paths are Encyclopedic-depth content (the panel sits alongside the
// existing pivot/rhetorical/symmetry evidence), so depth is set before
// the async render fires.
if (runCheck("structurepanel") && (!PAGE_FILTER || PAGE_FILTER === "dossier.html")) {
  const sctx = await newContext();
  const spage = await sctx.newPage();
  await spage.addInitScript(() => {
    try {
      const s = JSON.parse(localStorage.getItem("qd_state") || "{}");
      s.seen = true;
      s.depth = "encyclopedic";
      localStorage.setItem("qd_state", JSON.stringify(s));
    } catch (e) {}
  });
  await spage.goto(`${BASE}/dossier.html?s=2`, { waitUntil: "networkidle" });
  const multi = await spage.evaluate(() => {
    const t = document.getElementById("secStructure")?.innerText || "";
    return {
      hasHeading: t.includes("Computed section structure"),
      hasSectionLink: !!document.querySelector('#secStructure a[href^="/read?s=2&a="]'),
      mentionsCorrection: t.includes("false-discovery correction"),
    };
  });
  report(
    "structurepanel-multi", "dossier.html?s=2",
    multi.hasHeading && multi.hasSectionLink && multi.mentionsCorrection,
    `heading=${multi.hasHeading} sectionLink=${multi.hasSectionLink} correctionText=${multi.mentionsCorrection}`,
  );
  await spage.goto(`${BASE}/dossier.html?s=103`, { waitUntil: "networkidle" });
  const single = await spage.evaluate(() => {
    const t = document.getElementById("secStructure")?.innerText || "";
    return {
      hasHeading: t.includes("Computed section structure"),
      saysOneSection: t.includes("no shift cleared this surah's own threshold"),
    };
  });
  report(
    "structurepanel-single", "dossier.html?s=103",
    single.hasHeading && single.saysOneSection,
    `heading=${single.hasHeading} noSignalBranch=${single.saysOneSection}`,
  );
  await sctx.close();
}
if (runCheck("related") && (!PAGE_FILTER || PAGE_FILTER === "themes.html")) {
  const rctx = await newContext();
  const page = await rctx.newPage();
  await page.goto(`${BASE}/themes.html#forgiveness`, { waitUntil: "networkidle" });
  let ok = false;
  try {
    await page.waitForSelector("#forgiveness .related-themes a", { timeout: 10000 });
    ok = (await page.locator("#forgiveness .related-themes a").count()) >= 1;
  } catch {
    ok = false;
  }
  report(
    "related", "themes.html#forgiveness", ok,
    ok ? "Related-themes line renders on the theme card" : "no .related-themes links rendered",
  );
  await rctx.close();
}

// ── Service worker: precache + offline shell ────────────────────────
// The one check that RUNS the service worker. Every other context
// blocks SWs (see newContext) so apiMode routing stays deterministic;
// this one gets its own context with SWs allowed, per the maintainer
// guide's rule. Proves the three things only a browser can: install
// precached the shell (a page never visited is already cached under
// its clean path), a cold offline navigation still renders plus shows
// the indicator, and no cache ever holds a cross-origin entry (the
// never-intercept rule's observable consequence).
if (runCheck("sw") && !PAGE_FILTER) {
  const sctx = await browser.newContext(); // serviceWorkers allowed, deliberately
  if (!LIVE) await sctx.route(BLOCKED_HOSTS, (route) => route.abort());
  await sctx.addInitScript(() => {
    try {
      localStorage.setItem("qd_state", JSON.stringify({ seen: true }));
    } catch (e) {}
  });
  const page = await sctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "load" });
  let controlled = false;
  try {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {
      timeout: 15000,
    });
    controlled = true;
  } catch {
    controlled = false;
  }
  if (!controlled) {
    report("sw", "register", false, "service worker never took control of the page");
  } else {
    // Give the install-time seeding a beat to finish writing.
    await page.waitForTimeout(500);
    const pre = await page.evaluate(async () => {
      const names = await caches.keys();
      let readCached = false;
      let sourcesCached = false;
      const crossOrigin = [];
      for (const n of names) {
        const c = await caches.open(n);
        for (const req of await c.keys()) {
          const u = new URL(req.url);
          if (u.origin !== location.origin) crossOrigin.push(req.url);
          if (u.pathname === "/read") readCached = true;
          if (u.pathname === "/data/sources.json") sourcesCached = true;
        }
      }
      return { caches: names.length, readCached, sourcesCached, crossOrigin: crossOrigin.length };
    });
    report(
      "sw", "precache", pre.readCached && pre.crossOrigin === 0,
      `${pre.caches} caches; /read precached before any visit=${pre.readCached}; cross-origin entries=${pre.crossOrigin} (want 0)`,
    );
    // data/sources.json backs every citation badge on 24 of 32 pages —
    // if it's ever dropped from PRECACHE_DATA, an offline visitor's
    // badges fail the same silent way a network error used to.
    report(
      "sw", "precache-sources", pre.sourcesCached,
      `/data/sources.json precached before any visit=${pre.sourcesCached}`,
    );

    await sctx.setOffline(true);
    let h2 = 0;
    let banner = false;
    try {
      await page.goto(`${BASE}/navigate`, { waitUntil: "load", timeout: 15000 });
      h2 = await page.locator("h2").count();
      await page.waitForSelector(".offline-banner", { timeout: 5000 });
      banner = await page.locator(".offline-banner").isVisible();
    } catch {
      /* reported below */
    }
    report(
      "sw", "offline-shell", h2 > 0 && banner,
      `offline navigation to a never-visited page: h2 rendered=${h2 > 0}, offline indicator=${banner}`,
    );
    await sctx.setOffline(false);
  }
  await sctx.close();
}

// ── Ask + search acceptance corpus ───────────────────────────────────
// The gate for "typing a word gets you somewhere useful". A fixed
// corpus is run through the REAL router (window.parseAsk) and, when it
// routes to /search, through the REAL matcher (window.qdSearch) over
// the shipped index — no re-implementation of either, so this cannot
// pass against a copy that has drifted.
//
// Two invariants hold for every entry that contains a letter or digit:
// it produces a route, and if that route is /search the index answers
// with at least one hit. Nothing is allowed to dead-end. Individual
// expectations pin the behavior readers actually asked for: "juz 5"
// lands on the verse juz 5 begins at, "surah 36" opens surah 36, and
// a word that is both a chapter name and a concept ("light",
// "pilgrimage") opens the grouped search showing both rather than
// silently picking one.
if (runCheck("askcorpus") && !PAGE_FILTER) {
  const CORPUS = [
    // Unambiguous references. A VERSE reference names a place and opens
    // that place; a CHAPTER reference names the chapter and opens all of
    // it, which is why these carry a range and 2:255 does not.
    { q: "2:255", route: "/read?s=2&a=255" },
    { q: "١:١", route: "/read?s=1&a=1" },
    { q: "surah 36", route: "/read?s=36&a=1-83" },
    { q: "chapter 2", route: "/read?s=2&a=1-286" },
    { q: "36", route: "/read?s=36&a=1-83" },
    { q: "juz 5", route: "/read?j=5" },
    { q: "para 3", route: "/read?j=3" },
    { q: "sipara 30", route: "/read?j=30" },
    // Surah names, Latin and Arabic, exact and one edit away
    { q: "Baqarah", route: "/read?s=2&a=1-286" },
    { q: "al-Kahf", route: "/read?s=18&a=1-110" },
    { q: "Yasin", route: "/read?s=36&a=1-83" },
    { q: "الفاتحة", route: "/read?s=1&a=1-7" },
    { q: "سورة يس", route: "/read?s=36&a=1-83" },
    { q: "bakarah", route: "/read?s=2&a=1-286" },
    { q: "cow", route: "/read?s=2&a=1-286" },
    { q: "hypocrites", route: "/read?s=63&a=1-11" },
    // Roots
    { q: "r-h-m", route: "/roots?q=r-h-m" },
    { q: "k-t-b", route: "/roots?q=k-t-b" },
    { q: "رحم", type: "root" },
    // Concepts that are themes
    { q: "forgiveness", route: "/themes#forgiveness" },
    { q: "patience", route: "/themes#patience" },
    { q: "justice", route: "/themes#justice" },
    { q: "knowledge", route: "/themes#knowledge" },
    { q: "gratitude", route: "/themes#gratitude" },
    { q: "covenant", route: "/themes#covenant" },
    { q: "charity", route: "/themes#charity" },
    // Destinations
    { q: "changelog", route: "/changelog" },
    { q: "export", route: "/export" },
    { q: "nazm", route: "/glossary#nazm" },
    { q: "hapax", route: "/glossary#hapax" },
    { q: "juz", route: "/glossary#juz" },
    // Chapter/concept collisions: both, not a guess
    { q: "light", kinds: ["surah", "theme", "root"] },
    { q: "pilgrimage", kinds: ["surah", "theme"] },
    { q: "repentance", kinds: ["surah"] },
    // The owner's reported error, and free prose
    { q: "mercy & forgiveness", minHits: 1 },
    { q: "mercy", kinds: ["root"] },
    { q: "creation", kinds: ["root"] },
    // Not minHits: a bare count passed while the ONE page that explains
    // ring composition was being filtered out of its own topic query.
    // Name the page that must answer.
    { q: "what is ring composition?", minHits: 1, mustInclude: "/patterns" },
    { q: "how do I compare translations", minHits: 1 },
    // Out of range: a message, never a route
    { q: "115", reason: "range" },
    { q: "surah 200", reason: "range" },
    { q: "juz 31", reason: "range" },
  ];
  const actx = await newContext();
  const page = await actx.newPage();
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  // index.html carries the router (ask.js + surahs.js + ask-routes.js);
  // the matcher and its index are pulled in here so both halves are
  // the shipped files, exercised in one page.
  await page.addScriptTag({ url: "/assets/search.js" });
  const out = await page.evaluate(async (corpus) => {
    const index = await (await fetch("/data/search-index.json")).json();
    return corpus.map((c) => {
      const r = window.parseAsk(c.q) || {};
      let hits = null;
      let urls = null;
      if (r.route && r.route.indexOf("/search?q=") === 0) {
        const term = decodeURIComponent(r.route.slice("/search?q=".length));
        const found = window.qdSearch.search(index, term).hits;
        hits = found.map((h) => h.doc.k);
        urls = found.map((h) => h.doc.u);
      }
      return { q: c.q, route: r.route || null, type: r.type || null, reason: r.reason || null, hits, urls };
    });
  }, CORPUS);
  await actx.close();

  const problems = [];
  for (let i = 0; i < CORPUS.length; i++) {
    const want = CORPUS[i];
    const got = out[i];
    const at = JSON.stringify(want.q);
    if (want.reason) {
      if (got.route || got.reason !== want.reason)
        problems.push(`${at}: wanted no route (${want.reason}), got ${got.route || got.reason}`);
      continue;
    }
    if (!got.route) {
      problems.push(`${at}: DEAD END — no route (${got.reason})`);
      continue;
    }
    if (want.route && got.route !== want.route)
      problems.push(`${at}: wanted ${want.route}, got ${got.route}`);
    if (want.type && got.type !== want.type)
      problems.push(`${at}: wanted type ${want.type}, got ${got.type}`);
    if (want.kinds || want.minHits != null) {
      if (!got.hits) {
        problems.push(`${at}: expected the grouped search, got ${got.route}`);
        continue;
      }
      if (!got.hits.length) problems.push(`${at}: DEAD END — /search returns 0 hits`);
      for (const k of want.kinds || [])
        if (!got.hits.includes(k)) problems.push(`${at}: no ${k} among ${got.hits.length} hits`);
      if (want.minHits != null && got.hits.length < want.minHits)
        problems.push(`${at}: ${got.hits.length} hits, wanted >= ${want.minHits}`);
      if (want.mustInclude && !(got.urls || []).some((u) => u.split("#")[0] === want.mustInclude))
        problems.push(
          `${at}: results do not include ${want.mustInclude} (got ${(got.urls || []).slice(0, 4).join(", ") || "nothing"})`,
        );
    }
    // Universal: a /search route must never come back empty.
    if (got.hits && !got.hits.length && !want.kinds && want.minHits == null)
      problems.push(`${at}: DEAD END — /search returns 0 hits`);
  }
  report(
    "askcorpus", "index.html + /search", problems.length === 0,
    problems.length
      ? `${problems.length} of ${CORPUS.length}: ${problems.slice(0, 4).join(" | ")}`
      : `${CORPUS.length} queries route correctly, zero dead ends, zero unrecognized`,
  );
}

// ── Passage panel: the verse bounds a reader cannot know ────────────
// The gate for "name a chapter, get its real size and any part of it".
// Everything here is asserted on the RENDERED page, because the whole
// point is a control that only exists after JS composes qdRange with
// window.SURAHS: a unit test of either half would prove nothing.
if (runCheck("passage") && !PAGE_FILTER) {
  // al-Saffat: long enough to trigger the long-passage note, short
  // enough that nobody would guess 182.
  const SURAH = 37;
  const COUNT = 182;

  const pctx = await newContext();
  const page = await pctx.newPage();
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });

  // 1. Typing a chapter answers with its size instead of silently
  //    opening verse 1.
  await page.fill("#ask-input", "saffat");
  await page.click("#ask-go");
  await page.waitForSelector("#ask-passage .passage-panel", { timeout: 5000 });
  const typed = await page.evaluate(() => {
    const p = document.querySelector("#ask-passage .passage-panel");
    const read = p.querySelector(".passage-read");
    const to = p.querySelector('input[id$="To"]');
    const from = p.querySelector('input[id$="From"]');
    return {
      meta: p.querySelector(".passage-meta").textContent,
      label: read.textContent.trim(),
      href: read.getAttribute("href"),
      toMax: to && to.max,
      toValue: to && to.value,
      fromValue: from && from.value,
      note: !p.querySelector(".passage-note").hidden,
      onPage: location.pathname,
    };
  });
  const wantHref = `/read?s=${SURAH}&a=1-${COUNT}`;
  report(
    "passage", "index.html · named chapter",
    typed.onPage === "/index.html" &&
      typed.meta.includes(`${COUNT} verses`) &&
      typed.toMax === String(COUNT) &&
      typed.toValue === String(COUNT) &&
      typed.fromValue === "1" &&
      typed.href === wantHref &&
      typed.label === `Read all ${COUNT} verses` &&
      typed.note === true,
    `"saffat" -> ${typed.meta.trim()}; To max=${typed.toMax} value=${typed.toValue}; ` +
      `button "${typed.label}" -> ${typed.href} (want ${wantHref}); long-passage note=${typed.note}`,
  );

  // 2. The range drives the button: narrowing it must change both the
  //    label and the destination, or the second box is decoration.
  await page.fill('#ask-passage input[id$="To"]', "20");
  await page.dispatchEvent('#ask-passage input[id$="To"]', "blur");
  const narrowed = await page.evaluate(() => {
    const read = document.querySelector("#ask-passage .passage-read");
    return {
      label: read.textContent.trim(),
      href: read.getAttribute("href"),
      note: !document.querySelector("#ask-passage .passage-note").hidden,
    };
  });
  report(
    "passage", "index.html · range drives the button",
    narrowed.href === `/read?s=${SURAH}&a=1-20` &&
      narrowed.label === `Read ${SURAH}:1-20` &&
      narrowed.note === false,
    `To=20 -> "${narrowed.label}" -> ${narrowed.href}; long-passage note cleared=${!narrowed.note}`,
  );

  // 3. Out-of-bounds is impossible, not merely discouraged: the clamp
  //    is the reason a reader never needs to know the last verse.
  await page.fill('#ask-passage input[id$="To"]', "9999");
  await page.dispatchEvent('#ask-passage input[id$="To"]', "blur");
  const clamped = await page.evaluate(
    () => document.querySelector('#ask-passage input[id$="To"]').value,
  );
  report(
    "passage", "index.html · clamped to the real bound",
    clamped === String(COUNT),
    `To=9999 clamps to ${clamped} (want ${COUNT})`,
  );

  // 4. NO REGRESSION: a complete reference is not a chapter-level ask
  //    and must still go straight to the text.
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  await page.fill("#ask-input", "2:255");
  await Promise.all([
    page.waitForURL(/\/read/, { timeout: 5000 }).catch(() => {}),
    page.click("#ask-go"),
  ]);
  const verseUrl = page.url();
  report(
    "passage", "index.html · complete reference still jumps",
    /\/read\?s=2&a=255/.test(verseUrl),
    `"2:255" -> ${verseUrl.replace(BASE, "")}`,
  );

  // 5. The toggle: a reader who knows no names at all can still get
  //    to a passage without typing.
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  const toggle = await page.evaluate(() => {
    const m = document.getElementById("askMode");
    return { present: Boolean(m), hidden: m ? m.hidden : true };
  });
  if (toggle.present && !toggle.hidden) {
    await page.click('#askMode [data-mode="passage"]');
    await page.waitForSelector("#ask-passage .passage-panel", { timeout: 5000 });
  }
  const passageMode = await page.evaluate(() => ({
    rowHidden: document.getElementById("askRow").hidden,
    inputs: document.querySelectorAll("#ask-passage .qd-range-input").length,
    browse: Boolean(document.querySelector("#ask-passage .passage-browse")),
  }));
  report(
    "passage", "index.html · passage mode",
    toggle.present && !toggle.hidden && passageMode.rowHidden &&
      passageMode.inputs === 2 && passageMode.browse,
    `toggle shown=${toggle.present && !toggle.hidden}; typed row hidden=${passageMode.rowHidden}; ` +
      `${passageMode.inputs} verse inputs (want 2); browse-all button=${passageMode.browse}`,
  );
  await pctx.close();

  // 6. /search answers the same question above its results.
  const sctx = await newContext();
  const spage = await sctx.newPage();
  await spage.goto(`${BASE}/search.html?q=${SURAH}`, { waitUntil: "networkidle" });
  let sPanel = { ok: false, detail: "no panel" };
  try {
    await spage.waitForSelector("#searchPassage .passage-panel", { timeout: 8000 });
    sPanel = await spage.evaluate(() => {
      const p = document.querySelector("#searchPassage .passage-panel");
      return {
        ok: true,
        meta: p.querySelector(".passage-meta").textContent,
        href: p.querySelector(".passage-read").getAttribute("href"),
      };
    });
  } catch {}
  report(
    "passage", "search.html?q=37",
    sPanel.ok && sPanel.meta.includes(`${COUNT} verses`) && sPanel.href === wantHref,
    sPanel.ok ? `${sPanel.meta.trim()} -> ${sPanel.href}` : sPanel.detail,
  );
  await sctx.close();

  // 7. Navigate: the Verses column is the way in, not just a number.
  const nctx = await newContext();
  const npage = await nctx.newPage();
  await npage.goto(`${BASE}/navigate.html`, { waitUntil: "networkidle" });
  let nav = { buttons: 0, opened: false, prefilled: null };
  try {
    await npage.waitForSelector("#surahTable .verse-count-btn", { timeout: 8000 });
    nav.buttons = await npage.locator("#surahTable .verse-count-btn").count();
    await npage.click(`#surahTable .verse-count-btn[data-verses="${SURAH}"]`);
    await npage.waitForSelector(".qd-picker-overlay", { timeout: 5000 });
    nav.opened = true;
    await npage.click(`.qd-picker-overlay .qd-surah[data-surah="${SURAH}"]`);
    await npage.waitForSelector(".qd-picker-overlay .qd-range-input", { timeout: 5000 });
    nav.prefilled = await npage.evaluate(
      () => document.querySelector('.qd-picker-overlay input[id$="To"]').value,
    );
  } catch {}
  report(
    "passage", "navigate.html · verse counts open the picker",
    nav.buttons === 114 && nav.opened && nav.prefilled === String(COUNT),
    `${nav.buttons} verse-count buttons (want 114); picker opened=${nav.opened}; ` +
      `range prefilled to ${nav.prefilled} (want ${COUNT})`,
  );
  await nctx.close();
}

// ── Navigate: the list must be the page ─────────────────────────────
// This page is titled "Browse all 114 surahs" and used to open with
// ~985px of juz grid, filters and method prose before the first row,
// with the profile panel rendering below all 114 rows so opening one
// from the top smooth-scrolled ~4,900px to the footer.
if (runCheck("navigate") && !PAGE_FILTER) {
  const nctx = await newContext();
  const page = await nctx.newPage();
  await page.goto(`${BASE}/navigate.html`, { waitUntil: "networkidle" });
  await page.waitForSelector("#surahBody tr", { timeout: 8000 });

  const reach = await page.evaluate(() => {
    const first = document.querySelector("#surahBody tr");
    return {
      firstRowTop: Math.round(first.getBoundingClientRect().top + window.scrollY),
      viewport: window.innerHeight,
      count: document.getElementById("surahCount").textContent.trim(),
      meaning: first.querySelector(".surah-en") ? first.querySelector(".surah-en").textContent.trim() : null,
      rows: document.querySelectorAll("#surahBody tr").length,
    };
  });
  report(
    "navigate", "navigate.html · the list is the page",
    reach.firstRowTop < reach.viewport * 1.5 && reach.rows === 114 &&
      reach.meaning === "The Opening" && /114/.test(reach.count),
    `first row at ${reach.firstRowTop}px (viewport ${reach.viewport}); ${reach.rows} rows; ` +
      `meaning column="${reach.meaning}"; count="${reach.count}"`,
  );

  // The profile panel opens next to the row that asked for it.
  await page.evaluate(() => document.documentElement.setAttribute("data-depth", "study"));
  await page.click('#surahBody tr:first-child .profile-toggle');
  await page.waitForSelector("#surahProfileRow", { timeout: 8000 });
  const near = await page.evaluate(() => {
    const btn = document.querySelector('#surahBody tr:first-child .profile-toggle');
    const panel = document.getElementById("surahProfileRow");
    return {
      gap: Math.round(panel.getBoundingClientRect().top - btn.getBoundingClientRect().bottom),
      insideTable: Boolean(panel.closest("#surahTable")),
    };
  });
  report(
    "navigate", "navigate.html · profile opens at its row",
    near.insideTable && Math.abs(near.gap) < 200,
    `panel is ${near.gap}px from its button and ${near.insideTable ? "inside" : "OUTSIDE"} the table`,
  );

  // Searching by English meaning: the page's own filter used to match
  // only the id prefix and the transliteration.
  await page.fill("#searchBox", "cow");
  await page.waitForTimeout(300);
  const byMeaning = await page.evaluate(() => ({
    rows: document.querySelectorAll("#surahBody tr").length,
    first: document.querySelector("#surahBody tr a") ? document.querySelector("#surahBody tr a").textContent.trim() : null,
    count: document.getElementById("surahCount").textContent.trim(),
  }));
  report(
    "navigate", "navigate.html · search by English meaning",
    byMeaning.first === "al-Baqarah" && /Showing/.test(byMeaning.count),
    `"cow" -> ${byMeaning.rows} row(s), first "${byMeaning.first}", count "${byMeaning.count}"`,
  );

  // The juz grid links to whole juz, and sits below the list.
  const juz = await page.evaluate(() => {
    const cells = [...document.querySelectorAll(".juz-cell")];
    const table = document.getElementById("surahTable");
    return {
      n: cells.length,
      allWhole: cells.every((c) => /\/read\?j=\d{1,2}$/.test(c.getAttribute("href"))),
      belowTable: cells.length
        ? cells[0].getBoundingClientRect().top + window.scrollY >
          table.getBoundingClientRect().top + window.scrollY
        : false,
    };
  });
  report(
    "navigate", "navigate.html · juz grid",
    juz.n === 30 && juz.allWhole && juz.belowTable,
    `${juz.n} cells; all link to /read?j=N: ${juz.allWhole}; below the table: ${juz.belowTable}`,
  );
  await nctx.close();
}

// ── First visit (empty storage) ─────────────────────────────────────
if (runCheck("firstvisit") && (!PAGE_FILTER || PAGE_FILTER === "index.html")) {
  const fctx = await newContext({ seenState: false });
  const page = await fctx.newPage();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${BASE}/index.html`, { waitUntil: "load" });
  await page.waitForTimeout(500);
  const overflowOk = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  report("firstvisit", "index.html", overflowOk, "no overflow with first-visit UI at 375px");
  await fctx.close();
}

// ── open-questions.html: the provenance apparatus ───────────────────
// Two checks, because the apparatus makes two separate promises.
//
// `provenance` covers the progressive enhancement in
// assets/provenance.js: marks become real controls, one card is open at
// a time, and Escape closes and returns focus to the mark that opened
// the card. That last one is a regression this apparatus has already
// had once -- focus landed on an unrelated glossary term -- and it was
// caught by hand rather than by a check.
//
// `provenance-nojs` covers the harder promise: the cards are rendered
// at build time by scripts/build-provenance.mjs, so with JavaScript off
// every statement, source, ribbon and table fallback is still on the
// page and still operable. That is the acceptance test for the whole
// build-time-rendering design, and it is what would fail loudly if
// anyone later moved the rendering into the browser.
//
// Expected counts are computed from data/provenance/claims.json, never
// typed: adding a pending claim must not break the check, but failing
// to render one must.
if (runCheck("provenance") && (!PAGE_FILTER || PAGE_FILTER === "open-questions.html") && !LIVE) {
  const provClaims = JSON.parse(
    readFileSync(join(ROOT, "data/provenance/claims.json"), "utf8"),
  );
  const onPage = provClaims.filter(
    (c) =>
      c.status === "pending" ||
      (c.conflict &&
        (c.conflict.resolution === null || c.conflict.resolution === "unresolved")),
  );
  const expected = onPage.length;

  // ---- JS on ----
  {
    const ctx = await newContext();
    const page = await ctx.newPage();
    const errors = [];
    attachConsoleCollector(page, errors);
    await page.goto(`${BASE}/open-questions.html`, { waitUntil: "load" });
    await page.waitForSelector("details.claim-card", { timeout: 10000 }).catch(() => {});

    const marks = page.locator("span.claim[data-claim]");
    const markCount = await marks.count();
    report(
      "provenance-marks",
      "open-questions.html",
      markCount === expected,
      `${markCount} claim marks rendered, ${expected} claims qualify in claims.json`,
    );

    if (markCount >= 2) {
      // Marks are upgraded to controls by assets/provenance.js, never in
      // the generated HTML -- see the no-JS half below, which asserts the
      // opposite.
      const wired = await page.evaluate(() => {
        const m = document.querySelector("span.claim[data-claim]");
        return {
          role: m.getAttribute("role"),
          tabindex: m.getAttribute("tabindex"),
          expanded: m.getAttribute("aria-expanded"),
          controls: m.getAttribute("aria-controls"),
        };
      });
      report(
        "provenance-controls",
        "open-questions.html",
        wired.role === "button" &&
          wired.tabindex === "0" &&
          wired.expanded === "false" &&
          !!wired.controls,
        `role=${wired.role} tabindex=${wired.tabindex} aria-expanded=${wired.expanded} aria-controls=${wired.controls}`,
      );

      // The <details> "toggle" event is queued as an element task, not
      // dispatched synchronously, so assets/provenance.js's handler --
      // which sets aria-expanded and closes the other cards -- has not
      // necessarily run when click() resolves. Wait for the condition
      // rather than sleeping: if the handler is genuinely broken the
      // wait times out and the assertion below still reads the wrong
      // state and fails, which is the behaviour we want.
      await marks.nth(0).click();
      await page
        .waitForFunction(
          () =>
            document.querySelectorAll("span.claim[data-claim]")[0].getAttribute("aria-expanded") ===
            "true",
          { timeout: 3000 },
        )
        .catch(() => {});
      const firstOpen = await page.evaluate(() => {
        const m = document.querySelectorAll("span.claim[data-claim]")[0];
        return {
          open: document.getElementById(m.getAttribute("aria-controls")).open,
          expanded: m.getAttribute("aria-expanded"),
        };
      });
      report(
        "provenance-open",
        "open-questions.html",
        firstOpen.open === true && firstOpen.expanded === "true",
        `card open=${firstOpen.open}, mark aria-expanded=${firstOpen.expanded}`,
      );

      await marks.nth(1).click();
      await page
        .waitForFunction(
          () => {
            const ms = document.querySelectorAll("span.claim[data-claim]");
            return !document.getElementById(ms[0].getAttribute("aria-controls")).open;
          },
          { timeout: 3000 },
        )
        .catch(() => {});
      const both = await page.evaluate(() => {
        const ms = document.querySelectorAll("span.claim[data-claim]");
        const card = (i) => document.getElementById(ms[i].getAttribute("aria-controls"));
        return {
          first: card(0).open,
          second: card(1).open,
          firstExpanded: ms[0].getAttribute("aria-expanded"),
        };
      });
      report(
        "provenance-single-open",
        "open-questions.html",
        both.second === true && both.first === false && both.firstExpanded === "false",
        `after opening the second card: first open=${both.first} (aria-expanded=${both.firstExpanded}), second open=${both.second}`,
      );

      // Move focus off the mark before pressing Escape. Without this the
      // assertion is vacuous: clicking a tabindex="0" mark focuses it, so
      // focus would sit on the right element whether or not
      // assets/provenance.js restores it. Mutation-testing caught exactly
      // that -- deleting the mark.focus() call still passed. The <summary>
      // inside the open card is where a reader tabbing into the card
      // actually lands, and it is the element focus was observed to be
      // stranded near when this regression was first found by hand.
      await page.evaluate(() => {
        const ms = document.querySelectorAll("span.claim[data-claim]");
        document.getElementById(ms[1].getAttribute("aria-controls")).querySelector("summary").focus();
      });
      await page.keyboard.press("Escape");
      await page
        .waitForFunction(
          () => ![...document.querySelectorAll("details.claim-card")].some((d) => d.open),
          { timeout: 3000 },
        )
        .catch(() => {});
      const afterEscape = await page.evaluate(() => {
        const ms = [...document.querySelectorAll("span.claim[data-claim]")];
        return {
          anyOpen: [...document.querySelectorAll("details.claim-card")].some((d) => d.open),
          focusedIndex: ms.indexOf(document.activeElement),
          focusedTag: document.activeElement ? document.activeElement.tagName : "(none)",
        };
      });
      report(
        "provenance-escape",
        "open-questions.html",
        afterEscape.anyOpen === false && afterEscape.focusedIndex === 1,
        `cards open after Escape=${afterEscape.anyOpen}, focus on mark index ${afterEscape.focusedIndex} (${afterEscape.focusedTag}), want index 1`,
      );
    }

    report(
      "provenance-console",
      "open-questions.html",
      errors.length === 0,
      errors.slice(0, 3).join(" | ") || "clean",
    );
    await ctx.close();
  }

  // ---- JS off: the acceptance test ----
  {
    const ctx = await newContext({ javaScript: false, seenState: false });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/open-questions.html`, { waitUntil: "load" });

    const shape = await page.evaluate(() => {
      const cards = [...document.querySelectorAll("details.claim-card")];
      const ribbons = [...document.querySelectorAll("figure.ribbon")];
      return {
        marks: document.querySelectorAll("span.claim[data-claim]").length,
        cards: cards.length,
        // Every ribbon must carry a text equivalent, not only an SVG.
        ribbons: ribbons.length,
        ribbonsWithTable: ribbons.filter((f) => {
          const t = f.querySelector("table.data tbody tr");
          return !!t && t.textContent.trim().length > 0;
        }).length,
        // Citations are rendered, not fetched: either a real source list
        // or the verbatim pending line.
        sourceRows: document.querySelectorAll("ul.src-list li").length,
        pendingLines: document.querySelectorAll("p.pending-note").length,
        // The generated HTML must NOT pretend the marks are controls --
        // without the script they cannot do anything.
        wiredMarks: document.querySelectorAll("span.claim[role='button']").length,
      };
    });

    report(
      "provenance-nojs-render",
      "open-questions.html",
      shape.marks === expected && shape.cards === expected,
      `${shape.marks} marks / ${shape.cards} cards with JS disabled, want ${expected} each`,
    );
    report(
      "provenance-nojs-ribbon-table",
      "open-questions.html",
      shape.ribbons === expected && shape.ribbonsWithTable === shape.ribbons,
      `${shape.ribbonsWithTable}/${shape.ribbons} ribbons carry a populated table fallback`,
    );
    report(
      "provenance-nojs-sources",
      "open-questions.html",
      shape.sourceRows + shape.pendingLines > 0,
      `${shape.sourceRows} cited source rows, ${shape.pendingLines} "No source recorded" lines`,
    );
    report(
      "provenance-nojs-no-dead-controls",
      "open-questions.html",
      shape.wiredMarks === 0,
      `${shape.wiredMarks} marks carry role="button" without the script that makes them work (want 0)`,
    );

    // Native <details> is the affordance with JS off. Click the summary
    // rather than setting .open, so this fails if the markup ever stops
    // being a real disclosure.
    await page.locator("details.claim-card > summary").first().click();
    const opened = await page.evaluate(
      () => document.querySelector("details.claim-card").open,
    );
    report(
      "provenance-nojs-open",
      "open-questions.html",
      opened === true,
      `clicking the summary with JS disabled opened the card: ${opened}`,
    );
    await ctx.close();
  }
}

// ── Summary ─────────────────────────────────────────────────────────
await browser.close();
server.close();
const fails = results.filter((r) => !r.ok && !r.warn);
const warns = results.filter((r) => !r.ok && r.warn);
if (JSON_OUT) {
  console.log(JSON.stringify({ fails: fails.length, warns: warns.length, results }, null, 1));
} else {
  console.log(
    `\nverify-site: ${results.length} checks — ${results.length - fails.length - warns.length} pass, ${warns.length} warn, ${fails.length} fail`,
  );
}
process.exit(fails.length ? 1 : 0);
