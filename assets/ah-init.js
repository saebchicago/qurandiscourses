/* First-party analytics loader. This is the site's only analytics.

   Loaded on every page. It adds the site's own cookieless analytics script,
   served from this site's address (/_ah/t.js, a vendored, hash-pinned copy at
   assets/ah-tracker.js; see netlify.toml).
   Measurements go back to this site's address too (/_ah/c), so the browser
   contacts no additional website. Netlify forwards the measurements to the
   maintainer's analytics service (saeb-analytics-hub on Lovable), a processor.

   Nothing is added and nothing is sent when any of these holds:
   - the page runs inside the native app (window.Capacitor exists only in
     that shell), which keeps the store disclosure that the app sends no
     analytics true;
   - the reader has switched analytics off (About, Privacy and data stores
     dd_analytics_off = "1");
   - the browser sends Global Privacy Control or Do Not Track;
   - the localStorage key ah_optout = "1" is set.
   The script it adds is also told the same switch (data-optout-key) as a
   second line of defense. */
(function () {
  "use strict";
  var inApp = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  if (inApp) return;
  var nav = navigator;
  if (nav.globalPrivacyControl === true || nav.doNotTrack === "1" || window.doNotTrack === "1" || nav.msDoNotTrack === "1") return;
  try {
    if (localStorage.getItem("dd_analytics_off") === "1" || localStorage.getItem("ah_optout") === "1") return;
  } catch (e) {
    /* storage blocked: no stored opt-out can exist, continue */
  }
  var tag = document.createElement("script");
  tag.defer = true;
  tag.src = "/_ah/t.js";
  tag.setAttribute("data-endpoint", "/_ah/c");
  tag.setAttribute("data-optout-key", "dd_analytics_off");
  (document.head || document.documentElement).appendChild(tag);

  /* Dataset downloads: one named event per download, tagged <table>_<format>
     (for example association_pairs_csv). The tag comes from the file's own
     path, never from anything the reader typed. The tracker honors the same
     opt-outs, so the call is a no-op when analytics is off or not loaded. */
  document.addEventListener("click", function (event) {
    try {
      var link = event.target && event.target.closest && event.target.closest("a[href]");
      if (!link) return;
      var url = new URL(link.getAttribute("href"), location.href);
      if (url.origin !== location.origin) return;
      var match = /\/data\/(?:exports\/|([a-z0-9_-]+)\/)?([a-z0-9_-]+)\.(csv|tsv|json|jsonl)$/i.exec(url.pathname);
      if (!match) return;
      var table = (match[1] && !/^exports$/i.test(match[1]) ? match[1] : match[2]).toLowerCase().replace(/[^a-z0-9]+/g, "_");
      var name = table + "_" + match[3].toLowerCase();
      if (/^[a-z0-9_.:-]{1,40}$/.test(name) && window.ah && typeof window.ah.track === "function") {
        window.ah.track("dataset_download", { tag: name });
      }
    } catch (e) {
      /* analytics never breaks the page */
    }
  }, true);
})();
