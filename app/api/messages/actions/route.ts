import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Small chat actions. Each one is checked in the database:
//  pin    - mentors of the academy only (max 3 pinned per chat)
//  ack    - "Got it" on a message that asks for it, by a chat member
//  mute   - the signed-in person's own mute setting for a chat
//  edit   - the sender, within 15 minutes of sending
//  star   - the signed-in person's own starred list
//  vote   - poll vote by a chat member (empty list takes it back)
//  poll   - new poll, by mentors and group admins
//  admin  - mentors make a student a group admin (or not)
//  autojoin - mentors: newly approved students join this group
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("edit"),
    messageId: z.string().uuid(),
    body: z.string().trim().min(1).max(5000),
  }),
  z.object({ action: z.literal("star"), messageId: z.string().uuid() }),
  z.object({
    action: z.literal("vote"),
    messageId: z.string().uuid(),
    optionIndexes: z.array(z.number().int().min(0).max(9)).max(10),
  }),
  z.object({
    action: z.literal("poll"),
    conversationId: z.string().uuid(),
    clientMessageId: z.string().uuid(),
    question: z.string().trim().min(1).max(300),
    options: z.array(z.string().trim().max(100)).min(2).max(10),
    allowMultiple: z.boolean(),
  }),
  z.object({
    action: z.literal("admin"),
    conversationId: z.string().uuid(),
    userId: z.string().uuid(),
    isAdmin: z.boolean(),
  }),
  z.object({
    action: z.literal("autojoin"),
    conversationId: z.string().uuid(),
    autoJoin: z.boolean(),
  }),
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
  let error: { message: string } | null = null;
  let result: unknown = null;
  switch (body.action) {
    case "pin":
      ({ error } = await supabase.rpc("set_message_pinned", {
        target_message_id: body.messageId,
        target_pinned: body.pinned,
      }));
      break;
    case "ack":
      ({ error } = await supabase.rpc("acknowledge_message", {
        target_message_id: body.messageId,
      }));
      break;
    case "mute":
      ({ error } = await supabase.rpc("set_conversation_muted", {
        target_conversation_id: body.conversationId,
        target_muted: body.muted,
      }));
      break;
    case "edit":
      ({ error } = await supabase.rpc("edit_conversation_message", {
        target_message_id: body.messageId,
        target_body: body.body,
      }));
      break;
    case "star":
      ({ data: result, error } = await supabase.rpc("toggle_message_star", {
        target_message_id: body.messageId,
      }));
      break;
    case "vote":
      ({ error } = await supabase.rpc("vote_conversation_poll", {
        target_message_id: body.messageId,
        target_option_indexes: body.optionIndexes,
      }));
      break;
    case "poll":
      ({ data: result, error } = await supabase.rpc("create_conversation_poll", {
        target_conversation_id: body.conversationId,
        target_client_message_id: body.clientMessageId,
        target_question: body.question,
        target_options: body.options,
        target_allow_multiple: body.allowMultiple,
      }));
      break;
    case "admin":
      ({ error } = await supabase.rpc("set_conversation_admin", {
        target_conversation_id: body.conversationId,
        target_user_id: body.userId,
        target_is_admin: body.isAdmin,
      }));
      break;
    case "autojoin":
      ({ error } = await supabase.rpc("set_conversation_auto_join", {
        target_conversation_id: body.conversationId,
        target_auto_join: body.autoJoin,
      }));
      break;
  }

  if (error) {
    const text = error.message ?? "";
    const messages: Record<string, string> = {
      pin: "Only mentors and group admins can pin messages.",
      ack: "This message could not be confirmed.",
      mute: "This chat could not be muted.",
      edit: text.includes("edit_window_closed")
        ? "Messages can only be edited for 15 minutes after sending."
        : "This message can't be edited.",
      star: "This message could not be starred.",
      vote: text.includes("one option only")
        ? "This poll allows one answer only."
        : "Your vote could not be saved.",
      poll: text.includes("invalid poll")
        ? "A poll needs a question and at least 2 options."
        : "Only mentors and group admins can create polls here.",
      admin: "Only mentors can choose group admins.",
      autojoin: "Only mentors can change this setting.",
    };
    return NextResponse.json({ error: messages[body.action] }, { status: 403 });
  }
  return NextResponse.json({ ok: true, result });
}
