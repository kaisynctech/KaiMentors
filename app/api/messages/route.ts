import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  attachmentKind,
  MAX_MESSAGE_FILE_BYTES,
  messageErrorText,
  normalizeMimeType,
} from "@/lib/message-attachments";

const querySchema = z.object({
  conversationId: z.string().uuid(),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    conversationId: url.searchParams.get("conversationId"),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid conversation." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Messaging is not configured." },
      { status: 503 },
    );
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const { data: conversation } = await supabase
    .from("conversations")
    .select(
      "id,trader_id,type,post_policy,allow_photos_videos,allow_documents,allow_voice_notes,slow_mode_seconds",
    )
    .eq("id", parsed.data.conversationId)
    .maybeSingle();

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  const { data, error } = await supabase
    .from("messages")
    .select(
      "id,body,sender_user_id,created_at,deleted_at,sender:profiles!sender_user_id(full_name),attachments:message_attachments(id,file_name,mime_type,file_size,storage_path)",
    )
    .eq("conversation_id", parsed.data.conversationId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json(
      { error: "Messages could not be loaded." },
      { status: 403 },
    );
  }

  const postPolicy =
    (conversation.post_policy as "mentors_only" | "everyone" | null) ??
    "mentors_only";

  const { data: isMentor } = await supabase.rpc("is_trader_member", {
    target_trader_id: conversation.trader_id,
  });

  const canPost =
    conversation.type === "announcement"
      ? Boolean(isMentor)
      : postPolicy === "everyone" || Boolean(isMentor);

  await supabase.rpc("mark_conversation_read", {
    target_conversation_id: parsed.data.conversationId,
  });

  // One signed link per file (1 hour) so pictures, videos and voice notes
  // play inside the chat. Signed with the reader's own session, so storage
  // rules still decide who can see what.
  const paths = (data ?? []).flatMap((message) =>
    message.deleted_at
      ? []
      : (message.attachments ?? []).map((attachment) => attachment.storage_path),
  );
  const urlByPath = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage
      .from("message-attachments")
      .createSignedUrls(paths, 3600);
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl) urlByPath.set(entry.path, entry.signedUrl);
    }
  }

  // Emoji reactions, grouped per message.
  const messageIds = (data ?? []).map((message) => message.id);
  const reactionsByMessage = new Map<
    string,
    Map<string, { count: number; mine: boolean }>
  >();
  if (messageIds.length) {
    const { data: reactionRows } = await supabase
      .from("message_reactions")
      .select("message_id,user_id,emoji")
      .eq("conversation_id", parsed.data.conversationId)
      .in("message_id", messageIds);
    for (const row of reactionRows ?? []) {
      const byEmoji =
        reactionsByMessage.get(row.message_id) ??
        new Map<string, { count: number; mine: boolean }>();
      const entry = byEmoji.get(row.emoji) ?? { count: 0, mine: false };
      entry.count += 1;
      if (row.user_id === user.id) entry.mine = true;
      byEmoji.set(row.emoji, entry);
      reactionsByMessage.set(row.message_id, byEmoji);
    }
  }

  // Mentors see how many people opened the chat after each message.
  let readTimes: Array<{ userId: string; lastReadAt: string }> = [];
  if (isMentor) {
    const { data: memberRows } = await supabase
      .from("conversation_members")
      .select("user_id,last_read_at")
      .eq("conversation_id", parsed.data.conversationId)
      .not("last_read_at", "is", null);
    readTimes = (memberRows ?? []).map((row) => ({
      userId: row.user_id as string,
      lastReadAt: row.last_read_at as string,
    }));
  }

  const messages = [...(data ?? [])].reverse().map((message) => {
    const sender = Array.isArray(message.sender)
      ? message.sender[0] ?? null
      : message.sender;
    return {
      id: message.id,
      body: message.deleted_at ? "" : message.body,
      deleted: Boolean(message.deleted_at),
      senderUserId: message.sender_user_id,
      senderName: sender?.full_name ?? "User",
      createdAt: message.created_at,
      attachments: message.deleted_at
        ? []
        : (message.attachments ?? []).map((attachment) => ({
            id: attachment.id,
            fileName: attachment.file_name,
            mimeType: attachment.mime_type,
            fileSize: Number(attachment.file_size ?? 0),
            url: urlByPath.get(attachment.storage_path) ?? null,
          })),
      reactions: [...(reactionsByMessage.get(message.id) ?? new Map())].map(
        ([emoji, entry]) => ({ emoji, count: entry.count, mine: entry.mine }),
      ),
      seenCount: isMentor
        ? readTimes.filter(
            (row) =>
              row.userId !== message.sender_user_id &&
              new Date(row.lastReadAt) >= new Date(message.created_at),
          ).length
        : undefined,
    };
  });

  return NextResponse.json({
    messages,
    userId: user.id,
    canPost,
    postPolicy,
    isMentor: Boolean(isMentor),
    traderId: conversation.trader_id,
    settings: {
      postPolicy,
      allowPhotosVideos: conversation.allow_photos_videos !== false,
      allowDocuments: conversation.allow_documents !== false,
      allowVoiceNotes: conversation.allow_voice_notes !== false,
      slowModeSeconds: Number(conversation.slow_mode_seconds ?? 0),
    },
    conversationType: conversation.type,
  });
}

