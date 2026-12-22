/**
 * Broker price feeds a mentor can pick for the live chart. Each one was
 * checked on TradingView's chart for gold, silver and the major pairs.
 * (FXCM, Exness and Vantage don't list XAUUSD there, so they are left out.)
 */
export const CHART_FEEDS = [
  { id: "OANDA", label: "OANDA" },
  { id: "PEPPERSTONE", label: "Pepperstone" },
  { id: "ICMARKETS", label: "IC Markets" },
  { id: "FOREXCOM", label: "FOREX.com" },
  { id: "FPMARKETS", label: "FP Markets" },
  { id: "EIGHTCAP", label: "Eightcap" },
] as const;

export type ChartFeed = (typeof CHART_FEEDS)[number]["id"];

export const DEFAULT_CHART_FEED: ChartFeed = "OANDA";

/** Markets every listed feed carries under the same name. */
const BROKER_MARKETS = new Set(["XAUUSD", "XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "USDCAD"]);

export function isChartFeed(value: unknown): value is ChartFeed {
  return typeof value === "string" && CHART_FEEDS.some((feed) => feed.id === value);
}

export function chartFeedLabel(feed: ChartFeed): string {
  return CHART_FEEDS.find((item) => item.id === feed)?.label ?? feed;
}

/** The TradingView symbol for this market on this feed, or null if the feed doesn't cover it. */
export function tradingViewSymbol(feed: ChartFeed, symbol: string): string | null {
  return BROKER_MARKETS.has(symbol) ? `${feed}:${symbol}` : null;
}
