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
