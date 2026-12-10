import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { communityError, requireCommunityAccess, type CommunityCaller } from "@/lib/community-access";
import { COMMUNITY_BUCKET, removeAcademyFiles } from "@/lib/community-feed";
import { loadCommunityPeople, loadCommunityPost } from "@/lib/community-posts";
import {
  COMMUNITY_REACTIONS,
  COMMUNITY_TOPICS,
  MAX_POST_IMAGE_BYTES,
  MAX_POST_MEDIA,
  MAX_POST_VIDEO_BYTES,
} from "@/lib/community-types";
import { resumableUploadUrl } from "@/lib/media-limits";
import { createNotification } from "@/lib/notifications";

const uuid = z.string().uuid();

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};
const topic = z.enum(COMMUNITY_TOPICS);

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upload"),
    traderId: uuid,
    fileName: z.string().min(1).max(200),
    contentType: z.enum([
      "image/jpeg", "image/png", "image/webp", "image/gif",
      "video/mp4", "video/webm", "video/quicktime",
    ]),
    sizeBytes: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("post"),
    traderId: uuid,
    topic,
    body: z.string().max(5000),
    mediaPaths: z.array(z.string().max(400)).max(MAX_POST_MEDIA).default([]),
  }),
  z.object({ action: z.literal("edit_post"), traderId: uuid, postId: uuid, topic, body: z.string().max(5000) }),
  z.object({ action: z.literal("delete_post"), traderId: uuid, postId: uuid }),
  z.object({
    action: z.literal("moderate"),
    traderId: uuid,
    postId: uuid,
    moderation: z.enum(["pin", "unpin", "hide", "show", "approve", "lock", "unlock"]),
  }),
  z.object({
    action: z.literal("comment"),
    traderId: uuid,
    postId: uuid,
    parentId: uuid.nullable().optional(),
    body: z.string().max(2000),
    mentions: z.array(uuid).max(20).default([]),
  }),
  z.object({ action: z.literal("delete_comment"), traderId: uuid, commentId: uuid }),
  z.object({
    action: z.literal("react"),
    traderId: uuid,
    targetType: z.enum(["post", "comment"]),
    targetId: uuid,
    emoji: z.enum(COMMUNITY_REACTIONS),
  }),
  z.object({
    action: z.literal("settings"),
    traderId: uuid,
    postPolicy: z.enum(["everyone", "approval", "mentors_only"]),
    commentsEnabled: z.boolean(),
  }),
  z.object({ action: z.literal("mute"), traderId: uuid, userId: uuid, muted: z.boolean() }),
  z.object({
    action: z.literal("report"),
    traderId: uuid,
    postId: uuid.nullable().optional(),
    commentId: uuid.nullable().optional(),
    reason: z.string().max(500).optional(),
  }),
  z.object({ action: z.literal("resolve_report"), traderId: uuid, reportId: uuid }),
]);

function excerpt(text: string, max = 90) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

