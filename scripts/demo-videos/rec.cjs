// Records the short captioned, silent demos on How to use. Nothing is mocked:
// frames are screenshots of the live site (divinediscourses.org) driven in
// Chromium. The videos are recordings of that site: when a screen they show
// changes, re-record them, never edit them.
//
//   node scripts/demo-videos/rec.cjs <id|all> [wide|tall|both]
//
// Needs Playwright (set QD_PLAYWRIGHT to its path if require() cannot find
// it) and ffmpeg. Writes scripts/demo-videos/out/ (ignored): MP4, poster JPG
// and WEBVTT of the on-screen captions. Copy the wide files to assets/video/
// (<id>.mp4, <id>-poster.jpg, <id>.vtt) and the tall files, which phones get,
// as <id>-tall.mp4, <id>-tall-poster.jpg and <id>-tall.vtt. Durations go in
// demos.json; node scripts/check-demo-videos.mjs checks the set. Exits 1 if
// any tour fails.
const { chromium } = require(process.env.QD_PLAYWRIGHT || "playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const TOURS = require("./tours.cjs");

const FPS = 30;
const FORMATS = {
  // A narrow desktop viewport, so page text stays readable in the 720px player.
  wide: { W: 854, H: 480, SCALE: 2.25, out: "1920:1080", mobile: false },
  tall: { W: 432, H: 768, SCALE: 2.5, out: "1080:1920", mobile: true },
};
const OUT = path.join(__dirname, "out");
const PTR =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 2l15 9.2-6.6 1.5 3.9 7.3-2.9 1.5-3.8-7.3L4 19z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';

function css(brand, f) {
  const capSize = f.mobile ? 16 : 19;
  return `
*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}
#tour-cap{position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:2147483000;
  width:max-content;max-width:${f.mobile ? 396 : 800}px;box-sizing:border-box;background:${brand.bg};color:${brand.fg};
  font:600 ${capSize}px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:${f.mobile ? "9px 14px" : "10px 22px"};
  border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.28);text-align:center;display:none;pointer-events:none}
#tour-ptr{position:fixed;left:0;top:0;z-index:2147483002;pointer-events:none;width:24px;height:24px;${f.mobile ? "display:none" : ""}}
#tour-ring{position:fixed;z-index:2147483001;pointer-events:none;border:3px solid ${brand.ring};border-radius:50%;display:none}
#tour-card{position:fixed;inset:0;z-index:2147483003;background:${brand.card};display:none;flex-direction:column;
  align-items:center;justify-content:center;text-align:center;padding:${f.mobile ? 28 : 60}px}
#tour-cap.low{top:auto;bottom:${f.mobile ? brand.tallCapBottom : brand.capBottom}px}
#tour-card .k{font:700 ${f.mobile ? 12 : 15}px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:${brand.accent}}
#tour-card .t{overflow-wrap:anywhere;font:600 ${f.mobile ? 25 : 34}px/1.15 Georgia,"Times New Roman",serif;color:${brand.ink};margin:22px 0 16px;max-width:900px}
#tour-card .s{font:400 ${f.mobile ? 16 : 18}px/1.5 system-ui,sans-serif;color:${brand.sub};max-width:720px;white-space:pre-line}
#tour-card .r{width:64px;height:3px;background:${brand.accent};margin-top:30px;border-radius:2px}
`;
}

function makeTour(page, dir, f) {
  const { W, H } = f;
  const frames = [];
  const cues = [];
  const now = () => frames.reduce((s, x) => s + x.dur, 0);
  const cue = (text) => { if (!cues.length || cues.at(-1).text !== text) cues.push({ at: now(), text }); };
  let n = 0;
  let cur = { x: W * 0.62, y: H * 0.42 };
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  async function shot(dur = 1 / FPS) {
    const file = path.join(dir, "f" + String(n++).padStart(5, "0") + ".png");
    await page.screenshot({ path: file });
    frames.push({ file, dur });
  }
  const hold = (sec) => shot(sec);
  async function setPtr() {
    await page.evaluate(([x, y]) => {
      const p = document.getElementById("tour-ptr");
      if (p) p.style.transform = "translate(" + (x - 4) + "px," + (y - 2) + "px)";
    }, [cur.x, cur.y]);
  }
  async function install(brand) {
    await page.addStyleTag({ content: css(brand, f) });
    await page.evaluate((svg) => {
      for (const id of ["tour-cap", "tour-ptr", "tour-ring", "tour-card"]) {
        if (document.getElementById(id)) continue;
        const d = document.createElement("div");
        d.id = id;
        d.setAttribute("aria-hidden", "true");
        document.documentElement.appendChild(d);
      }
      document.getElementById("tour-ptr").innerHTML = svg;
    }, PTR);
    await setPtr();
  }
  let lastCap = "";
  let lastLow = false;
  // Captions sit at the top, over the site header, unless the header is what
  // the step points at: then pass low = true.
  async function caption(text, low = false) {
    lastCap = text || "";
    lastLow = low;
    cue(lastCap);
    await page.evaluate(([t, l]) => {
      const c = document.getElementById("tour-cap");
      c.textContent = t || "";
      c.className = l ? "low" : "";
      c.style.display = t ? "block" : "none";
    }, [lastCap, low]);
  }
  // Move without recording the scroll: a cut between two states of the page.
  async function jump(y) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(250);
  }
  async function card(kicker, title, sub, sec) {
    cue(title + (/[.?!]$/.test(title) ? " " : ". ") + sub);
    await page.evaluate(([k, t, s]) => {
      const c = document.getElementById("tour-card");
      c.innerHTML = "";
      for (const [cls, txt] of [["k", k], ["t", t], ["s", s], ["r", ""]]) {
        const d = document.createElement("div");
        d.className = cls;
        d.textContent = txt;
        c.appendChild(d);
      }
      c.style.display = "flex";
    }, [kicker, title, sub]);
    await hold(sec);
    await page.evaluate(() => (document.getElementById("tour-card").style.display = "none"));
    cue(lastCap);
  }
  async function scrollTo(y) {
    const from = await page.evaluate(() => window.scrollY);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    const to = Math.max(0, Math.min(max, y));
    if (Math.abs(to - from) < 4) return;
    const steps = Math.min(30, Math.max(12, Math.round(Math.abs(to - from) / 30)));
    for (let i = 1; i <= steps; i++) {
      await page.evaluate((v) => window.scrollTo(0, v), from + (to - from) * ease(i / steps));
      await shot();
    }
  }
  const scrollBy = async (dy) => scrollTo((await page.evaluate(() => window.scrollY)) + dy);
  async function locate(sel, opts = {}) {
    const el = typeof sel === "string" ? page.locator(sel).first() : sel;
    await el.waitFor({ state: "visible", timeout: 10000 });
    let box = await el.boundingBox();
    if (!opts.noScroll && (box.y < 90 || box.y + box.height > H - (f.mobile ? 210 : 130))) {
      const sy = await page.evaluate(() => window.scrollY);
      await scrollTo(sy + box.y + box.height / 2 - H * (opts.at || 0.42));
      box = await el.boundingBox();
    }
    return { el, x: box.x + box.width * (opts.fx ?? 0.5), y: box.y + box.height * (opts.fy ?? 0.5) };
  }
  async function moveTo(sel, opts) {
    const t = await locate(sel, opts);
    const from = { ...cur };
    const dist = Math.hypot(t.x - from.x, t.y - from.y);
    const steps = Math.min(24, Math.max(8, Math.round(dist / 38)));
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps);
      cur = { x: from.x + (t.x - from.x) * k, y: from.y + (t.y - from.y) * k };
      await setPtr();
      await page.mouse.move(cur.x, cur.y);
      await shot();
    }
    return t;
  }
  async function pulse() {
    for (const r of [8, 15, 22, 28]) {
      await page.evaluate(([x, y, rr]) => {
        const g = document.getElementById("tour-ring");
        g.style.display = "block";
        g.style.width = g.style.height = rr * 2 + "px";
        g.style.left = x - rr + "px";
        g.style.top = y - rr + "px";
        g.style.opacity = String(1 - rr / 34);
      }, [cur.x, cur.y, r]);
      await shot();
    }
    await page.evaluate(() => (document.getElementById("tour-ring").style.display = "none"));
  }
  // Re-attach the overlay after a navigation replaced the document.
  async function reinstall(brand) {
    await page.waitForLoadState("domcontentloaded");
    await install(brand);
    await caption(lastCap, lastLow);
  }
  async function click(sel, opts = {}) {
    const t = await moveTo(sel, opts);
    await hold(0.25);
    await pulse();
    if (f.mobile) await t.el.click();
    else await page.mouse.click(cur.x, cur.y);
    await page.waitForTimeout(opts.settle || 500);
    if (opts.url) await page.waitForURL(opts.url, { timeout: 20000 });
    if (opts.waitFor) await page.locator(opts.waitFor).first().waitFor({ state: "visible", timeout: 20000 });
    if (opts.nav) {
      await page.waitForLoadState("networkidle").catch(() => {});
      await reinstall(opts.nav);
    }
    if (opts.then) await opts.then();
    await hold(opts.after ?? 0.6);
  }
  async function type(sel, text, opts = {}) {
    await click(sel, { after: 0.2, ...opts });
    for (const ch of text) {
      await page.keyboard.type(ch);
      await shot(0.08);
    }
    await page.waitForTimeout(600);
    await hold(0.5);
  }
  return { frames, cues, install, reinstall, jump, height: H, caption, card, hold, scrollTo, scrollBy, moveTo, click, type, shot, page, mobile: f.mobile };
}

