// PASSII v2 — liquid gold site.
// In the app this file is loaded once after the page body is inlined (inline <script> tags are
// stripped), so everything that needs JavaScript — nav, reveals, TradingView — mounts from here.
(function () {
  "use strict";

  // Founder's personal name is held back pending confirmation.
  // To restore it, put the name here; every [data-founder-name] slot fills in and un-hides.
  var FOUNDER_NAME = "";

  var root = document.querySelector(".pv2");
  if (!root) return;

  // /gold forwards to the 714 Method page (the app has already rewritten this link's href).
  var redirect = root.querySelector("a[data-redirect]");
  if (redirect && redirect.href) {
    window.location.replace(redirect.href);
    return;
  }
  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Founder name slot ----------
  root.querySelectorAll("[data-founder-name]").forEach(function (el) {
    if (FOUNDER_NAME) {
      el.textContent = el.getAttribute("data-founder-name") === "paren" ? " (" + FOUNDER_NAME + ")" : FOUNDER_NAME;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  });

  // ---------- Nav ----------
  var toggle = root.querySelector("[data-nav-toggle]");
  var nav = root.querySelector("[data-nav]");
  function closeNav() {
    if (!nav || !toggle) return;
    nav.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
  }
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    nav.querySelectorAll("a").forEach(function (a) { a.addEventListener("click", closeNav); });
    document.addEventListener("click", function (e) {
      if (!nav.contains(e.target) && !toggle.contains(e.target)) closeNav();
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeNav(); });
  }

  var header = root.querySelector("[data-header]");
  if (header) {
    var onScroll = function () { header.classList.toggle("is-scrolled", window.scrollY > 10); };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  // ---------- Word-split headings ----------
  root.querySelectorAll("[data-split]").forEach(function (el) {
    var i = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (child) {
        if (child.nodeType === 3) {
          var frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
            var s = document.createElement("span");
            s.className = "w";
            s.style.transitionDelay = (i++ * 0.07) + "s";
            s.textContent = part;
            frag.appendChild(s);
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === 1 && child.tagName !== "BR") {
          walk(child);
        }
      });
    })(el);
    el.classList.add("split-words");
  });

  // ---------- Reveal on scroll ----------
  var revealEls = root.querySelectorAll(".reveal, .split-words");
  if ("IntersectionObserver" in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    revealEls.forEach(function (el) {
      // Anything already on screen shows straight away, without waiting for the observer.
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) {
        requestAnimationFrame(function () { el.classList.add("is-visible"); });
        setTimeout(function () { el.classList.add("is-visible"); }, 120);
      } else {
        io.observe(el);
      }
    });
  } else {
    revealEls.forEach(function (el) { el.classList.add("is-visible"); });
  }

  // ---------- Count-up ----------
  var counters = root.querySelectorAll("[data-count]");
  function runCount(el) {
    var target = parseInt(el.getAttribute("data-count"), 10) || 0;
    if (reduceMotion) { el.textContent = target.toLocaleString("en-US"); return; }
    var start = null;
    var dur = 2200;
    function step(t) {
      if (start === null) start = t;
      var p = Math.min((t - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 4);
      el.textContent = Math.round(target * eased).toLocaleString("en-US");
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  if (counters.length) {
    if ("IntersectionObserver" in window) {
      var cio = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) { runCount(entry.target); cio.unobserve(entry.target); }
        });
      }, { threshold: 0.4 });
      counters.forEach(function (el) { cio.observe(el); });
    } else {
      counters.forEach(runCount);
    }
  }

  // ---------- Pointer glow on cards ----------
  if (!reduceMotion) {
    root.addEventListener("pointermove", function (e) {
      var card = e.target.closest && e.target.closest(".card, .room");
      if (!card) return;
      var r = card.getBoundingClientRect();
      card.style.setProperty("--mx", (e.clientX - r.left) + "px");
      card.style.setProperty("--my", (e.clientY - r.top) + "px");
    }, { passive: true });
  }

  // ---------- Copy partner code ----------
  root.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var value = btn.getAttribute("data-copy");
      var done = function () {
        var label = btn.querySelector("span");
        var prev = label ? label.textContent : "";
        btn.classList.add("is-copied");
        if (label) label.textContent = "Copied";
        setTimeout(function () { btn.classList.remove("is-copied"); if (label) label.textContent = prev; }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(done, function () {});
      }
    });
  });

  // ---------- TradingView (live XAU/USD) ----------
  var GOLD = "OANDA:XAUUSD";
  var TV = {
    ticker: function () {
      return {
        src: "embed-widget-ticker-tape.js",
        cfg: {
          symbols: [
            { proName: GOLD, title: "Gold · XAU/USD" },
            { proName: "OANDA:XAGUSD", title: "Silver · XAG/USD" },
            { proName: "CAPITALCOM:DXY", title: "US Dollar Index" },
            { proName: "FX:EURUSD", title: "EUR/USD" },
            { proName: "OANDA:USDZAR", title: "USD/ZAR" },
            { proName: "BITSTAMP:BTCUSD", title: "Bitcoin" }
          ],
          showSymbolLogo: true, isTransparent: true, displayMode: "adaptive", colorTheme: "dark", locale: "en"
        }
      };
    },
    mini: function () {
      return {
        src: "embed-widget-mini-symbol-overview.js",
        cfg: {
          symbol: GOLD, width: "100%", height: "100%", locale: "en", dateRange: "1D", colorTheme: "dark",
          isTransparent: true, autosize: true, largeChartUrl: "", chartOnly: false, noTimeScale: false,
          trendLineColor: "rgba(242, 205, 115, 1)", underLineColor: "rgba(227, 181, 82, 0.28)",
          underLineBottomColor: "rgba(227, 181, 82, 0)"
        }
      };
    },
    chart: function () {
      return {
        src: "embed-widget-advanced-chart.js",
        cfg: {
          autosize: true, symbol: GOLD, interval: "60", timezone: "Etc/UTC", theme: "dark", style: "1",
          locale: "en", allow_symbol_change: false, hide_side_toolbar: false, calendar: false,
          backgroundColor: "rgba(10, 10, 12, 1)", gridColor: "rgba(255, 228, 168, 0.05)",
          support_host: "https://www.tradingview.com"
        }
      };
    }
  };

  function mount(el) {
    var make = TV[el.getAttribute("data-tv")];
    if (!make || el.getAttribute("data-tv-mounted")) return;
    el.setAttribute("data-tv-mounted", "1");
    var o = make();
    var box = document.createElement("div");
    box.className = "tradingview-widget-container";
    var w = document.createElement("div");
    w.className = "tradingview-widget-container__widget";
    box.appendChild(w);
    var s = document.createElement("script");
    s.type = "text/javascript";
    s.async = true;
    s.src = "https://s3.tradingview.com/external-embedding/" + o.src;
    s.text = JSON.stringify(o.cfg);
    box.appendChild(s);
    el.appendChild(box);
    // Hide the drawn fallback once TradingView has inserted its iframe.
    var tries = 0;
    var poll = setInterval(function () {
      tries++;
      if (box.querySelector("iframe")) { el.classList.add("is-mounted"); clearInterval(poll); }
      else if (tries > 40) clearInterval(poll);
    }, 250);
  }

  var tvEls = Array.prototype.slice.call(root.querySelectorAll("[data-tv]"));
  if ("IntersectionObserver" in window) {
    var tio = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { mount(entry.target); tio.unobserve(entry.target); }
      });
    }, { rootMargin: "300px" });
    tvEls.forEach(function (el) { tio.observe(el); });
  } else {
    tvEls.forEach(mount);
  }

  // ---------- Footer year ----------
  root.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = String(new Date().getFullYear()); });
})();
