import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MentorCommunity } from "@/components/mentor-community";
import { albumCoverPaths, countCommunityLikes, signAcademyMedia } from "@/lib/community-feed";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { getMentorWorkspace } from "@/lib/workspace";
import type { ComponentProps } from "react";

export const dynamic = "force-dynamic";

type GalleryItem = ComponentProps<typeof MentorCommunity>["itemsByAlbum"][string][number];

export default async function DashboardCommunityPage() {
  const workspace = await getMentorWorkspace();
  if (!workspace) redirect("/login");
  if (
    !isPortalFeatureEnabled(
      workspace.studentPortalFeatures,
      "community",
      workspace.accessModel,
    )
  ) {
    redirect("/dashboard");
  }
  const { supabase, traderId, displayName, portal } = workspace;

  const [albumsResult, itemsResult, postsResult] = await Promise.all([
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
      .select("id,body,image_path,created_at")
      .eq("trader_id", traderId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const rawAlbums = albumsResult.data ?? [];
  const rawItems = itemsResult.data ?? [];
  const rawPosts = postsResult.data ?? [];
  const covers = albumCoverPaths({ albums: rawAlbums, items: rawItems });

  // One bulk signing call (only this academy's own paths) plus like totals.
  const [urlMap, likeCounts] = await Promise.all([
    signAcademyMedia(traderId, [
      ...covers.values(),
      ...rawItems.map((i) => i.file_path),
      ...rawPosts.map((p) => p.image_path),
    ]),
    countCommunityLikes(traderId, [...rawItems.map((i) => i.id), ...rawPosts.map((p) => p.id)]),
  ]);

  const itemCountByAlbum: Record<string, number> = {};
  for (const item of rawItems) {
    itemCountByAlbum[item.album_id] = (itemCountByAlbum[item.album_id] ?? 0) + 1;
  }

  const albums = rawAlbums.map((a) => ({
    id: a.id,
    title: a.title,
    description: a.description,
    coverUrl: urlMap.get(covers.get(a.id) ?? "") ?? null,
    itemCount: itemCountByAlbum[a.id] ?? 0,
  }));

  const itemsByAlbum: Record<string, GalleryItem[]> = {};
  for (const item of rawItems) {
    const mediaUrl = item.file_path ? (urlMap.get(item.file_path) ?? null) : null;
    if (!itemsByAlbum[item.album_id]) itemsByAlbum[item.album_id] = [];
    itemsByAlbum[item.album_id].push({
      id: item.id,
      type: item.type as GalleryItem["type"],
      mediaUrl,
      videoUrl: item.video_url,
      caption: item.caption,
      likeCount: likeCounts[item.id] ?? 0,
    });
  }

  const tradePosts = rawPosts.map((post) => ({
    id: post.id,
    body: post.body,
    imageUrl: post.image_path ? (urlMap.get(post.image_path) ?? null) : null,
    createdAt: post.created_at,
    likeCount: likeCounts[post.id] ?? 0,
  }));

  return (
    <DashboardShell
      activePath="/dashboard/community"
      description="Upload gallery albums and post your daily trades."
      title="Community"
      traderId={traderId}
      userLabel={displayName}
      portalName={portal.portal_name}
      portalSlug={portal.slug}
    >
      <MentorCommunity
        albums={albums}
        itemsByAlbum={itemsByAlbum}
        tradePosts={tradePosts}
      />
    </DashboardShell>
  );
}
