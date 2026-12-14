import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  applyGroupRelativeStuck,
  buildPulseInsights,
  classifyLearner,
  countThinWatches,
  currentLessonTitle,
  emptyBucketCounts,
  studentHasCourseAccess,
  type PulseBucket,
  type PulseCourse,
  type PulseGrant,
  type PulseLessonRef,
  type PulseProgressRow,
  type StuckReason,
} from "@/lib/academy-progress";

export type PulseLearner = {
  applicationId: string;
  studentUserId: string;
  fullName: string;
  bucket: PulseBucket;
  completed: number;
  required: number;
  percent: number;
  lastActivityAt: string | null;
  currentLessonTitle: string | null;
  groupIds: string[];
  stuckReason: StuckReason | null;
  thinWatchCount: number;
  thinWatchLessonTitle: string | null;
};

export type PulseLessonStat = {
  id: string;
  courseId: string;
  courseTitle: string;
  title: string;
  sortOrder: number;
  accessCount: number;
  startedCount: number;
  completedCount: number;
};

export type AcademyProgressPulse = {
  courses: Array<{ id: string; title: string }>;
  groups: Array<{ id: string; name: string; color: string }>;
  learners: PulseLearner[];
  lessons: PulseLessonStat[];
  counts: Record<PulseBucket, number>;
  insights: string[];
  selectedCourseTitle: string | null;
};

// PostgREST returns at most 1000 rows per request. Progress grows with
// students x lessons, so page through it instead of silently cutting off.
const PAGE_SIZE = 1000;
async function fetchAllRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build(from, from + PAGE_SIZE - 1);
    if (error || !data) break;
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  return rows;
}

type ApplicationRow = {
  id: string;
  student_user_id: string;
  full_name: string | null;
  profile: { full_name: string | null } | Array<{ full_name: string | null }> | null;
};

type LessonRow = PulseLessonRef & {
  is_required: boolean;
  status: string;
  module: { sort_order: number; status: string } | Array<{ sort_order: number; status: string }> | null;
};

type ProgressRow = PulseProgressRow & { student_user_id: string; course_id: string };

