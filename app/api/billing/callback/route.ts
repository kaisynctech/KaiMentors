import { NextResponse } from "next/server";
import { verifyTransaction } from "@/lib/paystack";
import { applyPlatformTransaction } from "@/lib/platform-billing-server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Paystack sends the mentor here after paying; we confirm with Paystack itself. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const reference = url.searchParams.get("reference") ?? url.searchParams.get("trxref");
  const back = (flag: string) =>
    NextResponse.redirect(new URL(`/dashboard/settings?tab=billing&payment=${flag}`, url.origin), 303);
  if (!reference || !/^[A-Za-z0-9.=-]{8,100}$/.test(reference)) return back("cancelled");

  const admin = createAdminClient();
  if (!admin) return back("pending");
  try {
    const verified = await verifyTransaction(reference);
    if (verified.ok && verified.data) {
      const result = await applyPlatformTransaction(admin, verified.data);
      if (result.outcome === "paid" || result.outcome === "already_done") return back("paid");
      if (result.outcome === "failed") return back("failed");
    }
  } catch {
    // The webhook will still record it.
  }
  return back("pending");
}