const postSchema = z
  .object({
    conversationId: z.string().uuid(),
    clientMessageId: z.string().uuid(),
    body: z.string().trim().max(5000).default(""),
    attachment: z
      .object({
        path: z.string().min(3).max(600),
        name: z.string().trim().min(1).max(255),
        mimeType: z.string().min(3).max(200),
        size: z.number().int().positive().max(MAX_MESSAGE_FILE_BYTES),
      })
      .optional(),
  })
  .refine((value) => value.body || value.attachment, {
    message: "A message or attachment is required.",
  });

// Files are uploaded by the browser straight to storage (so large videos
// work); this only records the message. The database checks the path,
// that the file exists and was uploaded by this person, and the group's
// settings.
export async function POST(request: Request) {
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Write a message or attach a file." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Messaging is not configured." },
      { status: 503 },
    );
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const attachment = parsed.data.attachment;
  const mimeType = attachment
    ? normalizeMimeType(attachment.mimeType, attachment.name)
    : null;
  if (attachment && (!mimeType || !attachmentKind(mimeType))) {
    return NextResponse.json(
      {
        error:
          "That file type can't be sent. Send pictures, videos, voice notes, PDFs or Office documents.",
      },
      { status: 400 },
    );
  }

  const { data: messageId, error: messageError } = await supabase.rpc(
    "create_conversation_message",
    {
      target_conversation_id: parsed.data.conversationId,
      target_client_message_id: parsed.data.clientMessageId,
      target_body: parsed.data.body,
      target_attachment_path: attachment?.path ?? null,
      target_attachment_name: attachment?.name ?? null,
      target_attachment_mime_type: mimeType,
      target_attachment_size: attachment?.size ?? null,
    },
  );
  if (messageError || !messageId) {
    if (attachment) {
      await supabase.storage.from("message-attachments").remove([attachment.path]);
    }
    return NextResponse.json(
      { error: messageErrorText(messageError?.message) },
      { status: 400 },
    );
  }

  return NextResponse.json({ messageId }, { status: 201 });
}

export async function DELETE(request: Request) {
  const parsed = z
    .object({ messageId: z.string().uuid() })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message." }, { status: 400 });
  }
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Messaging is not configured." },
      { status: 503 },
    );
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const { data: paths, error } = await supabase.rpc(
    "delete_conversation_message",
    { target_message_id: parsed.data.messageId },
  );
  if (error) {
    return NextResponse.json(
      { error: "You can't delete this message." },
      { status: 403 },
    );
  }
  const storagePaths = ((paths ?? []) as unknown[]).filter(
    (path): path is string => typeof path === "string",
  );
  if (storagePaths.length) {
    const admin = createAdminClient();
    await admin?.storage.from("message-attachments").remove(storagePaths);
  }
  return NextResponse.json({ deleted: true });
}
