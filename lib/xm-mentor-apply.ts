import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { XmCheckResult } from "@/lib/xm-mentor-check";

export const REVIEWABLE_FOR_XM = ["pending", "manual_review", "needs_more_information"];

/**
 * After a mentor's XM check matched: store the ID on the application and
 * verify it through the same review RPC as the Approve button (which checks
 * the mentor belongs to this academy and the row hasn't changed).
 */
export async function approveWithCheckedId(params: {
  admin: SupabaseClient;
  userClient: SupabaseClient;
  actorUserId: string;
  traderId: string;
  application: { id: string; review_version: number | null };
  check: XmCheckResult;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { admin, userClient, traderId, application, check } = params;
  if (check.outcome !== "under_academy" || !check.accountId) {
    return { ok: false, error: "Only an ID that XM confirms under this academy can be approved here." };
  }

  const { error: idError } = await admin
    .from("student_applications")
    .update({
      trading_account_number: check.accountId,
      broker_account_identifier: check.accountId,
      trader_broker_account_id: check.connectionId,
      broker_verified: true,
      broker_verified_at: new Date().toISOString(),
    })
    .eq("id", application.id)
    .eq("trader_id", traderId);
  if (idError) return { ok: false, error: "The ID could not be saved." };

  const { error } = await userClient.rpc("review_student_applications", {
    target_application_ids: [application.id],
    target_expected_versions: [application.review_version ?? 0],
    target_status: "verified",
    target_reason: null,
  });
  if (error) {
    return {
      ok: false,
      error:
        error.code === "23505"
          ? "Another student in this academy is already verified with this ID."
          : "The student could not be approved. Refresh and try again.",
    };
  }

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: params.actorUserId,
    action: "student.verification.mentor_xm_check",
    entity_type: "student_applications",
    entity_id: application.id,
    metadata: { code: check.code, connectionId: check.connectionId },
  });
  return { ok: true };
}
