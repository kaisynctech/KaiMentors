import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Small chat actions. Each one is checked in the database:
//  pin    - mentors of the academy only (max 3 pinned per chat)
//  ack    - "Got it" on a message that asks for it, by a chat member
//  mute   - the signed-in person's own mute setting for a chat
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("pin"),
    messageId: z.string().uuid(),
    pinned: z.boolean(),
  }),
  z.object({ action: z.literal("ack"), messageId: z.string().uuid() }),
  z.object({
    action: z.literal("mute"),
    conversationId: z.string().uuid(),
    muted: z.boolean(),
  }),
]);

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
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

  const body = parsed.data;
  const { error } =
    body.action === "pin"
      ? await supabase.rpc("set_message_pinned", {
          target_message_id: body.messageId,
          target_pinned: body.pinned,
        })
      : body.action === "ack"
        ? await supabase.rpc("acknowledge_message", {
            target_message_id: body.messageId,
          })
        : await supabase.rpc("set_conversation_muted", {
            target_conversation_id: body.conversationId,
            target_muted: body.muted,
          });

  if (error) {
    return NextResponse.json(
      {
        error:
          body.action === "pin"
            ? "Only mentors can pin messages."
            : body.action === "ack"
              ? "This message could not be confirmed."
              : "This chat could not be muted.",
      },
      { status: 403 },
    );
  }
  return NextResponse.json({ ok: true });
}
