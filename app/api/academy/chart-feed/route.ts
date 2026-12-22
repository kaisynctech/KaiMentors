import { NextResponse } from "next/server";
import { z } from "zod";
import { CHART_FEEDS, DEFAULT_CHART_FEED, isChartFeed } from "@/lib/chart-feeds";
import { requireChartMentor, requireChartViewer } from "@/lib/student-chart-access";
import { createAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "private, no-store" };

const saveBody = z.object({
  traderId: z.string().uuid(),
  feed: z.enum(CHART_FEEDS.map((feed) => feed.id) as [string, ...string[]]),
});

/** The price feed this academy's live chart shows. Mentors and verified students of it. */
export async function GET(request: Request) {
  const traderId = new URL(request.url).searchParams.get("traderId") ?? "";
  if (!z.string().uuid().safeParse(traderId).success) {
    return NextResponse.json({ error: "That request is not valid." }, { status: 400, headers });
  }
  const viewer = await requireChartViewer(traderId);
  if (!viewer.ok) return NextResponse.json({ error: viewer.error }, { status: viewer.status, headers });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ feed: DEFAULT_CHART_FEED }, { headers });
  const { data } = await admin
    .from("academy_chart_settings")
    .select("price_feed")
    .eq("trader_id", viewer.traderId)
    .maybeSingle();
  const feed = isChartFeed(data?.price_feed) ? data.price_feed : DEFAULT_CHART_FEED;
  return NextResponse.json({ feed, canChange: viewer.role === "mentor" }, { headers });
}

/** A mentor of this academy picks the feed. Students then see the same one. */
export async function POST(request: Request) {
  const parsed = saveBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That request is not valid." }, { status: 400, headers });
  const mentor = await requireChartMentor(parsed.data.traderId);
  if (!mentor.ok) return NextResponse.json({ error: mentor.error }, { status: mentor.status, headers });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Service not available." }, { status: 503, headers });
  const { error } = await admin.from("academy_chart_settings").upsert(
    {
      trader_id: mentor.traderId,
      price_feed: parsed.data.feed,
      updated_by: mentor.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "trader_id" },
  );
  if (error) return NextResponse.json({ error: "Could not save that." }, { status: 500, headers });
  await admin.from("audit_logs").insert({
    trader_id: mentor.traderId,
    actor_user_id: mentor.user.id,
    action: "chart.price_feed_changed",
    entity_type: "academy_chart_settings",
    entity_id: mentor.traderId,
  });
  return NextResponse.json({ ok: true, feed: parsed.data.feed }, { headers });
}
