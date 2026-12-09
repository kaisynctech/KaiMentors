import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActiveTraderId } from "@/lib/active-workspace";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { approveWithCheckedId, REVIEWABLE_FOR_XM } from "@/lib/xm-mentor-apply";
import { checkXmIdForAcademy, loadXmConnection } from "@/lib/xm-mentor-check";

const paramsSchema = z.object({ applicationId: z.string().uuid() });
const bodySchema = z.object({
  accountId: z.string().trim().max(40).optional(),
  approve: z.boolean().optional(),
});

/** Mentor checks an XM ID for one student; optionally approves on a match. */
export async function POST(
  request: Request,
  context: { params: Promise<{ applicationId: string }> },
) {
  const params = paramsSchema.safeParse(await context.params);
  const body = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!params.success || !body.success) {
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

  // Read through the mentor's own client: RLS plus the academy filter.
  const { data: application } = await supabase
    .from("student_applications")
    .select("id,status,review_version,trading_account_number,broker_account_identifier")
    .eq("id", params.data.applicationId)
    .eq("trader_id", traderId)
    .maybeSingle();
  if (!application) {
    return NextResponse.json({ error: "Student not found." }, { status: 404 });
  }

  const accountId =
    body.data.accountId ||
    application.trading_account_number ||
    application.broker_account_identifier ||
    null;

  const check = await checkXmIdForAcademy(admin, {
    traderId,
    applicationId: application.id,
    accountId,
    connection: await loadXmConnection(admin, traderId),
  });

  let approved = false;
  let approveError: string | null = null;
  if (body.data.approve) {
    if (!REVIEWABLE_FOR_XM.includes(application.status)) {
      approveError = "This student is not waiting for review.";
    } else {
      const result = await approveWithCheckedId({
        admin,
        userClient: supabase,
        actorUserId: user.id,
        traderId,
        application,
        check,
      });
      approved = result.ok;
      if (!result.ok) approveError = result.error;
    }
  }

  return NextResponse.json({ check, approved, approveError });
}
