/**
 * TradingView alert messages. Pure helpers, no server imports, so tests can load them.
 *
 * TradingView sends the alert's message text as the request body. When that text is
 * JSON, we read these fields. The secret picks the academy, so no academy field is needed.
 */

export type TradingViewDirection = "buy" | "sell" | "close";

export type TradingViewAlert = {
  secret: string;
  symbol: string;
  direction: TradingViewDirection;
  timeframe: string | null;
  price: number | null;
  stop: number | null;
  target: number | null;
  indicator: string | null;
  note: string | null;
  time: string | null;
  test: boolean;
};

export const TRADINGVIEW_MAX_BODY_BYTES = 4096;
/** Most alerts an academy can post to students in one hour, so a bad alert setup can't flood them. */
export const TRADINGVIEW_MAX_POSTS_PER_HOUR = 20;

const DIRECTION_WORDS: Record<string, TradingViewDirection> = {
  buy: "buy",
  long: "buy",
  bullish: "buy",
  bull: "buy",
  sell: "sell",
  short: "sell",
  bearish: "sell",
  bear: "sell",
  close: "close",
  exit: "close",
  flat: "close",
};

function text(value: unknown, max: number): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function price(value: unknown): number | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isFinite(number) || number <= 0 || number > 10_000_000) return "invalid";
  return number;
}

export type ParseResult = { ok: true; alert: TradingViewAlert } | { ok: false; error: string };

/**
 * Reads the raw request body TradingView sent. The secret can be in the body or,
 * so it never has to sit in indicator code, in the webhook URL (`?secret=`).
 */
export function parseTradingViewAlert(raw: string, urlSecret?: string | null): ParseResult {
  if (!raw || raw.length > TRADINGVIEW_MAX_BODY_BYTES) {
    return { ok: false, error: "The alert message is empty or too long." };
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The alert message must be JSON." };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "The alert message must be a JSON object." };
  }
  const data = body as Record<string, unknown>;

  const bodySecret = text(data.secret, 200);
  const linkSecret = text(urlSecret, 200);
  if (bodySecret && linkSecret && bodySecret !== linkSecret) {
    return { ok: false, error: "The secret in the URL and the message don't match." };
  }
  const secret = linkSecret ?? bodySecret;
  if (!secret) return { ok: false, error: "secret is missing." };

  const symbolText = text(data.symbol ?? data.ticker, 40);
  const symbol = symbolText ? symbolText.toUpperCase() : null;
  if (!symbol || !/^[A-Z0-9][A-Z0-9._:!/-]*$/.test(symbol)) {
    return { ok: false, error: "symbol is missing or not valid." };
  }

  const directionWord = text(data.direction ?? data.action ?? data.side, 20)?.toLowerCase() ?? "";
  const direction = DIRECTION_WORDS[directionWord];
  if (!direction) return { ok: false, error: "direction must be buy, sell or close." };

  const parsedPrice = price(data.price ?? data.entry);
  const stop = price(data.stop ?? data.sl);
  const target = price(data.target ?? data.tp);
  if (parsedPrice === "invalid" || stop === "invalid" || target === "invalid") {
    return { ok: false, error: "price, stop and target must be numbers." };
  }

  return {
    ok: true,
    alert: {
      secret,
      symbol,
      direction,
      timeframe: text(data.timeframe ?? data.interval, 12),
      price: parsedPrice,
      stop,
      target,
      indicator: text(data.indicator, 60),
      note: text(data.note, 280),
      time: text(data.time, 40),
      test: data.test === true || data.test === "true",
    },
  };
}

/** TradingView's {{interval}} is minutes ("5", "60") or "1D", "1W". */
export function formatTimeframe(value: string | null): string | null {
  if (!value) return null;
  if (/^\d+$/.test(value)) {
    const minutes = Number(value);
    if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}h`;
    return `${minutes}m`;
  }
  if (/^\d*[DWM]$/i.test(value)) {
    const unit = value.slice(-1).toUpperCase();
    const count = value.slice(0, -1) || "1";
    return `${count}${unit}`;
  }
  return value;
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 5, useGrouping: false }).format(value);
}

export function alertHeadline(alert: Pick<TradingViewAlert, "direction" | "symbol" | "timeframe">) {
  const side = alert.direction === "buy" ? "BUY" : alert.direction === "sell" ? "SELL" : "CLOSE";
  const frame = formatTimeframe(alert.timeframe);
  return `${side} ${alert.symbol}${frame ? ` (${frame})` : ""}`;
}

/** The chat message students see. */
export function alertMessageBody(alert: TradingViewAlert): string {
  const lines = [alertHeadline(alert)];
  if (alert.price !== null) lines.push(`Price: ${formatPrice(alert.price)}`);
  const levels = [
    alert.stop !== null ? `Stop: ${formatPrice(alert.stop)}` : null,
    alert.target !== null ? `Target: ${formatPrice(alert.target)}` : null,
  ].filter(Boolean);
  if (levels.length) lines.push(levels.join(" · "));
  if (alert.note) lines.push(alert.note);
  lines.push(alert.indicator ? `Signal from ${alert.indicator} (automatic)` : "Automatic signal");
  return lines.join("\n");
}

/** Same bar, same side, same time: TradingView sent it twice. Null when there is no time to go by. */
export function alertDedupeKey(alert: TradingViewAlert): string | null {
  if (!alert.time) return null;
  return [alert.symbol, alert.timeframe ?? "", alert.direction, alert.time].join("|").slice(0, 200);
}

/** The alert message to paste into TradingView. One per side. */
export function alertTemplate(params: { secret: string; direction: "buy" | "sell"; indicator: string }) {
  return [
    "{",
    `  "secret": ${JSON.stringify(params.secret)},`,
    '  "symbol": "{{ticker}}",',
    '  "timeframe": "{{interval}}",',
    `  "direction": "${params.direction}",`,
    '  "price": {{close}},',
    `  "indicator": ${JSON.stringify(params.indicator)},`,
    '  "time": "{{time}}"',
    "}",
  ].join("\n");
}
