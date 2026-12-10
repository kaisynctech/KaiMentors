import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActiveMentorWorkspace } from "@/lib/entitlements";
import { isAcademyMediaPath } from "@/lib/community-media";
import { removeAcademyFiles, signAcademyMedia } from "@/lib/community-feed";

const createSchema = z.object({
  body:      z.string().trim().min(1).max(2000),
  imagePath: z.string().min(1).max(400).optional(),
});

export async function POST(request: Request) {
  const workspaceResult = await requireActiveMentorWorkspace();
  if ("error" in workspaceResult) return workspaceResult.error;
  const { supabase, traderId, user } = workspaceResult.workspace;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const imagePath = parsed.data.imagePath ?? null;
  if (imagePath && !isAcademyMediaPath(imagePath, traderId, "trades")) {
    return NextResponse.json({ error: "Invalid image." }, { status: 400 });
  }

  const { data, error } = await supabase.from("trade_posts").insert({
    trader_id:  traderId,
    body:       parsed.data.body,
    image_path: imagePath,
    created_by: user.id,
  }).select("id").single();

  if (error) return NextResponse.json({ error: "Could not save post." }, { status: 500 });
  const urls = await signAcademyMedia(traderId, [imagePath]);
  return NextResponse.json(
    { postId: data.id, imageUrl: imagePath ? (urls.get(imagePath) ?? null) : null },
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
    .from("trade_posts")
    .delete()
    .eq("id", id)
    .eq("trader_id", traderId)
    .select("image_path");
  if (error) return NextResponse.json({ error: "Could not delete post." }, { status: 500 });
  if (!deleted?.length) return NextResponse.json({ error: "Post not found." }, { status: 404 });

  await removeAcademyFiles(traderId, deleted.map((row) => row.image_path));
  return NextResponse.json({ ok: true });
}
