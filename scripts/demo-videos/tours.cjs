// Tours for rec.cjs: one entry per video. Captions describe only what is on
// screen or repeat what the site says there; they do not interpret the text.
// Re-record (never edit) when these screens change.
const brand = {
  bg: "rgba(74,52,24,.97)", fg: "#fff", ring: "#7a5a2a", accent: "#7a5a2a",
  card: "#f8f3ea", ink: "#1b1b1b", sub: "#555", capBottom: 14, tallCapBottom: 124,
};
const SITE = "https://divinediscourses.org";

// Phones put the site links and Display behind the Menu tab.
const menu = (t) => t.click('button.qd-tab:has-text("Menu")', { after: 0.8, noScroll: true });
// Bring a link inside the Menu sheet into view (the sheet scrolls on its own).
const inSheet = async (t, href) => {
  const link = t.page.locator(`.qd-menu-sheet a[href="${href}"]`).first();
  await link.evaluate((e) => e.scrollIntoView({ block: "center" }));
  return link;
};

const topOf = async (t, sel, offset) =>
  (await t.page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + window.scrollY)) - offset;

module.exports = {
  "read-a-surah": {
    name: "Divine Discourses",
    url: SITE + "/read?s=103&a=1-3",
    brand,
    title: "Read a short surah",
    sub: "Arabic, word glosses and parallel translations on one page.",
    end: ["divinediscourses.org/read", "Sources for each text are listed on the Sources page."],
    async run(t) {
      await t.caption("This is surah al-'Asr: three verses.");
      await t.hold(3.0);
      await t.caption("The Arabic sits above word glosses and parallel translations.");
      await t.scrollBy(t.mobile ? 300 : 260);
      await t.hold(3.2);
      await t.scrollBy(t.mobile ? 460 : 440);
      await t.hold(2.8);
      await t.caption("Each translation is labeled with its translator.");
      await t.scrollBy(t.mobile ? 460 : 440);
      await t.hold(3.2);
    },
  },

  "trace-a-root": {
    crf: 27,
    name: "Divine Discourses",
    url: SITE + "/read?s=103&a=1-3",
    brand,
    title: "Trace a word to its root",
    sub: "From a verse to the root behind a word, and where else it appears.",
    end: ["divinediscourses.org/roots", "Pick any root on the Roots page."],
    async run(t) {
      if (t.mobile) {
        await t.caption("Open Menu, then Display, and set Depth to Study.");
        await menu(t);
        await t.click('button.qd-menu-tool:has-text("Display")', { after: 0.6, noScroll: true });
      } else {
        await t.caption("Open Display and set Depth to Study.");
        await t.click("#gearBtn", { after: 0.6, noScroll: true });
      }
      await t.moveTo("#setDepth", { noScroll: true });
      await t.hold(0.3);
      await t.page.locator("#setDepth").selectOption("study");
      await t.page.waitForTimeout(2500);
      await t.hold(1.2);
      if (t.mobile) await t.page.keyboard.press("Escape");
      else await t.click("#gearBtn", { after: 0.3, noScroll: true });
      await t.caption("Open the word breakdown under a verse.");
      await t.click('summary:has-text("Word breakdown (4 words)")', { after: 0.6, at: 0.2 });
      await t.scrollTo(await topOf(t, 'summary:has-text("Word breakdown (4 words)")', 100));
      await t.caption("Each row gives a word, its root, part of speech and meaning.");
      await t.hold(2.8);
      await t.caption(t.mobile ? "To follow a root, open Menu, then Roots." : "To follow a root, open Roots under Analyze.");
      if (t.mobile) await menu(t);
      else {
        await t.scrollTo(0);
        await t.click('nav summary:has-text("Analyze")', { after: 0.4, noScroll: true });
      }
      const roots = t.mobile ? await inSheet(t, "/roots") : 'nav a[href="/roots"]';
      await t.click(roots, { after: 0.3, noScroll: true, url: /\/roots/, nav: t.brand, settle: 1500 });
      await t.caption("Type the root into the search box, then select it.");
      await t.type("#rootSearch", "kh-s-r", { at: 0.35 });
      await t.click('#rootBody tr:has-text("kh-s-r")', { after: 0.2, at: 0.5, settle: 2500 });
      await t.caption("");
      await t.scrollTo(await topOf(t, "#detailHeader", 90));
      await t.caption("The page gives the root's count and where it appears.");
      await t.hold(2.6);
      await t.caption("");
      await t.scrollTo(await topOf(t, "#detailVersesBlock", 100));
      await t.caption("These are the verses where it appears. Each one is a link.");
      await t.hold(3.0);
    },
  },

  "outline-exercise": {
    name: "Divine Discourses",
    url: SITE + "/exercise?id=asr-outline",
    brand,
    title: "Try the outline exercise",
    sub: "Propose your own outline of al-'Asr, then compare.",
    end: ["divinediscourses.org/exercises", "New here? The Read page links to this exercise."],
    async run(t) {
      await t.caption("The surah is shown in full, before any outline.");
      await t.scrollTo(await topOf(t, 'button:has-text("Mark a break before this verse")', 520));
      await t.hold(2.8);
      await t.caption("Mark where you think the discourse pivots.");
      await t.click(t.page.locator('button:has-text("Mark a break before this verse")').nth(1), { after: 1.6, at: 0.6 });
      await t.caption("When you are ready, reveal the outline.");
      await t.click('button:has-text("Reveal the outline")', { after: 0.5, at: 0.5, settle: 1200 });
      await t.caption("");
      await t.scrollTo(await topOf(t, 'text=/You marked \\d of the/', 170));
      await t.caption("The page compares your marks with the outline.");
      await t.hold(3.4);
      await t.scrollBy(t.mobile ? 420 : 240);
      await t.caption("The outline comes from Irfan Ahmad Khan's 2013 book, cited below it.");
      await t.hold(3.6);
    },
  },

  "check-a-figure": {
    crf: 27,
    name: "Divine Discourses",
    url: SITE + "/validation",
    brand,
    title: "Check where a figure comes from",
    sub: "The Validation and Sources pages.",
    end: ["divinediscourses.org/validation", "Each card says how to check it yourself."],
    async run(t) {
      await t.caption("The Validation page records what was checked, and how.");
      await t.hold(3.0);
      await t.scrollTo(await topOf(t, "#published-figures-reproduced", 80));
      await t.caption("Each card quotes a source, then sets its figure beside this site's.");
      await t.hold(3.6);
      await t.scrollBy(t.mobile ? 420 : 250);
      await t.caption("A figure that differs is shown too.");
      await t.hold(3.6);
      await t.caption(t.mobile ? "The Sources page is in the Menu." : "The Sources page is under Verify.");
      if (t.mobile) await menu(t);
      else await t.click('nav summary:has-text("Verify")', { after: 0.6, noScroll: true });
      const sources = t.mobile ? await inSheet(t, "/sources") : 'nav a[href="/sources"]';
      await t.click(sources, { after: 0.2, noScroll: true, url: /\/sources/, nav: t.brand, settle: 1500 });
      await t.caption("Sources lists the texts, data and works the site draws on.");
      await t.scrollBy(t.mobile ? 420 : 330);
      await t.hold(3.4);
    },
  },
};
