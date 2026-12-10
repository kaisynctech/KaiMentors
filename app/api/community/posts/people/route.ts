import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireCommunityAccess } from "@/lib/community-access";

// @mention suggestions: people in this academy whose name matches.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const access = await requireCommunityAccess(url.searchParams.get("traderId"));
  if ("error" in access) return access.error;
  const { traderId, user } = access.caller;

  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 40);
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ people: [] });

  const pattern = `%${q.replace(/[%_\\]/g, "")}%`;
  const { data: mentorRows } = await admin.from("trader_members").select("user_id").eq("trader_id", traderId);
  const mentorIds = (mentorRows ?? []).map((m) => m.user_id as string);

  const [mentorProfiles, students] = await Promise.all([
    mentorIds.length
      ? admin.from("profiles").select("id,full_name").in("id", mentorIds).ilike("full_name", pattern).limit(8)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    admin
      .from("student_applications")
      .select("student_user_id,full_name")
      .eq("trader_id", traderId)
      .neq("status", "rejected")
      .ilike("full_name", pattern)
      .order("full_name")
      .limit(12),
  ]);

  const people = new Map<string, { id: string; name: string; isMentor: boolean }>();
  for (const m of mentorProfiles.data ?? []) {
    const name = (m.full_name as string | null)?.trim();
    if (name && m.id !== user.id) people.set(m.id as string, { id: m.id as string, name, isMentor: true });
  }
  for (const s of students.data ?? []) {
    const id = s.student_user_id as string | null;
    const name = (s.full_name as string | null)?.trim();
    if (id && name && id !== user.id && !people.has(id)) people.set(id, { id, name, isMentor: false });
  }
  return NextResponse.json({ people: [...people.values()].slice(0, 8) });
}
