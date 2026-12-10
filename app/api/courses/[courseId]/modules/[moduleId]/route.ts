import { NextResponse } from "next/server";
import { z } from "zod";
import { requireMentorCourseContext } from "@/lib/course-access";

const schema = z.object({
  requiresPreviousCompletion: z.boolean(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ courseId: string; moduleId: string }> },
) {
  const { courseId, moduleId } = await params;
  const context = await requireMentorCourseContext();
  if (!context.ok)
    return NextResponse.json({ error: context.error }, { status: context.status });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid module update." }, { status: 400 });

  const { error } = await context.supabase
    .from("course_modules")
    .update({ requires_previous_completion: parsed.data.requiresPreviousCompletion })
    .eq("id", moduleId)
    .eq("course_id", courseId)
    .eq("trader_id", context.traderId);

  if (error)
    return NextResponse.json({ error: "Module could not be updated." }, { status: 400 });

  return NextResponse.json({ status: "updated" });
}

// A module whose lessons students have started is archived with its lessons
// (hidden from students, progress kept); otherwise it is removed.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ courseId: string; moduleId: string }> },
) {
  const { courseId, moduleId } = await params;
  const context = await requireMentorCourseContext();
  if (!context.ok)
    return NextResponse.json({ error: context.error }, { status: context.status });

  const { data: mod } = await context.supabase
    .from("course_modules")
    .select("id")
    .eq("id", moduleId)
    .eq("course_id", courseId)
    .eq("trader_id", context.traderId)
    .maybeSingle();
  if (!mod) return NextResponse.json({ error: "Module not found." }, { status: 404 });

  const { data: lessons } = await context.supabase
    .from("lessons")
    .select("id")
    .eq("module_id", moduleId)
    .eq("trader_id", context.traderId);
  const lessonIds = (lessons ?? []).map((lesson) => lesson.id);

  let started = 0;
  if (lessonIds.length) {
    const { count } = await context.supabase
      .from("lesson_progress")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", context.traderId)
      .in("lesson_id", lessonIds);
    started = count ?? 0;
  }

  if (started > 0) {
    const now = new Date().toISOString();
    const [lessonUpdate, moduleUpdate] = await Promise.all([
      context.supabase
        .from("lessons")
        .update({ status: "archived", updated_at: now })
        .eq("module_id", moduleId)
        .eq("trader_id", context.traderId),
      context.supabase
        .from("course_modules")
        .update({ status: "archived", updated_at: now })
        .eq("id", moduleId)
        .eq("trader_id", context.traderId),
    ]);
    if (lessonUpdate.error || moduleUpdate.error)
      return NextResponse.json({ error: "Module could not be archived." }, { status: 400 });
    return NextResponse.json({ status: "archived" });
  }

  if (lessonIds.length) {
    const { error: lessonError } = await context.supabase
      .from("lessons")
      .delete()
      .eq("module_id", moduleId)
      .eq("trader_id", context.traderId);
    if (lessonError)
      return NextResponse.json({ error: "Module could not be deleted." }, { status: 400 });
  }
  const { error } = await context.supabase
    .from("course_modules")
    .delete()
    .eq("id", moduleId)
    .eq("trader_id", context.traderId);
  if (error) return NextResponse.json({ error: "Module could not be deleted." }, { status: 400 });
  return NextResponse.json({ status: "deleted" });
}