(async () => {
  const [want = "all", fmt = "wide"] = process.argv.slice(2);
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  if (want !== "all" && !TOURS[want]) {
    console.log(`no tour named ${want}`);
    process.exitCode = 1;
  }
  for (const [id, tour] of Object.entries(TOURS)) {
    if (want !== "all" && want !== id) continue;
    for (const fname of fmt === "both" ? ["wide", "tall"] : [fmt]) {
      const f = FORMATS[fname];
      const dir = fs.mkdtempSync(path.join(__dirname, "tmp-" + id + "-"));
      const ctx = await browser.newContext({
        viewport: { width: f.W, height: f.H },
        deviceScaleFactor: f.SCALE,
        colorScheme: "light",
        bypassCSP: true,
        isMobile: f.mobile,
        hasTouch: f.mobile,
        locale: "en-US",
        timezoneId: "America/Detroit",
      });
      // Headless Chromium already makes each site's tracker stand down; this
      // is a second guard so a recording can never reach production analytics.
      await ctx.route(/\/_ah\//, (r) => r.abort());
      // A recording only reads: drop anything that would write.
      await ctx.route("**/*", (r) => (["GET", "HEAD"].includes(r.request().method()) ? r.fallback() : r.abort()));
      if (tour.init) await ctx.addInitScript(tour.init);
      const page = await ctx.newPage();
      try {
        await page.goto(tour.url, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(800);
        const t = makeTour(page, dir, f);
        t.brand = tour.brand;
        await t.install(tour.brand);
        await t.card(tour.name, tour.title, tour.sub, 2.6);
        await tour.run(t);
        await t.caption("");
        await t.card(tour.name, tour.end[0], tour.end[1], 5);
        const total = t.frames.reduce((s, x) => s + x.dur, 0);
        const stamp = (sec) => new Date(Math.round(sec * 1000)).toISOString().slice(11, 23);
        const vtt = t.cues
          .map((c, i) => ({ ...c, end: i + 1 < t.cues.length ? t.cues[i + 1].at : total }))
          .filter((c) => c.text && c.end - c.at > 0.05)
          .map((c) => `${stamp(c.at)} --> ${stamp(c.end)}\n${c.text}\n`);
        fs.writeFileSync(path.join(OUT, `${id}-${fname}.vtt`), "WEBVTT\n\n" + vtt.join("\n"));
        const list = path.join(dir, "frames.txt");
        fs.writeFileSync(list, t.frames.map((x) => `file '${x.file}'\nduration ${x.dur.toFixed(4)}`).join("\n") + `\nfile '${t.frames.at(-1).file}'\n`);
        const mp4 = path.join(OUT, `${id}-${fname}.mp4`);
        execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list,
          "-vf", `fps=${FPS},scale=${f.out}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", String((fname === "wide" && tour.crf) || 23),
          "-tune", "stillimage", "-an", "-movflags", "+faststart", mp4]);
        execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", t.frames[0].file, "-vf", `scale=${f.out}:flags=lanczos`, "-q:v", "3", path.join(OUT, `${id}-${fname}.jpg`)]);
        console.log(`${id}-${fname}: ${total.toFixed(1)}s, ${t.frames.length} frames, ${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB`);
      } catch (e) {
        process.exitCode = 1;
        await page.screenshot({ path: path.join(OUT, `FAIL-${id}-${fname}.png`) }).catch(() => {});
        console.log(`${id}-${fname}: FAILED ${String(e.message).split("\n")[0].slice(0, 160)}`);
      }
      await ctx.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  await browser.close();
})();
