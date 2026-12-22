// KaiSync Institution — site JS
/* Navigation runs first and on its own, so a problem anywhere else on the page can never stop the menu from working. */
/* ════════════════════════════════════════════════════════════════
   Navigation v2 (2026-11-18)
   ════════════════════════════════════════════════════════════════ */
(function(){
  "use strict";
  var nx=document.getElementById('nx');if(!nx)return;
  try{
  var links=document.getElementById('nx-links'),pill=document.getElementById('nx-pill'),hover=document.getElementById('nx-hover'),
      dot=document.getElementById('nx-dot'),prog=document.getElementById('nx-progress'),sheet=document.getElementById('nx-sheet'),burger=document.getElementById('nx-burger');
  var current=nx.getAttribute('data-current')||'';

  /* which visible top-level item stands for this page */
  function groupFor(page){
    if(page==='projects'||page==='sub-projects')return'projects';
    return null;
  }
  function visible(el){return !!(el&&el.offsetParent)}
  function topItem(){
    var g=groupFor(current);
    if(g)return links.querySelector('[data-group="'+g+'"]');
    var c=[].slice.call(links.querySelectorAll('a.nx-link[data-page="'+current+'"]')).filter(visible);
    return c[0]||null;
  }
  function place(el,target){var lr=links.getBoundingClientRect(),r=target.getBoundingClientRect();el.style.left=(r.left-lr.left)+'px';el.style.width=r.width+'px';return r.left-lr.left+r.width/2}
  function settle(){
    if(!links||!visible(links))return;
    links.querySelectorAll('[data-group]').forEach(function(b){b.classList.toggle('is-current',groupFor(current)===b.getAttribute('data-group'))});
    var t=topItem();
    if(t){var mid=place(pill,t);dot.style.left=mid+'px';pill.classList.add('on');dot.classList.add('on')}
    else{pill.classList.remove('on');dot.classList.remove('on')}
  }

  /* hover highlight */
  if(links){
    links.querySelectorAll('.nx-link').forEach(function(l){l.addEventListener('mouseenter',function(){place(hover,l);hover.style.opacity=1})});
    links.addEventListener('mouseleave',function(){hover.style.opacity=0});
  }

  /* dropdowns: hover on desktop, click/tap and keyboard everywhere */
  function closeDropdowns(except){document.querySelectorAll('.nx-dd.open').forEach(function(d){if(d!==except){d.classList.remove('open');var b=d.querySelector('button');if(b)b.setAttribute('aria-expanded','false')}})}
  document.querySelectorAll('.nx-dd').forEach(function(d){
    var b=d.querySelector('button'),timer;
    b.addEventListener('click',function(e){e.stopPropagation();var o=!d.classList.contains('open');closeDropdowns(d);d.classList.toggle('open',o);b.setAttribute('aria-expanded',String(o))});
    d.addEventListener('mouseenter',function(){if(!window.matchMedia('(hover:hover)').matches)return;clearTimeout(timer);closeDropdowns(d);d.classList.add('open');b.setAttribute('aria-expanded','true')});
    d.addEventListener('mouseleave',function(){if(!window.matchMedia('(hover:hover)').matches)return;timer=setTimeout(function(){d.classList.remove('open');b.setAttribute('aria-expanded','false')},160)});
  });
  document.addEventListener('click',function(e){if(!e.target.closest||!e.target.closest('.nx-dd'))closeDropdowns()});

  /* phone sheet */
  function setSheet(o){
    if(!sheet||!burger)return;
    nx.classList.toggle('menu-open',o);sheet.classList.toggle('open',o);burger.setAttribute('aria-expanded',String(o));
    burger.setAttribute('aria-label',o?'Close menu':'Open menu');
    document.body.style.overflow=o?'hidden':'';
    if(o)nx.classList.remove('is-hidden');
    sheet.querySelectorAll('a.big').forEach(function(a,i){a.style.transitionDelay=o?(60+i*35)+'ms':'0ms'});
  }
  if(burger)burger.addEventListener('click',function(e){e.stopPropagation();setSheet(!sheet.classList.contains('open'))});
  if(sheet)sheet.querySelectorAll('a').forEach(function(a){a.addEventListener('click',function(){setSheet(false)})});
  /* tapping the dimmed area around the menu card closes it */
  if(sheet)sheet.addEventListener('click',function(e){if(e.target===sheet)setSheet(false)});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){closeDropdowns();setSheet(false)}});
  window.addEventListener('resize',function(){if(window.innerWidth>1060)setSheet(false)});

  /* scroll: floats as a glass capsule (always visible) with a reading-progress line */
  var lastY=window.scrollY,ticking=false;
  function onScroll(){
    var y=window.scrollY,max=document.documentElement.scrollHeight-window.innerHeight;
    nx.classList.toggle('is-floating',y>40);
    if(prog)prog.style.transform='scaleX('+(max>0?Math.min(1,y/max):0)+')';
    lastY=y;ticking=false;
  }
  window.addEventListener('scroll',function(){if(!ticking){ticking=true;requestAnimationFrame(onScroll)}},{passive:true});
  nx.addEventListener('focusin',function(){nx.classList.remove('is-hidden')});

  var rt;window.addEventListener('resize',function(){clearTimeout(rt);rt=setTimeout(settle,80)});
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(settle);
  window.addEventListener('load',settle);
  settle();onScroll();
  }catch(err){if(window.console)console.warn('KSI nav:',err)}
})();
//
// NOTE (MB-116): the brief for this file specified a `window.__KSI_SITE__`
// global, injected by the platform's custom-site renderer from
// custom_site_assignments.content_overrides, to populate the social links
// in the "Connect" strip and footer. That mechanism does not exist in
// components/custom-site-renderer.tsx — it only injects styles.css, this
// page's body HTML, app.js, and a separate <SiteContactFooter> component
// that already renders real, working social/contact links from the
// portal's own DB columns (whatsapp_number, instagram_url, facebook_url,
// youtube_url, twitter_url, tiktok_url, telegram_url, linkedin_url,
// contact_email, contact_phone) — populated via Admin -> Site Settings,
// no app.js changes required. Writing a listener for a global that is
// never set would just be dead code, so the social links in this page's
// own markup are placeholders until Nyarie fills in the platform's Site
// Settings; SiteContactFooter will render live below the page content.

(function () {
  "use strict";

  // 1. Mobile nav toggle
  const navToggle = document.querySelector("[data-nav-toggle]");
  const nav = document.querySelector("[data-nav]");
  if (navToggle && nav) {
    navToggle.addEventListener("click", () => {
      const isOpen = nav.classList.toggle("is-open");
      navToggle.setAttribute("aria-expanded", String(isOpen));
    });
    nav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        nav.classList.remove("is-open");
        navToggle.setAttribute("aria-expanded", "false");
        closeAllDropdowns();
      });
    });
    document.addEventListener("click", (event) => {
      if (!nav.contains(event.target) && !navToggle.contains(event.target)) {
        nav.classList.remove("is-open");
        navToggle.setAttribute("aria-expanded", "false");
        closeAllDropdowns();
      }
    });
  }

  function closeAllDropdowns(except) {
    document.querySelectorAll("[data-dropdown].is-open").forEach((drop) => {
      if (drop === except) return;
      drop.classList.remove("is-open");
      const t = drop.querySelector("[data-dropdown-toggle]");
      if (t) t.setAttribute("aria-expanded", "false");
    });
  }

  document.querySelectorAll("[data-dropdown]").forEach((drop) => {
    const toggle = drop.querySelector("[data-dropdown-toggle]");
    if (!toggle) return;
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = !drop.classList.contains("is-open");
      closeAllDropdowns(willOpen ? drop : null);
      drop.classList.toggle("is-open", willOpen);
      toggle.setAttribute("aria-expanded", String(willOpen));
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    closeAllDropdowns();
  });

  // 2. Scroll header state
  const header = document.querySelector("[data-header]");
  if (header) {
    const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  // 3. Scroll reveal
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && revealEls.length) {
    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }
})();

