// build-jsonld.mjs — schema.org structured data on every page.
//
//   node scripts/build-jsonld.mjs           # rewrite
//   node scripts/build-jsonld.mjs --check   # exit 1 if stale
//
// Injects one <script type="application/ld+json"> block per page,
// between JSONLD markers in the <head>, generated from the same
// registries the pages themselves render:
//
//   every page      WebPage (name, description, canonical URL, version,
//                   isPartOf WebSite, contributor when a named reviewer is
//                   in scope) + BreadcrumbList
//   index.html      WebSite with a SearchAction wired to /search?q=,
//                   the site's full-text search
//   datasets/export Dataset per export table, from data/exports/schema.json
//   glossary.html   DefinedTermSet from data/glossary.json
//   sources.html    Book / ScholarlyArticle / Dataset per typed source
//   paths.html      LearningResource per path in data/paths.json
//   validation.html Claim per ledger entry, each with its permalink id
//
// ld+json blocks are DATA, not script: browsers never execute them, so
// CSP script-src ignores them, and build-csp.mjs's attribute-free regex
// deliberately skips them (documented there). Ordering contract: run
// AFTER build-canonicals (URLs feed this) and BEFORE build-csp (which
// hashes real inline scripts on the same pages). Deterministic:
// key order is fixed by construction; run twice, git diff is empty.
// Zero dependencies.

import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { SITE, cleanPath, canonicalUrl, NO_CANONICAL } from "./lib/site.mjs";
import { readJson } from "./lib/io.mjs";
import { loadReviewers, reviewersFor, withContributors } from "./lib/review-credit.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");

const { version } = readJson("data/version.json");
const sources = readJson("data/sources.json").sources;
const glossary = readJson("data/glossary.json").terms;
const paths = readJson("data/paths.json").paths;
const claims = readJson("data/claims.json").claims;
// When each page's content last changed (scripts/build-page-dates.mjs),
// published as the WebPage's dateModified, the same date sitemap.xml
// gives as <lastmod>.
const pageDates = readJson("data/page-dates.json").pages;
// Named reviewers (data/reviewers.json, empty until someone consents to
// credit). In scope => schema.org contributor on the WebPage node.
const reviewers = loadReviewers();

// The scholar whose method the site follows. Only facts stated on
// about.html are carried here, so structured data never says more than
// the page does.
const KHAN = {
  "@type": "Person",
  "@id": `${SITE}/about#about-dr-khan`,
  name: "Irfan Ahmad Khan",
  honorificPrefix: "Dr.",
  birthDate: "1931",
  deathDate: "2018",
  url: `${SITE}/about#about-dr-khan`,
  description:
    "Scholar of the Qur'an whose weekly tafsir lessons and published writings at the Association of Quranic Understanding developed the coherence-based reading this site follows.",
};
const schema = readJson("data/exports/schema.json");

const OPEN = "<!-- JSONLD (build-jsonld.mjs) -->";
const CLOSE = "<!-- /JSONLD -->";

const SITE_NODE = {
  "@type": "WebSite",
  "@id": `${SITE}/#website`,
  name: "Divine Discourses",
  url: `${SITE}/`,
  description:
    "A Qur'an study platform in the coherence-reading tradition: each surah read as one discourse, every claim labeled and traceable to its source.",
  inLanguage: "en",
  license: "https://opensource.org/licenses/MIT",
};

// The site's full-text search (assets/search.js reads ?q=). /read?s=
// only resolves a surah number or name, so a free-text query sent there
// would land on an error; /search answers any term from the prebuilt
// index (data/search-index.json).
const SEARCH_ACTION = {
  ...SITE_NODE,
  potentialAction: {
    "@type": "SearchAction",
    target: {
      "@type": "EntryPoint",
      urlTemplate: `${SITE}/search?q={search_term_string}`,
    },
    "query-input": "required name=search_term_string",
  },
};

const plain = (h) =>
  h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

function pageMeta(file) {
  const html = readFileSync(join(ROOT, file), "utf8");
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [, ""])[1].trim();
  const desc = (html.match(/<meta\s+name="description"\s+content="([\s\S]*?)"/) || [, ""])[1]
    .replace(/\s+/g, " ")
    .trim();
  return { html, title, desc };
}

function datasetNodes() {
  return Object.keys(schema.tables)
    .sort()
    .map((name) => {
      const t = schema.tables[name];
      return {
        "@type": "Dataset",
        "@id": `${SITE}/export#${name}`,
        name: `Divine Discourses: ${name}`,
        description: t.description,
        url: `${SITE}/export`,
        version,
        creator: { "@type": "Organization", name: "Divine Discourses project", url: `${SITE}/about` },
        isBasedOn: "https://corpus.quran.com",
        license: "https://www.gnu.org/licenses/gpl-3.0.html",
        citation: `${SITE}/about#cite`,
        variableMeasured: t.fields.map((f) => ({
          "@type": "PropertyValue",
          name: f.name,
          description: f.description,
          ...(f.unit ? { unitText: f.unit } : {}),
        })),
        distribution: ["csv", "json"].map((ext) => ({
          "@type": "DataDownload",
          encodingFormat: ext === "csv" ? "text/csv" : "application/json",
          contentUrl: `${SITE}/data/exports/${name}.${ext}`,
        })),
      };
    });
}

function sourceNode(s) {
  const kind =
    s.type === "book" ? "Book" : s.type === "paper" ? "ScholarlyArticle" : "Dataset";
  const node = { "@type": kind, name: s.name };
  if (s.author) node.author = { "@type": "Person", name: s.author };
  if (s.publisher) node.publisher = s.publisher;
  if (s.year) node.datePublished = String(s.year);
  if (s.isbn) node.isbn = s.isbn;
  if (s.url) node.url = s.url;
  return node;
}

