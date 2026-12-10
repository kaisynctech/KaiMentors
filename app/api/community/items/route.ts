import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveMentorWorkspace } from "@/lib/entitlements";
import { isAcademyMediaPath, videoEmbedUrl } from "@/lib/community-media";
import { removeAcademyFiles, signAcademyMedia } from "@/lib/community-feed";

const createSchema = z.discriminatedUnion("type", [
  z.object({
    type:     z.literal("photo"),
    albumId:  z.string().uuid(),
    filePath: z.string().min(1).max(400),
    caption:  z.string().max(300).optional(),
  }),
  z.object({
    type:     z.literal("video_upload"),
    albumId:  z.string().uuid(),
    filePath: z.string().min(1).max(400),
    caption:  z.string().max(300).optional(),
  }),
  z.object({
    type:     z.literal("video_link"),
    albumId:  z.string().uuid(),
    videoUrl: z.string().trim().url().max(500),
    caption:  z.string().max(300).optional(),
  }),
]);

export async function POST(request: Request) {
  const workspaceResult = await requireActiveMentorWorkspace();
  if ("error" in workspaceResult) return workspaceResult.error;
  const { supabase, traderId, user } = workspaceResult.workspace;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const d = parsed.data;

  // The album must belong to this academy.
  const { data: album } = await supabase
    .from("gallery_albums")
    .select("id")
    .eq("id", d.albumId)
    .eq("trader_id", traderId)
    .maybeSingle();
  if (!album) return NextResponse.json({ error: "Album not found." }, { status: 404 });

  if (d.type === "video_link" && !videoEmbedUrl(d.videoUrl)) {
    return NextResponse.json({ error: "Use a YouTube or Vimeo link." }, { status: 400 });
  }
  if (d.type !== "video_link" && !isAcademyMediaPath(d.filePath, traderId, "gallery")) {
    return NextResponse.json({ error: "Invalid file." }, { status: 400 });
  }

  const filePath = d.type !== "video_link" ? d.filePath : null;
  const { data, error } = await supabase.from("gallery_items").insert({
    trader_id:  traderId,
    album_id:   d.albumId,
    type:       d.type,
    file_path:  filePath,
    video_url:  d.type === "video_link" ? d.videoUrl : null,
    caption:    d.caption?.trim() || null,
    created_by: user.id,
  }).select("id").single();

  if (error) return NextResponse.json({ error: "Could not save item." }, { status: 500 });
  const urls = await signAcademyMedia(traderId, [filePath]);
  return NextResponse.json(
    { itemId: data.id, mediaUrl: filePath ? (urls.get(filePath) ?? null) : null },
    { status: 201 },
  );
}

export async function DELETE(request: Request) {
  const workspaceResult = await requireActiveMentorWorkspace();
  if ("error" in workspaceResult) return workspaceResult.error;
  const { supabase, traderId } = workspaceResult.workspace;

  const { id } = await request.json().catch(() => ({})) as { id?: string };
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const { data: deleted, error } = await supabase
    .from("gallery_items")
    .delete()
    .eq("id", id)
    .eq("trader_id", traderId)
    .select("file_path");
  if (error) return NextResponse.json({ error: "Could not delete item." }, { status: 500 });
  if (!deleted?.length) return NextResponse.json({ error: "Item not found." }, { status: 404 });

  await removeAcademyFiles(traderId, deleted.map((row) => row.file_path));
  return NextResponse.json({ ok: true });
}

