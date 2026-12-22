export type GoldCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export const GOLD_CHART_INTERVALS = ["15", "60", "D"] as const;
export type GoldChartInterval = (typeof GOLD_CHART_INTERVALS)[number];

export function isGoldChartInterval(value: string): value is GoldChartInterval {
  return (GOLD_CHART_INTERVALS as readonly string[]).includes(value);
}

export function yahooGoldRequest(interval: GoldChartInterval) {
  if (interval === "15") return { interval: "15m", range: "5d" };
  if (interval === "60") return { interval: "60m", range: "1mo" };
  return { interval: "1d", range: "1y" };
}

export function parseYahooGoldChart(payload: unknown): GoldCandle[] {
  if (!payload || typeof payload !== "object") return [];
  const result = (payload as { chart?: { result?: unknown[] } }).chart?.result?.[0];
  if (!result || typeof result !== "object") return [];
  const row = result as {
    timestamp?: unknown[];
    indicators?: { quote?: Array<Record<string, unknown[] | undefined>> };
  };
  const times = row.timestamp;
  const quote = row.indicators?.quote?.[0];
  if (!Array.isArray(times) || !quote) return [];

  const candles: GoldCandle[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const time = times[index];
    const open = quote.open?.[index];
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    if (
      typeof time !== "number" ||
      typeof open !== "number" ||
      typeof high !== "number" ||
      typeof low !== "number" ||
      typeof close !== "number"
    ) {
      continue;
    }
    candles.push({ time, open, high, low, close });
  }
  return candles;
}

/** OANDA's candle size and how many to ask for, per chart interval. */
export function oandaGoldRequest(interval: GoldChartInterval) {
  if (interval === "15") return { granularity: "M15", count: 480 };
  if (interval === "60") return { granularity: "H1", count: 500 };
  return { granularity: "D", count: 365 };
}

/** OANDA v20 /instruments/XAU_USD/candles (price=M), mid prices. */
export function parseOandaCandles(payload: unknown): GoldCandle[] {
  if (!payload || typeof payload !== "object") return [];
  const rows = (payload as { candles?: unknown[] }).candles;
  if (!Array.isArray(rows)) return [];
  const candles: GoldCandle[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as { time?: unknown; mid?: Record<string, unknown> };
    const time = typeof item.time === "string" ? Date.parse(item.time) : NaN;
    const mid = item.mid ?? {};
    const open = Number(mid.o);
    const high = Number(mid.h);
    const low = Number(mid.l);
    const close = Number(mid.c);
    if (![time, open, high, low, close].every(Number.isFinite)) continue;
    candles.push({ time: Math.floor(time / 1000), open, high, low, close });
  }
  return candles;
}

/** Puts an alert on the candle it fired in: the last candle that opened at or before it. */
export function candleTimeFor(candleTimes: number[], at: number): number | null {
  let found: number | null = null;
  for (const time of candleTimes) {
    if (time <= at) found = time;
    else break;
  }
  return found;
}