(function () {
  "use strict";
  var nums = document.querySelectorAll("[data-count]");
  if (!nums.length) return;

  function countUp(el, target, duration) {
    var start = null;
    function frame(now) {
      if (start == null) start = now;
      var t = Math.min(1, (now - start) / duration);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(target * eased).toLocaleString();
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  var started = false;
  function startAll() {
    if (started) return;
    started = true;
    nums.forEach(function (el) {
      var target = parseInt(el.getAttribute("data-count"), 10) || 0;
      var duration = Math.max(1000, Math.min(2400, target * 20));
      countUp(el, target, duration);
    });
  }

  var band = document.querySelector(".stats-band") || nums[0];
  function inView() {
    var rect = band.getBoundingClientRect();
    return rect.top < window.innerHeight && rect.bottom > 0;
  }
  if (!("IntersectionObserver" in window)) {
    startAll();
    return;
  }
  var io = new IntersectionObserver(
    function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      startAll();
      io.disconnect();
    },
    { threshold: 0.15 },
  );
  io.observe(band);
  if (inView()) startAll();
  window.addEventListener("scroll", function onScroll() {
    if (!inView()) return;
    startAll();
    window.removeEventListener("scroll", onScroll);
  }, { passive: true });
})();

(function () {
  "use strict";
  var grid = document.getElementById("projects-grid");
  if (!grid) return;

  var KIND =
    grid.getAttribute("data-project-kind") ||
    document.body.getAttribute("data-project-kind") ||
    "main";
  var EMPTY =
    KIND === "main"
      ? "No finished projects for sale yet. When a project is ready to sell, it will appear here."
      : "No in-progress projects to view yet. Sub projects are work you can enquire about before they are finished.";
  var BADGE = KIND === "main" ? "For sale" : "In progress";
  var CATEGORY_LABELS = {
    "web-app": "Website",
    "ai-agent": "AI Agent",
    automation: "Automation",
    "mobile-app": "Applications",
    other: "Other",
  };
  var CATEGORY_ICONS = {
    "web-app": "🌐",
    "ai-agent": "🤖",
    automation: "⚡",
    "mobile-app": "📱",
    other: "🛠️",
  };
  var allProjects = [];
  var activeFilter = "all";

  // Categories are named by each academy (and students), so always escape them.
  function catLabel(v) {
    return esc(CATEGORY_LABELS[v] || v);
  }
  function catIcon(v) {
    return CATEGORY_ICONS[v] || "🛠️";
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function enquireHref(title) {
    return (
      "mailto:kaisynctech@gmail.com?subject=" +
      encodeURIComponent("KaiSync Institution project: " + title)
    );
  }

  function renderProjects(projects) {
    var count = document.getElementById("projects-count");
    if (!projects.length) {
      grid.innerHTML =
        '<div class="projects-empty"><div class="empty-icon">🚧</div><p>' + EMPTY + "</p></div>";
      if (count) count.textContent = "";
      return;
    }
    if (count) {
      count.textContent = projects.length + " project" + (projects.length !== 1 ? "s" : "");
    }
    grid.innerHTML = projects
      .map(function (p) {
        var thumb = p.thumbnail_url
          ? '<img class="project-thumb" src="' +
            esc(p.thumbnail_url) +
            '" alt="' +
            esc(p.title) +
            '" loading="lazy">'
          : '<div class="project-thumb-placeholder">' + catIcon(p.category) + "</div>";
        var tools = (p.tools || [])
          .map(function (t) {
            return '<span class="project-tool">' + esc(t) + "</span>";
          })
          .join("");
        var links =
          '<a class="project-link-btn primary" href="' +
          enquireHref(p.title) +
          '">' +
          (KIND === "main" ? "Enquire to buy" : "Enquire about this build") +
          "</a>";
        if (p.live_url) {
          links +=
            '<a class="project-link-btn" href="' +
            esc(p.live_url) +
            '" target="_blank" rel="noopener">View ↗</a>';
        }
        return [
          '<div class="project-card reveal is-visible">',
          thumb,
          '<div class="project-body">',
          '<div class="project-meta">',
          '<span class="project-cat">' + catLabel(p.category) + "</span>",
          '<span class="project-featured">' + BADGE + "</span>",
          "</div>",
          '<h3 class="project-title">' + esc(p.title) + "</h3>",
          '<div class="project-student">by ' + esc(p.student_name) + "</div>",
          p.description ? '<p class="project-desc">' + esc(p.description) + "</p>" : "",
          tools ? '<div class="project-tools">' + tools + "</div>" : "",
          '<div class="project-links">' + links + "</div>",
          "</div>",
          "</div>",
        ].join("");
      })
      .join("");
  }

  // The filter buttons come from the categories the academy actually uses.
  function buildFilters() {
    var bar = document.getElementById("filter-bar");
    if (!bar) return;
    var seen = {};
    var cats = [];
    allProjects.forEach(function (p) {
      if (!seen[p.category]) {
        seen[p.category] = true;
        cats.push(p.category);
      }
    });
    bar.hidden = cats.length < 2;
    bar.innerHTML =
      '<button class="filter-btn active" data-cat="all">All</button>' +
      cats
        .map(function (c) {
          return '<button class="filter-btn" data-cat="' + esc(c) + '">' + catLabel(c) + "</button>";
        })
        .join("");
    activeFilter = "all";
  }

  function applyFilter() {
    var filtered =
      activeFilter === "all"
        ? allProjects
        : allProjects.filter(function (p) {
            return p.category === activeFilter;
          });
    renderProjects(filtered);
  }

  fetch("/api/public/student-projects?portal=kaisync-institution")
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      if (!Array.isArray(data)) throw new Error("bad payload");
      allProjects = data.filter(function (p) {
        return KIND === "main" ? !!p.featured : !p.featured;
      });
      buildFilters();
      applyFilter();
    })
    .catch(function () {
      grid.innerHTML =
        '<div class="projects-empty"><p>Could not load projects. Please try again later.</p></div>';
    });

  var filterBar = document.getElementById("filter-bar");
  if (filterBar) {
    filterBar.addEventListener("click", function (e) {
      var btn = e.target.closest(".filter-btn");
      if (!btn) return;
      document.querySelectorAll(".filter-btn").forEach(function (b) {
        b.classList.remove("active");
      });
      btn.classList.add("active");
      activeFilter = btn.dataset.cat;
      applyFilter();
    });
  }
})();

(function () {
  var form = document.querySelector("[data-refer-join]");
  if (!form) return;
  var message = document.querySelector("[data-refer-message]");
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var data = new FormData(form);
    var password = String(data.get("password") || "");
    var confirm = String(data.get("passwordConfirm") || "");
    if (password !== confirm) {
      if (message) message.textContent = "The passwords do not match.";
      return;
    }
    var button = form.querySelector("button[type=submit]");
    if (button) button.disabled = true;
    if (message) message.textContent = "Creating your code…";
    fetch("/api/referrals/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        portalSlug: form.getAttribute("data-portal"),
        fullName: String(data.get("fullName") || ""),
        email: String(data.get("email") || ""),
        password: password,
      }),
    })
      .then(function (response) {
        return response.json().then(function (payload) {
          return { ok: response.ok, payload: payload };
        });
      })
      .then(function (result) {
        if (!result.ok) throw new Error(result.payload.error || "Could not create a code.");
        form.hidden = true;
        if (message) {
          var shareUrl = result.payload.shareUrl;
          try {
            var parsed = new URL(shareUrl, window.location.origin);
            shareUrl = window.location.origin + parsed.pathname + parsed.search;
          } catch (ignore) {}
          message.replaceChildren();
          var strong = document.createElement("strong");
          strong.textContent = "Your code is " + result.payload.code + ".";
          var link = document.createElement("a");
          link.href = shareUrl;
          link.textContent = shareUrl;
          message.append(strong, " Share this link: ", link, ". Sign in later to see what you are owed.");
        }
      })
      .catch(function (error) {
        if (message) message.textContent = error.message || "Could not create a code.";
        if (button) button.disabled = false;
      });
  });
})();

