import { NextResponse } from "next/server";
import { z } from "zod";
import { MESSAGE_REACTIONS } from "@/lib/message-attachments";
import { createClient } from "@/lib/supabase/server";

// Adds or removes this person's emoji on a message. The database checks
// they are in the chat (or a mentor of its academy).
export async function POST(request: Request) {
  const parsed = z
    .object({
      messageId: z.string().uuid(),
      emoji: z.enum(MESSAGE_REACTIONS),
    })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid reaction." }, { status: 400 });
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
  const { data, error } = await supabase.rpc("toggle_message_reaction", {
    target_message_id: parsed.data.messageId,
    target_emoji: parsed.data.emoji,
  });
  if (error) {
    return NextResponse.json(
      { error: "You can't react to this message." },
      { status: 403 },
    );
  }
  return NextResponse.json({ added: Boolean(data) });
}
