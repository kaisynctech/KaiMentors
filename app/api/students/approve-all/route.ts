import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActiveTraderId } from "@/lib/active-workspace";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadXmConnection } from "@/lib/xm-mentor-check";

export const maxDuration = 60;

/** Statuses the review RPC can approve that are waiting on the mentor. */
const WAITING = ["pending", "manual_review"];
const RPC_BATCH = 100;

const bodySchema = z.object({ confirm: z.boolean().default(false) });

function normalizeId(value: string | null | undefined) {
  const id = (value ?? "").replace(/\s+/g, "").replace(/^#/, "").toLowerCase();
  return id || null;
}

type Row = {
  id: string;
  status: string;
  review_version: number;
  full_name: string | null;
  trading_account_number: string | null;
  broker_account_identifier: string | null;
  broker_verified: boolean | null;
};

/**
 * "Approve all waiting students" for academies that check students by hand
 * (no XM connection). Without confirm it only lists who would be approved
 * and who is held back; with confirm it approves that list through the same
 * review RPC the Approve button uses. A student whose account ID is already
 * verified on another account in this academy (or on an earlier waiting
 * student) is never approved here: two students can't share one ID.
 */
export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "Student review is not configured." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const traderId = await resolveActiveTraderId(supabase, user.id);
  if (!traderId) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 403 });
  }

  // Academies with XM checking use "Check all students with XM" instead, so
  // nobody gets approved without XM confirming them.
  if (await loadXmConnection(admin, traderId)) {
    return NextResponse.json(
      { error: "This academy checks students with XM. Use “Check all students with XM”." },
      { status: 409 },
    );
  }

  const { data, error } = await supabase
    .from("student_applications")
    .select(
      "id,status,review_version,full_name,trading_account_number,broker_account_identifier,broker_verified",
    )
    .eq("trader_id", traderId)
    .neq("status", "rejected")
    .order("submitted_at", { ascending: true })
    .order("id");
  if (error) {
    return NextResponse.json({ error: "Students could not be loaded." }, { status: 500 });
  }

  const rows = (data ?? []) as Row[];
  const taken = new Set<string>();
  for (const row of rows) {
    if (row.status !== "verified" && !row.broker_verified) continue;
    for (const value of [row.trading_account_number, row.broker_account_identifier]) {
      const id = normalizeId(value);
      if (id) taken.add(id);
    }
  }

  const toApprove: Row[] = [];
  const heldBack: Array<{ applicationId: string; name: string; accountId: string }> = [];
  for (const row of rows) {
    if (!WAITING.includes(row.status)) continue;
    const display =
      (row.trading_account_number ?? "").trim() ||
      (row.broker_account_identifier ?? "").trim();
    const ids = [row.trading_account_number, row.broker_account_identifier]
      .map(normalizeId)
      .filter((id): id is string => Boolean(id));
    if (ids.some((id) => taken.has(id))) {
      heldBack.push({ applicationId: row.id, name: row.full_name ?? "Student", accountId: display });
      continue;
    }
    ids.forEach((id) => taken.add(id));
    toApprove.push(row);
  }

  const summary = {
    toApprove: toApprove.map((row) => ({
      applicationId: row.id,
      name: row.full_name ?? "Student",
      accountId:
        (row.trading_account_number ?? "").trim() ||
        (row.broker_account_identifier ?? "").trim() ||
        null,
    })),
    heldBack,
  };

  if (!body.data.confirm) {
    return NextResponse.json({ ...summary, approvedCount: 0 });
  }

  let approvedCount = 0;
  for (let i = 0; i < toApprove.length; i += RPC_BATCH) {
    const batch = toApprove.slice(i, i + RPC_BATCH);
    const { error: reviewError } = await supabase.rpc("review_student_applications", {
      target_application_ids: batch.map((row) => row.id),
      target_expected_versions: batch.map((row) => row.review_version),
      target_status: "verified",
      target_reason: null,
    });
    if (reviewError) {
      const stale = reviewError.message.toLowerCase().includes("changed; refresh");
      return NextResponse.json(
        {
          ...summary,
          approvedCount,
          error: stale
            ? `${approvedCount} approved. Some students changed while this ran. Refresh and run it again.`
            : `${approvedCount} approved. The rest could not be approved.`,
        },
        { status: 409 },
      );
    }
    approvedCount += batch.length;
  }

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: user.id,
    actor_role: "trader",
    action: "student.verification.bulk_approved",
    entity_type: "student_applications",
    entity_id: null,
    metadata: {
      approved_count: approvedCount,
      held_back_count: heldBack.length,
      application_ids: toApprove.map((row) => row.id),
    },
  });

  return NextResponse.json({ ...summary, approvedCount });
}
