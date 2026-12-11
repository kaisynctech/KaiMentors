import { NextResponse } from "next/server";
import { z } from "zod";
import { requireMentorCourseContext } from "@/lib/course-access";
import { ownedMediaDurationForLesson } from "@/lib/lesson-duration";
import { safeExternalUrl, sanitizeLessonHtml } from "@/lib/safe-html";

const blockSchema = z.object({
  blockType: z.enum(["rich_text", "video", "pdf", "image", "gallery", "link"]),
  sortOrder: z.number().int().min(0).max(100000),
  mediaId: z.string().uuid().nullable().optional(),
  galleryMediaIds: z.array(z.string().uuid()).optional().default([]),
  text: z.string().max(50000).optional(),
  url: z.string().url().max(2000).optional(),
  label: z.string().max(200).optional(),
  caption: z.string().max(500).optional(),
  isRequired: z.boolean().default(false),
});

const schema = z.object({
  moduleId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(1200).nullable().optional(),
  durationSeconds: z.number().int().positive().max(86400).nullable().optional(),
  status: z.enum(["draft", "published", "archived"]),
  sortOrder: z.number().int().min(0).max(100000),
  isRequired: z.boolean().default(true),
  blocks: z.array(blockSchema).max(50).optional().default([]),
});

function buildContent(block: z.infer<typeof blockSchema>) {
  if (block.blockType === "rich_text") return { html: sanitizeLessonHtml(block.text ?? "") };
  if (block.blockType === "link") return { url: safeExternalUrl(block.url) ?? "", label: block.label ?? "" };
  return { caption: block.caption ?? "" };
}

function blocksMissingMedia(blocks: z.infer<typeof blockSchema>[]) {
  return blocks.some((block) => {
    if (block.blockType === "video" || block.blockType === "pdf" || block.blockType === "image") {
      return !block.mediaId;
    }
    if (block.blockType === "gallery") {
      return !(block.galleryMediaIds ?? []).length;
    }
    return false;
  });
}

function blocksWithBadLinks(blocks: z.infer<typeof blockSchema>[]) {
  return blocks.some((block) => block.blockType === "link" && !safeExternalUrl(block.url));
}

export async function POST(request: Request, { params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  const context = await requireMentorCourseContext();
  if (!context.ok) return NextResponse.json({ error: context.error }, { status: context.status });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid lesson details." }, { status: 400 });
  if (blocksMissingMedia(parsed.data.blocks)) {
    return NextResponse.json(
      { error: "Upload a file or choose one from the library for each video, PDF, or image block." },
      { status: 400 },
    );
  }
  if (blocksWithBadLinks(parsed.data.blocks)) {
    return NextResponse.json(
      { error: "Each link needs a full web address starting with https://" },
      { status: 400 },
    );
  }
  const { data: module } = await context.supabase.from("course_modules").select("id").eq("id", parsed.data.moduleId).eq("course_id", courseId).eq("trader_id", context.traderId).maybeSingle();
  if (!module) return NextResponse.json({ error: "Course module not found." }, { status: 404 });
  const media = await ownedMediaDurationForLesson(context.supabase, context.traderId, parsed.data.blocks);
  if (!media.ok) return NextResponse.json({ error: media.error }, { status: 400 });
  const { data, error } = await context.supabase.from("lessons").insert({
    trader_id: context.traderId, course_id: courseId, module_id: module.id,
    title: parsed.data.title, description: parsed.data.description ?? null,
    duration_seconds: media.durationSeconds, status: parsed.data.status,
    sort_order: parsed.data.sortOrder, is_required: parsed.data.isRequired,
    published_at: parsed.data.status === "published" ? new Date().toISOString() : null,
    created_by: context.user.id,
  }).select("id").single();
  if (error) return NextResponse.json({ error: "Lesson could not be created." }, { status: 400 });

  const blocks = parsed.data.blocks;

  if (blocks.length > 0) {
    for (const block of blocks) {
      const { data: blockData, error: blockError } = await context.supabase
        .from("lesson_content_blocks")
        .insert({
          lesson_id: data.id,
          course_id: courseId,
          trader_id: context.traderId,
          created_by: context.user.id,
          block_type: block.blockType,
          sort_order: block.sortOrder,
          media_id: block.mediaId ?? null,
          content: buildContent(block),
          is_required: block.isRequired ?? false,
        })
        .select("id")
        .single();

      if (blockError || !blockData) {
        await context.supabase.from("lessons").delete().eq("id", data.id);
        return NextResponse.json({ error: "A content block could not be saved." }, { status: 400 });
      }

      if (block.blockType === "gallery") {
        for (const [i, mediaId] of (block.galleryMediaIds ?? []).entries()) {
          await context.supabase.from("lesson_content_block_media").insert({
            block_id: blockData.id,
            trader_id: context.traderId,
            course_id: courseId,
            lesson_id: data.id,
            media_id: mediaId,
            sort_order: i,
          });
        }
      }
    }
  }

  return NextResponse.json({ lessonId: data.id, blockCount: blocks.length }, { status: 201 });
}
