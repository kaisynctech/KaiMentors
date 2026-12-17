import { NextResponse } from "next/server";
import { isValidWebhookSignature, verifyTransaction } from "@/lib/paystack";
import { applyCheckFeeTransaction } from "@/lib/academy-payouts-server";
import { applyPlatformTransaction } from "@/lib/platform-billing-server";
import { applyPaystackTransaction } from "@/lib/subscription-billing";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Paystack webhook. Trust comes from the HMAC signature, and even then we
 * re-check the charge with Paystack's verify API before recording it.
 * Always answers 200 once the signature is valid, so Paystack doesn't retry
 * something that will never change.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (!isValidWebhookSignature(raw, request.headers.get("x-paystack-signature"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let event: { event?: string; data?: { reference?: string } };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ received: true });
  }

  const reference = event.data?.reference;
  if ((event.event === "charge.success" || event.event === "charge.failed") && reference) {
    const admin = createAdminClient();
    if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
    const verified = await verifyTransaction(reference);
    if (!verified.ok || !verified.data) {
      // Let Paystack retry later.
      return NextResponse.json({ error: "verify failed" }, { status: 502 });
    }
    const result = await applyPaystackTransaction(admin, verified.data);
    if (result.outcome !== "not_ours") {
      console.info("[paystack] webhook", { reference, outcome: result.outcome });
    } else {
      // Not a plan payment: maybe a mentor's R10 bank-check fee.
      const fee = await applyCheckFeeTransaction(admin, verified.data);
      if (fee !== "not_ours") {
        console.info("[paystack] webhook check fee", { reference, outcome: fee });
      } else {
        // Or the academy's own KaiMentors monthly fee.
        const platform = await applyPlatformTransaction(admin, verified.data);
        if (platform.outcome !== "not_ours") console.info("[paystack] webhook platform fee", { reference, outcome: platform.outcome });
      }
    }
  }

  return NextResponse.json({ received: true });
}
