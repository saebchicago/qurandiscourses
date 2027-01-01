// Tours for rec.cjs: one entry per video. Captions describe only what is on
// screen or repeat what the site says there; they do not interpret the text.
// Re-record (never edit) when these screens change.
//
// No frame may show a translation or a word gloss: the rights register records
// no permission to bundle either. So these tours keep the Read page, the Roots
// table rows and the "alongside" root chips (both carry English meanings) out of
// frame. On a phone the table cannot be pushed out of frame while the search box
// shows, so the root tour opens a root by its link instead of searching.
const brand = {
  bg: "rgba(74,52,24,.97)", fg: "#fff", ring: "#7a5a2a", accent: "#7a5a2a",
  card: "#f8f3ea", ink: "#1b1b1b", sub: "#555", capBottom: 12, tallCapBottom: 68,
};
const SITE = "https://divinediscourses.org";
const LEEDS = "Quranic Arabic Corpus v0.4, Kais Dukes, University of Leeds (GNU GPL), corpus.quran.com";
const ROOT_CREDIT = "Root data: " + LEEDS + "\nMakki and Madani: Tanzil text metadata, tanzil.net";
// Phones put the site links behind the Menu tab.
const menu = (t) => t.click('button.qd-tab:has-text("Menu")', { after: 0.8, noScroll: true });
// Bring a link inside the Menu sheet into view (the sheet scrolls on its own).
const inSheet = async (t, href) => {
  const link = t.page.locator(`.qd-menu-sheet a[href="${href}"]`).first();
  await link.evaluate((e) => e.scrollIntoView({ block: "center" }));
  return link;
};

// The scroll position that puts the top of sel at viewport height y.
const topOf = async (t, sel, y) =>
  (await t.page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + window.scrollY)) - y;

module.exports = {
  "trace-a-root": {
    name: "Divine Discourses",
    url: SITE + "/roots?root=xsr",
    brand,
    // The reader's saved depth, set the way the page itself stores it.
    init: () => localStorage.setItem("qd_state", JSON.stringify({ depth: "study" })),
    title: "Trace a root to its sources",
    sub: "One root: its count, the source behind it, and its verses.",
    end: ["divinediscourses.org/roots", ROOT_CREDIT],
    async run(t) {
      const m = t.mobile;
      await t.page.waitForFunction(() => document.getElementById("detailCountNum").textContent === "65");
      await t.page.waitForTimeout(1500);
      await t.jump(await topOf(t, "#detailHeader", m ? 76 : 66));
      await t.caption("A link opens the root kh-s-r: 65 occurrences.");
      await t.hold(3.2);
      await t.caption("A green dot marks the count as Verified. Select the dot.");
      await t.hold(1.6);
      await t.click("#detailCountBlock .badge", { noScroll: true, after: 0.2 });
      await t.caption("Its source record opens: corpus, version, license and link.");
      await t.hold(4.2);
      await t.caption("");
      await t.page.keyboard.press("Escape");
      await t.jump(await topOf(t, "#detailVersesBlock", m ? 76 : 66));
      await t.caption("The root is in 60 verses. The first 50 are listed.");
      await t.hold(2.8);
      await t.click("#showAllVerses", { noScroll: true, after: 0.4 });
      await t.caption("Now all 60 are listed. Each reference is a link.");
      await t.hold(3.4);
      await t.caption("");
      // The toggle goes low in the frame, so the chart stays below it.
      await t.jump(await topOf(t, '[data-view-btn="trend"]', m ? 520 : 420));
      await t.caption("Rate by period shows the root's frequency over time.");
      await t.hold(1.4);
      await t.click('[data-view-btn="trend"]', { noScroll: true, after: 0 });
      await t.scrollTo(await topOf(t, "#detailTrendBlock h4", m ? 530 : 300));
      await t.caption("The ~ marks it Nuanced. Open the note to see why.");
      await t.hold(1.8);
      await t.click("#detailTrendBlock summary", { noScroll: true, after: 0 });
      await t.caption("");
      await t.scrollTo(await topOf(t, "#detailTrendBlock h4", m ? 420 : 220));
      await t.caption("The note: periodization varies among scholarly chronologies.");
      await t.hold(4.4);
    },
  },

  "check-a-figure": {
    crf: 25,
    name: "Divine Discourses",
    url: SITE + "/validation",
    brand,
    title: "Check where a figure comes from",
    sub: "The Validation and Sources pages.",
    end: ["divinediscourses.org/validation", "Each quotation is cited on its card and belongs to its author.\nCorpus data: " + LEEDS],
    async run(t) {
      const m = t.mobile;
      const stated = (id) => `#${id} >> text=Stated:`;
      // Start below the masthead.
      await t.jump(await topOf(t, "main h2", m ? 90 : 76));
      await t.caption("The Validation page records what was checked, and how.");
      await t.hold(3.2);
      await t.scrollTo(await topOf(t, stated("rep-leeds-word-count"), m ? 520 : 365));
      await t.caption("Each card quotes a source and compares its figure.");
      await t.hold(4.0);
      await t.caption("");
      await t.scrollTo(await topOf(t, stated("rep-dukes-thesis-word-count"), m ? 500 : 270));
      await t.caption("One differs: 77,430 stated, 77,429 here. It is shown too.");
      await t.hold(4.4);
      const primary = async () => t.jump(await topOf(t, 'main :is(h2,h3):has-text("Primary text")', m ? 90 : 76));
      await t.caption(m ? "The Sources page is in the Menu." : "The Sources page is under Verify.", true);
      if (m) await menu(t);
      else await t.click('nav summary:has-text("Verify")', { after: 0.9, noScroll: true });
      const sources = m ? await inSheet(t, "/sources") : 'nav a[href="/sources"]';
      await t.click(sources, { after: 0, noScroll: true, url: /\/sources/, nav: t.brand, settle: 1500, then: primary });
      await t.caption("Sources lists the texts, data and works the site draws on.");
      await t.hold(2.2);
      await t.scrollBy(m ? 260 : 170);
      await t.hold(2.4);
    },
  },
};
