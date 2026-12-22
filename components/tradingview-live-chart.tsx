"use client";

import { useEffect, useRef } from "react";

/**
 * TradingView's own live chart (free embed). Used for gold so students see
 * the OANDA:XAUUSD price their mentor trades on. Nothing is sent to it
 * except the symbol, interval and time zone.
 */
const CHART_HEIGHT = 480;

export function TradingViewLiveChart({
  symbol,
  interval,
  timezone = "Africa/Johannesburg",
}: {
  symbol: string;
  interval: "15" | "60" | "D";
  timezone?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.replaceChildren();
    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    widget.style.height = "100%";
    widget.style.width = "100%";
    host.appendChild(widget);
    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.type = "text/javascript";
    script.async = true;
    script.text = JSON.stringify({
      autosize: true,
      symbol,
      interval,
      timezone,
      // Dark academies (see lib/academy-theme) get the dark chart.
      theme: getComputedStyle(document.documentElement).colorScheme.includes("dark") ? "dark" : "light",
      style: "1",
      locale: "en",
      allow_symbol_change: false,
      hide_side_toolbar: false,
      save_image: false,
      calendar: false,
      support_host: "https://www.tradingview.com",
    });
    host.appendChild(script);
    return () => host.replaceChildren();
  }, [symbol, interval, timezone]);

  // TradingView's script restyles its own container, so the size is held by
  // an outer box it does not touch.
  return (
    <div
      style={{
        height: CHART_HEIGHT,
        minHeight: CHART_HEIGHT,
        width: "100%",
        borderRadius: "0.75rem",
        overflow: "hidden",
        border: "1px solid #dce1e4",
      }}
    >
      <div className="tradingview-widget-container" ref={hostRef} style={{ height: CHART_HEIGHT, width: "100%" }} />
    </div>
  );
}