async function notifyMentors(caller: CommunityCaller, title: string, body: string, postId: string) {
  const admin = createAdminClient();
  if (!admin) return;
  const { data } = await admin.from("trader_members").select("user_id").eq("trader_id", caller.traderId);
  await Promise.all(
    (data ?? [])
      .map((row) => row.user_id as string)
      .filter((id) => id !== caller.user.id)
      .map((userId) =>
        createNotification({
          userId,
          traderId: caller.traderId,
          type: "community_moderation",
          title,
          body,
          metadata: { postId },
        }),
      ),
  );
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const input = parsed.data;

  const access = await requireCommunityAccess(input.traderId);
  if ("error" in access) return access.error;
  const caller = access.caller;
  const { supabase, user, traderId } = caller;

  switch (input.action) {
    case "upload": {
      // Each person uploads into their own folder inside this academy; the
      // storage rules only allow that folder.
      const isVideo = input.contentType.startsWith("video/");
      const max = isVideo ? MAX_POST_VIDEO_BYTES : MAX_POST_IMAGE_BYTES;
      if (input.sizeBytes > max) {
        return NextResponse.json(
          { error: isVideo ? "Videos can be up to 500 MB." : "Photos can be up to 20 MB." },
          { status: 400 },
        );
      }
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!supabaseUrl) return NextResponse.json({ error: "Storage not configured." }, { status: 503 });
      const ext = EXTENSIONS[input.contentType];
      const path = `${traderId}/community/${user.id}/${crypto.randomUUID()}.${ext}`;
      return NextResponse.json({ bucket: COMMUNITY_BUCKET, path, uploadUrl: resumableUploadUrl(supabaseUrl) });
    }

    case "post": {
      const { data, error } = await supabase.rpc("create_community_post", {
        target_trader_id: traderId,
        post_topic: input.topic,
        post_body: input.body,
        post_media_paths: input.mediaPaths,
      });
      if (error) return communityError(error, "Could not publish your post.");
      const row = (data as { post_id: string; post_status: string }[] | null)?.[0];
      if (!row) return NextResponse.json({ error: "Could not publish your post." }, { status: 500 });
      if (row.post_status === "pending") {
        const people = await loadCommunityPeople(traderId, [user.id]);
        await notifyMentors(
          caller,
          `${people.get(user.id)?.name ?? "A student"} posted in the community`,
          `Waiting for your approval: ${excerpt(input.body) || "photos or videos"}`,
          row.post_id,
        );
      }
      const post = await loadCommunityPost(supabase, traderId, user.id, row.post_id);
      return NextResponse.json({ post }, { status: 201 });
    }

    case "edit_post": {
      const { error } = await supabase.rpc("edit_community_post", {
        target_post_id: input.postId,
        post_topic: input.topic,
        post_body: input.body,
      });
      if (error) return communityError(error, "Could not save your changes.");
      const post = await loadCommunityPost(supabase, traderId, user.id, input.postId);
      return NextResponse.json({ post });
    }

    case "delete_post": {
      const { data, error } = await supabase.rpc("delete_community_post", { target_post_id: input.postId });
      if (error) return communityError(error, "Could not delete the post.");
      await removeAcademyFiles(traderId, (data as string[] | null) ?? []);
      return NextResponse.json({ ok: true });
    }

    case "moderate": {
      const { data, error } = await supabase.rpc("moderate_community_post", {
        target_post_id: input.postId,
        moderation: input.moderation,
      });
      if (error) return communityError(error, "Could not update the post.");
      const row = (data as { author_id: string | null }[] | null)?.[0];
      if (input.moderation === "approve" && row?.author_id && row.author_id !== user.id) {
        await createNotification({
          userId: row.author_id,
          traderId,
          type: "community_post_approved",
          title: "Your community post is live",
          body: "A mentor approved your post.",
          metadata: { postId: input.postId },
        });
      }
      const post = await loadCommunityPost(supabase, traderId, user.id, input.postId);
      return NextResponse.json({ post });
    }

    case "comment": {
      const { data, error } = await supabase.rpc("create_community_comment", {
        target_post_id: input.postId,
        comment_body: input.body,
        target_parent_id: input.parentId ?? null,
        target_mentioned_user_ids: input.mentions,
      });
      if (error) return communityError(error, "Could not post your comment.");
      const row = (data as { comment_id: string; parent_id: string | null; mentioned_user_ids: string[] }[] | null)?.[0];
      const post = await loadCommunityPost(supabase, traderId, user.id, input.postId);
      if (!row || !post) return NextResponse.json({ post });

      // Tell the post's author, the person replied to and anyone mentioned,
      // once each, never the commenter themselves.
      const me = post.comments.find((c) => c.id === row.comment_id)?.authorName ?? "Someone";
      const told = new Set<string>([user.id]);
      const send = async (userId: string | null | undefined, type: string, title: string) => {
        if (!userId || told.has(userId)) return;
        told.add(userId);
        await createNotification({
          userId,
          traderId,
          type,
          title,
          body: excerpt(input.body),
          metadata: { postId: input.postId },
        });
      };
      for (const id of row.mentioned_user_ids ?? []) {
        await send(id, "community_mention", `${me} mentioned you in a comment`);
      }
      const parent = row.parent_id ? post.comments.find((c) => c.id === row.parent_id) : null;
      await send(parent?.authorId, "community_reply", `${me} replied to your comment`);
      await send(post.authorId, "community_comment", `${me} commented on your post`);
      return NextResponse.json({ post, commentId: row.comment_id }, { status: 201 });
    }

    case "delete_comment": {
      const { data: comment } = await supabase
        .from("community_comments")
        .select("post_id")
        .eq("id", input.commentId)
        .eq("trader_id", traderId)
        .maybeSingle();
      if (!comment) return NextResponse.json({ error: "Comment not found." }, { status: 404 });
      const { error } = await supabase.rpc("delete_community_comment", { target_comment_id: input.commentId });
      if (error) return communityError(error, "Could not delete the comment.");
      const post = await loadCommunityPost(supabase, traderId, user.id, comment.post_id as string);
      return NextResponse.json({ post });
    }

    case "react": {
      const { data, error } = await supabase.rpc("toggle_community_reaction", {
        reaction_target_type: input.targetType,
        reaction_target_id: input.targetId,
        reaction_emoji: input.emoji,
      });
      if (error) return communityError(error, "Could not save your reaction.");
      return NextResponse.json({ mine: (data as string | null) ?? null });
    }

    case "settings": {
      const { error } = await supabase.rpc("set_community_settings", {
        target_trader_id: traderId,
        new_post_policy: input.postPolicy,
        new_comments_enabled: input.commentsEnabled,
      });
      if (error) return communityError(error, "Could not save the settings.");
      return NextResponse.json({ ok: true });
    }

    case "mute": {
      const { error } = await supabase.rpc("set_community_mute", {
        target_trader_id: traderId,
        target_user_id: input.userId,
        muted: input.muted,
      });
      if (error) return communityError(error, "Could not update this member.");
      return NextResponse.json({ ok: true, muted: input.muted });
    }

    case "report": {
      if (!input.postId && !input.commentId) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      const { error } = await supabase.rpc("report_community_content", {
        target_post_id: input.postId ?? null,
        target_comment_id: input.commentId ?? null,
        report_reason: input.reason ?? "",
      });
      if (error) return communityError(error, "Could not send the report.");
      let postId = input.postId ?? null;
      if (!postId && input.commentId) {
        const { data: comment } = await supabase
          .from("community_comments")
          .select("post_id")
          .eq("id", input.commentId)
          .maybeSingle();
        postId = (comment?.post_id as string | undefined) ?? null;
      }
      if (postId) {
        await notifyMentors(
          caller,
          `A ${input.commentId ? "comment" : "post"} was reported in the community`,
          input.reason ? excerpt(input.reason) : "Open the community to review it.",
          postId,
        );
      }
      return NextResponse.json({ ok: true });
    }

    case "resolve_report": {
      const { error } = await supabase.rpc("resolve_community_report", { target_report_id: input.reportId });
      if (error) return communityError(error, "Could not close the report.");
      return NextResponse.json({ ok: true });
    }
  }
}
