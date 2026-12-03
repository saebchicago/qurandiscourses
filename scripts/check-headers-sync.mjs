// check-headers-sync.mjs — guard for the per-page CSP structure in
// netlify.toml. That structure is FAIL-OPEN: a new HTML page without
// its own [[headers]] block ships with no Content-Security-Policy at
// all. This checker makes that impossible to miss. Run it after adding
// any page or touching netlify.toml; it is part of the pre-ship
// checklist in docs/maintainer-guide.md.
//
// Asserts:
//   1. every root-level *.html file has exactly one CSP block
//      (plus "/" for index.html)
//   2. a /s/* block exists for the generated share pages
//   3. only /embed.html carries frame-ancestors *
//      (every other CSP says frame-ancestors 'none')
//   4. X-Frame-Options appears nowhere (it cannot be relaxed per-path
//      on Netlify and would break embedding site-wide)
//   5. the /* residual security headers are present
//   6. every .html address 301s (forced) to its clean path, no chains
//   7. the hand-authored non-CSP blocks are still there (see below)
//
// Assertion 7 exists because netlify.toml is a HYBRID file: build-csp.mjs
// rewrites the script-src/style-src-elem tokens inside CSP blocks, and
// everything else in the file is hand-authored. Only the generated half
// was guarded, and that asymmetry cost us: resolving a netlify.toml merge
// conflict by taking one side wholesale and re-running build-csp.mjs
// silently deleted the /assets/* and /data/* Cache-Control blocks (audit
// item B10) — the generator faithfully restored the CSP directives and
// had nothing to say about a block it never wrote. Every checker passed.
// A hand-authored block that no check names can disappear in any future
// conflict the same way, so the ones that matter are named here.
//
// Run: node scripts/check-headers-sync.mjs   (exit 1 on any failure)

import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const toml = readFileSync(join(ROOT, "netlify.toml"), "utf8");

const failures = [];

// Parse [[headers]] blocks. Comments are stripped first so prose that
// mentions header names (like this file's structure note) can't trip
// the checks; the file is ours, so line-level parsing is enough.
const stripped = toml
  .split("\n")
  .filter((l) => !l.trim().startsWith("#"))
  .join("\n");
const blocks = [];
for (const chunk of stripped.split("[[headers]]").slice(1)) {
  const pathMatch = chunk.match(/for\s*=\s*"([^"]+)"/);
  if (!pathMatch) {
    failures.push("a [[headers]] block has no for= path");
    continue;
  }
  blocks.push({ path: pathMatch[1], values: chunk });
}
if (blocks.length === 0) failures.push("no [[headers]] blocks parsed");

const cspBlocks = blocks.filter((b) =>
  /Content-Security-Policy\s*=/.test(b.values),
);
const cspByPath = new Map();
for (const b of cspBlocks) {
  cspByPath.set(b.path, (cspByPath.get(b.path) || 0) + 1);
}

// 1. every root page has exactly one CSP block per address. Pages are
// served at a clean path (/read) and redirected to it from the .html
// path (/read.html); Netlify matches headers on the request path, so
// both need a block or one of the two addresses ships with no CSP.
const pages = readdirSync(ROOT).filter((f) => f.endsWith(".html"));
const cleanOf = (p) => (p === "index.html" ? "/" : "/" + p.replace(/\.html$/, ""));
for (const p of pages) {
  for (const addr of ["/" + p, cleanOf(p)]) {
    const n = cspByPath.get(addr) || 0;
    if (n !== 1) failures.push(`${addr}: ${n} CSP blocks (want exactly 1)`);
  }
}

// The two blocks of a pair must carry byte-identical values, or the
// address a reader lands on would decide which policy they get.
for (const p of pages) {
  const a = cspBlocks.find((b) => b.path === "/" + p);
  const b = cspBlocks.find((x) => x.path === cleanOf(p));
  if (!a || !b) continue;
  const csp = (blk) =>
    blk.values.match(/Content-Security-Policy\s*=\s*"((?:[^"\\]|\\.)*)"/)[1];
  if (csp(a) !== csp(b))
    failures.push(`/${p}: CSP differs between "${a.path}" and "${b.path}"`);
}

// no CSP on catch-alls other than the two generated page families
const WILDCARD_CSP = new Set(["/s/*", "/surah/*", "/juz/*", "/root/*"]);
for (const b of cspBlocks) {
  if (b.path.includes("*") && !WILDCARD_CSP.has(b.path))
    failures.push(`${b.path}: CSP on a wildcard path other than ${[...WILDCARD_CSP].join(" or ")}`);
}

// 2. every generated page family has its block
for (const p of WILDCARD_CSP) if (!cspByPath.has(p)) failures.push(`missing ${p} CSP block`);

// 3. frame-ancestors: * only on /embed.html
for (const b of cspBlocks) {
  const csp = b.values.match(/Content-Security-Policy\s*=\s*"((?:[^"\\]|\\.)*)"/)[1];
  const fa = csp.match(/frame-ancestors ([^;]+)/);
  if (!fa) {
    failures.push(`${b.path}: CSP without frame-ancestors`);
  } else if (b.path === "/embed.html" || b.path === "/embed") {
    if (fa[1].trim() !== "*")
      failures.push(`${b.path}: frame-ancestors is "${fa[1].trim()}", want *`);
  } else if (fa[1].trim() !== "'none'") {
    failures.push(`${b.path}: frame-ancestors is "${fa[1].trim()}", want 'none'`);
  }
}

