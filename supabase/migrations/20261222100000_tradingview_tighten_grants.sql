-- Visitors (anon) get nothing on the TradingView tables; signed-in users can only
-- read, and RLS limits that to their own academy. Only the server writes.
revoke all on public.tradingview_webhooks from anon, authenticated;
revoke all on public.tradingview_alerts from anon, authenticated;
grant select on public.tradingview_webhooks to authenticated;
grant select on public.tradingview_alerts to authenticated;