(function () {
  var root = document.getElementById("ksi-articles");
  if (!root) return;

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var allArticles = [];
  var activeCategory = "all";

  function card(article) {
    var when = article.published_at
      ? new Date(article.published_at).toLocaleDateString("en-ZA", { year: "numeric", month: "long", day: "numeric" })
      : "";
    var meta = when + (article.reading_minutes ? (when ? " · " : "") + article.reading_minutes + " min read" : "");
    var href = article.url ? escapeHtml(article.url) : "#";
    var cover = article.cover_url
      ? '<img src="' + escapeHtml(article.cover_url) + '" alt="" loading="lazy" style="width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:rgba(255,255,255,0.04)">'
      : '<div style="width:100%;aspect-ratio:16/9;display:grid;place-items:center;font-size:2rem;background:linear-gradient(135deg,rgba(0,196,216,0.12),rgba(124,58,237,0.14))">📰</div>';
    var chips = (article.pinned ? '<span style="font-size:0.7rem;font-weight:700;padding:2px 9px;border-radius:999px;background:rgba(245,158,11,0.15);color:#F59E0B">📌 Pinned</span>' : "") +
      (article.category ? '<span style="font-size:0.7rem;font-weight:700;padding:2px 9px;border-radius:999px;background:rgba(0,196,216,0.12);color:var(--cyan,#00C4D8)">' + escapeHtml(article.category) + "</span>" : "");
    return '<a href="' + href + '" style="display:flex;flex-direction:column;border:1px solid rgba(255,255,255,0.08);border-radius:16px;overflow:hidden;background:var(--surface,#0A0A0F);color:inherit;text-decoration:none">' +
      cover +
      '<div style="padding:1rem 1.15rem 1.2rem;display:grid;gap:0.5rem">' +
      (chips ? '<div style="display:flex;gap:0.35rem;flex-wrap:wrap">' + chips + "</div>" : "") +
      '<h2 style="margin:0;font-size:1.1rem;line-height:1.35">' + escapeHtml(article.title) + "</h2>" +
      (article.excerpt ? '<p style="margin:0;font-size:0.9rem;line-height:1.55;color:var(--text-muted,#9B98B8)">' + escapeHtml(article.excerpt) + "</p>" : "") +
      (meta ? '<p style="margin:0;font-size:0.72rem;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-muted,#9B98B8)">' + escapeHtml(meta) + "</p>" : "") +
      '<span style="font-weight:700;font-size:0.86rem;color:var(--cyan,#00C4D8)">Read article →</span>' +
      "</div></a>";
  }

  function render() {
    var categories = [];
    allArticles.forEach(function (article) {
      if (article.category && categories.indexOf(article.category) === -1) categories.push(article.category);
    });
    categories.sort();
    var shown = activeCategory === "all"
      ? allArticles
      : allArticles.filter(function (article) { return article.category === activeCategory; });
    var filters = categories.length > 1
      ? '<div role="group" aria-label="Article categories" style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:1.25rem">' +
        ["all"].concat(categories).map(function (value) {
          var on = value === activeCategory;
          return '<button type="button" data-cat="' + escapeHtml(value) + '" style="cursor:pointer;border-radius:999px;padding:0.4rem 0.95rem;font-size:0.85rem;font-weight:650;border:1px solid ' +
            (on ? "var(--cyan,#00C4D8)" : "rgba(255,255,255,0.14)") + ";background:" + (on ? "var(--cyan,#00C4D8)" : "transparent") + ";color:" + (on ? "#05060A" : "inherit") + '">' +
            escapeHtml(value === "all" ? "All" : value) + "</button>";
        }).join("") + "</div>"
      : "";
    root.innerHTML = allArticles.length
      ? filters + '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:1.1rem">' + shown.map(card).join("") + "</div>"
      : '<p style="color:var(--text-muted,#9B98B8)">No articles yet.</p>';
  }

  root.addEventListener("click", function (event) {
    var button = event.target.closest ? event.target.closest("[data-cat]") : null;
    if (!button) return;
    activeCategory = button.getAttribute("data-cat") || "all";
    render();
  });

  fetch("/api/public/market-articles?portal=kaisync-institution")
    .then(function (response) { return response.json(); })
    .then(function (data) {
      allArticles = Array.isArray(data.articles) ? data.articles : [];
      render();
    })
    .catch(function () {
      root.textContent = "Articles could not be loaded.";
    });
})();

// ════════════════════════════════════════════════════════════════════
// Moved from inline <script> tags (2026-11-17).
// The platform's custom-site renderer strips every inline <script> and
// only loads this file, so these features never ran on the live site.
// Every block is guarded, so it is safe on pages without the markup.
// ════════════════════════════════════════════════════════════════════

/* ── Dark / light mode (all pages) ── */
(function(){
  var KEY = 'ksi-theme';
  function read(){ try { return localStorage.getItem(KEY) || 'dark'; } catch (e) { return 'dark'; } }
  function save(t){ try { localStorage.setItem(KEY, t); } catch (e) {} }
  var btn = document.getElementById('theme-toggle');
  function apply(t){
    document.documentElement.setAttribute('data-theme', t);
    if (btn) {
      /* new nav uses sun/moon icons switched by CSS; older markup used emoji text */
      if (!btn.querySelector('svg')) btn.textContent = t === 'dark' ? '🌙' : '☀️';
      btn.setAttribute('aria-pressed', String(t === 'light'));
    }
  }
  apply(read());
  if (btn) btn.addEventListener('click', function(){
    var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    apply(next); save(next);
  });
})();

/* ── Hero word morph ── */
(function(){
  var words=['Products','Websites','Automations','Apps']; // 'Your Future' removed: line 3 already says it
  var i=0;
  var el=document.getElementById('ksi-morph-word');
  if(!el)return;
  setInterval(function(){
    i=(i+1)%words.length;
    el.style.opacity='0';
    el.style.transform='translateY(6px)';
    setTimeout(function(){
      el.textContent=words[i];
      el.style.opacity='1';
      el.style.transform='translateY(0)';
    },280);
  },2500);
})();

