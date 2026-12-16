import { NextResponse } from "next/server";
import { z } from "zod";
import { PLAN_COLUMNS, toAcademyPlan, type PlanRow } from "@/lib/academy-plans-server";
import { MAX_ACTIVE_PLANS, MAX_PLAN_CENTS, MAX_TRIAL_DAYS, MIN_PLAN_CENTS, planSlug } from "@/lib/academy-plans";
import { isSuperAdminUser } from "@/lib/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

const fields = {
  name: z.string().trim().min(1, "Give the plan a name.").max(60, "Keep the name under 60 characters."),
  description: z.string().trim().max(500, "Keep the description under 500 characters."),
  highlights: z
    .array(z.string().trim().min(1).max(120, "Keep each highlight under 120 characters."))
    .max(10, "Use at most 10 highlights."),
  amountCents: z
    .number()
    .int()
    .min(MIN_PLAN_CENTS, "The price must be at least R10.")
    .max(MAX_PLAN_CENTS, "The price is too high."),
  interval: z.enum(["month", "year"]),
  popular: z.boolean(),
  trialDays: z.number().int().min(0).max(MAX_TRIAL_DAYS, `A free trial can be up to ${MAX_TRIAL_DAYS} days.`),
};

const createSchema = z.object(fields);
const updateSchema = z.object({ id: z.string().uuid(), active: z.boolean().optional() }).extend(
  Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, schema.optional()])) as {
    [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]>;
  },
);

async function authorise() {
  const workspace = await getMentorWorkspace();
  if (!workspace) return { error: fail("Please sign in again.", 401) } as const;
  const superAdmin = await isSuperAdminUser();
  if (workspace.role !== "owner" && !superAdmin) {
    return { error: fail("Only the academy owner can change plans.", 403) } as const;
  }
  const admin = createAdminClient();
  if (!admin) return { error: fail("Service not available.", 503) } as const;
  return { workspace, superAdmin, admin } as const;
}

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the plan details.";
}

/** Creates a plan for the academy being worked in. */
export async function POST(request: Request) {
  const auth = await authorise();
  if ("error" in auth) return auth.error;
  const { workspace, superAdmin, admin } = auth;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const input = parsed.data;

  const { data: existing } = await admin
    .from("student_subscription_plans")
    .select("slug,is_active,sort_order")
    .eq("portal_id", workspace.portal.id);
  const rows = existing ?? [];
  if (rows.filter((row) => row.is_active).length >= MAX_ACTIVE_PLANS) {
    return fail(`You can have up to ${MAX_ACTIVE_PLANS} plans. Archive one first.`);
  }
  if (input.popular) {
    await admin.from("student_subscription_plans").update({ is_popular: false }).eq("portal_id", workspace.portal.id);
  }

  const { data, error } = await admin
    .from("student_subscription_plans")
    .insert({
      trader_id: workspace.traderId,
      portal_id: workspace.portal.id,
      name: input.name,
      slug: planSlug(input.name, rows.map((row) => row.slug)),
      description: input.description,
      highlights: input.highlights,
      amount_cents: input.amountCents,
      currency: "ZAR",
      billing_interval: input.interval,
      is_popular: input.popular,
      trial_days: input.trialDays,
      is_active: true,
      sort_order: Math.max(0, ...rows.map((row) => row.sort_order ?? 0)) + 1,
    })
    .select(PLAN_COLUMNS)
    .single();
  if (error || !data) return fail("The plan could not be saved. Try again.", 500);

  await admin.from("audit_logs").insert({
    trader_id: workspace.traderId,
    actor_user_id: workspace.user.id,
    actor_role: superAdmin ? "super_admin" : "trader",
    action: "subscriptions.plan.created",
    entity_type: "student_subscription_plans",
    entity_id: data.id,
    metadata: { name: input.name, amount_cents: input.amountCents, interval: input.interval },
  });
  return NextResponse.json({ ok: true, plan: { ...toAcademyPlan(data as PlanRow), rowId: data.id } });
}

/**
 * Edits a plan, or archives / restores it. A new price only applies to new
 * subscribers: everyone already on the plan keeps paying what they signed up for.
 */
export async function PATCH(request: Request) {
  const auth = await authorise();
  if ("error" in auth) return auth.error;
  const { workspace, superAdmin, admin } = auth;
  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const input = parsed.data;

  const { data: current } = await admin
    .from("student_subscription_plans")
    .select("id,is_active")
    .eq("id", input.id)
    .eq("portal_id", workspace.portal.id)
    .eq("trader_id", workspace.traderId)
    .maybeSingle();
  if (!current) return fail("Plan not found in this academy.", 404);

  if (input.active === true && !current.is_active) {
    const { count } = await admin
      .from("student_subscription_plans")
      .select("id", { count: "exact", head: true })
      .eq("portal_id", workspace.portal.id)
      .eq("is_active", true);
    if ((count ?? 0) >= MAX_ACTIVE_PLANS) return fail(`You can have up to ${MAX_ACTIVE_PLANS} plans. Archive one first.`);
  }
  if (input.popular) {
    await admin
      .from("student_subscription_plans")
      .update({ is_popular: false })
      .eq("portal_id", workspace.portal.id)
      .neq("id", input.id);
  }

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.highlights !== undefined) patch.highlights = input.highlights;
  if (input.amountCents !== undefined) patch.amount_cents = input.amountCents;
  if (input.interval !== undefined) patch.billing_interval = input.interval;
  if (input.popular !== undefined) patch.is_popular = input.popular;
  if (input.trialDays !== undefined) patch.trial_days = input.trialDays;
  if (input.active !== undefined) {
    patch.is_active = input.active;
    if (!input.active) patch.is_popular = false;
  }
  if (Object.keys(patch).length === 0) return fail("Nothing to change.");

  const { data, error } = await admin
    .from("student_subscription_plans")
    .update(patch)
    .eq("id", input.id)
    .eq("portal_id", workspace.portal.id)
    .select(PLAN_COLUMNS)
    .single();
  if (error || !data) return fail("The plan could not be saved. Try again.", 500);

  await admin.from("audit_logs").insert({
    trader_id: workspace.traderId,
    actor_user_id: workspace.user.id,
    actor_role: superAdmin ? "super_admin" : "trader",
    action:
      input.active === false
        ? "subscriptions.plan.archived"
        : input.active === true
          ? "subscriptions.plan.restored"
          : "subscriptions.plan.updated",
    entity_type: "student_subscription_plans",
    entity_id: input.id,
    metadata: patch,
  });
  return NextResponse.json({ ok: true, plan: { ...toAcademyPlan(data as PlanRow), rowId: data.id } });
}
