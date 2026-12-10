import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { attachmentKind } from "@/lib/message-attachments";
import { extractLinks } from "@/lib/message-links";

// Group info → "Media, links and docs" (and my starred messages): every photo, video, voice note,
// document and link shared in one chat, newest first. Read with the
// reader's own session, so row-level security decides what they can see
// and nothing from another academy can come back.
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
    .select("id")
    .eq("id", parsed.data.conversationId)
    .maybeSingle();
  if (!conversation) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  const { data: rows, error } = await supabase
    .from("messages")
    .select(
      "id,body,created_at,sender:profiles!sender_user_id(full_name),attachments:message_attachments(id,file_name,mime_type,file_size,storage_path)",
    )
    .eq("conversation_id", conversation.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    return NextResponse.json({ error: "Media could not be loaded." }, { status: 403 });
  }

  type Row = {
    id: string;
    body: string | null;
    created_at: string;
    sender: { full_name: string | null } | { full_name: string | null }[] | null;
    attachments:
      | {
          id: string;
          file_name: string;
          mime_type: string;
          file_size: number | null;
          storage_path: string;
        }[]
      | null;
  };

  const media: {
    id: string;
    messageId: string;
    kind: "image" | "video" | "audio" | "document";
    name: string;
    mimeType: string;
    size: number | null;
    path: string;
    sender: string;
    createdAt: string;
  }[] = [];
  const links: {
    id: string;
    messageId: string;
    url: string;
    host: string;
    sender: string;
    createdAt: string;
  }[] = [];

  for (const row of (rows ?? []) as Row[]) {
    const profile = Array.isArray(row.sender) ? row.sender[0] : row.sender;
    const sender = profile?.full_name?.trim() || "Member";
    for (const attachment of row.attachments ?? []) {
      const kind = attachmentKind(attachment.mime_type);
      if (!kind) continue;
      media.push({
        id: attachment.id,
        messageId: row.id,
        kind,
        name: attachment.file_name,
        mimeType: attachment.mime_type,
        size: attachment.file_size,
        path: attachment.storage_path,
        sender,
        createdAt: row.created_at,
      });
    }
    extractLinks(row.body ?? "").forEach((link, index) => {
      links.push({
        id: `${row.id}-${index}`,
        messageId: row.id,
        url: link.url,
        host: link.host,
        sender,
        createdAt: row.created_at,
      });
    });
  }

  const urlByPath = new Map<string, string>();
  const paths = media.map((item) => item.path);
  if (paths.length) {
    const { data: signed } = await supabase.storage
      .from("message-attachments")
      .createSignedUrls(paths, 3600);
    for (const entry of signed ?? []) {
      if (entry.path && entry.signedUrl) urlByPath.set(entry.path, entry.signedUrl);
    }
  }

  // My starred messages in this chat (any age).
  const { data: starRows } = await supabase
    .from("message_stars")
    .select(
      "created_at,message:messages!message_id(id,body,created_at,deleted_at,sender:profiles!sender_user_id(full_name))",
    )
    .eq("user_id", user.id)
    .eq("conversation_id", conversation.id)
    .order("created_at", { ascending: false })
    .limit(200);
  type StarRow = {
    message:
      | {
          id: string;
          body: string;
          created_at: string;
          deleted_at: string | null;
          sender: { full_name: string | null } | { full_name: string | null }[] | null;
        }
      | null;
  };
  const starred = ((starRows ?? []) as unknown as StarRow[])
    .map((row) => (Array.isArray(row.message) ? row.message[0] : row.message))
    .filter((message): message is NonNullable<StarRow["message"]> =>
      Boolean(message && !message.deleted_at),
    )
    .map((message) => {
      const profile = Array.isArray(message.sender) ? message.sender[0] : message.sender;
      return {
        id: message.id,
        messageId: message.id,
        body: message.body,
        sender: profile?.full_name?.trim() || "Member",
        createdAt: message.created_at,
      };
    });

  return NextResponse.json({
    starred,
    media: media
      .filter((item) => item.kind === "image" || item.kind === "video")
      .map(({ path, ...item }) => ({ ...item, url: urlByPath.get(path) ?? null })),
    docs: media
      .filter((item) => item.kind === "document" || item.kind === "audio")
      .map(({ path, ...item }) => ({ ...item, url: urlByPath.get(path) ?? null })),
    links,
  });
}