/* ── Sticky CTA bar ── */
(function(){
  var bar = document.getElementById('sticky-cta');
  if (!bar) return;
  var hero = document.querySelector('.gx-hero, .hero');
  function onScroll(){
    var heroBottom = hero ? hero.getBoundingClientRect().bottom : 400;
    if (heroBottom < 0) {
      bar.classList.add('sticky-cta--visible');
      bar.removeAttribute('aria-hidden');
    } else {
      bar.classList.remove('sticky-cta--visible');
      bar.setAttribute('aria-hidden', 'true');
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
})();

/* ── Course preview modal ── */
(function(){
  var COURSES = {
    'Basic AI': { tag: 'Start here', desc: 'How models work, prompting, and the languages of building with AI — a little Python, a little JavaScript, and how to talk to the tools. Optional, not a gate.', outcomes: ['Prompt with intent', 'Know when to use which model', 'Write small scripts with AI help', 'Move into any other course'], meta: 'Open catalog · Optional first course · Self-paced' },
    'Build a website, beginning to end': { tag: 'Web', desc: 'Plan, design, and ship a live multi-page site — pages, forms, hosting, and a domain — using AI-assisted builders and code tools.', outcomes: ['Ship a live multi-page site', 'Wire a form that actually sends', 'Host it and point a domain', 'Hand it to a client or keep it'], meta: 'Open catalog · Join any time · Self-paced' },
    'Automation': { tag: 'Automation', desc: 'Connect a website or form to the tools a business already uses, with Zapier, n8n, or Power Automate.', outcomes: ['Pick Zapier, n8n, or Power Automate', 'Connect a form to email and a sheet', 'Trigger a workflow from a website', 'Document the flow for a client'], meta: 'Open catalog · Join any time · Self-paced' },
    'Marketing with AI': { tag: 'Marketing', desc: 'Posters, short videos, and AI video you can actually post — the content pack around a real product.', outcomes: ['A poster set for one offer', 'Short-form video you can post', 'AI video for a product page', 'A simple content calendar'], meta: 'Open catalog · Join any time · Self-paced' },
    'Applications': { tag: 'Apps', desc: 'A web app or a downloadable app. Frontend, backend, and a real login — not a mockup.', outcomes: ['Choose web app or downloadable app', 'Build a frontend people can use', 'Add a backend and login', 'Put a working build in your portfolio'], meta: 'Open catalog · Join any time · Self-paced' },
  };
  var overlay = document.getElementById('course-modal');
  var closeBtn = document.getElementById('modal-close');
  if (!overlay) return;
  function openModal(title) {
    var d = COURSES[title]; if (!d) return;
    document.getElementById('modal-tag').textContent = d.tag;
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-desc').textContent = d.desc;
    var ul = document.getElementById('modal-outcomes');
    ul.innerHTML = d.outcomes.map(function(o){ return '<li>✓ ' + o + '</li>'; }).join('');
    document.getElementById('modal-meta').textContent = d.meta;
    overlay.hidden = false; document.body.style.overflow = 'hidden';
  }
  function closeModal() { overlay.hidden = true; document.body.style.overflow = ''; }
  closeBtn.addEventListener('click', closeModal);
  overlay.addEventListener('click', function(e){ if (e.target === overlay) closeModal(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closeModal(); });
  document.querySelectorAll('.card h3').forEach(function(h){
    if (!COURSES[h.textContent.trim()]) return;
    h.parentElement.style.cursor = 'pointer';
    h.parentElement.setAttribute('role', 'button');
    h.parentElement.setAttribute('tabindex', '0');
    h.parentElement.addEventListener('keydown', function(e){ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openModal(h.textContent.trim()); } });
    h.parentElement.addEventListener('click', function(){ openModal(h.textContent.trim()); });
  });
})();

/* ── AI quiz ── */
(function(){
  var openBtn = document.getElementById('open-quiz');
  var overlay = document.getElementById('quiz-modal');
  var closeBtn = document.getElementById('quiz-close');
  if (!openBtn || !overlay) return;
  var QUESTIONS = [
    { q: 'What describes you best?', opts: ['I\'m completely new to tech', 'I know the basics, want to go deeper', 'I\'m technical and want to build seriously'] },
    { q: 'How much time can you commit per week?', opts: ['1–3 hours (evenings only)', '4–8 hours (part-time)', '10+ hours (I\'m serious)'] },
    { q: 'What do you want to build first?', opts: ['A website or Basic AI', 'Marketing or automation', 'A full application'] },
    { q: 'What\'s your main goal?', opts: ['Learn skills for employment', 'Launch a side income', 'Build a full product or startup'] },
  ];
  function joinHref() {
    var a = document.querySelector('a[href*="join-academy"]');
    return a ? a.getAttribute('href') : 'join-academy';
  }
  var answers = [];
  var current = 0;
  function render() {
    var container = document.getElementById('quiz-steps');
    if (current >= QUESTIONS.length) {
      var score = answers.reduce(function(s,a){ return s+a; }, 0);
      var plan = score <= 3 ? 'Library' : score <= 6 ? 'Scholar' : 'Studio';
      var price = plan === 'Library' ? 'R99' : plan === 'Scholar' ? 'R249' : 'R499';
      container.innerHTML = '<div class="quiz-result"><div class="quiz-result-plan">We recommend: <strong>' + plan + '</strong></div><div class="quiz-result-price">' + price + '/month</div><p class="quiz-result-note">Based on your answers, ' + plan + ' is the best fit to get started. You can always upgrade as you grow.</p><a class="btn primary" href="' + joinHref() + '" style="margin-top:16px;">Start ' + plan + ' →</a><button class="btn ghost" id="quiz-restart" style="margin-top:8px;margin-left:8px;">Retake quiz</button></div>';
      document.getElementById('quiz-restart').addEventListener('click', function(){ answers=[]; current=0; render(); });
      return;
    }
    var q = QUESTIONS[current];
    container.innerHTML = '<div class="quiz-progress"><div class="quiz-progress-bar" style="width:' + ((current/QUESTIONS.length)*100) + '%"></div></div><p class="quiz-question">' + q.q + '</p><div class="quiz-opts">' + q.opts.map(function(o,i){ return '<button class="quiz-opt" data-i="'+i+'">'+o+'</button>'; }).join('') + '</div>';
    container.querySelectorAll('.quiz-opt').forEach(function(btn){
      btn.addEventListener('click', function(){ answers.push(parseInt(btn.dataset.i)); current++; render(); });
    });
  }
  function openQuiz(){ overlay.hidden=false; document.body.style.overflow='hidden'; answers=[]; current=0; render(); }
  function closeQuiz(){ overlay.hidden=true; document.body.style.overflow=''; }
  openBtn.addEventListener('click', openQuiz);
  closeBtn.addEventListener('click', closeQuiz);
  overlay.addEventListener('click', function(e){ if(e.target===overlay) closeQuiz(); });
  document.addEventListener('keydown', function(e){ if(e.key==='Escape') closeQuiz(); });
})();

/* ── FAQ accordion ── */
(function(){
  document.querySelectorAll('.faq-q').forEach(function(btn){
    btn.addEventListener('click', function(){
      var item = btn.parentElement;
      var open = item.classList.contains('faq-item--open');
      document.querySelectorAll('.faq-item--open').forEach(function(i){ i.classList.remove('faq-item--open'); i.querySelector('.faq-q').setAttribute('aria-expanded','false'); });
      if (!open) { item.classList.add('faq-item--open'); btn.setAttribute('aria-expanded','true'); }
    });
  });
})();

/* ════════════════════════════════════════════════════════════════════
   Galaxy hero (2026-11-18, globe 2026-12-07). Glowing dotted globe. Plays on its own: collapses into the core,
   flashes, forms KAISYNC, then swirls back into a galaxy. The first
   KAISYNC appears within ~4 seconds so visitors see it before scrolling.
   Everything is drawn inside .gx-stage, so nothing overlaps the copy.
   ════════════════════════════════════════════════════════════════════ */
(function(){
  "use strict";
  try{
  var hero=document.getElementById('gx-hero');
  var cv=document.getElementById('gx-galaxy'),sky=document.getElementById('gx-sky');
  if(!hero||!cv||!sky||!cv.getContext)return;
  var REDUCED=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TAU=Math.PI*2,DPR=Math.min(window.devicePixelRatio||1,2);
  function gauss(){return (Math.random()+Math.random()+Math.random()-1.5)/1.5}
  function easeIn(x){return x*x*x}
  function easeOutExpo(x){return x>=1?1:1-Math.pow(2,-10*x)}
  function easeInOut(x){return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2}
  function clamp(x,a,b){return x<a?a:x>b?b:x}

  var mx=0,my=0,tmx=0,tmy=0;
  hero.addEventListener('pointermove',function(e){var r=hero.getBoundingClientRect();tmx=(e.clientX-r.left)/r.width-.5;tmy=(e.clientY-r.top)/r.height-.5});
  hero.addEventListener('pointerleave',function(){tmx=0;tmy=0});

  var visible=true,running=false;
  if('IntersectionObserver' in window){new IntersectionObserver(function(en){visible=en[0].isIntersecting;if(visible&&!running){running=true;last=performance.now();requestAnimationFrame(loop)}}).observe(hero)}

  /* ── background sky ── */
  var sctx=sky.getContext('2d'),SW,SH,dust=[],shoots=[],nextShoot=1.2;
  function sizeSky(){var r=sky.getBoundingClientRect();SW=r.width;SH=r.height;sky.width=SW*DPR;sky.height=SH*DPR;sctx.setTransform(DPR,0,0,DPR,0,0);
    dust=[];var n=Math.round(SW*SH/5200);for(var i=0;i<n;i++)dust.push({x:Math.random(),y:Math.random(),s:Math.random()*1.3+.3,d:Math.random()*.8+.2,tw:Math.random()*TAU})}
  function drawSky(t,dt){
    sctx.clearRect(0,0,SW,SH);
    for(var i=0;i<dust.length;i++){var q=dust[i],a=(REDUCED?.6:.45+.4*Math.sin(t*1.3+q.tw))*q.d*.75;
      var x=(q.x*SW-mx*30*q.d+SW)%SW,y=(q.y*SH-my*22*q.d+SH)%SH;
      sctx.fillStyle='rgba(225,225,255,'+a+')';sctx.fillRect(x,y,q.s,q.s)}
    if(REDUCED)return;
    nextShoot-=dt;
    if(nextShoot<=0){nextShoot=2.2+Math.random()*3.5;var ang=.35+Math.random()*.35;
      shoots.push({x:SW*(.35+Math.random()*.65),y:-20,vx:-Math.cos(ang)*SW*.9,vy:Math.sin(ang)*SW*.9,life:0,max:.9+Math.random()*.4})}
    for(var j=shoots.length-1;j>=0;j--){var s=shoots[j];s.life+=dt;if(s.life>s.max){shoots.splice(j,1);continue}
      var k=s.life/s.max,a2=Math.sin(k*Math.PI),x2=s.x+s.vx*s.life,y2=s.y+s.vy*s.life,tl=.12;
      var g=sctx.createLinearGradient(x2,y2,x2-s.vx*tl,y2-s.vy*tl);g.addColorStop(0,'rgba(255,255,255,'+a2+')');g.addColorStop(.3,'rgba(160,220,255,'+(a2*.5)+')');g.addColorStop(1,'rgba(160,220,255,0)');
      sctx.strokeStyle=g;sctx.lineWidth=1.4;sctx.beginPath();sctx.moveTo(x2,y2);sctx.lineTo(x2-s.vx*tl,y2-s.vy*tl);sctx.stroke()}
  }

  /* ── globe (2026-12-07): the spiral galaxy is now a glowing dotted globe.
     Each land dot is one particle, so the same particles still collapse,
     flash, spell KAISYNC and swirl back exactly as before. ── */
  var ctx=cv.getContext('2d'),W,H,R,GR,cx,cy,mobile;
  var COLORS=['255,240,255','182,155,255','236,228,255','0,196,216','139,92,246','120,235,255'],LEVELS=7,buckets=[];
  for(var b=0;b<COLORS.length*LEVELS;b++)buckets.push([]);
  var stars=[],wordPts=[],LANDV=[];
  /* land dots come from land.js (lat*10, lon*10 pairs). The portal renderer strips the page's own
     <script> tags and only loads app.js, so if LAND is missing we fetch land.js from next to app.js
     and rebuild the globe once it arrives. Until then (or if it fails) an even dotted sphere shows. */
  var APP_SRC=(document.currentScript&&document.currentScript.src)||'';
  if(!APP_SRC){var scs=document.getElementsByTagName('script');for(var si=scs.length-1;si>=0;si--){if(/\/app\.js(\?|$)/.test(scs[si].src||'')){APP_SRC=scs[si].src;break}}}
  function buildLand(){LANDV=[];var L=window.LAND||[];
    for(var i=0;i+1<L.length;i+=2){var la=L[i]/10*Math.PI/180,lo=L[i+1]/10*Math.PI/180;LANDV.push([Math.cos(la)*Math.sin(lo),Math.sin(la),Math.cos(la)*Math.cos(lo)])}
    if(!LANDV.length)for(var j=0,n=2600;j<n;j++){var yy=1-2*(j+.5)/n,rr=Math.sqrt(1-yy*yy),ph=j*2.399963;LANDV.push([Math.cos(ph)*rr,yy,Math.sin(ph)*rr])}
  }
  buildLand();
  if(!window.LAND&&APP_SRC){var ls=document.createElement('script');ls.src=APP_SRC.replace(/app\.js(\?.*)?$/,'land.js?v=20261209');ls.async=true;
    ls.onload=function(){if(window.LAND){buildLand();sizeGalaxy()}};document.head.appendChild(ls)}
  function V(la,lo){la*=Math.PI/180;lo*=Math.PI/180;return[Math.cos(la)*Math.sin(lo),Math.sin(la),Math.cos(la)*Math.cos(lo)]}
  var CITIES={JNB:V(-26.2,28),LDN:V(51.5,-.1),NYC:V(40.7,-74),SFO:V(37.8,-122.4),TYO:V(35.7,139.7),SGP:V(1.3,103.8),DXB:V(25.2,55.3),LOS:V(6.5,3.4),NBO:V(-1.3,36.8),SAO:V(-23.5,-46.6),SYD:V(-33.9,151.2),BLR:V(12.97,77.6)};
  var ARCS=[['JNB','LDN'],['JNB','NYC'],['JNB','DXB'],['JNB','LOS'],['JNB','NBO'],['LDN','NYC'],['NYC','SFO'],['SFO','TYO'],['DXB','BLR'],['BLR','SGP'],['SGP','SYD'],['SAO','NYC'],['LOS','LDN'],['TYO','SGP'],['JNB','SAO']].map(function(a,i){return{a:CITIES[a[0]],b:CITIES[a[1]],off:i*.37,sp:.13+(i%4)*.03,col:i%2?'0,196,216':'182,155,255'}});

  function sizeGalaxy(){
    var r=cv.getBoundingClientRect();W=r.width;H=r.height;if(!W||!H)return;
    cv.width=W*DPR;cv.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0);
    mobile=W<520;cx=W/2;cy=H/2;R=Math.min(W,H)*.34;GR=R*.9;
    buildStars();buildWord();
  }
  function buildStars(){
    var step=mobile?2:1;stars=[];
    for(var i=0;i<LANDV.length;i+=step){var c=Math.random();
      stars.push({v:LANDV[i],r:.2+Math.random()*.8,s:Math.random()*.7+1.05,c:c<.42?5:c<.7?2:c<.88?1:3,tw:Math.random()*TAU,jit:(Math.random()-.5)*2,gx:0,gy:0,gf:1,gz:0,fz:1});
    }
  }
  function buildWord(){
    if(!W)return;
    var c=document.createElement('canvas'),w=1100,h=260;c.width=w;c.height=h;var x=c.getContext('2d');
    x.fillStyle='#fff';x.font='900 200px Inter, "Segoe UI", Arial, sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('KAISYNC',w/2,h/2+6);
    var d=x.getImageData(0,0,w,h).data,pts=[];
    for(var yy=0;yy<h;yy+=2)for(var xx=0;xx<w;xx+=2)if(d[(yy*w+xx)*4+3]>140)pts.push([xx,yy]);
    if(!pts.length)pts.push([w/2,h/2]);
    var scale=(W*.86)/w;wordPts=[];
    for(var i=0;i<stars.length;i++){var p=pts[(i*7919)%pts.length];wordPts.push([cx+(p[0]-w/2)*scale,cy+(p[1]-h/2)*scale])}
  }

  /* timeline: a short globe intro, then the KAISYNC sequence, then a longer globe phase on every repeat */
  var INTRO=2.2,COL=1.5,FLASH=.35,EXP=1.5,HOLD=3.4,RET=2.4,GAL=8,LOOP=COL+FLASH+EXP+HOLD+RET+GAL;
  /* 2026-12-22: the globe just keeps rotating; the KAISYNC burst sequence is switched off. */
  var GLOBE_ONLY=true;
  function phase(t){
    if(GLOBE_ONLY||REDUCED||t<INTRO)return{m:'gal',k:0};
    var T=(t-INTRO)%LOOP;
    if(T<COL)return{m:'col',k:T/COL};T-=COL;
    if(T<FLASH)return{m:'flash',k:T/FLASH};T-=FLASH;
    if(T<EXP)return{m:'exp',k:T/EXP};T-=EXP;
    if(T<HOLD)return{m:'hold',k:T/HOLD};T-=HOLD;
    if(T<RET)return{m:'ret',k:T/RET};
    return{m:'gal',k:0};
  }
  var caption=document.getElementById('gx-caption');

  /* globe projection: rot spins around the poles, tilt leans the north pole towards the viewer; z>0 faces us */
  var gcr=1,gsr=0,gct=1,gst=0;
  function proj(v,rad){var X=v[0]*gcr+v[2]*gsr,Z=-v[0]*gsr+v[2]*gcr,Y=v[1]*gct-Z*gst,Z2=v[1]*gst+Z*gct;rad=rad||GR;return[cx+rad*X,cy-rad*Y,Z2]}

  function drawGlobeBack(amt,t,pulse){
    var rad=GR*(.72+.28*amt);
    /* outer atmosphere */
    var g=ctx.createRadialGradient(cx,cy,GR*.92,cx,cy,GR*1.42);
    g.addColorStop(0,'rgba(139,92,246,'+(.34+.08*pulse)*amt+')');g.addColorStop(.35,'rgba(0,196,216,'+(.12+.04*pulse)*amt+')');g.addColorStop(1,'rgba(0,196,216,0)');
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,GR*1.42,0,TAU);ctx.fill();
    /* ocean body, lit from the top left */
    g=ctx.createRadialGradient(cx-rad*.38,cy-rad*.42,rad*.05,cx,cy,rad);
    g.addColorStop(0,'rgba(52,36,110,'+.92*amt+')');g.addColorStop(.55,'rgba(20,14,52,'+.94*amt+')');g.addColorStop(1,'rgba(8,6,22,'+.96*amt+')');
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,rad,0,TAU);ctx.fill();
    /* faint graticule on the near side */
    ctx.lineWidth=.8;
    for(var la=-60;la<=60;la+=30){var prev=null;for(var lo=-180;lo<=180;lo+=6){var q=proj(V(la,lo),rad);if(prev&&q[2]>0&&prev[2]>0){ctx.strokeStyle='rgba(160,140,255,'+(.10*q[2]*amt)+')';ctx.beginPath();ctx.moveTo(prev[0],prev[1]);ctx.lineTo(q[0],q[1]);ctx.stroke()}prev=q}}
    for(var lo2=-180;lo2<180;lo2+=30){var prev2=null;for(var la2=-84;la2<=84;la2+=6){var q2=proj(V(la2,lo2),rad);if(prev2&&q2[2]>0&&prev2[2]>0){ctx.strokeStyle='rgba(120,235,255,'+(.08*q2[2]*amt)+')';ctx.beginPath();ctx.moveTo(prev2[0],prev2[1]);ctx.lineTo(q2[0],q2[1]);ctx.stroke()}prev2=q2}}
  }
  function drawGlobeFront(amt,t,pulse){
    var rad=GR*(.72+.28*amt);
    /* fresnel rim glow */
    var g=ctx.createRadialGradient(cx,cy,rad*.78,cx,cy,rad*1.04);
    g.addColorStop(0,'rgba(0,196,216,0)');g.addColorStop(.82,'rgba(120,235,255,'+(.16+.06*pulse)*amt+')');g.addColorStop(1,'rgba(182,155,255,0)');
    ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,rad*1.04,0,TAU);ctx.fill();
    ctx.strokeStyle='rgba(150,220,255,'+(.42*amt)+')';ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(cx,cy,rad,0,TAU);ctx.stroke();
    if(REDUCED&&amt<1)return;
    /* glowing arcs between cities, each with a travelling light */
    ARCS.forEach(function(A){var va=A.a,vb=A.b,dot=va[0]*vb[0]+va[1]*vb[1]+va[2]*vb[2],om=Math.acos(Math.min(1,dot)),so=Math.sin(om)||1;
      function pt(u){var k1=Math.sin((1-u)*om)/so,k2=Math.sin(u*om)/so,h=1+Math.min(.2,.09*om)*Math.sin(Math.PI*u);return proj([(va[0]*k1+vb[0]*k2)*h,(va[1]*k1+vb[1]*k2)*h,(va[2]*k1+vb[2]*k2)*h],rad)}
      var prev=pt(0);ctx.lineWidth=1.1;
      for(var i=1;i<=40;i++){var q=pt(i/40);if(q[2]>-.05&&prev[2]>-.05){ctx.strokeStyle='rgba('+A.col+','+(.16+.3*Math.max(0,q[2]))*amt+')';ctx.beginPath();ctx.moveTo(prev[0],prev[1]);ctx.lineTo(q[0],q[1]);ctx.stroke()}prev=q}
      if(REDUCED)return;
      var u=(t*A.sp+A.off)%1.4;if(u>1)return;
      for(var j=0;j<10;j++){var uu=u-j*.013;if(uu<0)break;var q2=pt(uu);if(q2[2]<-.05)continue;
        ctx.fillStyle='rgba(255,255,255,'+(1-j/10)*.9*amt+')';ctx.beginPath();ctx.arc(q2[0],q2[1],Math.max(.4,2.1-j*.16),0,TAU);ctx.fill();
        if(!j){ctx.fillStyle='rgba('+A.col+','+.35*amt+')';ctx.beginPath();ctx.arc(q2[0],q2[1],6,0,TAU);ctx.fill()}}
    });
    /* city lights with pulse rings; Johannesburg is home and glows brightest */
    for(var key in CITIES){var q3=proj(CITIES[key],rad);if(q3[2]<.05)continue;var home=key==='JNB',pu=REDUCED?.5:(t*.8+key.charCodeAt(0)*.13)%1,fa=Math.min(1,q3[2]*2.5)*amt;
      ctx.strokeStyle='rgba(120,235,255,'+.6*(1-pu)*fa+')';ctx.lineWidth=1.1;ctx.beginPath();ctx.arc(q3[0],q3[1],3+pu*(home?16:11),0,TAU);ctx.stroke();
      var cg=ctx.createRadialGradient(q3[0],q3[1],0,q3[0],q3[1],home?12:8);cg.addColorStop(0,'rgba(255,255,255,'+fa+')');cg.addColorStop(.3,'rgba(182,155,255,'+.6*fa+')');cg.addColorStop(1,'rgba(139,92,246,0)');
      ctx.fillStyle=cg;ctx.beginPath();ctx.arc(q3[0],q3[1],home?12:8,0,TAU);ctx.fill()}
    /* soft specular highlight */
    var sg=ctx.createRadialGradient(cx-rad*.42,cy-rad*.48,0,cx-rad*.42,cy-rad*.48,rad*.7);sg.addColorStop(0,'rgba(220,210,255,'+.10*amt+')');sg.addColorStop(1,'rgba(220,210,255,0)');
    ctx.fillStyle=sg;ctx.beginPath();ctx.arc(cx,cy,rad,0,TAU);ctx.fill();
  }

  function drawGalaxy(t,dt){
    var P=phase(t);
    if(caption)caption.classList.toggle('on',P.m==='hold'||(P.m==='exp'&&P.k>.6));
    ctx.clearRect(0,0,W,H);
    var galAmt=P.m==='gal'?1:P.m==='col'?1-easeIn(P.k):P.m==='ret'?easeInOut(P.k):0;
    var pulse=.5+.5*Math.sin(t*1.6);

    /* globe rotation (left to right, follows the pointer a little) */
    var rot=-0.6+(REDUCED?0:t*.16)+mx*.5,gt=.38+my*.18;gcr=Math.cos(rot);gsr=Math.sin(rot);gct=Math.cos(gt);gst=Math.sin(gt);
    for(var i=0;i<stars.length;i++){var s=stars[i],q=proj(s.v);s.gx=q[0];s.gy=q[1];s.gf=1;s.fz=q[2];s.gz=-q[2]}

    if(galAmt>0)drawGlobeBack(galAmt,t,pulse);
    ctx.globalCompositeOperation='lighter';

    var e,k=P.k;
    for(var j=0;j<stars.length;j++){var s2=stars[j],x,y,size=s2.s*(mobile?1:1.12),br=REDUCED?.8:.62+.38*Math.sin(t*2.2+s2.tw);
      /* on the globe: hide the far side and shade towards the edge; fades out as the dots leave the globe */
      var back=clamp(.5-s2.fz*5,0,1),vis=1-galAmt*back;if(vis<.04)continue;
      br*=vis*(1-galAmt+galAmt*(.45+.55*Math.max(0,s2.fz)));
      if(P.m==='gal'){x=s2.gx;y=s2.gy}
      else if(P.m==='col'){e=easeIn(k);var vx=s2.gx-cx,vy=s2.gy-cy,rot2=e*5*(1.2-s2.r*.6),cr=Math.cos(rot2),sr=Math.sin(rot2),sh=Math.pow(1-e,1.3);
        x=cx+(vx*cr-vy*sr)*sh;y=cy+(vx*sr+vy*cr)*sh;br=Math.min(1,br+e*.6)}
      else if(P.m==='flash'){x=cx+s2.jit*2;y=cy+s2.jit*1.5;br=1}
      else if(P.m==='exp'){e=easeOutExpo(k);var w=wordPts[j],dx=w[0]-cx,dy=w[1]-cy,len=Math.max(1,Math.hypot(dx,dy)),arc=Math.sin(k*Math.PI)*s2.jit*38;
        x=cx+dx*e-dy/len*arc;y=cy+dy*e+dx/len*arc;size*=1+.6*e;br=Math.max(br,.8)}
      else if(P.m==='hold'){var w2=wordPts[j];x=w2[0]+Math.sin(t*1.7+s2.tw)*.7;y=w2[1]+Math.cos(t*1.3+s2.tw)*.7;size*=1.6;
        var sweep=Math.exp(-Math.pow((x-(W*-.1+W*1.2*k))/(W*.06),2));br=clamp(.72+sweep*.5+br*.15,0,1)}
      else{e=easeInOut(k);var w3=wordPts[j];x=w3[0]+(s2.gx-w3[0])*e;y=w3[1]+(s2.gy-w3[1])*e;size*=1.6-.6*e}
      var lvl=Math.min(LEVELS-1,Math.floor(br*LEVELS));buckets[s2.c*LEVELS+lvl].push(x-size/2,y-size/2,size);
    }
    for(var bi=0;bi<buckets.length;bi++){var B=buckets[bi];if(!B.length)continue;
      ctx.fillStyle='rgba('+COLORS[Math.floor(bi/LEVELS)]+','+(.95*((bi%LEVELS)+1)/LEVELS)+')';ctx.beginPath();
      for(var bj=0;bj<B.length;bj+=3)ctx.rect(B[bj],B[bj+1],B[bj+2],B[bj+2]);ctx.fill();B.length=0}

    if(galAmt>0)drawGlobeFront(galAmt,t,pulse);

    /* the bright core only appears while the globe collapses into the flash */
    var coreA=P.m==='col'?P.k*2.4:P.m==='flash'?2.4:P.m==='exp'?Math.max(0,1.2-P.k*1.6):0;
    if(coreA>0){var cr2=R*(.3+.05*pulse)*(P.m==='col'?1-P.k*.5:1);
      var cg=ctx.createRadialGradient(cx,cy,0,cx,cy,cr2);cg.addColorStop(0,'rgba(255,248,255,'+Math.min(1,.7*coreA)+')');cg.addColorStop(.25,'rgba(210,180,255,'+Math.min(1,.35*coreA)+')');cg.addColorStop(1,'rgba(91,45,191,0)');
      ctx.fillStyle=cg;ctx.fillRect(cx-cr2,cy-cr2,cr2*2,cr2*2);
      var fl=R*(.9+.2*pulse)*Math.min(1.6,coreA);ctx.globalAlpha=Math.min(1,.35*coreA);
      var lg=ctx.createLinearGradient(cx-fl,cy,cx+fl,cy);lg.addColorStop(0,'rgba(0,196,216,0)');lg.addColorStop(.5,'rgba(230,240,255,.9)');lg.addColorStop(1,'rgba(0,196,216,0)');
      ctx.fillStyle=lg;ctx.fillRect(cx-fl,cy-.75,fl*2,1.5);
      var vg=ctx.createLinearGradient(cx,cy-fl*.45,cx,cy+fl*.45);vg.addColorStop(0,'rgba(139,92,246,0)');vg.addColorStop(.5,'rgba(230,240,255,.8)');vg.addColorStop(1,'rgba(139,92,246,0)');
      ctx.fillStyle=vg;ctx.fillRect(cx-.6,cy-fl*.45,1.2,fl*.9);ctx.globalAlpha=1}

    if(P.m==='flash'||(P.m==='exp'&&P.k<.5)){var kk=P.m==='flash'?P.k*.3:.3+P.k*1.4,rr=R*(.1+kk*2.2),al2=Math.max(0,1-kk);
      ctx.strokeStyle='rgba(180,230,255,'+al2*.8+')';ctx.lineWidth=2+6*(1-kk);ctx.beginPath();ctx.ellipse(cx,cy,rr,rr*.42,0,0,TAU);ctx.stroke();
      var fg=ctx.createRadialGradient(cx,cy,0,cx,cy,R*1.4);fg.addColorStop(0,'rgba(255,255,255,'+al2*.55+')');fg.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=fg;ctx.fillRect(0,0,W,H)}

    ctx.globalCompositeOperation='source-over';
  }

  var last=performance.now(),t0=last;
  function loop(now){
    if(!visible||!sctx||!ctx){running=false;return}
    running=true;
    var dt=Math.min(.05,(now-last)/1000);last=now;var t=(now-t0)/1000;
    mx+=(tmx-mx)*.05;my+=(tmy-my)*.05;
    drawSky(t,dt);if(W)drawGalaxy(t,dt);
    requestAnimationFrame(loop);
  }
  function resizeAll(){sizeSky();sizeGalaxy()}
  var rt;window.addEventListener('resize',function(){clearTimeout(rt);rt=setTimeout(resizeAll,120)});
  resizeAll();
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(buildWord);
  running=true;requestAnimationFrame(loop);
  }catch(err){if(window.console)console.warn('KSI galaxy:',err)}
})();


