import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MentorCommunity } from "@/components/mentor-community";
import { CommunityFeed } from "@/components/community-feed";
import { loadCommunityModeration, loadCommunityPage, loadCommunitySettings } from "@/lib/community-posts";
import { albumCoverPaths, countCommunityLikes, signAcademyMedia } from "@/lib/community-feed";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { getMentorWorkspace } from "@/lib/workspace";
import type { ComponentProps } from "react";

export const dynamic = "force-dynamic";

type GalleryItem = ComponentProps<typeof MentorCommunity>["itemsByAlbum"][string][number];

export default async function DashboardCommunityPage({
  searchParams,
}: {
  searchParams?: Promise<{ post?: string }>;
}) {
  const query = await searchParams;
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
  const { supabase, traderId, displayName, portal, user } = workspace;

  const [albumsResult, itemsResult] = await Promise.all([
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
  ]);

  const rawAlbums = albumsResult.data ?? [];
  const rawItems = itemsResult.data ?? [];
  const covers = albumCoverPaths({ albums: rawAlbums, items: rawItems });

  // One bulk signing call (only this academy's own paths) plus like totals.
  const [urlMap, likeCounts] = await Promise.all([
    signAcademyMedia(traderId, [
      ...covers.values(),
      ...rawItems.map((i) => i.file_path),
    ]),
    countCommunityLikes(traderId, rawItems.map((i) => i.id)),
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

  const [feed, settings, moderation] = await Promise.all([
    loadCommunityPage(supabase, { traderId, viewerId: user.id, isMentor: true }),
    loadCommunitySettings(supabase, traderId),
    loadCommunityModeration(supabase, traderId),
  ]);

  return (
    <DashboardShell
      activePath="/dashboard/community"
      description="Your academy feed and photo albums."
      title="Community"
      traderId={traderId}
      userLabel={displayName}
      portalName={portal.portal_name}
      portalSlug={portal.slug}
    >
      <MentorCommunity
        albums={albums}
        itemsByAlbum={itemsByAlbum}
        feed={
          <CommunityFeed
            focusPostId={query?.post ?? null}
            initial={feed}
            moderation={moderation}
            settings={settings}
            traderId={traderId}
            viewer={{ userId: user.id, isMentor: true, muted: false }}
          />
        }
      />
    </DashboardShell>
  );
}
