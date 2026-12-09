import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Mentors only (checked in the database): who opened the chat after this
// message was sent.
export async function GET(request: Request) {
  const parsed = z
    .object({ messageId: z.string().uuid() })
    .safeParse({
      messageId: new URL(request.url).searchParams.get("messageId"),
    });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message." }, { status: 400 });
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
  const { data, error } = await supabase.rpc("message_seen_by", {
    target_message_id: parsed.data.messageId,
  });
  if (error) {
    return NextResponse.json(
      { error: "Only mentors can see who read a message." },
      { status: 403 },
    );
  }
  return NextResponse.json({
    seenBy: ((data ?? []) as Array<{
      user_id: string;
      full_name: string;
      seen_at: string;
    }>).map((row) => ({
      userId: row.user_id,
      fullName: row.full_name,
      seenAt: row.seen_at,
    })),
  });
}
