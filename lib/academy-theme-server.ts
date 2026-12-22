import "server-only";
import { unstable_cache } from "next/cache";
import { normaliseTheme, type AcademyTheme } from "@/lib/academy-theme";
import { isPlatformHostname } from "@/lib/domains/hostnames";
import { createAdminClient } from "@/lib/supabase/admin";

export function academyThemeTag(traderId: string) {
  return `academy-theme:${traderId}`;
}

/** The academy's saved theme, or null for the standard look. Cached for 5 minutes, cleared on save. */
export async function getAcademyTheme(traderId: string): Promise<AcademyTheme | null> {
  return unstable_cache(
    async () => {
      const admin = createAdminClient();
      if (!admin) return null;
      const { data } = await admin.from("academy_themes").select("theme").eq("trader_id", traderId).maybeSingle();
      return normaliseTheme(data?.theme ?? null);
    },
    ["academy-theme", traderId],
    { revalidate: 300, tags: [academyThemeTag(traderId)] },
  )();
}

/** The academy behind an academy's own domain, if this request came in on one. */
export async function themedTraderForHost(host: string | null): Promise<string | null> {
  const hostname = (host ?? "").split(":")[0].toLowerCase();
  if (!hostname || isPlatformHostname(hostname)) return null;
  return unstable_cache(
    async () => {
      const admin = createAdminClient();
      if (!admin) return null;
      const { data, error } = await admin.rpc("resolve_public_website_domain", { target_hostname: hostname });
      if (error) return null;
      const row = (Array.isArray(data) ? data[0] : data) as { trader_id?: string } | null | undefined;
      return row?.trader_id ?? null;
    },
    ["academy-domain", hostname],
    { revalidate: 300 },
  )().catch(() => null);
}

/** The academy behind a /portal/<slug> address. Slugs are checked before any lookup. */
export async function traderForPortalSlug(slug: string): Promise<string | null> {
  const clean = slug.toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean) || clean.length > 80) return null;
  return unstable_cache(
    async () => {
      const admin = createAdminClient();
      if (!admin) return null;
      const { data } = await admin.from("portals").select("trader_id").eq("slug", clean).maybeSingle();
      return (data?.trader_id as string | undefined) ?? null;
    },
    ["academy-portal", clean],
    { revalidate: 300 },
  )().catch(() => null);
}
