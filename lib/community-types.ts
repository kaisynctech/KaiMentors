// Shared types and labels for the community feed (server and browser).

export const COMMUNITY_TOPICS = [
  "general",
  "trade_ideas",
  "wins",
  "questions",
  "lessons",
  "announcements",
] as const;

export type CommunityTopic = (typeof COMMUNITY_TOPICS)[number];

export const TOPIC_LABELS: Record<CommunityTopic, string> = {
  general: "General",
  trade_ideas: "Trade ideas",
  wins: "Wins",
  questions: "Questions",
  lessons: "Lessons",
  announcements: "Announcements",
};

export const COMMUNITY_REACTIONS = ["👍", "❤️", "🔥", "😂", "😮", "👏"] as const;

export type ReactionSummary = {
  total: number;
  counts: Record<string, number>;
  mine: string | null;
};

export type CommunityMedia = { url: string; kind: "image" | "video" };

// Photos and videos are told apart by their file extension.
export function mediaKindFromPath(path: string): "image" | "video" {
  return /\.(mp4|webm|mov)$/i.test(path) ? "video" : "image";
}

export const MAX_POST_MEDIA = 10;
export const MAX_POST_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_POST_VIDEO_BYTES = 500 * 1024 * 1024;

export type CommunityComment = {
  id: string;
  postId: string;
  parentId: string | null;
  authorId: string | null;
  authorName: string;
  authorIsMentor: boolean;
  body: string;
  deleted: boolean;
  edited: boolean;
  createdAt: string;
  reactions: ReactionSummary;
};

export type CommunityPost = {
  id: string;
  authorId: string | null;
  authorName: string;
  authorIsMentor: boolean;
  topic: CommunityTopic;
  body: string;
  media: CommunityMedia[];
  status: "published" | "pending" | "hidden";
  pinned: boolean;
  commentsLocked: boolean;
  edited: boolean;
  createdAt: string;
  reactions: ReactionSummary;
  comments: CommunityComment[];
};

export type CommunitySettings = {
  postPolicy: "everyone" | "approval" | "mentors_only";
  commentsEnabled: boolean;
};

export type CommunityReport = {
  id: string;
  postId: string | null;
  commentId: string | null;
  reason: string | null;
  reporterName: string;
  excerpt: string;
  authorId: string | null;
  authorName: string;
  createdAt: string;
};

export type CommunityViewer = {
  userId: string;
  isMentor: boolean;
  muted: boolean;
};

export type CommunityFeedData = {
  pinned: CommunityPost[];
  posts: CommunityPost[];
  pending: CommunityPost[];
  nextCursor: string | null;
};

// Applies a reaction change to a summary (same emoji removes, another swaps).
export function applyReaction(summary: ReactionSummary, emoji: string | null): ReactionSummary {
  const counts = { ...summary.counts };
  let total = summary.total;
  if (summary.mine) {
    counts[summary.mine] = Math.max(0, (counts[summary.mine] ?? 1) - 1);
    if (counts[summary.mine] === 0) delete counts[summary.mine];
    total -= 1;
  }
  if (emoji) {
    counts[emoji] = (counts[emoji] ?? 0) + 1;
    total += 1;
  }
  return { total: Math.max(0, total), counts, mine: emoji };
}

// Finds "@Name" mentions picked from the suggestions that are still in the text.
export function mentionsStillInText(
  body: string,
  picked: { id: string; name: string }[],
): string[] {
  return [...new Set(picked.filter((person) => body.includes(`@${person.name}`)).map((person) => person.id))];
}
