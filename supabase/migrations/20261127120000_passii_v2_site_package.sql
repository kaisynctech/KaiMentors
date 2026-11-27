-- PASSII v2 website ("liquid gold"): register package version 2 and switch the PASSII
-- portal to it. PASSII only; v1 stays registered so the switch can be rolled back by
-- pointing the assignment at version 1 again.
--
-- Changes from v1:
--   * new Live Rooms page (/live-rooms); its "Join on Google Meet" buttons link to
--     live-classes.html, which reservedLinks sends to the portal's live classes area
--   * /gold forwards to /method#why-gold (gold.html; app.js follows its rewritten link,
--     because the app drops <head> redirects). It is not a file alias of method.html, so
--     links to method.html keep resolving to /method.
--   * the international copy code CP714 is gone; PASSII is the only partner code

insert into public.custom_site_packages (
  package_key,
  version,
  name,
  description,
  category,
  asset_base_path,
  entry_page,
  manifest,
  editable_schema
)
values (
  'passii',
  2,
  'PASSII',
  'Liquid gold site for PASSII — 714 method, live rooms on Google Meet, live XAU/USD chart, XM partner code PASSII.',
  'Forex academy',
  '/custom-sites/passii/v2',
  'index',
  '{
    "pages": [
      {"slug": "home", "file": "index.html", "label": "Home", "path": "/"},
      {"slug": "about", "file": "about.html", "label": "About", "path": "/about"},
      {"slug": "method", "file": "method.html", "label": "714 Method", "path": "/method"},
      {"slug": "live-rooms", "file": "live-rooms.html", "label": "Live Rooms", "path": "/live-rooms"},
      {"slug": "mission", "file": "mission.html", "label": "Mission", "path": "/mission"},
      {"slug": "xm", "file": "xm.html", "label": "XM & Copy", "path": "/xm"},
      {"slug": "gold", "file": "gold.html", "label": "Gold", "path": "/gold"}
    ],
    "reservedLinks": {
      "login.html": "/login",
      "signup.html": "/join-academy",
      "live-classes.html": "/student/live-classes"
    },
    "poweredByLabel": "Powered by KaiMentors"
  }'::jsonb,
  '[
    {"key": "announcement", "label": "Website announcement", "type": "text", "default": ""},
    {"key": "whatsapp", "label": "WhatsApp number", "type": "text", "default": ""},
    {"key": "instagram", "label": "Instagram URL", "type": "url", "default": ""},
    {"key": "brokerLink", "label": "Broker signup link", "type": "url", "default": ""},
    {"key": "partnerCodeLocal", "label": "XM partner code", "type": "text", "default": "PASSII"}
  ]'::jsonb
)
on conflict (package_key, version)
do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  asset_base_path = excluded.asset_base_path,
  entry_page = excluded.entry_page,
  manifest = excluded.manifest,
  editable_schema = excluded.editable_schema,
  is_active = true;

insert into public.custom_site_route_rules (
  package_id,
  source_path,
  target_type,
  target_value,
  sort_order
)
select package.id, route.source_path, route.target_type, route.target_value, route.sort_order
from public.custom_site_packages package
cross join (
  values
    ('/login', 'kaimentors_route', '/login', 10),
    ('/academy', 'kaimentors_route', '/student', 20),
    ('/student', 'kaimentors_route', '/student', 30),
    ('/join-academy', 'kaimentors_route', '/join-academy', 40)
) as route(source_path, target_type, target_value, sort_order)
where package.package_key = 'passii'
  and package.version = 2
on conflict (package_id, source_path)
do update set
  target_type = excluded.target_type,
  target_value = excluded.target_value,
  sort_order = excluded.sort_order,
  is_active = true;

-- Point the PASSII portal (slug 'pasii') at version 2. Only an existing assignment to the
-- passii package is moved; other portals are untouched.
update public.custom_site_assignments assignment
set package_id = v2.id
from public.portals portal,
     public.custom_site_packages v2,
     public.custom_site_packages current_package
where portal.slug = 'pasii'
  and assignment.portal_id = portal.id
  and current_package.id = assignment.package_id
  and current_package.package_key = 'passii'
  and v2.package_key = 'passii'
  and v2.version = 2
  and assignment.package_id <> v2.id;
