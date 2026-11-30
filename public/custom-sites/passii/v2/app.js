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

  // ---------- Hero chart animation: Domino Flip (data-hero-anim="2") ----------
  /* PASSII hero animation concepts (preview only).
     The hero keeps its exact chart: the same candles in the same places. After the candles print in,
     a canvas takes over drawing them so they can recoil, flip, glow and burst.
     1 = Reversal Ignition, 2 = Domino Flip, 3 = Candle Fireworks. */
  (function () {
    "use strict";
    var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var G = "22,199,132", R = "234,57,67", AU = "212,175,55", AU_HI = "246,226,122";
    var BASE_A = 0.38; // the chart's original dimness

    function rnd(a, b) { return a + Math.random() * (b - a); }
    function ease(u) { return 1 - Math.pow(1 - u, 3); }
    function spring(t, k, w) { return t < 0 ? 0 : Math.exp(-k * t) * Math.sin(w * t); }

    function Hero(svg) {
      var hero = svg.closest(".hx");
      var mode = svg.getAttribute("data-hero-anim");
      var lineEl = hero.querySelector(".hx-a-line");
      var vb = svg.viewBox.baseVal, VW = vb.width, VH = vb.height;
      var cs = [], low = 0;
      svg.querySelectorAll(".hx-candles > g").forEach(function (g, i, all) {
        var ln = g.querySelector("line"), rc = g.querySelector("rect");
        var y = +rc.getAttribute("y"), h = +rc.getAttribute("height"), up = g.classList.contains("b");
        cs.push({
          x: +ln.getAttribute("x1"), bw: +rc.getAttribute("width"),
          o: up ? y + h : y, c: up ? y : y + h, up: up,
          wt: +ln.getAttribute("y1"), wb: +ln.getAttribute("y2"),
          amp: Math.max(2, Math.min(h * 0.22, 9)), f1: rnd(0.5, 1.3), f2: rnd(1.4, 2.8), ph: rnd(0, 6.28),
          dy: 0, dx: 0, sc: 1, sx: 1, glow: 0, green: 0, alpha: 0, extraLow: 0, trail: 0
        });
      });
      // the reversal: the lowest candle of the pullback (the chart also starts low on the far left, so skip that)
      low = Math.floor(cs.length * 0.3);
      for (var li = low; li < cs.length * 0.85; li++) if (cs[li].wb > cs[low].wb) low = li;

      var cv = document.createElement("canvas");
      cv.className = "hx-a-chart hx-anim-canvas";
      cv.setAttribute("aria-hidden", "true");
      cv.style.cssText = "opacity:1;visibility:hidden";
      svg.parentNode.insertBefore(cv, svg.nextSibling);
      var cctx = cv.getContext("2d");
      var fx = document.createElement("canvas");
      fx.className = "hx-a-chart hx-anim-fx";
      fx.setAttribute("aria-hidden", "true");
      fx.style.cssText = "opacity:1;visibility:hidden;z-index:1;pointer-events:none";
      cv.parentNode.insertBefore(fx, cv.nextSibling);
      var ctx = fx.getContext("2d");
      var W = 0, H = 0, s = 1, offX = 0, offY = 0, Ly = 0;
      var parts = [], rings = [], cracks = [], rockets = [];
      var t0 = 0, last = 0, cycleAt = -1, events = {};

      function X(v) { return offX + v * s; }
      function Y(v) { return offY + v * s; }
      function size() {
        var r = cv.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        if (r.width === W && r.height === H) return true;
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = r.width; H = r.height;
        cv.width = fx.width = Math.round(W * dpr); cv.height = fx.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        s = Math.max(W / VW, H / VH); offX = (W - VW * s) / 2; offY = H - VH * s; // xMidYMax slice
        var fy = lineEl ? parseFloat(getComputedStyle(lineEl).getPropertyValue("--y")) : NaN;
        Ly = isNaN(fy) ? Y(VH * 0.6) : H * fy;
        return true;
      }

      // ---------------------------------------------------------------- drawing
      function drawCandle(k, t) {
        var b = Math.sin(t * k.f1 + k.ph) * k.amp + Math.sin(t * k.f2 * 2 + k.ph) * k.amp * 0.3;
        var c = k.c + b, o = k.o;
        var up = c < o;
        var top = Math.min(o, c), bot = Math.max(o, c);
        var wt = Math.min(k.wt - (Math.sin(t * k.f2 + k.ph) + 1) * k.amp * 0.3, top - 1.5);
        var wb = Math.max(k.wb + (Math.sin(t * k.f1 * 1.6 + k.ph) + 1) * k.amp * 0.3, bot + 1.5);
        var cx = X(k.x) + k.dx;
        var mid = (Y(top) + Y(bot)) / 2 + k.dy;
        var hh = Math.max(1.5, (bot - top) * s) * k.sc / 2;
        var ww = k.bw * s * k.sc * k.sx / 2;
        var col = k.green > 0.5 ? G : (up ? G : R);
        var a = Math.min(1, BASE_A + k.alpha);
        cctx.strokeStyle = cctx.fillStyle = "rgba(" + col + "," + a + ")";
        if (k.glow > 0.05) { cctx.shadowColor = "rgba(" + col + "," + Math.min(1, k.glow) + ")"; cctx.shadowBlur = 16 * k.glow; }
        cctx.lineWidth = Math.max(1, 1.4 * s);
        cctx.beginPath();
        cctx.moveTo(cx, Y(wt) + k.dy - (hh - (Y(bot) - Y(top)) / 2));
        cctx.lineTo(cx, Math.max(Y(wb) + k.dy, k.extraLow ? Ly + k.extraLow : 0));
        cctx.stroke();
        cctx.fillRect(cx - ww, mid - hh, ww * 2, hh * 2);
        cctx.shadowBlur = 0;
        if (k.trail > 0.02) { // short light trail below a candle that just fired up
          var g = cctx.createLinearGradient(0, mid + hh, 0, mid + hh + 70 * k.trail);
          g.addColorStop(0, "rgba(" + G + "," + 0.7 * k.trail + ")"); g.addColorStop(1, "rgba(" + G + ",0)");
          cctx.fillStyle = g; cctx.fillRect(cx - ww * 0.6, mid + hh, ww * 1.2, 70 * k.trail);
        }
      }
      function reset() { cs.forEach(function (k) { k.dy = k.dx = k.glow = k.green = k.alpha = k.extraLow = k.trail = 0; k.sc = k.sx = 1; }); }
      function lineFlash(x, a, spread) {
        var g = ctx.createLinearGradient(x - spread, 0, x + spread, 0);
        g.addColorStop(0, "rgba(" + AU + ",0)"); g.addColorStop(0.5, "rgba(" + AU_HI + "," + a + ")"); g.addColorStop(1, "rgba(" + AU + ",0)");
        ctx.fillStyle = g; ctx.fillRect(x - spread, Ly - 1.5, spread * 2, 3);
        var rg = ctx.createRadialGradient(x, Ly, 0, x, Ly, 90);
        rg.addColorStop(0, "rgba(" + AU + "," + 0.45 * a + ")"); rg.addColorStop(1, "rgba(" + AU + ",0)");
        ctx.fillStyle = rg; ctx.fillRect(x - 90, Ly - 90, 180, 180);
      }
      function drawParts(dt) {
        for (var i = parts.length - 1; i >= 0; i--) {
          var p = parts[i]; p.t += dt;
          if (p.t > p.life) { parts.splice(i, 1); continue; }
          p.vy += (p.g || 0) * dt; p.vx *= p.drag || 1; p.x += p.vx * dt; p.y += p.vy * dt;
          var a = (1 - p.t / p.life) * (p.a || 1);
          ctx.fillStyle = "rgba(" + p.col + "," + a + ")";
          if (p.candle) { // tiny candle-shaped spark: body + wick
            ctx.fillRect(p.x - 1.5, p.y - 3, 3, 6);
            ctx.fillRect(p.x - 0.4, p.y - 6, 0.8, 12);
          } else ctx.fillRect(p.x - p.r / 2, p.y - p.r / 2, p.r, p.r);
        }
      }
      function drawRings(dt) {
        for (var i = rings.length - 1; i >= 0; i--) {
          var r = rings[i]; r.t += dt;
          var u = r.t / r.life;
          if (u >= 1) { rings.splice(i, 1); continue; }
          if (u <= 0) continue;
          ctx.strokeStyle = "rgba(" + AU_HI + "," + (1 - u) * 0.8 + ")";
          ctx.lineWidth = 2.5 * (1 - u) + 0.5;
          ctx.beginPath(); ctx.ellipse(r.x, r.y, ease(u) * r.max, ease(u) * r.max * 0.55, 0, 0, 6.29); ctx.stroke();
        }
      }

      // ---------------------------------------------------------------- 1: Reversal Ignition
      var IGN = 9;
      function ignition(t, ct, dt) {
        var k0 = cs[low], ix = X(k0.x);
        var stab = 2.4, hit = 3.0;
        // price stabs down: the reversal candle's wick drives into the gold line
        k0.extraLow = ct > stab && ct < hit + 0.6 ? 6 * ease(Math.min(1, (ct - stab) / (hit - stab))) : 0;
        if (ct >= hit && !events.hit) {
          events.hit = 1;
          rings.push({ x: ix, y: Ly, t: 0, life: 1.6, max: W * 0.55 }, { x: ix, y: Ly, t: -0.18, life: 1.4, max: W * 0.32 });
          for (var j = 0; j < 46; j++) parts.push({ x: ix + rnd(-80, 80), y: Ly + rnd(-2, 2), vx: rnd(-25, 25), vy: rnd(-70, -15), g: -6, t: 0, life: rnd(1.4, 2.6), r: rnd(1.2, 2.4), col: AU_HI, a: 0.9 });
        }
        var since = ct - hit;
        cs.forEach(function (k, i) {
          var d = Math.abs(X(k.x) - ix);
          var fall = Math.max(0, 1 - d / (W * 0.6));
          var tau = since - d / 900;
          k.dy = -spring(tau, 3.2, 20) * 16 * fall;
          k.dx = spring(tau, 4, 31) * 3 * fall;
          k.sc = 1 + Math.max(0, spring(tau, 3.5, 14)) * 0.35 * fall;
          if (i > low) { // chain of green candles firing upward, one after another
            var f = since - 0.45 - (i - low - 1) * 0.085;
            var e = f > 0 ? Math.exp(-2.2 * f) : 0;
            k.green = f > 0 && f < 1.6 ? 1 : 0;
            k.glow = e; k.alpha = 0.62 * e; k.trail = f > 0 ? Math.exp(-4 * f) : 0;
            k.dy += f > 0 ? -spring(f, 5, 12) * 10 : 0;
          } else { k.glow = 0; k.green = 0; k.trail = 0; k.alpha = Math.max(0, spring(tau, 3, 9)) * 0.3 * fall; }
        });
        if (since > 0 && since < 1.2) lineFlash(ix, 1 - since / 1.2, W * 0.4 * ease(Math.min(1, since * 2)));
      }

      // ---------------------------------------------------------------- 2: Domino Flip
      var DOM = 8.5;
      function domino(t, ct, dt) {
        var k0 = cs[low], ix = X(k0.x);
        var sweep = 1.8, hit = 2.2, hold = 4.6;
        k0.extraLow = ct > sweep && ct < hit + 0.5 ? 30 * Math.sin(Math.PI * Math.min(1, (ct - sweep) / 0.9)) : 0;
        if (ct >= hit && !events.hit) {
          events.hit = 1;
          for (var n = 0; n < 7; n++) { // light cracks along the line
            var dir = n % 2 ? 1 : -1, x = ix, y = Ly, pts = [[x, y]];
            var len = rnd(80, W * 0.35);
            for (var d = 0; d < len; d += rnd(14, 30)) { x += dir * rnd(14, 30); y = Ly + rnd(-9, 9) * (d / len + 0.3); pts.push([x, y]); }
            cracks.push({ pts: pts, t: 0, life: 1.1 });
          }
          rings.push({ x: ix, y: Ly, t: 0, life: 0.9, max: 120 });
        }
        for (var c = cracks.length - 1; c >= 0; c--) {
          var cr = cracks[c]; cr.t += dt;
          if (cr.t > cr.life) { cracks.splice(c, 1); continue; }
          var a = 1 - cr.t / cr.life, upto = Math.min(cr.pts.length, Math.ceil(cr.pts.length * Math.min(1, cr.t * 5)));
          ctx.strokeStyle = "rgba(" + AU_HI + "," + a + ")"; ctx.lineWidth = 1.3; ctx.shadowColor = "rgba(" + AU + ",1)"; ctx.shadowBlur = 8;
          ctx.beginPath(); for (var q = 0; q < upto; q++) q ? ctx.lineTo(cr.pts[q][0], cr.pts[q][1]) : ctx.moveTo(cr.pts[q][0], cr.pts[q][1]);
          ctx.stroke(); ctx.shadowBlur = 0;
        }
        var since = ct - hit;
        if (since > 0 && since < 0.8) lineFlash(ix, 1 - since / 0.8, W * 0.5);
        cs.forEach(function (k, i) {
          var dist = Math.abs(i - low);
          var fOn = since - dist * 0.045, fOff = ct - hold - dist * 0.03;
          var flip = 0, pop = 0;
          if (fOn > 0 && fOn < 0.3) { flip = fOn / 0.3; pop = Math.sin(Math.PI * flip); }
          if (fOff > 0 && fOff < 0.3) { flip = fOff / 0.3; pop = Math.sin(Math.PI * flip) * 0.6; }
          k.sx = flip ? Math.max(0.08, Math.abs(Math.cos(Math.PI * flip))) : 1;
          k.sc = 1 + pop * 0.45;
          k.dy = -pop * 10;
          k.green = (fOn > 0.15 && !(fOff > 0.15)) ? 1 : 0;
          var lit = fOn > 0 && fOff < 0.3 ? Math.max(Math.exp(-3 * fOn) * 0.8, 0.2) : 0;
          k.alpha = lit + pop * 0.4; k.glow = pop * 0.9;
          k.dx = 0; k.trail = 0;
        });
      }

      // ---------------------------------------------------------------- 3: Candle Fireworks
      var nextLaunch = 0.6;
      function launch() {
        var side = Math.random() < 0.5;
        var x = W * (side ? rnd(0.04, 0.3) : rnd(0.7, 0.96));
        rockets.push({ x: x, y: Ly, vy: -rnd(260, 340), top: H * rnd(0.08, 0.28), trail: [], t: 0 });
        // flash where it leaves the line
        parts.push({ x: x, y: Ly, vx: 0, vy: 0, t: 0, life: 0.5, r: 6, col: AU_HI, a: 0.6 });
      }
      function burst(x, y, t) {
        var n = 34;
        for (var i = 0; i < n; i++) {
          var ang = (i / n) * 6.283 + rnd(-0.1, 0.1), sp = rnd(60, 150);
          parts.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 20, g: 70, drag: 0.985, t: 0, life: rnd(1.6, 2.6), candle: true, col: Math.random() < 0.5 ? AU_HI : G, a: 0.95 });
        }
        rings.push({ x: x, y: y, t: 0, life: 0.7, max: 60 });
        // some sparks land as new candle bodies: the candles under the burst light up a moment later
        cs.forEach(function (k) { if (Math.abs(X(k.x) - x) < 70) k.landAt = (k.landAt && k.landAt > t ? k.landAt : 0) || (t + rnd(0.9, 1.6)); });
      }
      function fireworks(t, ct, dt) {
        if (t > nextLaunch) { launch(); nextLaunch = t + rnd(0.9, 1.8); }
        for (var i = rockets.length - 1; i >= 0; i--) {
          var r = rockets[i]; r.t += dt;
          r.trail.push([r.x, r.y]); if (r.trail.length > 14) r.trail.shift();
          r.y += r.vy * dt; r.vy *= 0.992; r.x += Math.sin(r.t * 9) * 0.3;
          for (var j = 0; j < r.trail.length; j++) {
            var a = j / r.trail.length;
            ctx.fillStyle = "rgba(" + G + "," + a * 0.5 + ")";
            ctx.fillRect(r.trail[j][0] - 1.5 * a, r.trail[j][1], 3 * a, 4);
          }
          ctx.shadowColor = "rgba(" + G + ",1)"; ctx.shadowBlur = 14;
          ctx.fillStyle = "rgba(" + G + ",1)"; ctx.fillRect(r.x - 2.5, r.y - 6, 5, 12); ctx.fillRect(r.x - 0.6, r.y - 10, 1.2, 20);
          ctx.shadowBlur = 0;
          if (r.y <= r.top) { burst(r.x, r.y, t); rockets.splice(i, 1); }
        }
        cs.forEach(function (k) {
          var f = k.landAt ? t - k.landAt : -1;
          var e = f > 0 ? Math.exp(-2.5 * f) : 0;
          k.glow = e; k.alpha = e * 0.5; k.sc = 1 + spring(f, 4, 16) * 0.3; k.dy = -spring(f, 4, 16) * 5;
          if (f > 2) k.landAt = 0;
        });
      }

      // ---------------------------------------------------------------- loop
      var running = false, booted = false;
      function frame(ts) {
        if (!running) return;
        requestAnimationFrame(frame);
        if (!size()) return;
        if (!t0) t0 = ts - (mode === "1" ? 1600 : mode === "2" ? 1100 : 0); // first big moment arrives ~1s after the candles print
        var t = (ts - t0) / 1000, dt = last ? Math.min(0.05, t - last) : 0; last = t;
        var period = mode === "1" ? IGN : mode === "2" ? DOM : 0;
        var ct = period ? t % period : t;
        if (period && ct < cycleAt) { events = {}; reset(); }
        cycleAt = ct;
        ctx.clearRect(0, 0, W, H); cctx.clearRect(0, 0, W, H);
        // the soft gold glow that sits at the reversal, as in the original chart
        var gx = X(cs[low].x), rg = ctx.createRadialGradient(gx, Ly, 0, gx, Ly, 160 * s);
        rg.addColorStop(0, "rgba(" + AU + ",0.10)"); rg.addColorStop(1, "rgba(" + AU + ",0)");
        cctx.fillStyle = rg; cctx.fillRect(gx - 160 * s, Ly - 160 * s, 320 * s, 320 * s);
        var fx = mode === "1" ? ignition : mode === "2" ? domino : fireworks;
        ctx.save(); fx(t, ct, dt); ctx.restore();
        for (var i = 0; i < cs.length; i++) drawCandle(cs[i], t);
        drawRings(dt); drawParts(dt);
      }
      function start() { if (booted && !running && !document.hidden) { running = true; last = 0; requestAnimationFrame(frame); } }
      function stop() { running = false; }
      function takeOver() {
        if (!size()) return false;
        booted = true; t0 = 0;
        cv.style.visibility = fx.style.visibility = "visible"; svg.style.visibility = "hidden";
        start(); return true;
      }
      this.restart = function () { t0 = 0; last = 0; cycleAt = -1; events = {}; parts = []; rings = []; cracks = []; rockets = []; nextLaunch = 0.6; reset(); };
      this.boot = function () { if (!takeOver()) setTimeout(this.boot.bind(this), 400); };
      document.addEventListener("visibilitychange", function () { document.hidden ? stop() : start(); });
      if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { es[0].isIntersecting ? start() : stop(); }).observe(hero);
    }

    if (REDUCED) return; // the static chart stays as it is
    var heroes = [];
    document.querySelectorAll("[data-hero-anim]").forEach(function (svg) { heroes.push(new Hero(svg)); });
    var n = document.querySelectorAll("[data-hero-anim] .hx-candles > g").length / Math.max(1, heroes.length);
    setTimeout(function () { heroes.forEach(function (h) { h.boot(); }); }, 200 + n * 55 + 700);
    window.PASSII_HERO_ANIMS = heroes;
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
