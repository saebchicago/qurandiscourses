// The Read page's root popup must never state a wrong total. roots-index.json
// lists at most five derived forms per root, so the total has to come from its
// own field, checked here against the morphology files.
//
//   node --test scripts/roots-index.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

const index = json("data/roots-index.json");
const summary = json("data/roots-summary.json");

const lemmas = new Map();
for (let s = 1; s <= 114; s++) {
  for (const words of Object.values(json(`data/morphology/${s}.json`))) {
    for (const { root, lemma } of words) {
      if (!root || !lemma) continue;
      if (!lemmas.has(root)) lemmas.set(root, new Set());
      lemmas.get(root).add(lemma);
    }
  }
}

test("derived_forms_total is the number of distinct lemmas of each root", () => {
  for (const [bw, r] of Object.entries(summary)) {
    const entry = index[r.rootLatin];
    assert.equal(entry.derived_forms_total, lemmas.get(bw)?.size ?? 0, r.rootLatin);
  }
});

test("the popup heading never reports the listed forms as the total", () => {
  const src = readFileSync(join(ROOT, "read.html"), "utf8").match(
    /function derivedFormsHeading\(rootData\) \{[\s\S]*?\n {6}\}/,
  );
  assert.ok(src, "read.html has no derivedFormsHeading()");
  const heading = new Function(`${src[0]}; return derivedFormsHeading;`)();

  // ʿ-l-m has more than five derived forms, ḥ-m-d exactly five.
  assert.equal(heading(index["ʿ-l-m"]), "Top derived forms (5 of 14):");
  assert.equal(heading(index["ḥ-m-d"]), "Top derived forms (5 total):");
  // A copy of the index cached before the field existed claims no total.
  assert.equal(heading({ derived_forms: index["ʿ-l-m"].derived_forms }), "Top derived forms:");
});