export async function loadAcademyProgressPulse(
  supabase: SupabaseClient,
  traderId: string,
  filters?: { courseId?: string | null; groupId?: string | null },
): Promise<AcademyProgressPulse> {
  const courseId = filters?.courseId || null;
  const groupId = filters?.groupId || null;

  const [
    coursesResult,
    applicationRows,
    groupsResult,
    memberRows,
    grantRows,
    lessonRows,
    progressRows,
  ] = await Promise.all([
    supabase
      .from("courses")
      .select("id,title,status,access_mode")
      .eq("trader_id", traderId)
      .eq("status", "published")
      .order("sort_order")
      .order("title"),
    fetchAllRows<ApplicationRow>((from, to) =>
      supabase
        .from("student_applications")
        .select("id,student_user_id,full_name,profile:profiles!student_user_id(full_name)")
        .eq("trader_id", traderId)
        .eq("status", "verified")
        .not("student_user_id", "is", null)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("student_groups")
      .select("id,name,color,system_key")
      .eq("trader_id", traderId)
      .eq("is_active", true)
      .order("name"),
    fetchAllRows<{ group_id: string; application_id: string }>((from, to) =>
      supabase
        .from("student_group_members")
        .select("group_id,application_id")
        .eq("trader_id", traderId)
        .order("group_id")
        .order("application_id")
        .range(from, to),
    ),
    fetchAllRows<PulseGrant & { id: string }>((from, to) =>
      supabase
        .from("content_access_grants")
        .select("id,entity_id,group_id,student_user_id,expires_at")
        .eq("trader_id", traderId)
        .eq("entity_type", "course")
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<LessonRow>((from, to) =>
      supabase
        .from("lessons")
        .select("id,course_id,title,sort_order,is_required,status,duration_seconds,module:course_modules(sort_order,status)")
        .eq("trader_id", traderId)
        .eq("status", "published")
        .eq("is_required", true)
        .order("id")
        .range(from, to),
    ),
    fetchAllRows<ProgressRow & { id: string }>((from, to) =>
      supabase
        .from("lesson_progress")
        .select("id,student_user_id,course_id,lesson_id,is_started,is_completed,last_activity_at,position_seconds,first_started_at,first_completed_at")
        .eq("trader_id", traderId)
        .order("id")
        .range(from, to),
    ),
  ]);

  const allCourses = (coursesResult.data ?? []) as PulseCourse[];
  const courses = courseId
    ? allCourses.filter((course) => course.id === courseId)
    : allCourses;
  const courseIds = new Set(courses.map((course) => course.id));

  const groups = (groupsResult.data ?? []).filter(
    (group) => group.system_key == null,
  ) as Array<{ id: string; name: string; color: string; system_key: string | null }>;

  const applications = applicationRows.filter(
    (row) => Boolean(row.student_user_id),
  );

  const membersByApplication = new Map<string, string[]>();
  for (const member of memberRows) {
    const list = membersByApplication.get(member.application_id) ?? [];
    list.push(member.group_id);
    membersByApplication.set(member.application_id, list);
  }

  const grants: PulseGrant[] = grantRows;
  // Students only see lessons whose module is published, so only those count.
  // Order them the way students see them: course, then module, then lesson.
  const courseOrder = new Map(allCourses.map((course, index) => [course.id, index]));
  const moduleOf = (lesson: LessonRow) =>
    Array.isArray(lesson.module) ? lesson.module[0] ?? null : lesson.module;
  const requiredLessons: PulseLessonRef[] = lessonRows
    .filter((lesson) => courseIds.has(lesson.course_id))
    .filter((lesson) => {
      const courseModule = moduleOf(lesson);
      return !courseModule || courseModule.status === "published";
    })
    .sort(
      (a, b) =>
        (courseOrder.get(a.course_id) ?? 0) - (courseOrder.get(b.course_id) ?? 0) ||
        (moduleOf(a)?.sort_order ?? 0) - (moduleOf(b)?.sort_order ?? 0) ||
        a.sort_order - b.sort_order ||
        a.title.localeCompare(b.title),
    )
    .map((lesson) => ({
      id: lesson.id,
      course_id: lesson.course_id,
      title: lesson.title,
      sort_order: lesson.sort_order,
      duration_seconds: lesson.duration_seconds,
    }));

  const progressByStudent = new Map<string, PulseProgressRow[]>();
  for (const row of progressRows) {
    if (!courseIds.has(row.course_id)) continue;
    const list = progressByStudent.get(row.student_user_id) ?? [];
    list.push({
      lesson_id: row.lesson_id,
      is_started: row.is_started,
      is_completed: row.is_completed,
      last_activity_at: row.last_activity_at,
      position_seconds: row.position_seconds,
      first_started_at: row.first_started_at,
      first_completed_at: row.first_completed_at,
    });
    progressByStudent.set(row.student_user_id, list);
  }

  const now = Date.now();
  let learners: PulseLearner[] = [];
  // Which courses each learner can open, for the per-lesson "Access" column.
  const accessByStudent = new Map<string, Set<string>>();

  for (const application of applications) {
    const groupIds = membersByApplication.get(application.id) ?? [];
    if (groupId && !groupIds.includes(groupId)) continue;

    const accessible = courses.filter((course) =>
      studentHasCourseAccess({
        course,
        studentUserId: application.student_user_id,
        grants,
        studentGroupIds: groupIds,
        now,
      }),
    );
    if (accessible.length === 0) continue;

    const accessibleIds = new Set(accessible.map((course) => course.id));
    accessByStudent.set(application.student_user_id, accessibleIds);
    const scopedLessons = requiredLessons.filter((lesson) =>
      accessibleIds.has(lesson.course_id),
    );
    const progress = progressByStudent.get(application.student_user_id) ?? [];
    const classified = classifyLearner({
      requiredLessonIds: scopedLessons.map((lesson) => lesson.id),
      progress,
      now,
    });
    const thinWatch = countThinWatches(scopedLessons, progress);

    const profile = Array.isArray(application.profile)
      ? application.profile[0] ?? null
      : application.profile;
    learners.push({
      applicationId: application.id,
      studentUserId: application.student_user_id,
      fullName: application.full_name?.trim() || profile?.full_name?.trim() || "Student",
      bucket: classified.bucket,
      completed: classified.completed,
      required: scopedLessons.length,
      percent: classified.percent,
      lastActivityAt: classified.lastActivityAt,
      currentLessonTitle: currentLessonTitle(scopedLessons, progress),
      groupIds,
      stuckReason: classified.bucket === "stuck" ? "quiet" : null,
      thinWatchCount: thinWatch.count,
      thinWatchLessonTitle: thinWatch.firstTitle,
    });
  }

  learners = applyGroupRelativeStuck(learners);

  const counts = emptyBucketCounts();
  for (const learner of learners) counts[learner.bucket] += 1;

  const accessStudents = learners;
  const lessons: PulseLessonStat[] = requiredLessons.map((lesson) => {
    const course = courses.find((item) => item.id === lesson.course_id);
    let startedCount = 0;
    let completedCount = 0;
    const withAccess = accessStudents.filter((learner) =>
      accessByStudent.get(learner.studentUserId)?.has(lesson.course_id),
    );
    for (const learner of withAccess) {
      const rows = progressByStudent.get(learner.studentUserId) ?? [];
      const row = rows.find((item) => item.lesson_id === lesson.id);
      if (row?.is_started || row?.is_completed) startedCount += 1;
      if (row?.is_completed) completedCount += 1;
    }
    return {
      id: lesson.id,
      courseId: lesson.course_id,
      courseTitle: course?.title ?? "Course",
      title: lesson.title,
      sortOrder: lesson.sort_order,
      accessCount: withAccess.length,
      startedCount,
      completedCount,
    };
  });

  const stuckLesson =
    lessons
      .map((lesson) => ({
        title: lesson.title,
        quiet: accessStudents.filter(
          (learner) =>
            learner.bucket === "stuck" &&
            learner.currentLessonTitle === lesson.title,
        ).length,
      }))
      .sort((a, b) => b.quiet - a.quiet)[0] ?? null;

  const selectedCourseTitle =
    courses.length === 1 ? courses[0]?.title ?? null : null;

  return {
    courses: allCourses.map((course) => ({ id: course.id, title: course.title })),
    groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      color: group.color,
    })),
    learners: learners.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    lessons,
    counts,
    insights: buildPulseInsights({
      courseTitle: selectedCourseTitle,
      counts,
      quietLessonTitle:
        stuckLesson && stuckLesson.quiet > 0 ? stuckLesson.title : null,
      behindGroupCount: learners.filter(
        (learner) => learner.stuckReason === "behind_group",
      ).length,
      thinWatchStudentCount: learners.filter((learner) => learner.thinWatchCount > 0)
        .length,
    }),
    selectedCourseTitle,
  };
}
