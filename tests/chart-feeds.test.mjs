import assert from "node:assert/strict";
import test from "node:test";
import { CHART_FEEDS, DEFAULT_CHART_FEED, isChartFeed, tradingViewSymbol } from "../lib/chart-feeds.ts";

test("builds the broker's TradingView symbol for gold, silver and major pairs", () => {
  assert.equal(tradingViewSymbol("OANDA", "XAUUSD"), "OANDA:XAUUSD");
  assert.equal(tradingViewSymbol("PEPPERSTONE", "EURUSD"), "PEPPERSTONE:EURUSD");
  assert.equal(tradingViewSymbol("ICMARKETS", "XAGUSD"), "ICMARKETS:XAGUSD");
});

test("leaves markets the broker feeds may not carry on our own chart", () => {
  assert.equal(tradingViewSymbol("OANDA", "BTCUSD"), null);
  assert.equal(tradingViewSymbol("OANDA", "NAS100"), null);
  assert.equal(tradingViewSymbol("OANDA", "AAPL"), null);
});

test("only accepts listed feeds, OANDA by default", () => {
  assert.equal(DEFAULT_CHART_FEED, "OANDA");
  assert.ok(CHART_FEEDS.every((feed) => isChartFeed(feed.id)));
  assert.equal(isChartFeed("EXNESS"), false);
  assert.equal(isChartFeed("OANDA:XAUUSD"), false);
  assert.equal(isChartFeed(null), false);
});
