import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { signAcademyMedia } from "@/lib/community-feed";
import {
  COMMUNITY_TOPICS,
  mediaKindFromPath,
  type CommunityComment,
  type CommunityPost,
  type CommunityReport,
  type CommunitySettings,
  type CommunityTopic,
  type ReactionSummary,
} from "@/lib/community-types";

export const FEED_PAGE_SIZE = 20;

type PostRow = {
  id: string;
  trader_id: string;
  author_id: string | null;
  topic: string;
  body: string;
  media_paths: string[] | null;
  status: string;
  pinned_at: string | null;
  comments_locked: boolean;
  edited_at: string | null;
  created_at: string;
};

type CommentRow = {
  id: string;
  post_id: string;
  parent_id: string | null;
  author_id: string | null;
  body: string;
  deleted_at: string | null;
  edited_at: string | null;
  created_at: string;
};

const POST_COLUMNS =
  "id,trader_id,author_id,topic,body,media_paths,status,pinned_at,comments_locked,edited_at,created_at";
const COMMENT_COLUMNS = "id,post_id,parent_id,author_id,body,deleted_at,edited_at,created_at";

export function isCommunityTopic(value: unknown): value is CommunityTopic {
  return typeof value === "string" && (COMMUNITY_TOPICS as readonly string[]).includes(value);
}

// Names and roles for the people shown in this academy's feed. Read with the
// admin client (students can't read other profiles), always for this academy.
export async function loadCommunityPeople(
  traderId: string,
  userIds: (string | null)[],
): Promise<Map<string, { name: string; isMentor: boolean }>> {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  const people = new Map<string, { name: string; isMentor: boolean }>();
  const admin = createAdminClient();
  if (!admin || ids.length === 0) return people;

  const [profiles, mentors, applications] = await Promise.all([
    admin.from("profiles").select("id,full_name").in("id", ids),
    admin.from("trader_members").select("user_id").eq("trader_id", traderId).in("user_id", ids),
    admin
      .from("student_applications")
      .select("student_user_id,full_name")
      .eq("trader_id", traderId)
      .in("student_user_id", ids),
  ]);
  const mentorIds = new Set((mentors.data ?? []).map((row) => row.user_id as string));
  const applicationNames = new Map(
    (applications.data ?? []).map((row) => [row.student_user_id as string, (row.full_name as string | null) ?? ""]),
  );
  const profileNames = new Map(
    (profiles.data ?? []).map((row) => [row.id as string, (row.full_name as string | null) ?? ""]),
  );
  for (const id of ids) {
    const name = profileNames.get(id)?.trim() || applicationNames.get(id)?.trim() || "Member";
    people.set(id, { name, isMentor: mentorIds.has(id) });
  }
  return people;
}

function summarise(
  rows: { target_id: string; user_id: string; emoji: string }[],
  viewerId: string,
): Map<string, ReactionSummary> {
  const map = new Map<string, ReactionSummary>();
  for (const row of rows) {
    const summary = map.get(row.target_id) ?? { total: 0, counts: {}, mine: null };
    summary.total += 1;
    summary.counts[row.emoji] = (summary.counts[row.emoji] ?? 0) + 1;
    if (row.user_id === viewerId) summary.mine = row.emoji;
    map.set(row.target_id, summary);
  }
  return map;
}

const EMPTY_REACTIONS: ReactionSummary = { total: 0, counts: {}, mine: null };