/* ════════ Home sections: stats glow, Live Build demo, Project Galaxy (2026-11-18) ════════ */
(function(){
  "use strict";
  var REDUCED=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* stat cards: soft light follows the mouse */
  document.querySelectorAll('.ks-stat').forEach(function(c){c.addEventListener('pointermove',function(e){var r=c.getBoundingClientRect();c.style.setProperty('--mx',(e.clientX-r.left)+'px');c.style.setProperty('--my',(e.clientY-r.top)+'px')})});

  /* Live Build: types a prompt, builds a site, goes live, loops. Runs only while on screen. */
  (function(){
    var studio=document.getElementById('ks-lb-studio');if(!studio)return;
    var SITES=[
      {prompt:'Build a landing page for my coffee brand in Cape Town. Warm and modern.',h:'Slow mornings, great coffee.',p:'Small-batch roasts from Woodstock, delivered to your door.',b:'Order beans',url:'kaapcoffee.co.za',bg:'#F6EFE6',ink:'#2B1B12',acc:'#B5602C',img:'linear-gradient(135deg,#E9C9A4,#B5602C)',card:'#fff'},
      {prompt:'A sleek site for a student budgeting app. Dark mode.',h:'Your money, finally sorted.',p:'Track spending, split bills and save. Built for students.',b:'Get the app',url:'pocketly.app',bg:'#0B1020',ink:'#E8ECFF',acc:'#6C5CE7',img:'linear-gradient(135deg,#00C4D8,#6C5CE7)',card:'#141a33'},
      {prompt:'Booking website for a hair salon in Soweto, with prices and WhatsApp.',h:'Fresh styles, booked in seconds.',p:'Braids, cuts and colour. Book online or on WhatsApp.',b:'Book now',url:'glowsalon.co.za',bg:'#FFF0F6',ink:'#3A0A24',acc:'#E1306C',img:'linear-gradient(135deg,#FFB5D0,#E1306C)',card:'#fff'}
    ];
    var site=document.getElementById('ks-lb-site'),parts=[].slice.call(site.children),typeEl=document.getElementById('ks-lb-type'),
        step=document.getElementById('ks-lb-step'),bar=document.getElementById('ks-lb-bar'),live=document.getElementById('ks-lb-live'),
        steps=[].slice.call(document.querySelectorAll('#ks-lb-steps li')),VARS=['--sbg','--sink','--sacc','--simg','--scard'],KEYS=['bg','ink','acc','img','card'];
    var i=0,timers=[],active=false;
    function later(fn,ms){timers.push(setTimeout(fn,ms))}
    function mark(n){steps.forEach(function(s,k){s.classList.toggle('on',k===n);s.classList.toggle('done',k<n)})}
    function run(){
      timers.forEach(clearTimeout);timers=[];if(!active)return;
      var s=SITES[i++%SITES.length];
      parts.forEach(function(p){p.classList.remove('on')});live.classList.remove('on');bar.style.width='0';typeEl.textContent='';step.textContent='Waiting for a prompt…';
      site.style.setProperty('--sbg','transparent');
      document.getElementById('ks-lb-h').textContent=s.h;document.getElementById('ks-lb-p').textContent=s.p;
      document.getElementById('ks-lb-b').textContent=s.b;document.getElementById('ks-lb-url').textContent=s.url;
      mark(0);var k=0,t=REDUCED?0:s.prompt.length*24;
      if(REDUCED)typeEl.textContent=s.prompt;else(function tick(){if(k<=s.prompt.length){typeEl.textContent=s.prompt.slice(0,k++);later(tick,24)}})();
      var seq=[[300,'Planning the pages…',15,function(){mark(1)}],
        [650,'Choosing colours and fonts…',32,function(){KEYS.forEach(function(x,j){site.style.setProperty(VARS[j],s[x])})}],
        [650,'Building navigation…',48,function(){parts[0].classList.add('on')}],
        [750,'Writing the hero section…',68,function(){parts[1].classList.add('on')}],
        [750,'Adding feature cards…',86,function(){parts[2].classList.add('on')}],
        [850,'Publishing…',100,function(){mark(2)}],
        [650,'Live in 38 seconds',100,function(){live.classList.add('on');steps.forEach(function(x){x.classList.add('done')})}]];
      var at=t+200;seq.forEach(function(x){at+=x[0];later(function(){step.textContent=x[1];bar.style.width=x[2]+'%';x[3]()},at)});
      later(run,at+3200);
    }
    if('IntersectionObserver' in window){
      new IntersectionObserver(function(en){var v=en[0].isIntersecting;if(v&&!active){active=true;run()}else if(!v&&active){active=false;timers.forEach(clearTimeout)}},{threshold:.35}).observe(studio);
    }else{active=true;run()}
  })();

  /* Project Galaxy: gentle tilt on desktop + rotating headline word */
  (function(){
    var stage=document.getElementById('ks-pg-stage'),scene=document.getElementById('ks-pg-scene');
    if(stage&&scene&&!REDUCED&&window.matchMedia('(hover:hover)').matches){
      stage.addEventListener('pointermove',function(e){if(window.innerWidth<=560)return;var r=stage.getBoundingClientRect(),nx=(e.clientX-r.left)/r.width-.5,ny=(e.clientY-r.top)/r.height-.5;scene.style.transform='rotateY('+(nx*14)+'deg) rotateX('+(-ny*10)+'deg)'});
      stage.addEventListener('pointerleave',function(){scene.style.transform=''});
    }
    var sp=document.querySelectorAll('#ks-pg-rot span'),k=0;
    if(sp.length&&!REDUCED)setInterval(function(){sp[k].classList.remove('on');k=(k+1)%sp.length;sp[k].classList.add('on')},2300);
  })();
})();

