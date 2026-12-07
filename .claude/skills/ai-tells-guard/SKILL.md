---
name: ai-tells-guard
description: Use before publishing or merging any user-facing copy, data page, README, PR text or UI change on Saeb's public-interest sites (DecisionPlay, ConditionMap, OurIntel, AccessMI, AmBan, usmuslim, divinediscourses, Values in Care, michigans.me), and whenever writing answers to Saeb. Blocks the AI tells that cost trust (fabricated numbers or citations, chatbot artifacts, placeholder copy, LLM style words, AI-default UI) and enforces ultra-concise output. Run .claude/skills/ai-tells-guard/scripts/scan.sh on the repo; fix HIGH, justify or fix MED.
---

# AI-tells guard

Goal: nothing on a public site reads as unchecked AI output, and every answer to Saeb is short, labeled and evidence-first.

## 1. Risk ranking (fix in this order)

Labels: VERIFIED = passed 3-vote adversarial check or read from the primary source; LOW-CONF = verified but single small or preprint study; UNVERIFIED = sourced, not checked.

| Rank | Tell | Why it matters | Evidence |
|---|---|---|---|
| 1 | Unsourced or invented numbers and citations | One wrong stat destroys a data site; Google says AI content should be fact-checked by a person before publishing | VERIFIED (Google, "Using generative AI content"). Citation-fabrication rates: UNVERIFIED |
| 2 | Many thin pages made at scale (county, condition, root pages with no real data) | Google "scaled content abuse": many low-value pages, "no matter how it's created"; health and civic topics get extra reliability weight | VERIFIED (Google spam policies, 2024 core update post, 2023 AI guidance) |
| 3 | Chatbot artifacts ("as an AI language model", "regenerate response", "[insert ...]") | The only near-certain tell in a single document | VERIFIED, medium (Liang et al. 2024; Kobak et al. 2025) |
| 4 | Placeholder or unfinished promises ("coming soon", "TBD", lorem) | Reads as an unmaintained scaffold | Style consensus; no study found |
| 5 | LLM style words: delves, underscores, showcasing, realm, intricate, pivotal, crucial, potential | Real, measurable shift; mostly emphasis verbs and adjectives, not topic words | VERIFIED, high: "delves" 28x, "underscores" 13.8x, "showcasing" 10.7x excess in 2024 PubMed abstracts; 66% verbs, 14% adjectives (Kobak et al., Science Advances 2025) |
| 6 | AI-builder default look: minimal whitespace, stock sans-serif, predictable hero, stock components | Homogenized "globally average aesthetic" | LOW-CONF (one 2026 position preprint). Inter + purple gradient defaults: UNVERIFIED |
| 7 | Em dashes | Saeb's house rule only | No evidence found that they signal AI |

Corpus-level only: vocabulary tells show a trend across many texts. They cannot prove any single page was AI-written (VERIFIED, medium).

## 2. Rules

**Scale**
- A templated page set (counties, conditions, roots) ships only if each page carries its own sourced data. Thin pages get noindex or are cut.

**Numbers and citations**
- Every rendered number carries one label: VERIFIED, MODELED, PROJECTED (OurIntel adds STATE; AccessMI adds PENDING via IntegrityBadge).
- Cite only a source fetched in this session. Never cite from memory. If the source cannot be fetched, write "source not verified" or drop the number.
- No new facts in SEO, meta or polish work. Reuse existing sourced copy only.

**Copy**
- No chatbot phrasing, no "[insert ...]", no "coming soon" unless a dated plan exists.
- Replace style words with plain verbs: delve > examine; underscore > show; showcase > show; crucial/pivotal > key or cut; seamless > cut.
- No em dashes in copy. Use a comma, colon or a new sentence.

**Detectors**
- Never use AI-text detectors as a verdict on your own or anyone's writing. VERIFIED, high: 7 detectors flagged 61% of human non-native essays (2023); plain vocabulary drives it. VERIFIED, medium: one current detector still flags 23% (2026); 13 detectors flagged edited human manuscripts at 0% to 100%.
- Do not "enrich" vocabulary to beat detectors. Plain language is right for civic and health copy.

**Disclosure**
- The AI label, not the AI prose, costs trust: health info labeled AI scored 3.82 vs 4.04 out of 5 (VERIFIED, medium, n=142). Google asks for disclosure where a reader would wonder how a page was made (VERIFIED).
- So: one line on the methodology or about page, with detail available on demand. Detailed inline disclosures lowered trust in one small study; one-line matched none (LOW-CONF, n=34).
- Never invent author profiles, headshots or credentials (Google treats this as deception, VERIFIED).

**UI**
- Set an explicit type scale and palette per site. No purple or violet gradient by default, no emoji as icons in headings.

**Repos and PRs**
- Commit and PR text states what changed and why in plain words. No hype ("robust", "comprehensive", "seamless").
- Respect each repo's trailer rule (ConditionMap and valuesincare: no AI trailers).

## 3. Answer style for Saeb (ultra concise)
- Lead with the answer in one or two sentences. Then a table or at most 5 bullets.
- Label every factual claim VERIFIED, MODELED or PROJECTED. Never blend.
- No filler openers, no restating the question, no "here's the thing", no contrast framing ("this isn't X, it's Y").
- State what was not verified, once, at the end.
- If uncertain, say so and stop.

## 4. Workflow
1. Run `bash .claude/skills/ai-tells-guard/scripts/scan.sh .` from the repo root. Exit 1 means a HIGH hit.
2. Fix HIGH. For each MED hit, fix it or note why it stays (e.g. "elevated" in medical copy, HHS "emPOWER" dataset name, prompt templates shown to readers on purpose).
3. For any changed number: confirm source and label before commit.
4. Re-run the scan; paste the summary line in the PR body.

## 5. Known false positives
- "elevated" (medical), "emPOWER" (HHS dataset), "large language models" in disclosures, "as an aide" (history), `—` used as an empty-cell placeholder, form `placeholder=` attributes, reader-facing prompt templates with "[INSERT ...]".