// Turns post rows into feed posts with comments, reactions, names and photos.
export async function hydratePosts(
  supabase: SupabaseClient,
  traderId: string,
  viewerId: string,
  rows: PostRow[],
): Promise<CommunityPost[]> {
  if (rows.length === 0) return [];
  const postIds = rows.map((row) => row.id);

  const { data: commentData } = await supabase
    .from("community_comments")
    .select(COMMENT_COLUMNS)
    .eq("trader_id", traderId)
    .in("post_id", postIds)
    .order("created_at")
    .limit(1000);
  const comments = (commentData ?? []) as CommentRow[];

  const targetIds = [...postIds, ...comments.map((comment) => comment.id)];
  const { data: reactionData } = await supabase
    .from("community_reactions")
    .select("target_type,target_id,user_id,emoji")
    .eq("trader_id", traderId)
    .in("target_id", targetIds);
  const reactionRows = (reactionData ?? []) as {
    target_type: string;
    target_id: string;
    user_id: string;
    emoji: string;
  }[];
  const postReactions = summarise(reactionRows.filter((r) => r.target_type === "post"), viewerId);
  const commentReactions = summarise(reactionRows.filter((r) => r.target_type === "comment"), viewerId);

  const [people, urls] = await Promise.all([
    loadCommunityPeople(traderId, [
      ...rows.map((row) => row.author_id),
      ...comments.map((comment) => comment.author_id),
    ]),
    signAcademyMedia(traderId, rows.flatMap((row) => row.media_paths ?? [])),
  ]);

  const commentsByPost = new Map<string, CommunityComment[]>();
  for (const comment of comments) {
    const author = comment.author_id ? people.get(comment.author_id) : undefined;
    const list = commentsByPost.get(comment.post_id) ?? [];
    list.push({
      id: comment.id,
      postId: comment.post_id,
      parentId: comment.parent_id,
      authorId: comment.author_id,
      authorName: author?.name ?? "Member",
      authorIsMentor: author?.isMentor ?? false,
      body: comment.deleted_at ? "" : comment.body,
      deleted: !!comment.deleted_at,
      edited: !!comment.edited_at,
      createdAt: comment.created_at,
      reactions: commentReactions.get(comment.id) ?? EMPTY_REACTIONS,
    });
    commentsByPost.set(comment.post_id, list);
  }

  return rows.map((row) => {
    const author = row.author_id ? people.get(row.author_id) : undefined;
    return {
      id: row.id,
      authorId: row.author_id,
      authorName: author?.name ?? "Member",
      authorIsMentor: author?.isMentor ?? false,
      topic: isCommunityTopic(row.topic) ? row.topic : "general",
      body: row.body,
      media: (row.media_paths ?? []).flatMap((path) => {
        const url = urls.get(path);
        return url ? [{ url, kind: mediaKindFromPath(path) }] : [];
      }),
      status: row.status as CommunityPost["status"],
      pinned: !!row.pinned_at,
      commentsLocked: row.comments_locked,
      edited: !!row.edited_at,
      createdAt: row.created_at,
      reactions: postReactions.get(row.id) ?? EMPTY_REACTIONS,
      comments: commentsByPost.get(row.id) ?? [],
    };
  });
}

// One page of the feed. The first page also returns pinned posts, and for
// mentors the posts waiting for approval.
export async function loadCommunityPage(
  supabase: SupabaseClient,
  options: {
    traderId: string;
    viewerId: string;
    isMentor: boolean;
    topic?: CommunityTopic | null;
    before?: string | null;
  },
): Promise<{ pinned: CommunityPost[]; posts: CommunityPost[]; pending: CommunityPost[]; nextCursor: string | null }> {
  const { traderId, viewerId, isMentor, topic, before } = options;

  let query = supabase
    .from("community_posts")
    .select(POST_COLUMNS)
    .eq("trader_id", traderId)
    .is("pinned_at", null)
    .order("created_at", { ascending: false })
    .limit(FEED_PAGE_SIZE + 1);
  // Mentors see hidden posts (to show them again) but pending ones sit in
  // their own list; students see published posts plus their own.
  query = isMentor
    ? query.in("status", ["published", "hidden"])
    : query.or(`status.eq.published,author_id.eq.${viewerId}`);
  if (topic) query = query.eq("topic", topic);
  if (before) query = query.lt("created_at", before);

  const firstPage = !before;
  const [pageResult, pinnedResult, pendingResult] = await Promise.all([
    query,
    firstPage
      ? (() => {
          let pinned = supabase
            .from("community_posts")
            .select(POST_COLUMNS)
            .eq("trader_id", traderId)
            .eq("status", "published")
            .not("pinned_at", "is", null)
            .order("pinned_at", { ascending: false })
            .limit(10);
          if (topic) pinned = pinned.eq("topic", topic);
          return pinned;
        })()
      : Promise.resolve({ data: [] }),
    firstPage && isMentor
      ? supabase
          .from("community_posts")
          .select(POST_COLUMNS)
          .eq("trader_id", traderId)
          .eq("status", "pending")
          .order("created_at")
          .limit(50)
      : Promise.resolve({ data: [] }),
  ]);

  const pageRows = (pageResult.data ?? []) as PostRow[];
  const hasMore = pageRows.length > FEED_PAGE_SIZE;
  const visibleRows = pageRows.slice(0, FEED_PAGE_SIZE);

  const all = await hydratePosts(supabase, traderId, viewerId, [
    ...((pinnedResult.data ?? []) as PostRow[]),
    ...((pendingResult.data ?? []) as PostRow[]),
    ...visibleRows,
  ]);
  const byId = new Map(all.map((post) => [post.id, post]));
  const pick = (rows: PostRow[]) => rows.map((row) => byId.get(row.id)).filter((p): p is CommunityPost => !!p);

  return {
    pinned: pick((pinnedResult.data ?? []) as PostRow[]),
    pending: pick((pendingResult.data ?? []) as PostRow[]),
    posts: pick(visibleRows),
    nextCursor: hasMore ? (visibleRows.at(-1)?.created_at ?? null) : null,
  };
}

