import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AcademyPlan } from "./academy-plans";

export const PLAN_COLUMNS =
  "id,trader_id,portal_id,slug,name,description,amount_cents,currency,billing_interval,highlights,is_popular,is_active,sort_order,trial_days";

export interface PlanRow {
  id: string;
  trader_id: string;
  portal_id: string;
  slug: string;
  name: string;
  description: string | null;
  amount_cents: number;
  currency: string;
  billing_interval: string;
  highlights: string[] | null;
  is_popular: boolean;
  is_active: boolean;
  sort_order: number;
  trial_days: number | null;
}

export function toAcademyPlan(row: PlanRow): AcademyPlan {
  return {
    id: row.slug,
    label: row.name,
    amountCents: row.amount_cents,
    interval: row.billing_interval === "year" ? "year" : "month",
    description: row.description ?? "",
    features: row.highlights ?? [],
    popular: row.is_popular,
    active: row.is_active,
    trialDays: row.trial_days ?? 0,
  };
}

/** An academy's plans in display order. Archived plans only when asked for. */
export async function getAcademyPlans(
  client: SupabaseClient,
  portalId: string,
  options: { includeArchived?: boolean } = {},
): Promise<AcademyPlan[]> {
  let query = client
    .from("student_subscription_plans")
    .select(PLAN_COLUMNS)
    .eq("portal_id", portalId)
    .order("sort_order")
    .order("created_at");
  if (!options.includeArchived) query = query.eq("is_active", true);
  const { data } = await query.abortSignal(AbortSignal.timeout(10000));
  return ((data ?? []) as PlanRow[]).map(toAcademyPlan);
}

/** One plan a student can buy right now, by its slug. */
export async function getActivePlan(
  client: SupabaseClient,
  portalId: string,
  planId: string,
): Promise<AcademyPlan | null> {
  const { data } = await client
    .from("student_subscription_plans")
    .select(PLAN_COLUMNS)
    .eq("portal_id", portalId)
    .eq("slug", planId)
    .eq("is_active", true)
    .abortSignal(AbortSignal.timeout(10000))
    .maybeSingle();
  return data ? toAcademyPlan(data as PlanRow) : null;
}