// 4. no X-Frame-Options anywhere (checked against the comment-stripped
// source so prose mentions don't trip it)
if (/X-Frame-Options/i.test(stripped))
  failures.push("X-Frame-Options present — it breaks per-path embedding and must stay removed");

// 5. residual headers on /*
const star = blocks.find((b) => b.path === "/*");
if (!star) {
  failures.push("missing /* block for residual security headers");
} else {
  for (const h of [
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Strict-Transport-Security",
  ]) {
    if (!star.values.includes(h)) failures.push(`/*: missing ${h}`);
  }
  if (/Content-Security-Policy/.test(star.values))
    failures.push("/*: carries a CSP — it would merge with every per-page CSP");
}

// 6. every page's .html address 301s to its clean one. Without force the
// rule never fires, because the .html file exists; without the rule the
// page would answer on two addresses and the canonical tag would be the
// only thing distinguishing them.
const redirects = [];
for (const chunk of stripped.split("[[redirects]]").slice(1)) {
  const from = chunk.match(/from\s*=\s*"([^"]+)"/);
  const to = chunk.match(/to\s*=\s*"([^"]+)"/);
  const status = chunk.match(/status\s*=\s*(\d+)/);
  const force = /force\s*=\s*true/.test(chunk);
  if (from && to) redirects.push({ from: from[1], to: to[1], status: status && +status[1], force });
}
const byFrom = new Map(redirects.map((r) => [r.from, r]));
for (const p of pages) {
  const r = byFrom.get("/" + p);
  const want = cleanOf(p);
  if (!r) failures.push(`/${p}: no redirect to its clean path ${want}`);
  else if (r.to !== want) failures.push(`/${p}: redirects to "${r.to}", want "${want}"`);
  else if (r.status !== 301) failures.push(`/${p}: redirect status ${r.status}, want 301`);
  else if (!r.force) failures.push(`/${p}: redirect lacks force = true, so it never fires`);
}
// A redirect whose target is itself served by another redirect is a loop.
for (const r of redirects) {
  const next = byFrom.get(r.to);
  if (next) failures.push(`${r.from} -> ${r.to} -> ${next.to}: redirect chain`);
}

// 7. hand-authored non-CSP blocks that nothing else names. Each entry is
// a block that exists for a reason recorded in netlify.toml's own
// comments, and that no generator would ever put back. Matching is on
// the header NAME, not its value, so tuning a max-age or swapping
// noindex for nosnippet stays a one-line edit — what this refuses is the
// block vanishing.
const REQUIRED_BLOCKS = [
  ["/assets/*", "Cache-Control"],
  ["/data/*", "Cache-Control"],
  ["/docs/*", "X-Robots-Tag"],
  ["/sw.js", "Cache-Control"],
  // Cross-origin read access for the static data API and the tables it indexes.
  ["/api/v1/*", "Access-Control-Allow-Origin"],
  ["/data/exports/*", "Access-Control-Allow-Origin"],
  // RFC 9116 contact file: served as text/plain by a hand-authored block.
  ["/.well-known/security.txt", "Content-Type"],
];
for (const [path, header] of REQUIRED_BLOCKS) {
  const blk = blocks.find((b) => b.path === path);
  if (!blk) {
    failures.push(
      `missing [[headers]] block for "${path}" (want ${header}) — ` +
        `hand-authored, no generator restores it`,
    );
  } else if (!blk.values.includes(header)) {
    failures.push(`${path}: block exists but has no ${header}`);
  }
}

// 8. the analytics tracker is vendored and pinned. /_ah/t.js is served from
// assets/ah-tracker.js (a reviewed copy, byte-identical to the one
// DecisionPlay serves), never proxied from the analytics host, so a change
// on that host cannot change the code that runs on every page. Updating the
// tracker means reviewing the new file and changing the pin below in the
// same commit. /_ah/c, the collector, stays a proxy.
const TRACKER_SHA256 = "50cc015279f33b5f7f00072f6e243063234fb6b38961761219151a1632cfe941";
{
  let digest = null;
  try {
    digest = createHash("sha256").update(readFileSync(join(ROOT, "assets/ah-tracker.js"))).digest("hex");
  } catch {
    failures.push("assets/ah-tracker.js is missing");
  }
  if (digest && digest !== TRACKER_SHA256) {
    failures.push(`assets/ah-tracker.js sha256 ${digest} does not match the reviewed pin ${TRACKER_SHA256}`);
  }
  const t = byFrom.get("/_ah/t.js");
  if (!t) failures.push("no redirect rule for /_ah/t.js");
  else if (t.to !== "/assets/ah-tracker.js" || t.status !== 200 || !t.force) {
    failures.push(`/_ah/t.js must be a forced 200 rewrite to /assets/ah-tracker.js, got "${t.to}" (${t.status})`);
  }
  const c = byFrom.get("/_ah/c");
  if (!c) failures.push("no redirect rule for the /_ah/c collector");
  else if (!/^https:\/\/saeb-analytics-hub\.lovable\.app\//.test(c.to) || c.status !== 200) {
    failures.push(`/_ah/c must proxy (200) to the analytics collector, got "${c.to}" (${c.status})`);
  }
}

if (failures.length) {
  console.error("check-headers-sync: FAIL");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(
  `check-headers-sync: OK (${pages.length} pages x 2 addresses + /s/* + embed exception, ` +
    `${redirects.length} clean-URL redirects)`,
);
