import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/**
 * Subscription academies: the student's EFT proof of payment that the mentor
 * has not acted on yet (sent after their latest plan was switched on).
 */
export async function loadPaymentProofWaiting(
  admin: Admin,
  params: { applicationId: string; traderId: string; userId: string; portalId: string },
): Promise<{ planId: string | null; sentAt: string } | null> {
  const { data: proof } = await admin
    .from("student_applications")
    .select("payment_proof_plan_id,payment_proof_at")
    .eq("id", params.applicationId)
    .eq("trader_id", params.traderId)
    .eq("student_user_id", params.userId)
    .maybeSingle();
  if (!proof?.payment_proof_at) return null;

  const { data: latestPlan } = await admin
    .from("student_subscriptions")
    .select("created_at")
    .eq("trader_id", params.traderId)
    .eq("student_user_id", params.userId)
    .eq("portal_id", params.portalId)
    .neq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (
    latestPlan &&
    new Date(proof.payment_proof_at).getTime() <= new Date(latestPlan.created_at).getTime()
  ) {
    return null;
  }
  return { planId: proof.payment_proof_plan_id ?? null, sentAt: proof.payment_proof_at };
}
