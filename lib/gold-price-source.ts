import "server-only";
import {
  oandaGoldRequest,
  parseOandaCandles,
  parseYahooGoldChart,
  yahooGoldRequest,
  type GoldCandle,
  type GoldChartInterval,
} from "@/lib/gold-candles";

/**
 * Gold candles. OANDA spot (what the academies trade on) when an OANDA API
 * token is set in OANDA_API_TOKEN; otherwise COMEX futures from Yahoo.
 */
export async function fetchGoldCandles(
  interval: GoldChartInterval,
): Promise<{ candles: GoldCandle[]; source: "oanda" | "yahoo" }> {
  const token = process.env.OANDA_API_TOKEN?.trim();
  if (token) {
    const host = process.env.OANDA_API_ENV === "live" ? "api-fxtrade.oanda.com" : "api-fxpractice.oanda.com";
    const query = oandaGoldRequest(interval);
    try {
      const response = await fetch(
        `https://${host}/v3/instruments/XAU_USD/candles?price=M&granularity=${query.granularity}&count=${query.count}`,
        { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, cache: "no-store" },
      );
      const candles = parseOandaCandles(await response.json().catch(() => null));
      if (response.ok && candles.length > 0) return { candles, source: "oanda" };
      console.warn("[gold] OANDA candles failed", response.status);
    } catch (error) {
      console.warn("[gold] OANDA candles failed", error instanceof Error ? error.message : error);
    }
  }
  const query = yahooGoldRequest(interval);
  const response = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${query.interval}&range=${query.range}`,
    { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" } },
  );
  const candles = response.ok ? parseYahooGoldChart(await response.json().catch(() => null)) : [];
  return { candles, source: "yahoo" };
}
