import { NextResponse } from "next/server";
import { verifyTransaction } from "@/lib/paystack";
import { applyPaystackTransaction } from "@/lib/subscription-billing";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStudentAcademyContext } from "@/lib/student-routing";

/**
 * Paystack sends the student here after checkout (?reference=...). The query
 * string is never trusted: we ask Paystack itself whether the reference was
 * paid, then send the student back to their academy dashboard.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const portalSlug = url.searchParams.get("portal");
  const reference = url.searchParams.get("reference") ?? url.searchParams.get("trxref");
  const academy = await getStudentAcademyContext(portalSlug);
  const dashboardPath = `${academy.basePath}${academy.querySuffix}`;
  const join = dashboardPath.includes("?") ? "&" : "?";
  const back = (flag: string) => NextResponse.redirect(new URL(`${dashboardPath}${join}${flag}`, url.origin), 303);

  if (url.searchParams.get("cancelled") === "1" || !reference || !/^[A-Za-z0-9.=-]{8,100}$/.test(reference)) {
    return back("cancelled=1");
  }

  const admin = createAdminClient();
  if (!admin) return back("subscribed=1");

  try {
    const verified = await verifyTransaction(reference);
    if (verified.ok && verified.data) {
      const result = await applyPaystackTransaction(admin, verified.data);
      if (result.outcome === "failed") return back("payment_failed=1");
    }
  } catch (error) {
    // The webhook will still record it; the dashboard polls for the result.
    console.warn("[paystack] callback verify failed", error instanceof Error ? error.message : error);
  }
  return back("subscribed=1");
}
