import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActiveTraderId } from "@/lib/active-workspace";
import { duplicateAccountClosedNote } from "@/lib/duplicate-account-copy";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { findIdInUse, normalizeXmId } from "@/lib/xm-mentor-check";

const paramsSchema = z.object({ applicationId: z.string().uuid() });

/**
 * Mentor closes a student's extra account: one whose XM ID is already
 * verified on another account in the same academy. The verified account
 * keeps the ID; this one is rejected with a note that the ID is already
 * linked to another account.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ applicationId: string }> },
) {
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "This action is not configured." }, { status: 503 });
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

  const { data: application } = await supabase
    .from("student_applications")
    .select("id,status,review_version,trading_account_number,broker_account_identifier")
    .eq("id", params.data.applicationId)
    .eq("trader_id", traderId)
    .maybeSingle();
  if (!application) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }
  if (application.status === "verified" || application.status === "rejected") {
    return NextResponse.json(
      { error: "Only a waiting account can be closed as an extra account." },
      { status: 409 },
    );
  }

  const accountId = normalizeXmId(
    application.trading_account_number ?? application.broker_account_identifier,
  );
  const holder = accountId
    ? await findIdInUse(admin, {
        traderId,
        accountId,
        excludeApplicationId: application.id,
      })
    : null;
  if (!holder || holder.status !== "verified") {
    return NextResponse.json(
      { error: "No verified account in this academy uses this XM ID." },
      { status: 409 },
    );
  }

  const note = duplicateAccountClosedNote();
  const { error } = await supabase.rpc("review_student_applications", {
    target_application_ids: [application.id],
    target_expected_versions: [application.review_version ?? 0],
    target_status: "rejected",
    target_reason: note,
  });
  if (error) {
    return NextResponse.json(
      { error: "The account could not be closed. Refresh and try again." },
      { status: 409 },
    );
  }

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: user.id,
    action: "student.verification.duplicate_account_closed",
    entity_type: "student_applications",
    entity_id: application.id,
    metadata: { accountId, keptApplicationId: holder.applicationId },
  });

  return NextResponse.json({ closed: true, note, keptName: holder.name });
}
