import assert from "node:assert/strict";
import test from "node:test";
import {
  alertDedupeKey,
  alertMessageBody,
  alertTemplate,
  formatTimeframe,
  parseTradingViewAlert,
} from "../lib/tradingview-alert.ts";

test("reads the alert TradingView sends from our template", () => {
  const filled = alertTemplate({ secret: "tv_abc", direction: "buy", indicator: "True Reversal" })
    .replace("{{ticker}}", "XAUUSD")
    .replace("{{interval}}", "5")
    .replace("{{close}}", "2650.12")
    .replace("{{time}}", "2026-12-22T07:05:00Z");
  const parsed = parseTradingViewAlert(filled);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.alert.symbol, "XAUUSD");
  assert.equal(parsed.alert.direction, "buy");
  assert.equal(parsed.alert.price, 2650.12);
  assert.equal(parsed.alert.test, false);
  assert.equal(alertDedupeKey(parsed.alert), "XAUUSD|5|buy|2026-12-22T07:05:00Z");
  assert.equal(
    alertMessageBody(parsed.alert),
    "BUY XAUUSD (5m)\nPrice: 2650.12\nSignal from True Reversal (automatic)",
  );
});

test("accepts strings, other words for the side, stop and target", () => {
  const parsed = parseTradingViewAlert(
    JSON.stringify({ secret: "s", ticker: "xauusd", action: "short", price: "2650.5", sl: "2660", tp: 2630, test: true }),
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.alert.direction, "sell");
  assert.equal(parsed.alert.test, true);
  assert.match(alertMessageBody(parsed.alert), /Stop: 2660 · Target: 2630/);
});

test("refuses bad alerts", () => {
  assert.equal(parseTradingViewAlert("BUY XAUUSD").ok, false);
  assert.equal(parseTradingViewAlert(JSON.stringify({ symbol: "XAUUSD", direction: "buy" })).ok, false);
  assert.equal(parseTradingViewAlert(JSON.stringify({ secret: "s", symbol: "XAUUSD", direction: "hold" })).ok, false);
  assert.equal(parseTradingViewAlert(JSON.stringify({ secret: "s", symbol: "<b>", direction: "buy" })).ok, false);
  assert.equal(parseTradingViewAlert(JSON.stringify({ secret: "s", symbol: "XAUUSD", direction: "buy", price: "abc" })).ok, false);
  assert.equal(parseTradingViewAlert("x".repeat(5000)).ok, false);
});

test("timeframes read the way traders say them", () => {
  assert.equal(formatTimeframe("5"), "5m");
  assert.equal(formatTimeframe("60"), "1h");
  assert.equal(formatTimeframe("240"), "4h");
  assert.equal(formatTimeframe("D"), "1D");
  assert.equal(formatTimeframe("1W"), "1W");
});