export async function loadCommunityPost(
  supabase: SupabaseClient,
  traderId: string,
  viewerId: string,
  postId: string,
): Promise<CommunityPost | null> {
  const { data } = await supabase
    .from("community_posts")
    .select(POST_COLUMNS)
    .eq("trader_id", traderId)
    .eq("id", postId)
    .maybeSingle();
  if (!data) return null;
  const [post] = await hydratePosts(supabase, traderId, viewerId, [data as PostRow]);
  return post ?? null;
}

export async function loadCommunitySettings(
  supabase: SupabaseClient,
  traderId: string,
): Promise<CommunitySettings> {
  const { data } = await supabase
    .from("community_settings")
    .select("post_policy,comments_enabled")
    .eq("trader_id", traderId)
    .maybeSingle();
  return {
    postPolicy: (data?.post_policy as CommunitySettings["postPolicy"]) ?? "everyone",
    commentsEnabled: data?.comments_enabled ?? true,
  };
}

export async function loadIsCommunityMuted(
  supabase: SupabaseClient,
  traderId: string,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("community_mutes")
    .select("user_id")
    .eq("trader_id", traderId)
    .eq("user_id", userId)
    .maybeSingle();
  return !!data;
}

// Open reports and muted students, for the mentor's moderation panel.
export async function loadCommunityModeration(
  supabase: SupabaseClient,
  traderId: string,
): Promise<{ reports: CommunityReport[]; muted: { userId: string; name: string }[] }> {
  const [reportsResult, mutesResult] = await Promise.all([
    supabase
      .from("community_reports")
      .select("id,post_id,comment_id,reporter_id,reason,created_at")
      .eq("trader_id", traderId)
      .is("resolved_at", null)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("community_mutes").select("user_id").eq("trader_id", traderId),
  ]);
  const reportRows = reportsResult.data ?? [];
  const muteRows = mutesResult.data ?? [];

  const commentIds = reportRows.map((r) => r.comment_id).filter((id): id is string => !!id);
  const postIds = reportRows.map((r) => r.post_id).filter((id): id is string => !!id);
  const [comments, posts] = await Promise.all([
    commentIds.length
      ? supabase.from("community_comments").select("id,body,author_id").eq("trader_id", traderId).in("id", commentIds)
      : Promise.resolve({ data: [] as { id: string; body: string; author_id: string | null }[] }),
    postIds.length
      ? supabase.from("community_posts").select("id,body,author_id").eq("trader_id", traderId).in("id", postIds)
      : Promise.resolve({ data: [] as { id: string; body: string; author_id: string | null }[] }),
  ]);
  const commentMap = new Map((comments.data ?? []).map((c) => [c.id, c]));
  const postMap = new Map((posts.data ?? []).map((p) => [p.id, p]));

  const people = await loadCommunityPeople(traderId, [
    ...reportRows.map((r) => r.reporter_id as string | null),
    ...muteRows.map((m) => m.user_id as string),
    ...[...commentMap.values()].map((c) => c.author_id),
    ...[...postMap.values()].map((p) => p.author_id),
  ]);

  return {
    reports: reportRows.map((r) => {
      const target = r.comment_id ? commentMap.get(r.comment_id) : r.post_id ? postMap.get(r.post_id) : undefined;
      return {
        id: r.id as string,
        postId: r.post_id as string | null,
        commentId: r.comment_id as string | null,
        reason: (r.reason as string | null) ?? null,
        reporterName: r.reporter_id ? (people.get(r.reporter_id as string)?.name ?? "Member") : "Member",
        excerpt: (target?.body ?? "").slice(0, 200),
        authorId: target?.author_id ?? null,
        authorName: target?.author_id ? (people.get(target.author_id)?.name ?? "Member") : "Member",
        createdAt: r.created_at as string,
      };
    }),
    muted: muteRows.map((m) => ({
      userId: m.user_id as string,
      name: people.get(m.user_id as string)?.name ?? "Member",
    })),
  };
}