/* ════════ Learn & build: course list drives the project cards (2026-11-18) ════════ */
(function(){
  "use strict";
  try{
  var list=document.getElementById('ks-courses'),scene=document.getElementById('ks-pg-scene');
  if(!list||!scene)return;
  var tabs=[].slice.call(list.querySelectorAll('.ks-course')),i=0,auto=null,userPicked=false;
  var REDUCED=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  function select(n,fromUser){
    i=n;
    tabs.forEach(function(t,k){t.setAttribute('aria-selected',String(k===n));t.tabIndex=k===n?0:-1});
    scene.classList.add('has-active');
    [].slice.call(scene.querySelectorAll('.ks-gc')).forEach(function(c){c.classList.remove('is-active')});
    var card=scene.querySelector('.'+tabs[n].getAttribute('data-card'));
    if(card){card.classList.add('is-active');
      /* phones: the cards are a swipe row, so slide the matching card into view (sideways only) */
      if(window.innerWidth<=560){scene.scrollTo({left:card.offsetLeft-20,behavior:REDUCED?'auto':'smooth'})}}
    if(fromUser){userPicked=true;if(auto){clearInterval(auto);auto=null}}
  }
  tabs.forEach(function(t,k){
    t.addEventListener('click',function(){select(k,true)});
    t.addEventListener('keydown',function(e){var d=e.key==='ArrowDown'||e.key==='ArrowRight'?1:e.key==='ArrowUp'||e.key==='ArrowLeft'?-1:0;
      if(d){e.preventDefault();var n=(i+d+tabs.length)%tabs.length;select(n,true);tabs[n].focus()}});
  });
  select(0,false);
  /* gentle auto-tour while visible, until the visitor picks a course */
  if(!REDUCED&&'IntersectionObserver' in window){
    new IntersectionObserver(function(en){
      if(en[0].isIntersecting&&!userPicked&&!auto)auto=setInterval(function(){select((i+1)%tabs.length,false)},3800);
      else if(!en[0].isIntersecting&&auto){clearInterval(auto);auto=null}
    },{threshold:.4}).observe(list);
  }
  }catch(err){if(window.console)console.warn('KSI learn:',err)}
})();

