import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActiveTraderId } from "@/lib/active-workspace";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { approveWithCheckedId, REVIEWABLE_FOR_XM } from "@/lib/xm-mentor-apply";
import {
  checkXmIdForAcademy,
  loadXmConnection,
  type XmCheckResult,
} from "@/lib/xm-mentor-check";

export const maxDuration = 60;

const BATCH = 15;
const CONCURRENCY = 5;

const bodySchema = z.object({ offset: z.number().int().min(0).default(0) });

/**
 * "Check all students with XM", one batch per call so the page can show
 * progress. Students waiting for review whose ID XM confirms under this
 * academy (and no one else uses) are approved, exactly as the automatic
 * check would. Everyone else is only reported; nothing else changes.
 */
export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "XM checks are not configured." }, { status: 503 });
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

  const { data: rows, count } = await supabase
    .from("student_applications")
    .select(
      "id,status,review_version,full_name,trading_account_number,broker_account_identifier",
      { count: "exact" },
    )
    .eq("trader_id", traderId)
    .neq("status", "rejected")
    .order("submitted_at", { ascending: false })
    .order("id")
    .range(body.data.offset, body.data.offset + BATCH - 1);

  const connection = await loadXmConnection(admin, traderId);
  if (!connection) {
    return NextResponse.json(
      { error: "This academy has no XM connection to check against." },
      { status: 409 },
    );
  }

  const applications = rows ?? [];
  const results: Array<{
    applicationId: string;
    name: string;
    statusBefore: string;
    check: XmCheckResult;
    approved: boolean;
  }> = [];

  for (let i = 0; i < applications.length; i += CONCURRENCY) {
    const slice = applications.slice(i, i + CONCURRENCY);
    const checked = await Promise.all(
      slice.map(async (application) => {
        const check = await checkXmIdForAcademy(admin, {
          traderId,
          applicationId: application.id,
          accountId:
            application.trading_account_number ||
            application.broker_account_identifier ||
            null,
          connection,
        });
        let approved = false;
        if (
          check.outcome === "under_academy" &&
          REVIEWABLE_FOR_XM.includes(application.status)
        ) {
          const result = await approveWithCheckedId({
            admin,
            userClient: supabase,
            actorUserId: user.id,
            traderId,
            application,
            check,
          });
          approved = result.ok;
        }
        return {
          applicationId: application.id,
          name: application.full_name ?? "Student",
          statusBefore: application.status,
          check,
          approved,
        };
      }),
    );
    results.push(...checked);
  }

  const nextOffset = body.data.offset + applications.length;
  return NextResponse.json({
    results,
    total: count ?? nextOffset,
    nextOffset: applications.length < BATCH ? null : nextOffset,
  });
}
