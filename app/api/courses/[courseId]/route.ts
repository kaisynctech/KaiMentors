import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { resolveActiveTraderId } from "@/lib/active-workspace";

const updateSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(1200).nullable(),
    status: z.enum(["draft", "published", "archived"]),
    sortOrder: z.coerce.number().int().min(0).max(100000),
    accessMode: z.enum(["all_verified", "restricted", "one_to_one"]),
    groupIds: z.array(z.string().uuid()).max(100),
    studentIds: z.array(z.string().uuid()).max(100),
    acknowledgeImpact: z.boolean(),
  })
  .superRefine((value, context) => {
    if (value.accessMode === "restricted" && value.groupIds.length + value.studentIds.length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Restricted courses require a group.",
        path: ["accessMode"],
      });
    }
    if (value.accessMode === "one_to_one" && value.studentIds.length !== 1) context.addIssue({ code: z.ZodIssueCode.custom, message: "One-to-one courses require exactly one student.", path: ["studentIds"] });
  });

const thumbnailTypes = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);

interface CourseRouteProps {
  params: Promise<{ courseId: string }>;
}

export async function PATCH(request: Request, { params }: CourseRouteProps) {
  const { courseId } = await params;
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Course management is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const activeTraderId = await resolveActiveTraderId(supabase, user.id);
  const membership = activeTraderId ? { trader_id: activeTraderId } : null;
  if (!membership) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { data: existing } = await supabase
    .from("courses")
    .select("id,cover_path,status,sort_order,access_mode")
    .eq("id", courseId)
    .eq("trader_id", membership.trader_id)
    .maybeSingle();
  if (!existing) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  const formData = await request.formData();
  const parsed = updateSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") || null,
    status: formData.get("status"),
    sortOrder: formData.get("sortOrder"),
    accessMode: formData.get("accessMode") ?? formData.get("accessScope"),
    groupIds: formData.getAll("groupIds"),
    studentIds: formData.getAll("studentIds"),
    acknowledgeImpact: formData.get("acknowledgeImpact") === "true",
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the course details." },
      { status: 400 },
    );
  }

  const materialChange = existing.status !== parsed.data.status || existing.sort_order !== parsed.data.sortOrder || existing.access_mode !== parsed.data.accessMode;
  if (materialChange && !parsed.data.acknowledgeImpact) {
    const { count } = await supabase.from("lesson_progress").select("*", { count: "exact", head: true }).eq("course_id", courseId);
    if ((count ?? 0) > 0) return NextResponse.json({ error: "This change affects active learners. Confirm the impact before continuing.", requiresConfirmation: true }, { status: 409 });
  }

  if (parsed.data.groupIds.length) {
    const { count } = await supabase
      .from("student_groups")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", membership.trader_id)
      .in("id", parsed.data.groupIds);
    if (count !== new Set(parsed.data.groupIds).size) {
      return NextResponse.json(
        { error: "One or more selected student groups are invalid." },
        { status: 400 },
      );
    }
  }

  let coverPath = existing.cover_path as string | null;
  const removeThumbnail = formData.get("removeThumbnail") === "true";
  if (removeThumbnail && coverPath) {
    await supabase.storage.from("course-content").remove([coverPath]);
    coverPath = null;
  }
  const thumbnail = formData.get("thumbnail");
  if (thumbnail instanceof File && thumbnail.size > 0) {
    const extension = thumbnailTypes.get(thumbnail.type);
    if (!extension || thumbnail.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Use a PNG, JPG, or WebP thumbnail smaller than 5 MB." },
        { status: 400 },
      );
    }

    const nextPath = `${membership.trader_id}/${courseId}/thumbnail-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from("course-content")
      .upload(nextPath, thumbnail, {
        cacheControl: "3600",
        contentType: thumbnail.type,
        upsert: false,
      });
    if (uploadError) {
      return NextResponse.json(
        { error: "The course thumbnail could not be uploaded." },
        { status: 400 },
      );
    }
    coverPath = nextPath;
  }

  const { error } = await supabase.rpc("update_course_curriculum_settings", {
    target_course_id: courseId,
    target_title: parsed.data.title,
    target_description: parsed.data.description,
    target_status: parsed.data.status,
    target_sort_order: parsed.data.sortOrder,
    target_cover_path: coverPath,
    target_mode: parsed.data.accessMode,
    target_group_ids: parsed.data.groupIds,
    target_student_ids: parsed.data.studentIds,
  });
  if (error) {
    if (coverPath !== existing.cover_path && coverPath) {
      await supabase.storage.from("course-content").remove([coverPath]);
    }
    return NextResponse.json(
      { error: "The course could not be updated." },
      { status: 400 },
    );
  }

  // Cascade: whenever a course is saved as published, auto-publish all
  // its modules and lessons — published course means all content is live.
  if (parsed.data.status === "published") {
    await Promise.all([
      supabase
        .from("course_modules")
        .update({ status: "published" })
        .eq("course_id", courseId)
        .eq("trader_id", membership.trader_id),
      supabase
        .from("lessons")
        .update({ status: "published" })
        .eq("course_id", courseId)
        .eq("trader_id", membership.trader_id),
    ]);
  }

  if (existing.cover_path && coverPath !== existing.cover_path) {
    await supabase.storage
      .from("course-content")
      .remove([existing.cover_path]);
  }

  return NextResponse.json({ status: "updated" });
}

export async function DELETE(request: Request, { params }: CourseRouteProps) {
  const { courseId } = await params;
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Not configured." }, { status: 503 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const activeTraderId = await resolveActiveTraderId(supabase, user.id);
  const membership = activeTraderId ? { trader_id: activeTraderId } : null;
  if (!membership) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const { data: existing } = await supabase
    .from("courses")
    .select("id,cover_path")
    .eq("id", courseId)
    .eq("trader_id", membership.trader_id)
    .maybeSingle();
  if (!existing) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  const { count: learnerCount } = await supabase
    .from("lesson_progress")
    .select("student_user_id", { count: "exact", head: true })
    .eq("course_id", courseId)
    .eq("trader_id", membership.trader_id);

  const body = await request.json().catch(() => ({}));
  if ((learnerCount ?? 0) > 0 && !body.acknowledgeImpact) {
    return NextResponse.json(
      { error: "This course has active learners.", learnerCount, requiresConfirmation: true },
      { status: 409 },
    );
  }

  // Students' progress (and certificates) point at this course, so a course
  // with learners is archived instead: it disappears for students but their
  // history is kept. A course nobody has started is removed for good.
  const { count: viewCount } = await supabase
    .from("course_media_access_sessions")
    .select("*", { count: "exact", head: true })
    .eq("course_id", courseId)
    .eq("trader_id", membership.trader_id);
  if ((learnerCount ?? 0) > 0 || (viewCount ?? 0) > 0) {
    const { error: archiveError } = await supabase
      .from("courses")
      .update({ status: "archived" })
      .eq("id", courseId)
      .eq("trader_id", membership.trader_id);
    if (archiveError) {
      return NextResponse.json({ error: "The course could not be archived." }, { status: 400 });
    }
    return NextResponse.json({ status: "archived" });
  }

  await supabase
    .from("resources")
    .delete()
    .eq("course_id", courseId)
    .eq("trader_id", membership.trader_id);
  await supabase
    .from("lessons")
    .delete()
    .eq("course_id", courseId)
    .eq("trader_id", membership.trader_id);
  const { error } = await supabase
    .from("courses")
    .delete()
    .eq("id", courseId)
    .eq("trader_id", membership.trader_id);
  if (error) {
    return NextResponse.json({ error: "The course could not be deleted." }, { status: 400 });
  }
  if (existing.cover_path) {
    await supabase.storage.from("course-content").remove([existing.cover_path]);
  }

  return NextResponse.json({ status: "deleted" });
}
