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
      "id,trader_id,type,post_policy,allow_photos_videos,allow_documents,allow_voice_notes,slow_mode_seconds,auto_join_new_students",
    )
    .eq("id", parsed.data.conversationId)
    .maybeSingle();

  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  const { data, error } = await supabase
    .from("messages")
    .select(
      "id,body,sender_user_id,created_at,edited_at,deleted_at,reply_to_id,mentioned_user_ids,pinned_at,requires_ack,sender:profiles!sender_user_id(full_name),attachments:message_attachments(id,file_name,mime_type,file_size,storage_path)",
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
    p_conversation_id: parsed.data.conversationId,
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

  // Replies: a short quote of the message being answered.
  const loadedById = new Map(
    (data ?? []).map((message) => [message.id, message] as const),
  );
  const missingReplyIds = [
    ...new Set(
      (data ?? [])
        .map((message) => message.reply_to_id as string | null)
        .filter((id): id is string => Boolean(id) && !loadedById.has(id!)),
    ),
  ];
  const quoteById = new Map<
    string,
    { senderName: string; body: string; deleted: boolean }
  >();
  const quoteSource = [...(data ?? [])];
  if (missingReplyIds.length) {
    const { data: older } = await supabase
      .from("messages")
      .select(
        "id,body,sender_user_id,created_at,edited_at,deleted_at,reply_to_id,mentioned_user_ids,pinned_at,requires_ack,sender:profiles!sender_user_id(full_name),attachments:message_attachments(id,file_name,mime_type,file_size,storage_path)",
      )
      .eq("conversation_id", parsed.data.conversationId)
      .in("id", missingReplyIds);
    quoteSource.push(...(older ?? []));
  }
  for (const message of quoteSource) {
    const sender = Array.isArray(message.sender)
      ? message.sender[0] ?? null
      : message.sender;
    quoteById.set(message.id, {
      senderName:
        message.sender_user_id === user.id ? "You" : sender?.full_name ?? "User",
      body: message.deleted_at ? "This message was deleted" : message.body,
      deleted: Boolean(message.deleted_at),
    });
  }

  // Pinned messages (may be older than the loaded page).
  const { data: pinnedRows } = await supabase
    .from("messages")
    .select("id,body,pinned_at,deleted_at,sender:profiles!sender_user_id(full_name)")
    .eq("conversation_id", parsed.data.conversationId)
    .not("pinned_at", "is", null)
    .is("deleted_at", null)
    .order("pinned_at", { ascending: false })
    .limit(3);
  const pinned = (pinnedRows ?? []).map((row) => {
    const sender = Array.isArray(row.sender) ? row.sender[0] ?? null : row.sender;
    return {
      id: row.id as string,
      body: row.body as string,
      senderName: sender?.full_name ?? "User",
    };
  });

  // "Got it" messages: whether I confirmed, and (mentors) how many did.
  const ackIds = (data ?? [])
    .filter((message) => message.requires_ack && !message.deleted_at)
    .map((message) => message.id);
  const ackCountByMessage = new Map<string, number>();
  const ackedByMe = new Set<string>();
  let studentMemberCount = 0;
  if (ackIds.length) {
    const { data: ackRows } = await supabase
      .from("message_acknowledgements")
      .select("message_id,user_id")
      .in("message_id", ackIds);
    for (const row of ackRows ?? []) {
      ackCountByMessage.set(
        row.message_id,
        (ackCountByMessage.get(row.message_id) ?? 0) + 1,
      );
      if (row.user_id === user.id) ackedByMe.add(row.message_id);
    }
    if (isMentor) {
      const [{ data: allMembers }, { data: mentorRows }] = await Promise.all([
        supabase
          .from("conversation_members")
          .select("user_id")
          .eq("conversation_id", parsed.data.conversationId),
        supabase
          .from("trader_members")
          .select("user_id")
          .eq("trader_id", conversation.trader_id),
      ]);
      const mentorIds = new Set((mentorRows ?? []).map((row) => row.user_id));
      studentMemberCount = (allMembers ?? []).filter(
        (row) => !mentorIds.has(row.user_id),
      ).length;
    }
  }

  // Polls: options with vote counts, and what I picked.
  const pollByMessage = new Map<
    string,
    {
      question: string;
      allowMultiple: boolean;
      options: Array<{ text: string; count: number; mine: boolean }>;
      voterCount: number;
    }
  >();
  const starredIds = new Set<string>();
  if (messageIds.length) {
    const [{ data: pollRows }, { data: voteRows }, { data: starRows }] =
      await Promise.all([
        supabase
          .from("message_polls")
          .select("message_id,question,options,allow_multiple")
          .eq("conversation_id", parsed.data.conversationId)
          .in("message_id", messageIds),
        supabase
          .from("message_poll_votes")
          .select("message_id,user_id,option_index")
          .eq("conversation_id", parsed.data.conversationId)
          .in("message_id", messageIds),
        supabase
          .from("message_stars")
          .select("message_id")
          .eq("user_id", user.id)
          .in("message_id", messageIds),
      ]);
    for (const poll of pollRows ?? []) {
      const options = ((poll.options ?? []) as string[]).map((text) => ({
        text,
        count: 0,
        mine: false,
      }));
      const voters = new Set<string>();
      for (const vote of voteRows ?? []) {
        if (vote.message_id !== poll.message_id) continue;
        const option = options[vote.option_index as number];
        if (!option) continue;
        option.count += 1;
        if (vote.user_id === user.id) option.mine = true;
        voters.add(vote.user_id as string);
      }
      pollByMessage.set(poll.message_id as string, {
        question: poll.question as string,
        allowMultiple: Boolean(poll.allow_multiple),
        options,
        voterCount: voters.size,
      });
    }
    for (const row of starRows ?? []) starredIds.add(row.message_id as string);
  }

  const { data: myMembership } = await supabase
    .from("conversation_members")
    .select("is_muted,is_admin")
    .eq("conversation_id", parsed.data.conversationId)
    .eq("user_id", user.id)
    .maybeSingle();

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
      replyTo: message.reply_to_id
        ? {
            id: message.reply_to_id as string,
            ...(quoteById.get(message.reply_to_id as string) ?? {
              senderName: "",
              body: "Original message not available",
              deleted: true,
            }),
          }
        : null,
      mentionedUserIds: (message.mentioned_user_ids ?? []) as string[],
      pinned: Boolean(message.pinned_at) && !message.deleted_at,
      requiresAck: Boolean(message.requires_ack) && !message.deleted_at,
      ackedByMe: ackedByMe.has(message.id),
      ackCount: isMentor ? ackCountByMessage.get(message.id) ?? 0 : undefined,
      ackTotal: isMentor ? studentMemberCount : undefined,
      editedAt: message.deleted_at ? null : (message.edited_at as string | null),
      starred: starredIds.has(message.id),
      poll: message.deleted_at ? null : pollByMessage.get(message.id) ?? null,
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
    canPost:
      canPost ||
      (conversation.type !== "announcement" && Boolean(myMembership?.is_admin)),
    postPolicy,
    isMentor: Boolean(isMentor),
    isMuted: Boolean(myMembership?.is_muted),
    isAdmin: Boolean(myMembership?.is_admin),
    pinned,
    traderId: conversation.trader_id,
    settings: {
      postPolicy,
      allowPhotosVideos: conversation.allow_photos_videos !== false,
      allowDocuments: conversation.allow_documents !== false,
      allowVoiceNotes: conversation.allow_voice_notes !== false,
      slowModeSeconds: Number(conversation.slow_mode_seconds ?? 0),
      autoJoinNewStudents: Boolean(conversation.auto_join_new_students),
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
    replyToId: z.string().uuid().nullable().optional(),
    mentionedUserIds: z.array(z.string().uuid()).max(50).optional(),
    requiresAck: z.boolean().optional(),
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
      target_reply_to_id: parsed.data.replyToId ?? null,
      target_mentioned_user_ids: parsed.data.mentionedUserIds ?? [],
      target_requires_ack: parsed.data.requiresAck ?? false,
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