// The silent demos on how-to-use.html (recorded by scripts/demo-videos/).
const DEMO_VIDEOS = [
  ["read-a-surah", "Read a short surah", "Arabic, word glosses and parallel translations on one page.", 19],
  ["trace-a-root", "Trace a word to its root", "From a verse to the root behind a word, and where else it appears.", 29],
  ["outline-exercise", "Try the outline exercise", "Propose your own outline of al-'Asr, then compare.", 21],
  ["check-a-figure", "Check where a figure comes from", "The Validation and Sources pages.", 23],
];

function perPageNodes(file) {
  const nodes = [];
  if (file === "index.html") {
    nodes.push(SEARCH_ACTION);
  } else {
    nodes.push({ ...SITE_NODE });
  }
  if (file === "datasets.html" || file === "export.html") nodes.push(...datasetNodes());
  if (file === "about.html") nodes.push(KHAN);
  if (file === "how-to-use.html") {
    nodes.push(
      ...DEMO_VIDEOS.map(([id, name, description, seconds]) => ({
        "@type": "VideoObject",
        "@id": `${SITE}/how-to-use#${id}`,
        name,
        description,
        thumbnailUrl: `${SITE}/assets/video/${id}-poster.jpg`,
        contentUrl: `${SITE}/assets/video/${id}.mp4`,
        uploadDate: "2027-01-01",
        duration: `PT${seconds}S`,
      })),
    );
  }
  if (file === "glossary.html") {
    nodes.push({
      "@type": "DefinedTermSet",
      "@id": `${SITE}/glossary`,
      name: "Divine Discourses glossary",
      hasDefinedTerm: glossary.map((t) => ({
        "@type": "DefinedTerm",
        "@id": `${SITE}/glossary#${t.id}`,
        name: plain(t.labelHtml),
        description: t.def,
      })),
    });
  }
  if (file === "sources.html") nodes.push(...sources.map(sourceNode));
  if (file === "paths.html") {
    nodes.push(
      ...paths.map((p) => ({
        "@type": "LearningResource",
        "@id": `${SITE}/paths#${p.id}`,
        name: p.title,
        description: plain(p.intro || ""),
        url: `${SITE}/paths#${p.id}`,
        teaches: "Coherence-based Qur'an reading",
        learningResourceType: "guided walkthrough",
        ...(p.minutes ? { timeRequired: `PT${p.minutes}M` } : {}),
        hasPart: p.steps.map((s, i) => ({
          "@type": "HowToStep",
          position: i + 1,
          name: s.label,
        })),
        provider: { "@type": "Organization", name: "Divine Discourses project" },
      })),
    );
  }
  if (file === "validation.html") {
    nodes.push(
      ...claims.map((c) => ({
        "@type": "Claim",
        "@id": `${SITE}/validation#${c.id}`,
        url: `${SITE}/validation#${c.id}`,
        appearance: { "@type": "WebPage", url: `${SITE}/validation` },
        // The 6-axis evidence vector, flattened to what schema.org can say.
        additionalType: c.claimType,
        creativeWorkStatus: c.reproduction,
      })),
    );
  }
  return nodes;
}

function graphFor(file, meta) {
  const clean = cleanPath(file);
  const crumbs = [
    { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
  ];
  if (clean !== "/")
    crumbs.push({ "@type": "ListItem", position: 2, name: meta.title.replace(/\s*[·|]\s*Divine Discourses\s*$/, ""), item: canonicalUrl(file) });
  const graph = [
    withContributors({
      "@type": "WebPage",
      "@id": canonicalUrl(file),
      url: canonicalUrl(file),
      name: meta.title,
      description: meta.desc,
      inLanguage: "en",
      isPartOf: { "@id": `${SITE}/#website` },
      version,
      ...(pageDates[file] ? { dateModified: pageDates[file].lastmod } : {}),
      ...(file === "about.html" || file === "how-it-works.html" ? { about: { "@id": KHAN["@id"] } } : {}),
    }, reviewersFor(reviewers, clean)),
    { "@type": "BreadcrumbList", itemListElement: crumbs },
    ...perPageNodes(file),
  ];
  return { "@context": "https://schema.org", "@graph": graph };
}

// ── apply ─────────────────────────────────────────────────────────────
const pages = readdirSync(ROOT)
  .filter((f) => f.endsWith(".html") && !NO_CANONICAL.has(f))
  .sort();

let changed = [];
for (const file of pages) {
  const meta = pageMeta(file);
  const block =
    `${OPEN}\n    <script type="application/ld+json">\n` +
    JSON.stringify(graphFor(file, meta)) +
    `\n    </script>\n    ${CLOSE}`;
  let after;
  if (meta.html.includes(OPEN)) {
    const i = meta.html.indexOf(OPEN);
    const j = meta.html.indexOf(CLOSE) + CLOSE.length;
    after = meta.html.slice(0, i) + block + meta.html.slice(j);
  } else {
    // First run: insert just before </head>.
    after = meta.html.replace("</head>", `  ${block}\n  </head>`);
  }
  if (after !== meta.html) {
    changed.push(file);
    if (!CHECK) writeFileSync(join(ROOT, file), after);
  }
}

if (CHECK) {
  if (changed.length) {
    console.error(
      `build-jsonld --check: FAIL — stale on ${changed.length} page(s): ${changed
        .slice(0, 5)
        .join(", ")}${changed.length > 5 ? "..." : ""}\n  Run: node scripts/build-jsonld.mjs`,
    );
    process.exit(1);
  }
  console.log(`build-jsonld --check: OK (${pages.length} pages carry current structured data).`);
} else {
  console.log(`build-jsonld: ${pages.length} pages, ${changed.length} updated.`);
}