/* ════════ Social links: read from the platform contact bar (Site Settings) (2026-11-18) ════════ */
(function(){
  "use strict";
  try{
  var LABELS={'WhatsApp':'whatsapp','Instagram':'instagram','TikTok':'tiktok','Facebook':'facebook','LinkedIn':'linkedin','X':'x','YouTube':'youtube','Telegram':'telegram'};
  function collect(){
    var found={};
    [].slice.call(document.querySelectorAll('a[href]')).forEach(function(a){
      if(a.closest('.ks-social')||a.closest('.ksi-footer')||a.closest('.nx-sheet'))return;
      var span=a.querySelector('span');if(!span)return;
      var key=LABELS[span.textContent.trim()];var href=a.getAttribute('href');
      if(key&&href&&href!=='#'&&!found[key])found[key]=href;
    });
    return found;
  }
  function apply(){
    var found=collect();
    [].slice.call(document.querySelectorAll('[data-social]')).forEach(function(el){
      var href=found[el.getAttribute('data-social')];
      if(href){el.setAttribute('href',href);el.classList.add('has-link')}
    });
  }
  apply();
  /* the platform contact bar can render a moment after this script */
  window.addEventListener('load',apply);
  setTimeout(apply,1500);
  }catch(err){if(window.console)console.warn('KSI social:',err)}
})();
