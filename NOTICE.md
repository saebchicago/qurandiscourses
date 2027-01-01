# Notices

## Leeds Quranic Arabic Corpus

Files in `data/morphology/` and `data/roots-summary.json` are derived from
the Quranic Arabic Corpus v0.4 maintained by Kais Dukes at the University
of Leeds (2009–2017), distributed under the GNU General Public License.

Source: https://corpus.quran.com/

Derived files are redistributed under the same license. The corpus names the
"GNU General Public License" without a version, which under the GPL's own terms
permits any published version; this repository applies GPL version 3 or later
(SPDX `GPL-3.0-or-later`; full text in `LICENSE-GPL-3.0.txt`). The morphology
directory and roots summary are GPL-licensed. The rest of this site's
source code (HTML, CSS, JavaScript) remains under its existing license.
Users redistributing or modifying the morphology data must comply with GPL.

The corpus file opens with a copyright block whose terms ask that the
source be named with a link to corpus.quran.com wherever the annotation
is used, and that the block be "reproduced appropriately in all works
derived from or containing substantial portion of this file". The block
is reproduced verbatim (checked against three independent copies of
`quranic-corpus-morphology-0.4.txt`) in `data/morphology/NOTICE-LEEDS.txt`
and, through `scripts/build-datapack.mjs`, in `data/exports/NOTICE-LEEDS.txt`
and every data archive from v1.3.1 on. Every page's footer names the
corpus and links corpus.quran.com.

## Tanzil chronology

`data/chronology.json` uses the Egyptian Standard (Cairo 1924) revelation
order, four-period classification following the Nöldeke-Bell tradition as
documented in Watt, "Bell's Introduction to the Qur'an" (1970). This is
public-domain reference data.

## Recitation durations (measured)

`data/recitation/` holds how long each verse's recitation lasts, per
reciter, in milliseconds. The figures are measurements read from the
headers of the per-verse audio files served by Islamic Network
(cdn.islamic.network), the same files the Read page plays; see
`scripts/build-recitation-durations.mjs`. No audio is bundled or
redistributed. The recordings remain the property of their reciters and
publishers; the Listen options say so and name the audio source.

## Word timings (quran-align, CC BY 4.0)

`data/recitation/words/` holds word-level timings, for any reciter
that passes the fit test, from quran-align by Collin Fair (https://github.com/cpfair/quran-align, release
release-2016-11-24), whose README states: "These data files are licensed
under a Creative Commons Attribution 4.0 International License." The
segments are copied verbatim, split per surah; nothing else is changed.
Only reciters whose timings fit the audio Read plays are included; the
test and its results are in `data/recitation/word-timings-report.json`
(written by `scripts/build-word-timings.mjs`). As of the v2 test no
reciter passes, so the directory is absent and nothing is highlighted.

## Tanzil Quran text (bundled)

Verse text rendered on the Read and Compare pages is the Tanzil Uthmani
text (Version 1.1), bundled in `data/quran-text/` as a verbatim copy of
Tanzil's own download. `scripts/build-quran-text.mjs` writes it, run by
`.github/workflows/quran-text.yml`. Tanzil's terms, as its file states
them: Creative Commons Attribution 3.0; verbatim copies may be copied and
distributed, but changing the text is not allowed; the source must be
indicated with a link to tanzil.net; and the copyright notice must be
included in every copy. The notice is reproduced verbatim in
`data/quran-text/index.json` (`notice`), in every generated surah page
(`surah/<n>.html`, which carry the text), and below. This site does not
modify the text and attributes Tanzil on every passage, in every
page's footer (with a link to tanzil.net), on the verse images Read
makes, and in sources.html. Surah names and each verse's juz, page, ruku, hizb and
sajda fields in those files come from the alquran.cloud API.

```
#  Tanzil Quran Text (Uthmani, Version 1.1)
#  Copyright (C) 2007-2026 Tanzil Project
#  License: Creative Commons Attribution 3.0
```

The full notice, including the terms of use, is in
`data/quran-text/index.json`. Until September 2026 the text was fetched
at runtime from alquran.cloud instead; that copy differed from Tanzil's
current file in marks (not words) in 3,617 verses, recorded in the
index as `servedCopyComparison`.

