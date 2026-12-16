import { NextResponse } from "next/server";
import { applyCheckFeeTransaction } from "@/lib/academy-payouts-server";
import { verifyTransaction } from "@/lib/paystack";
import { createAdminClient } from "@/lib/supabase/admin";

/** Paystack sends the mentor here after paying the R10; we confirm it with Paystack itself. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const reference = url.searchParams.get("reference") ?? url.searchParams.get("trxref");
  const back = (flag: string) => NextResponse.redirect(new URL(`/dashboard/subscriptions?view=payouts&check_fee=${flag}`, url.origin), 303);
  if (!reference || !/^[A-Za-z0-9.=-]{8,100}$/.test(reference)) return back("cancelled");

  const admin = createAdminClient();
  if (!admin) return back("pending");
  try {
    const verified = await verifyTransaction(reference);
    if (verified.ok && verified.data) {
      const outcome = await applyCheckFeeTransaction(admin, verified.data);
      if (outcome === "paid" || outcome === "already_done") return back("paid");
      if (outcome === "failed") return back("failed");
    }
  } catch {
    // The webhook will still record it.
  }
  return back("pending");
}
