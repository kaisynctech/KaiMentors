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

  // ---------- Hero live chart: endless candles that keep pulling back to the gold 50% line ----------
  (function () {
    var cv = root.querySelector("[data-live-chart]");
    if (!cv || !cv.getContext) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var hero = cv.closest(".hx-a");
    var lineEl = hero && hero.querySelector(".hx-a-line");
    var ctx = cv.getContext("2d");
    if (!hero || !ctx) return;
    var BULL = "#16c784", BEAR = "#ea3943";
    var W = 0, H = 0, step = 20, lineY = 0.6;
    var candles = [], price = 0, target = 0, goingUp = true;
    var offset = 0, last = 0, raf = 0, visible = true, onScreen = true;
    var SPEED = 9; // px per second, slow drift left
    var FORM = 0;  // progress of the forming candle 0..1

    function rnd(a, b) { return a + Math.random() * (b - a); }
    function hi() { return H * rnd(0.12, 0.32); }          // a swing high (smaller y = higher price)
    function pick() { target = goingUp ? hi() : H * lineY + rnd(-4, 8); }
    function next(o) {
      var dist = target - o;
      var move = dist * rnd(0.18, 0.32) + rnd(-1, 1) * step * 0.55;
      var c = Math.max(H * 0.06, Math.min(H * lineY + 16, o + move));
      if (goingUp ? c <= target + 4 : c >= target - 6) { goingUp = !goingUp; pick(); }
      var lo = Math.max(o, c) + rnd(2, step * 0.7);
      var top = Math.min(o, c) - rnd(2, step * 0.7);
      if (!goingUp && Math.max(o, c) > H * lineY - 10) lo = Math.max(lo, H * lineY + rnd(4, 14)); // wick tags the line
      return { o: o, c: c, h: top, l: Math.min(lo, H - 4) };
    }
    function seed() {
      candles = [];
      price = H * lineY - 10; goingUp = true; pick();
      var n = Math.ceil(W / step) + 3;
      for (var i = 0; i < n; i++) { var k = next(price); candles.push(k); price = k.c; }
    }
    function size() {
      var r = cv.getBoundingClientRect();
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.round(r.width), h = Math.round(r.height);
      if (!w || !h) return false;
      if (w === W && h === H) return true;
      W = w; H = h;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      step = Math.max(12, Math.min(24, W / 62));
      var y = lineEl ? parseFloat(getComputedStyle(lineEl).getPropertyValue("--y")) : NaN;
      lineY = isNaN(y) ? 0.6 : y;
      seed();
      return true;
    }
    function draw() {
      ctx.clearRect(0, 0, W, H);
      var body = Math.max(4, step * 0.56);
      var n = candles.length;
      for (var i = 0; i < n; i++) {
        var k = candles[i];
        var c = k.c, h = k.h, l = k.l;
        if (i === n - 1) { // forming candle grows towards its close
          var e = 1 - Math.pow(1 - FORM, 3);
          c = k.o + (k.c - k.o) * e; h = Math.min(k.o, c) + (k.h - Math.min(k.o, k.c)) * e; l = Math.max(k.o, c) + (k.l - Math.max(k.o, k.c)) * e;
        }
        var x = i * step - offset + step / 2;
        var up = c <= k.o;
        ctx.strokeStyle = ctx.fillStyle = up ? BULL : BEAR;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x, l); ctx.stroke();
        var t = Math.min(k.o, c), bh = Math.max(1.5, Math.abs(c - k.o));
        ctx.fillRect(x - body / 2, t, body, bh);
      }
    }
    function frame(ts) {
      raf = 0;
      if (!visible || !onScreen) return;
      var dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
      if (last && ts - last < 32) { raf = requestAnimationFrame(frame); return; } // ~30fps keeps CPU low
      last = ts;
      offset += SPEED * dt;
      FORM = Math.min(1, FORM + dt / ((step / SPEED) * 0.8));
      while (offset >= step) {
        offset -= step;
        candles.shift();
        var k = next(price); candles.push(k); price = k.c; FORM = 0;
      }
      draw();
      raf = requestAnimationFrame(frame);
    }
    function start() { if (!raf && visible && onScreen && W) { last = 0; raf = requestAnimationFrame(frame); } }
    function boot() {
      hero.classList.add("is-live");
      if (!size()) { hero.classList.remove("is-live"); return false; }
      hero.classList.add("is-live");
      draw(); start();
      return true;
    }
    hero.classList.add("is-live"); // canvas needs layout before measuring
    if (!boot()) { hero.classList.remove("is-live"); setTimeout(function () { hero.classList.add("is-live"); if (!boot()) hero.classList.remove("is-live"); }, 300); }
    document.addEventListener("visibilitychange", function () { visible = !document.hidden; start(); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; start(); }).observe(hero);
    }
    var rt;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { if (!hero.classList.contains("is-live")) { boot(); return; } if (size()) { draw(); start(); } }, 150); });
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