The translation editions registered in `assets/app.js` (Saheeh
International, Pickthall, Yusuf Ali, Muhammad Asad, and others across
23 languages) are likewise fetched at runtime from the alquran.cloud
API and are **not bundled** in this repository. Copyright in each
translation remains with its translator or publisher; the translator is
named beside every rendered verse. Anyone redistributing translation
text (as opposed to this repository's code) must clear the relevant
translation's own license.

## Quran.com word-by-word English (runtime)

The word-by-word meanings shown beneath each verse on the Read page are
fetched at runtime from the Quran.com Foundation Content API v4
(api.quran.com) and cached in the visitor's browser. They are a
published word-by-word translation rendered exactly as served; **no
word-translation text is bundled in this repository**. Copyright
remains with the translation's rights holders, credited in
sources.html and in `data/sources.json` under `qcf-wbw-en`. Anyone
redistributing that text must clear its own license.

Quran Foundation's developer terms (last updated 2026-09-14) ask for the
attribution "Quran data provided by Quran Foundation" wherever its
content shows, and cap caching of that content at one week. Each passage
with word-by-word meanings ends with that line, as does the meaning on a
vocabulary card; `assets/wordbw.js` dates every cached page of meanings
and drops it after seven days. The word-by-word meanings are requested through the site's own
same-origin proxy (`netlify/functions/wbw.mjs`, `/api/wbw`), which
authenticates to Quran Foundation's Content API with OAuth2 client
credentials held only in Netlify environment variables (`QF_CLIENT_ID`,
`QF_CLIENT_SECRET`, `QF_OAUTH_TOKEN_URL`, `QF_CONTENT_BASE_URL`, the last two from the same
Quran Foundation environment). **Status: code shipped,
credentials not yet provisioned.** Until they are, the proxy answers 503
and `assets/wordbw.js` falls back (and stays off until its `PROXY_ENABLED` flag is set) to the older unauthenticated endpoint
(`api.quran.com/api/v4`), the same source and edition, so nothing is
substituted. Remove that fallback once the proxy is live. The proxy
reduces replies to the fields the page uses, rejects any other shape, and
marks replies cacheable for one hour (within the one-week cap). The
bundled Leeds
morphology carries no English glosses, so nothing here overlaps the
GPL corpus data.

## Cross-reference data — removed

Until September 2026 this repository bundled a verse-to-verse
cross-reference dataset under `data/qursim/` (110 per-surah files,
derived from the Mishkat Mutashābihāt corpus) and rendered it as a
"Related verses" panel on the Read page, a browser on the Patterns page,
and a connectivity figure on Navigate, Compare and each surah's dossier.
Its compiler published no license, the source repository later became
unreachable, and no license could be obtained. The data and every
feature built on it were removed rather than kept as an unlicensed
redistribution. Nothing derived from it remains in `data/` or
`data/exports/`. The QurSim paper (Sharaf & Atwell, LREC 2012), which
was only ever cited as a methodological reference, is no longer cited.

## Surah metadata (bundled Tanzil metadata)

`data/surah-meta.json` (Makki/Madani classification, verse counts, names)
is built offline by `scripts/build-surah-meta.mjs` from files this
repository already ships: the surah metadata in the bundled Tanzil text
(`data/quran-text/`, as served by alquran.cloud), the Cairo 1924
revelation order (`data/chronology.json`) and the curated names in
`data/surah-names.json`. Until October 2026 it was cached from the
Quran.com Foundation Content API v4, whose developer terms do not allow
redistributing API content; the rebuilt file matches that output on every
revelation place, verse count and revelation order, and no Quran.com
Foundation content is committed in its place.

## Formulaic templates (`data/formulaic-templates.json`)

`data/formulaic-templates.json` is generated by
`scripts/build-formulaic-templates.mjs` from the Leeds Quranic Arabic Corpus
v0.4 morphology (GPL; see `data/exports/NOTICE-LEEDS.txt`). It holds derived
counts and verse references for word-pair templates. The short Arabic word
forms it lists are the corpus's own surface forms. See Bannister (2014) for
the oral-formulaic literature the page cites.

## Period keyness and calibration (`data/keyness/`, `data/calibration/`)

`data/keyness/period-keyness.json` is generated by
`scripts/compute-period-keyness.mjs` and `data/calibration/report.json` by
`scripts/build-calibration.mjs`, both from the Leeds Quranic Arabic Corpus
v0.4 morphology (GPL; see `data/exports/NOTICE-LEEDS.txt`) and the repository's
own chronology table. They hold derived statistics only; no third-party text is
reproduced. The methods cite Dunning (1993), Benjamini and Hochberg (1995) and
Cochran (1954).

## Period-keyness robustness (`data/robustness/`)

`data/robustness/period-keyness.json` is generated by
`scripts/build-robustness.mjs` from the Leeds Quranic Arabic Corpus v0.4
morphology (GPL; see `data/exports/NOTICE-LEEDS.txt`), the repository's own
chronology table and `data/keyness/period-keyness.json`. It re-runs that test
under alternative period boundaries and with single surahs removed, and holds
derived statistics only; no third-party text is reproduced. The methods cite
Dunning (1993) and Benjamini and Hochberg (1995).

## Surah distance (`data/surah-distance/`)

`data/surah-distance/surah-distance.json` is generated by
`scripts/compute-surah-distance.mjs` from the Leeds Quranic Arabic Corpus
v0.4 morphology (GPL; see `data/exports/NOTICE-LEEDS.txt`). It holds only
derived numbers: Jensen-Shannon distances between surahs' root
distributions and permutation-null statistics. No third-party text is
reproduced. The method cites Lin (1991) and Endres and Schindelin (2003).

## Prayers (`data/prayers/`)

`data/prayers/prayers.json` is generated by `scripts/build-prayers.mjs` from the
Leeds Quranic Arabic Corpus v0.4 morphology (GPL; see
`data/exports/NOTICE-LEEDS.txt`) and the repository's own chronology table. It
holds positions, Arabic word forms copied from the corpus, lemma counts and
root counts. No translation, commentary or hadith text is reproduced.

## Morphological layer registry (`data/layers/`)

`data/layers/index.json` and `sensitivity.json` are generated by
`scripts/compare-layers.mjs`. They record which morphological layers the
site knows about and how root counts move between them. Today only the
Leeds Quranic Arabic Corpus v0.4 (GPL, above) is registered, so the
comparison file is empty. A further layer is added only after its licence is
read from the source and its upstream file hashed; each carries its own
notice beside its data.

## Verified root glosses (`data/root-glosses/`)

`data/root-glosses/roots.json` holds short verbatim quotations from John
Penrice, *A Dictionary and Glossary of the Kor-ân* (London: Henry S. King
& Co., 1873), each with its page, cross-checked against Edward William
Lane, *An Arabic-English Lexicon* (London: Williams and Norgate,
1863–1893). Both works are in the public domain by age; quotations are
transcribed from scans of the printed editions. `worklist.json` is
generated from the Leeds corpus counts (GPL, above). Transcription rules:
`docs/root-glosses.md`.

## Demo videos (`assets/video/`)

Silent screen recordings of this site, shown on how-to-use.html. Their
frames show Arabic root letters, counts, charts and verse references
derived from the Leeds Quranic Arabic Corpus v0.4 (GPL, above), Makki and
Madani labels from the bundled Tanzil text metadata, site-authored page
text, bibliographic entries, and the short cited quotations on
validation.html (`data/replications.json`). They show no Qur'an verse
text, translation or word gloss.

## Khan word-by-word glosses (`data/gloss/`)

Files in `data/gloss/` carry per-word English glosses transcribed from
Irfan Ahmad Khan, *An Introduction to Understanding the Qur'an with
Examples* (compiled by Tanveer Azmat, Chicago: Association for Qur'anic
Understanding, 2011), © 2011 Association for Qur'anic Understanding.
The volume is distributed free of charge at quranicunderstanding.com;
the transcription was made by the site maintainer (Dr. Khan's
grandson). Where the book glosses sub-word segments (clitics), the
segment glosses are merged per whole word to align with the Leeds
tokenization; each file records this in its `_license` field. These
glosses are quoted source material, not site-authored data.

## Khan interpretation excerpts (`data/khan-interpretations.json`)

`data/khan-interpretations.json` carries short verbatim excerpts (with
ellipses marking omitted material) from the "Understanding and
Interpretation" essays in the same 2011 volume, one per worked surah.
Quoted, not site-authored; see the citation above for the source and
license context.

## Provenance registry (`data/provenance/`)

`data/provenance/sources.json` and `data/provenance/claims.json` are
site-authored bibliographic and biographical records about Dr. Irfan
Ahmad Khan's published work and public roles, compiled from the
publications, catalog records and press reports each entry names. The
records themselves — the compilation, the status assignments and the
provenance-distance field — are site-authored and MIT-licensed with the
rest of the repository.

Two categories inside them are not site-authored and are marked as
such. A claim's `quote.text` is a byte-frozen quotation from the source
its `quote.source` names, reproduced under fair use for citation with
the locator recorded so a reader can check it. A source's `title`,
`author` and `container` are bibliographic facts reproduced from the
work or catalog record described.

Where an entry describes the same object as `data/sources.json`, the two
files share the id; see `docs/EVIDENCE-SCHEMA.md` for why the registries
are kept separate.

## Bundled webfonts (`assets/fonts/`)

The site self-hosts its typefaces rather than calling a font CDN, so the
font binaries are redistributed with the repository and each keeps its
own license. All of them are under the SIL Open Font License 1.1, which
permits redistribution only when the copyright notice and license
accompany the font.

Each face's upstream license text is bundled beside the binaries in
`assets/fonts/`:

- **Noto Serif Bengali** (`notoserifbengali-bengali.woff2`, Bengali-block
  subset) — Copyright 2022 The Noto Project Authors
  (https://github.com/notofonts/bengali) — `OFL-NotoSerifBengali.txt`.
- **Noto Serif Devanagari** (`notoserifdevanagari-devanagari.woff2`,
  Devanagari-block subset) — Copyright 2022 The Noto Project Authors
  (https://github.com/notofonts/devanagari) —
  `OFL-NotoSerifDevanagari.txt`.
- **Noto Nastaliq Urdu** (`notonastaliqurdu-arabic.woff2`) — Copyright
  2022 The Noto Project Authors (https://github.com/notofonts/nastaliq)
  — `OFL-NotoNastaliqUrdu.txt`.
- **Amiri** — Copyright 2010–2022 The Amiri Project Authors
  (https://github.com/aliftype/amiri) — `OFL-Amiri.txt`.
- **Cormorant Garamond** — Copyright 2015 The Cormorant Project Authors
  (https://github.com/CatharsisFonts/Cormorant) —
  `OFL-CormorantGaramond.txt`.
- **Inter** — Copyright 2016 The Inter Project Authors
  (https://github.com/rsms/inter) — `OFL-Inter.txt`.

The OFL requires that the fonts not be sold on their own and that any
derivative keep the license; nothing here modifies the font outlines —
the files are upstream subsets served unchanged.

## Site-authored data

The following files in `data/` are authored or computed by this project
and carry the repository's MIT license (their *inputs* keep their own
licenses, listed above): `ask-routes.json` (the Ask box routing tables),
`case-studies.json`, `citations.bib` (generated
citation metadata for the site, its export tables, and its cited
sources), `changelog.json` (the changelog entry registry behind changelog.html
and feed.xml), `claims.json`, `corrections.json` (the public corrections log behind corrections.html), `reviewers.json` (credited expert reviewers, only with their consent), `page-dates.json` (when each page's content
last changed, behind sitemap.xml and each page's dateModified), `contributors.json` (the contributor
roster behind credits.html), `replications.json` (published figures
reproduced on validation.html; each carries a short quotation from its
cited source, with the URL it was read from), `evidence/` (the list of source pages
scripts/fetch-evidence.mjs excerpts in CI; URLs and patterns only, no
third-party text), `exercises.json`, `glossary.json` (the term
registry behind assets/glossary.js and glossary.html), `juz.json`,
`lenses.json` (the reading-lens registry behind assets/lenses.js:
site-authored descriptions of published coherence methods; no source
text is reproduced),
`names.json` (editorial romanized labels for corpus proper-noun
lemmas — working labels for navigation, not dictionary quotations),
`paths.json`, `related.json` (the see-also join behind dossier and
themes panels), `search-index.json` (the folded-token index behind
/search), `sw-manifest.json` (the service worker's precache list and
content fingerprint),
`sources.json`, `surah-names.json`, `version.json` (the site's release
version), `videos.json`, plus the computed datasets in the next
paragraph.

Files computed from the GPL Leeds morphology inherit the GPL for their
data content: `association/`, `centrality/`, `cooccurrence/`,
`coverage/`, `dispersion/`, `exports/`, `network/`, `rhyme/`, `root-analytics/`,
`structure/`, `discursive-pivots.json`, `formula-summary.json`,
`formulaic-density.json`, `formulas-root.json`, `formulas-surface.json`,
`name-mentions.json` (the proper-noun mention index behind the history
reading lens), `numbers.json`,
`rhetorical-features.json`, `rhyme-summary.json`, `roots-index.json`,
`roots-list.json`, `surah-profiles.json`, `structure-tests.json`,
`symmetry-test.json`, `theme-surah-index.json`, `themes.json`,
`vocabulary.json` (the core-vocabulary list behind vocabulary.html;
no meanings are bundled), `word-index.json`. Each
generator script under
`scripts/` names its inputs in its header. One of these additionally
draws on another output: `data/exports/` republishes Leeds-derived
tables as downloadable CSV/JSON under the GPL, as stated on the export
page.

Upstream (corpus.quran.com) states "GNU General Public License" without
pinning a version. The text of version 3, the current version, is
bundled verbatim as `LICENSE-GPL-3.0.txt`; every version is at
https://www.gnu.org/licenses/.

## Generated images

`assets/og/site-og.png`, the per-entity social cards in
`assets/og/surah/` and `assets/og/theme/`, the PWA icons in
`assets/icons/`, and the install screenshots in `assets/screenshots/`
are rendered by this project from its own HTML templates
(`scripts/build-og-images.mjs` and the one-time manual captures
described in the maintainer guide).

Each card displays committed data and carries that data's standing: the
surah cards show `data/surah-names.json` (site-authored, MIT) alongside
verse counts and revelation order from the Leeds-derived
`data/surah-profiles.json` and the Tanzil-derived
`data/chronology.json`; the theme cards show titles and root families
from the Leeds-derived `data/themes.json`. The bundled OFL fonts are
rasterized into these images, not embedded or redistributed as font
files, which the OFL permits.

## Other sources

See `sources.html` for the full citation list of datasets, translations,
and scholarly works referenced by this site.
