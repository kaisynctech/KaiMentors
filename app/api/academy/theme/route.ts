import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { THEME_FONTS, normaliseTheme } from "@/lib/academy-theme";
import { academyThemeTag } from "@/lib/academy-theme-server";
import { isSuperAdminUser } from "@/lib/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    theme: z.object({
      mode: z.enum(["light", "dark"]),
      background: colour,
      surface: colour,
      text: colour,
      muted: colour,
      border: colour,
      primary: colour,
      accent: colour,
      headingFont: z.enum(THEME_FONTS),
      bodyFont: z.enum(THEME_FONTS),
      headingUppercase: z.boolean(),
      corners: z.enum(["square", "soft", "round"]),
    }),
  }),
  z.object({ action: z.literal("reset") }),
]);

/** The academy owner (or super admin) sets or removes the academy's look. */
export async function POST(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (workspace.role !== "owner" && !(await isSuperAdminUser())) {
    return NextResponse.json({ error: "Only the academy owner can change this." }, { status: 403 });
  }
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That request is not valid." }, { status: 400 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Service not available." }, { status: 503 });
  const traderId = workspace.traderId;

  if (parsed.data.action === "reset") {
    const { error } = await admin.from("academy_themes").delete().eq("trader_id", traderId);
    if (error) return NextResponse.json({ error: "Could not reset the look." }, { status: 500 });
  } else {
    const theme = normaliseTheme(parsed.data.theme);
    const { error } = await admin.from("academy_themes").upsert(
      { trader_id: traderId, theme, updated_by: workspace.user.id, updated_at: new Date().toISOString() },
      { onConflict: "trader_id" },
    );
    if (error) return NextResponse.json({ error: "Could not save the look." }, { status: 500 });
  }
  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: workspace.user.id,
    action: parsed.data.action === "reset" ? "academy.theme_reset" : "academy.theme_saved",
    entity_type: "academy_theme",
    entity_id: traderId,
  });
  revalidateTag(academyThemeTag(traderId));
  return NextResponse.json({ ok: true });
}
