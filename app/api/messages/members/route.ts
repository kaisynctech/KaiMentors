import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Group info: who is in this chat. Only someone who can read the
// conversation (a member, or a mentor of its academy) gets the list.
export async function GET(request: Request) {
  const parsed = z
    .object({ conversationId: z.string().uuid() })
    .safeParse({
      conversationId: new URL(request.url).searchParams.get("conversationId"),
    });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid conversation." }, { status: 400 });
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const { data: conversation } = await supabase
    .from("conversations")
    .select("id,trader_id")
    .eq("id", parsed.data.conversationId)
    .maybeSingle();
  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }

  const [{ data: members }, { data: mentors }] = await Promise.all([
    admin
      .from("conversation_members")
      .select("user_id,joined_at,is_admin,profile:profiles!user_id(full_name)")
      .eq("conversation_id", conversation.id)
      .eq("trader_id", conversation.trader_id)
      .order("joined_at", { ascending: true })
      .limit(1000),
    admin
      .from("trader_members")
      .select("user_id")
      .eq("trader_id", conversation.trader_id),
  ]);

  const mentorIds = new Set((mentors ?? []).map((row) => row.user_id as string));
  const list = (members ?? []).map((member) => {
    const profile = Array.isArray(member.profile)
      ? member.profile[0] ?? null
      : member.profile;
    return {
      userId: member.user_id as string,
      fullName: (profile?.full_name as string | null) ?? "Member",
      isMentor: mentorIds.has(member.user_id as string),
      isYou: member.user_id === user.id,
      isAdmin: Boolean(member.is_admin),
    };
  });
  list.sort(
    (a, b) =>
      Number(b.isMentor) - Number(a.isMentor) ||
      a.fullName.localeCompare(b.fullName),
  );

  return NextResponse.json({ members: list });
}
