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

  // ---------- Hero live chart ----------
  // A living market behind the headline: candles form tick by tick, volatility comes in bursts,
  // price keeps pulling back to the gold 50% line and every touch plays a "true reversal".
  (function () {
    var cv = root.querySelector("[data-live-chart]");
    if (!cv || !cv.getContext) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var hero = cv.closest(".hx-a");
    var lineEl = hero && hero.querySelector(".hx-a-line");
    var ctx = cv.getContext("2d");
    if (!hero || !ctx) return;

    var GREEN = "22,199,132", RED = "234,57,67", GOLD = "212,175,55";
    var W = 0, H = 0, Ly = 0, lineY = 0.6, step = 18, SPEED = 10;
    var front = [], back = [], cur = null, offset = 0, backOff = 0, backStep = 40;
    var p = 0, phase = "up", target = 0, burst = 0, rej = 0, rejAnchor = 0, engulf = 0;
    var tickIn = 0, hits = [], sparks = [], mouse = null;
    var last = 0, raf = 0, visible = true, onScreen = true, t0 = 0;

    function rnd(a, b) { return a + Math.random() * (b - a); }
    function clampP(v) { return Math.max(H * 0.07, Math.min(Ly + 12, v)); }
    function newHigh() { return H * rnd(0.1, 0.3); }

    function open(o) {
      cur = { o: o, h: o, l: o, c: o, v: 0, big: engulf > 0 };
      front.push(cur);
      if (!engulf && Math.random() < 0.09) { rej = 4; rejAnchor = o; } // long-wick rejection candle
      if (Math.random() < 0.12) burst = Math.round(rnd(2, 5));          // volatility burst for a few candles
    }
    function close() {
      if (burst) burst--;
      if (engulf) { engulf--; if (!engulf) { phase = "up"; target = newHigh(); } }
    }
    function tick() {
      var vol = step * (burst ? 0.75 : 0.32);
      var noise = (Math.random() - 0.5) * vol;
      var k = engulf ? 0.22 : 0.05;
      if (engulf) noise *= 0.3;
      p += (target - p) * k + noise;
      if (rej === 4) { p += (Math.random() < 0.5 ? -1 : 1) * rnd(1.6, 2.8) * step; }
      if (rej && rej < 4) p += (rejAnchor - p) * 0.55;
      if (rej) rej--;
      p = clampP(p);
      if (phase === "up" && p <= target + 3) { phase = "down"; target = Ly + 3; }
      if (phase === "down" && p >= Ly - 1.5) reversal();
      cur.c = p; cur.h = Math.min(cur.h, p); cur.l = Math.max(cur.l, p);
      cur.v += Math.abs(noise) + (engulf ? step * 0.5 : step * 0.08);
    }
    function reversal() {
      p = Ly + rnd(1, 5); cur.l = Math.max(cur.l, p + rnd(3, 9)); // the wick pierces the line, then rejects
      phase = "rev"; engulf = 2; target = Ly - rnd(2.6, 3.6) * step * 1.6;
      var x = (front.length - 1) * step - offset + step / 2;
      hits.push({ x: x, t: 0 });
      for (var i = 0; i < 14; i++) sparks.push({ x: x, y: Ly, vx: rnd(-60, 60), vy: rnd(-50, 5), t: 0, life: rnd(0.6, 1.2) });
    }

    function seedBack() {
      back = []; var b = H * 0.35;
      for (var i = 0; i < Math.ceil(W / backStep) + 3; i++) back.push(nextBack(b)), b = back[back.length - 1].c;
    }
    function nextBack(o) {
      var c = o + (H * 0.35 - o) * 0.15 + rnd(-1, 1) * backStep * 0.7;
      c = Math.max(H * 0.08, Math.min(H * 0.7, c));
      return { o: o, c: c, h: Math.min(o, c) - rnd(2, backStep * 0.5), l: Math.max(o, c) + rnd(2, backStep * 0.5) };
    }
    function seed() {
      front = []; hits = []; sparks = []; offset = 0; backOff = 0;
      p = Ly - step * 2; phase = "up"; target = newHigh(); engulf = 0; burst = 0; rej = 0;
      var n = Math.ceil(W / step) + 2;
      for (var i = 0; i < n; i++) {
        open(p);
        for (var j = 0; j < 14; j++) tick();
        if (i < n - 1) close();
      }
      hits = []; sparks = [];
      seedBack();
    }
    function size() {
      var r = cv.getBoundingClientRect();
      var w = Math.round(r.width), h = Math.round(r.height);
      if (!w || !h) return false;
      if (w === W && h === H) return true;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = w; H = h; cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      step = Math.max(11, Math.min(20, W / 58)); backStep = step * 2.3;
      var y = lineEl ? parseFloat(getComputedStyle(lineEl).getPropertyValue("--y")) : NaN;
      lineY = isNaN(y) ? 0.6 : y; Ly = H * lineY;
      seed();
      return true;
    }

    function candle(x, k, bw, a, glow) {
      var up = k.c <= k.o, col = up ? GREEN : RED;
      ctx.strokeStyle = ctx.fillStyle = "rgba(" + col + "," + a + ")";
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(x, k.h); ctx.lineTo(x, k.l); ctx.stroke();
      var top = Math.min(k.o, k.c), bh = Math.max(1.5, Math.abs(k.c - k.o));
      if (glow) { ctx.shadowColor = "rgba(" + col + ",0.9)"; ctx.shadowBlur = 14; }
      ctx.fillRect(x - bw / 2, top, bw, bh);
      ctx.shadowBlur = 0;
    }
    function draw(dt, now) {
      ctx.clearRect(0, 0, W, H);
      var i, x, k, n = front.length;

      // back layer: big, faint, slow
      for (i = 0; i < back.length; i++) candle(i * backStep - backOff + backStep / 2, back[i], backStep * 0.5, 0.07);

      // volume bars along the bottom
      var vmax = 1; for (i = 0; i < n; i++) vmax = Math.max(vmax, front[i].v);
      var vh = H * 0.13;
      for (i = 0; i < n; i++) {
        k = front[i]; x = i * step - offset + step / 2;
        var h = (k.v / vmax) * vh;
        ctx.fillStyle = "rgba(" + (k.c <= k.o ? GREEN : RED) + ",0.16)";
        ctx.fillRect(x - step * 0.3, H - h, step * 0.6, h);
      }

      // glowing price line through the closes
      ctx.beginPath();
      for (i = 0; i < n; i++) { x = i * step - offset + step / 2; i ? ctx.lineTo(x, front[i].c) : ctx.moveTo(x, front[i].c); }
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(" + GREEN + ",0.10)"; ctx.lineWidth = 7; ctx.stroke();
      ctx.strokeStyle = "rgba(" + GREEN + ",0.35)"; ctx.lineWidth = 1.2; ctx.stroke();

      // candles
      var bw = Math.max(4, step * 0.56);
      for (i = 0; i < n; i++) candle(i * step - offset + step / 2, front[i], bw, i === n - 1 ? 0.9 : 0.45, front[i].big || i === n - 1);

      // true reversal moments on the 50% line
      for (i = hits.length - 1; i >= 0; i--) {
        var hit = hits[i]; hit.t += dt; hit.x -= SPEED * dt;
        if (hit.t > 3.2) { hits.splice(i, 1); continue; }
        var r = hit.t * 260, fade = Math.max(0, 1 - hit.t / 3.2);
        var g = ctx.createLinearGradient(hit.x - r, 0, hit.x + r, 0);
        g.addColorStop(0, "rgba(" + GOLD + ",0)");
        g.addColorStop(0.5, "rgba(" + GOLD + "," + 0.9 * fade + ")");
        g.addColorStop(1, "rgba(" + GOLD + ",0)");
        ctx.fillStyle = g; ctx.fillRect(hit.x - r, Ly - 1.5, r * 2, 3);
        var rg = ctx.createRadialGradient(hit.x, Ly, 0, hit.x, Ly, 70);
        rg.addColorStop(0, "rgba(" + GOLD + "," + 0.35 * fade + ")"); rg.addColorStop(1, "rgba(" + GOLD + ",0)");
        ctx.fillStyle = rg; ctx.fillRect(hit.x - 70, Ly - 70, 140, 140);
        var ta = Math.min(1, hit.t * 2) * fade;
        ctx.font = "600 10px 'JetBrains Mono', ui-monospace, monospace"; ctx.textAlign = "center";
        ctx.fillStyle = "rgba(" + GOLD + "," + ta + ")";
        ctx.fillText("TRUE REVERSAL", Math.min(W - 52, Math.max(52, hit.x)), Ly + 22 + (1 - Math.min(1, hit.t * 2)) * 6);
      }
      for (i = sparks.length - 1; i >= 0; i--) {
        var s = sparks[i]; s.t += dt;
        if (s.t > s.life) { sparks.splice(i, 1); continue; }
        s.x += (s.vx - SPEED) * dt; s.y += s.vy * dt; s.vy += 60 * dt;
        ctx.fillStyle = "rgba(246,226,122," + (1 - s.t / s.life) + ")";
        ctx.fillRect(s.x - 1, s.y - 1, 2, 2);
      }

      // live price tag on the forming candle
      x = (n - 1) * step - offset + step / 2;
      var up = cur.c <= cur.o, pc = up ? GREEN : RED;
      ctx.setLineDash([2, 4]); ctx.strokeStyle = "rgba(" + pc + ",0.45)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + bw, cur.c); ctx.lineTo(W, cur.c); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(x, cur.c, 2.6 + Math.sin(now / 180) * 0.8, 0, 6.29);
      ctx.fillStyle = "rgba(" + pc + ",0.95)"; ctx.fill();

      // crosshair under the cursor (desktop)
      if (mouse) {
        ctx.setLineDash([3, 5]); ctx.strokeStyle = "rgba(255,255,255,0.16)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(mouse.x, 0); ctx.lineTo(mouse.x, H); ctx.moveTo(0, mouse.y); ctx.lineTo(W, mouse.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(" + GOLD + ",0.8)"; ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 2.5, 0, 6.29); ctx.fill();
      }
    }

    function frame(ts) {
      raf = 0;
      if (!visible || !onScreen) return;
      if (last && ts - last < 30) { raf = requestAnimationFrame(frame); return; } // ~30fps keeps CPU low
      var dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
      last = ts;
      offset += SPEED * dt; backOff += SPEED * 0.4 * dt;
      tickIn -= dt;
      while (tickIn <= 0) { tick(); tickIn += rnd(0.08, 0.16); }
      if (offset >= step) {
        offset -= step; front.shift();
        close(); open(p);
      }
      if (backOff >= backStep) { backOff -= backStep; back.shift(); back.push(nextBack(back[back.length - 1].c)); }
      draw(dt, ts);
      raf = requestAnimationFrame(frame);
    }
    function start() { if (!raf && visible && onScreen && W) { last = 0; raf = requestAnimationFrame(frame); } }
    function boot() {
      hero.classList.add("is-live");
      if (!size()) { hero.classList.remove("is-live"); return false; }
      draw(0, 0); start();
      return true;
    }
    if (!boot()) setTimeout(boot, 300);
    document.addEventListener("visibilitychange", function () { visible = !document.hidden; start(); });
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { onScreen = es[0].isIntersecting; start(); }).observe(hero);
    }
    if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      hero.addEventListener("pointermove", function (e) {
        var r = cv.getBoundingClientRect();
        var y = e.clientY - r.top;
        mouse = y >= 0 ? { x: e.clientX - r.left, y: y } : null;
      });
      hero.addEventListener("pointerleave", function () { mouse = null; });
    }
    var rt;
    window.addEventListener("resize", function () {
      clearTimeout(rt);
      rt = setTimeout(function () { if (!hero.classList.contains("is-live")) { boot(); return; } if (size()) { draw(0, 0); start(); } }, 150);
    });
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
