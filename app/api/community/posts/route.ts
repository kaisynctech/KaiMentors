import { NextResponse } from "next/server";
import { requireCommunityAccess } from "@/lib/community-access";
import { isCommunityTopic, loadCommunityPage, loadCommunityPost } from "@/lib/community-posts";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const access = await requireCommunityAccess(url.searchParams.get("traderId"));
  if ("error" in access) return access.error;
  const { supabase, user, traderId, isMentor } = access.caller;

  const postId = url.searchParams.get("postId");
  if (postId) {
    const post = await loadCommunityPost(supabase, traderId, user.id, postId);
    if (!post) return NextResponse.json({ error: "Post not found." }, { status: 404 });
    return NextResponse.json({ post });
  }

  const topic = url.searchParams.get("topic");
  const before = url.searchParams.get("before");
  const page = await loadCommunityPage(supabase, {
    traderId,
    viewerId: user.id,
    isMentor,
    topic: isCommunityTopic(topic) ? topic : null,
    before: before && !Number.isNaN(Date.parse(before)) ? before : null,
  });
  return NextResponse.json(page);
}
