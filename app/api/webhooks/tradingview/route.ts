import { NextResponse } from "next/server";
import { TRADINGVIEW_MAX_BODY_BYTES, parseTradingViewAlert } from "@/lib/tradingview-alert";
import { receiveTradingViewAlert } from "@/lib/tradingview-server";

export const dynamic = "force-dynamic";

/**
 * TradingView webhook receiver. TradingView posts the alert message as the body;
 * the secret (in the message, or in the URL as ?secret=) decides which academy
 * the alert belongs to.
 */
export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > TRADINGVIEW_MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "The alert message is too long." }, { status: 413 });
  }
  const raw = await request.text().catch(() => "");
  const urlSecret = new URL(request.url).searchParams.get("secret");
  const parsed = parseTradingViewAlert(raw, urlSecret);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  }

  const outcome = await receiveTradingViewAlert(parsed.alert);
  if (outcome.status === "unauthorized") {
    return NextResponse.json({ ok: false, error: "That secret is not valid." }, { status: 401 });
  }
  if (outcome.status === "failed") {
    return NextResponse.json({ ok: false, status: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, status: outcome.status });
}

export function GET() {
  return NextResponse.json({ ok: true, info: "Send TradingView alerts here with POST." });
}
