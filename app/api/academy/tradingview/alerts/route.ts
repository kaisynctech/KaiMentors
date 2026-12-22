import { NextResponse } from "next/server";
import { storageSymbol } from "@/lib/chart-markets";
import { requireChartViewer } from "@/lib/student-chart-access";
import { createAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "private, no-store" };

/**
 * TradingView signals for one market, for the live chart. Students see only
 * signals that were sent to them; the academy's mentors also see test ones.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const traderId = url.searchParams.get("traderId") ?? "";
  const symbol = storageSymbol(url.searchParams.get("symbol") ?? "XAUUSD");
  if (!symbol) return NextResponse.json({ error: "Choose a market." }, { status: 400 });

  const access = await requireChartViewer(traderId);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ alerts: [] }, { headers });

  const statuses = access.role === "mentor" ? ["posted", "logged"] : ["posted"];
  const { data, error } = await admin
    .from("tradingview_alerts")
    .select("id,received_at,symbol,direction,price,stop,target,is_test,status")
    .eq("trader_id", access.traderId)
    .in("status", statuses)
    .order("received_at", { ascending: false })
    .limit(300);
  if (error) return NextResponse.json({ error: "Could not load the signals." }, { status: 500 });

  const alerts = (data ?? [])
    .filter((row) => storageSymbol(String(row.symbol).replace(/^[A-Z]+:/, "")) === symbol)
    .map((row) => ({
      id: row.id as string,
      at: Math.floor(Date.parse(row.received_at as string) / 1000),
      direction: row.direction as "buy" | "sell" | "close",
      price: row.price === null ? null : Number(row.price),
      stop: row.stop === null ? null : Number(row.stop),
      target: row.target === null ? null : Number(row.target),
      test: Boolean(row.is_test) || row.status !== "posted",
    }))
    .reverse();
  return NextResponse.json({ symbol, alerts }, { headers });
}
