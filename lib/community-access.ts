import "server-only";
import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type CommunityCaller = {
  supabase: SupabaseClient;
  user: User;
  traderId: string;
  isMentor: boolean;
};

// The signed-in person and whether they may use this academy's community.
// The same check (has_student_module_access) guards every database write.
export async function requireCommunityAccess(
  traderId: string | null | undefined,
): Promise<{ caller: CommunityCaller } | { error: NextResponse }> {
  const supabase = await createClient();
  if (!supabase) return { error: NextResponse.json({ error: "Unauthorised" }, { status: 401 }) };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorised" }, { status: 401 }) };
  if (!traderId || !/^[0-9a-f-]{36}$/i.test(traderId)) {
    return { error: NextResponse.json({ error: "Invalid academy." }, { status: 400 }) };
  }
  const [{ data: hasAccess }, { data: isMentor }] = await Promise.all([
    supabase.rpc("has_student_module_access", { target_trader_id: traderId }),
    supabase.rpc("is_trader_member", { target_trader_id: traderId }),
  ]);
  if (!hasAccess) {
    return { error: NextResponse.json({ error: "You don't have access to this community." }, { status: 403 }) };
  }
  return { caller: { supabase, user, traderId, isMentor: !!isMentor } };
}

const FRIENDLY: Record<string, string> = {
  forbidden: "You can't do that.",
  muted: "A mentor has paused your posting in this community.",
  mentors_only: "Only mentors can post here right now.",
  announcements_mentors_only: "Only mentors can post announcements.",
  comments_off: "Comments are turned off for this post.",
  empty: "Write something first.",
  too_many_media: "You can add up to 10 photos or videos.",
  invalid_media: "A photo or video couldn't be used. Please upload it again.",
  invalid_parent: "That comment is no longer there.",
  not_found: "This was already removed.",
  cannot_mute_mentor: "Mentors can't be muted.",
  invalid_action: "Unknown action.",
};

export function communityError(error: { message?: string } | null, fallback: string) {
  const key = Object.keys(FRIENDLY).find((code) => error?.message?.includes(code));
  const status = key === "not_found" ? 404 : key && ["empty", "too_many_media", "invalid_media", "invalid_parent", "invalid_action"].includes(key) ? 400 : 403;
  return NextResponse.json({ error: key ? FRIENDLY[key] : fallback }, { status: key ? status : 500 });
}
