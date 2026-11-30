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
    ta: function () {
      return {
        src: "embed-widget-technical-analysis.js",
        cfg: { interval: "1h", width: "100%", height: "100%", isTransparent: true, symbol: GOLD, showIntervalTabs: true, displayMode: "single", locale: "en", colorTheme: "dark" }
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
    // Widgets on screen at load mount straight away; the rest follow shortly after even if
    // the observer is slow to report (background tabs, embedded previews).
    tvEls.forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.top < window.innerHeight + 300) mount(el);
    });
    setTimeout(function () { tvEls.forEach(mount); }, 2500);
  } else {
    tvEls.forEach(mount);
  }

  // ---------- Market sessions (shown in the visitor's own time zone) ----------
  var SESS = {
    sydney: { tz: "Australia/Sydney", open: 7, close: 16 },
    tokyo: { tz: "Asia/Tokyo", open: 9, close: 18 },
    london: { tz: "Europe/London", open: 8, close: 17 },
    newyork: { tz: "America/New_York", open: 8, close: 17 }
  };
  var DAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function cityNow(tz) {
    var p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { day: DAYS[p.weekday], min: (parseInt(p.hour, 10) % 24) * 60 + parseInt(p.minute, 10), label: (p.hour === "24" ? "00" : p.hour) + ":" + p.minute };
  }
  function fmtDur(m) { var h = Math.floor(m / 60); return (h ? h + "h " : "") + (m % 60) + "m"; }
  function fmtLocal(minsFromNow) {
    var d = new Date(Date.now() + minsFromNow * 60000);
    var t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString() ? t : d.toLocaleDateString([], { weekday: "short" }) + " " + t;
  }
  function tickSessions() {
    root.querySelectorAll("[data-clock]").forEach(function (el) {
      el.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    });
    root.querySelectorAll("[data-tz]").forEach(function (el) {
      try { el.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { el.textContent = "local"; }
    });
    root.querySelectorAll("[data-session]").forEach(function (li) {
      var s = SESS[li.getAttribute("data-session")];
      if (!s) return;
      var now = cityNow(s.tz);
      var weekday = now.day >= 1 && now.day <= 5;
      var isOpen = weekday && now.min >= s.open * 60 && now.min < s.close * 60;
      var status = li.querySelector("[data-status]");
      var hours = li.querySelector("[data-hours]");
      var count = li.querySelector("[data-countdown]");
      var bar = li.querySelector(".bar i");
      if (!status || !hours || !count) return;
      var local = li.querySelector("[data-local]");
      if (local) local.textContent = now.label + " local";
      if (isOpen) {
        var left = s.close * 60 - now.min;
        status.textContent = "Open"; status.className = "chip bull";
        hours.textContent = "Closes " + fmtLocal(left);
        count.textContent = "in " + fmtDur(left);
        if (bar) bar.style.width = Math.round(((now.min - s.open * 60) / ((s.close - s.open) * 60)) * 100) + "%";
      } else {
        var wait = null;
        for (var d = 0; d < 8 && wait === null; d++) {
          var day = (now.day + d) % 7;
          var m = d * 1440 + s.open * 60 - now.min;
          if (day >= 1 && day <= 5 && m > 0) wait = m;
        }
        status.textContent = "Closed"; status.className = "chip bear";
        hours.textContent = "Opens " + fmtLocal(wait || 0);
        count.textContent = "in " + fmtDur(wait || 0);
        if (bar) bar.style.width = "0%";
      }
    });
  }
  if (root.querySelector("[data-sessions], [data-clock]")) {
    tickSessions();
    setInterval(tickSessions, 1000);
  }

  // ---------- Hero candles: the same chart, but every candle keeps moving in place ----------
  // Nothing slides. Each candle breathes like a live tick: the close moves, the body grows and
  // shrinks, the wicks stretch, and small candles flip between green and red.
  (function () {
    var svg = root.querySelector("[data-live-candles]");
    if (!svg) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var groups = svg.querySelectorAll(".hx-candles > g");
    var n = groups.length;
    if (!n) return;
    var cs = [];
    for (var i = 0; i < n; i++) {
      var g = groups[i], ln = g.querySelector("line"), rc = g.querySelector("rect");
      if (!ln || !rc) continue;
      var y = parseFloat(rc.getAttribute("y")), h = parseFloat(rc.getAttribute("height"));
      var up = g.classList.contains("b");
      var o = up ? y + h : y, c = up ? y : y + h; // y grows downwards: a green candle opens at the bottom
      var recent = i / n;
      cs.push({
        g: g, ln: ln, rc: rc, o: o, c: c, up: up,
        wt: parseFloat(ln.getAttribute("y1")), wb: parseFloat(ln.getAttribute("y2")),
        amp: Math.max(3, Math.min(h * 0.3, 14)) * (0.8 + recent * 0.5), x: recent, // small next to the candle; newer ones a little livelier
        f1: 0.6 + Math.random() * 0.9, f2: 1.3 + Math.random() * 1.6,
        ph: i * 0.42 + Math.random() * 2, pw: Math.random() * 6.28
      });
    }
    var raf = 0, last = 0, visible = true, onScreen = true, ready = false;
    function frame(ts) {
      raf = 0;
      if (!visible || !onScreen) return;
      if (last && ts - last < 32) { raf = requestAnimationFrame(frame); return; } // ~30fps keeps CPU low
      last = ts;
      var t = ts / 1000;
      var wave = ((t / 9) % 1.4) - 0.2; // a band of activity ripples across the chart every ~9s
      for (var i = 0; i < cs.length; i++) {
        var k = cs[i];
        // the close ticks around its resting level: a slow swell plus a quicker jitter
        var d = (k.x - wave) / 0.09, act = 0.45 + 1.1 * Math.exp(-d * d);
        var a = k.amp * act;
        var move = Math.sin(t * k.f1 + k.ph) * a + Math.sin(t * k.f2 * 2.3 + k.pw) * a * 0.3;
        var c = k.c + move;
        var top = Math.min(k.o, c), bot = Math.max(k.o, c);
        var up = c < k.o;
        if (up !== k.up) { k.up = up; k.g.setAttribute("class", up ? "b" : "s"); }
        k.rc.setAttribute("y", top.toFixed(1));
        k.rc.setAttribute("height", Math.max(1.5, bot - top).toFixed(1));
        // wicks stretch and recoil, and always reach past the body
        var s1 = (Math.sin(t * k.f2 + k.pw) + 1) * a * 0.35;
        var s2 = (Math.sin(t * k.f1 * 1.7 + k.ph) + 1) * a * 0.35;
        k.ln.setAttribute("y1", Math.min(k.wt - s1, top - 2).toFixed(1));
        k.ln.setAttribute("y2", Math.max(k.wb + s2, bot + 2).toFixed(1));
      }
      raf = requestAnimationFrame(frame);
    }
    function start() { if (ready && !raf && visible && onScreen) { last = 0; raf = requestAnimationFrame(frame); } }
    // let the candles finish printing in first, then bring them to life
    setTimeout(function () { ready = true; start(); }, 200 + n * 55 + 700);
    document.addEventListener("visibilitychange", function () { visible = !document.hidden; start(); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; start(); }).observe(svg);
    }
  })();

  // ---------- Goal track ----------
  root.querySelectorAll("[data-track]").forEach(function (t) {
    if ("IntersectionObserver" in window) {
      var gio = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { t.classList.add("is-on"); gio.disconnect(); } });
      });
      gio.observe(t);
    } else { t.classList.add("is-on"); }
  });

  // ---------- Footer year ----------
  root.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = String(new Date().getFullYear()); });
})();
