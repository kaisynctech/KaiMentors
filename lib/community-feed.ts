import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { signedUrls } from "@/lib/signed-urls";
import { isAcademyMediaPath } from "@/lib/community-media";
import type { GalleryAlbum, GalleryItem, TradePost } from "@/components/community-view";

export const COMMUNITY_BUCKET = "academy-media";

// Signs only paths inside this academy's own folder, in one bulk call.
export async function signAcademyMedia(
  traderId: string,
  paths: (string | null | undefined)[],
): Promise<Map<string, string | null>> {
  const admin = createAdminClient();
  if (!admin) return new Map();
  return signedUrls(
    admin,
    COMMUNITY_BUCKET,
    paths.filter((path) => isAcademyMediaPath(path, traderId)),
  );
}

// Like totals for this academy's items and posts. Students can only read
// their own likes through RLS, so totals are counted server-side and always
// filtered to this academy.
export async function countCommunityLikes(
  traderId: string,
  targetIds: string[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const admin = createAdminClient();
  if (!admin || targetIds.length === 0) return counts;
  const { data } = await admin
    .from("community_likes")
    .select("target_id")
    .eq("trader_id", traderId)
    .in("target_id", targetIds);
  for (const row of data ?? []) {
    counts[row.target_id] = (counts[row.target_id] ?? 0) + 1;
  }
  return counts;
}

type FeedRows = {
  albums: { id: string; title: string; description: string | null; cover_path: string | null }[];
  items: {
    id: string;
    album_id: string;
    type: string;
    file_path: string | null;
    video_url: string | null;
    caption: string | null;
  }[];
};

// An album with no cover set shows its first photo instead.
export function albumCoverPaths(rows: FeedRows): Map<string, string | null> {
  const covers = new Map<string, string | null>();
  for (const album of rows.albums) {
    const firstPhoto = rows.items.find((item) => item.album_id === album.id && item.type === "photo" && item.file_path);
    covers.set(album.id, album.cover_path ?? firstPhoto?.file_path ?? null);
  }
  return covers;
}

// The student/academy Community feed for one academy.
export async function loadCommunityFeed(
  supabase: SupabaseClient,
  traderId: string,
  userId: string,
): Promise<{ albums: GalleryAlbum[]; items: GalleryItem[]; tradePosts: TradePost[] }> {
  const [albumsResult, itemsResult, postsResult, likesResult] = await Promise.all([
    supabase
      .from("gallery_albums")
      .select("id,title,description,cover_path")
      .eq("trader_id", traderId)
      .order("sort_order")
      .order("created_at"),
    supabase
      .from("gallery_items")
      .select("id,album_id,type,file_path,video_url,caption")
      .eq("trader_id", traderId)
      .order("sort_order")
      .order("created_at"),
    supabase
      .from("trade_posts")
      .select("id,body,image_path,created_at,profiles!created_by(full_name)")
      .eq("trader_id", traderId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("community_likes")
      .select("target_type,target_id")
      .eq("user_id", userId)
      .eq("trader_id", traderId),
  ]);

  const rawAlbums = albumsResult.data ?? [];
  const rawItems = itemsResult.data ?? [];
  const rawPosts = postsResult.data ?? [];
  const myLikes = new Set((likesResult.data ?? []).map((l) => `${l.target_type}:${l.target_id}`));
  const covers = albumCoverPaths({ albums: rawAlbums, items: rawItems });

  const [urlMap, countMap] = await Promise.all([
    signAcademyMedia(traderId, [
      ...covers.values(),
      ...rawItems.map((i) => i.file_path),
      ...rawPosts.map((p) => p.image_path),
    ]),
    countCommunityLikes(traderId, [...rawItems.map((i) => i.id), ...rawPosts.map((p) => p.id)]),
  ]);
  const url = (path: string | null | undefined) => (path ? (urlMap.get(path) ?? null) : null);

  const itemCountByAlbum: Record<string, number> = {};
  for (const item of rawItems) {
    itemCountByAlbum[item.album_id] = (itemCountByAlbum[item.album_id] ?? 0) + 1;
  }
  const albumTitle = new Map(rawAlbums.map((a) => [a.id, a.title]));

  return {
    albums: rawAlbums.map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      coverUrl: url(covers.get(a.id)),
      itemCount: itemCountByAlbum[a.id] ?? 0,
    })),
    items: rawItems.map((item) => ({
      id: item.id,
      albumId: item.album_id,
      albumTitle: albumTitle.get(item.album_id) ?? "",
      type: item.type as GalleryItem["type"],
      mediaUrl: url(item.file_path),
      videoUrl: item.video_url ?? null,
      caption: item.caption,
      likeCount: countMap[item.id] ?? 0,
      likedByMe: myLikes.has(`gallery_item:${item.id}`),
    })),
    tradePosts: rawPosts.map((post) => {
      const profile = Array.isArray(post.profiles) ? post.profiles[0] : post.profiles;
      return {
        id: post.id,
        body: post.body,
        imageUrl: url(post.image_path),
        createdAt: post.created_at,
        likeCount: countMap[post.id] ?? 0,
        likedByMe: myLikes.has(`trade_post:${post.id}`),
        authorName: (profile as { full_name?: string } | null)?.full_name ?? "Mentor",
      };
    }),
  };
}

// Removes this academy's own files from storage after their rows are gone.
export async function removeAcademyFiles(traderId: string, paths: (string | null | undefined)[]) {
  const own = paths.filter((path): path is string => isAcademyMediaPath(path, traderId));
  const admin = createAdminClient();
  if (!admin || own.length === 0) return;
  await admin.storage.from(COMMUNITY_BUCKET).remove(own);
}
