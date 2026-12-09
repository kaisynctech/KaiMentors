import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import {
  isPlatformHostname,
  normalizeRequestHostname,
} from "@/lib/domains/hostnames";

/**
 * The academy (trader) a mentor is working in for this request.
 *
 * Every mentor API route must act on this academy and nothing else, so a
 * mentor who belongs to several academies never reads or writes another
 * academy's data. It resolves exactly like getMentorWorkspace(), so an action
 * always lands in the academy the dashboard is showing:
 *
 * - Custom domain: the academy that owns the domain. The user must be a member
 *   of it, otherwise null (no fallback to another academy).
 * - Platform domain: the km_workspace cookie when it names one of the user's
 *   academies, otherwise the user's first academy.
 */
export async function resolveActiveTraderId(
  supabase: SupabaseClient,
  userId: string,
): Promise<string | null> {
  const headersList = await headers();
  const hostname = normalizeRequestHostname(
    headersList.get("x-forwarded-host") ?? headersList.get("host") ?? "",
  );

  if (hostname !== "" && !isPlatformHostname(hostname)) {
    const { data: domainRow } = await supabase
      .from("website_domains")
      .select("trader_id")
      .eq("hostname", hostname)
      .eq("status", "active")
      .maybeSingle();
    if (!domainRow?.trader_id) return null;

    const { data: memberRow } = await supabase
      .from("trader_members")
      .select("trader_id")
      .eq("user_id", userId)
      .eq("trader_id", domainRow.trader_id)
      .maybeSingle();
    return memberRow?.trader_id ?? null;
  }

  const { data: memberships } = await supabase
    .from("trader_members")
    .select("trader_id")
    .eq("user_id", userId)
    .order("created_at");
  if (!memberships?.length) return null;

  const cookieValue = (await cookies()).get("km_workspace")?.value ?? null;
  const active =
    (cookieValue
      ? memberships.find((m) => m.trader_id === cookieValue)
      : null) ?? memberships[0];
  return active.trader_id;
}
