"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Eye } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./course-detail-manager.module.css";
import type { LessonWithBlocksInput } from "@/lib/courses";
import { AccessTab } from "./course-tabs/access-tab";
import { CurriculumTab } from "./course-tabs/curriculum-tab";
import { OverviewTab } from "./course-tabs/overview-tab";
import { ResourcesTab } from "./course-tabs/resources-tab";
import { SettingsTab } from "./course-tabs/settings-tab";
import { StudentsTab } from "./course-tabs/students-tab";
import type { AcademyProgressPulse } from "@/lib/academy-progress-server";

type Status = "draft" | "published" | "archived";
type AccessMode = "all_verified" | "restricted" | "one_to_one";

type Media = {
  id: string;
  title: string;
  media_type: "video" | "pdf" | "image";
  processing_state: string;
};

type Lesson = {
  id: string;
  module_id: string;
  title: string;
  description: string | null;
  status: Status;
  sort_order: number;
  duration_seconds: number | null;
  is_required: boolean;
  blocks: Array<{
    id: string;
    block_type: string;
    sort_order: number;
    media_id: string | null;
  }>;
};

type Module = {
  id: string;
  title: string;
  description: string | null;
  status: Status;
  sort_order: number;
  is_required: boolean;
  requires_previous_completion: boolean;
  lessons: Lesson[];
};

interface ActivityFeedItem {
  studentName: string;
  lessonTitle: string;
  lessonNumber: number;
  totalLessons: number;
  action: "completed" | "started";
  lastActivityAt: string;
}

interface Props {
  course: {
    id: string;
    title: string;
    description: string | null;
    status: Status;
    sort_order: number;
    access_mode: AccessMode;
    thumbnailUrl: string | null;
  };
  modules: Module[];
  media: Media[];
  groups: Array<{ id: string; name: string; color: string }>;
  students: Array<{ student_user_id: string; full_name: string }>;
  selectedGroupIds: string[];
  selectedStudentIds: string[];
  progress: Array<{
    student_user_id: string;
    full_name: string;
    completed: number;
    started: number;
    last_activity_at: string | null;
  }>;
  pulse: AcademyProgressPulse;
  messagesEnabled: boolean;
  bookingsEnabled: boolean;
  resources: Array<{ id: string; title: string; status: Status; sort_order: number }>;
  activityFeed: ActivityFeedItem[];
}

const TABS = [
  "Overview",
  "Curriculum",
  "Resources",
  "Access",
  "Students",
  "Settings",
] as const;

export function CourseDetailManager({
  course,
  modules,
  media,
  groups,
  students,
  selectedGroupIds,
  selectedStudentIds,
  progress,
  pulse,
  messagesEnabled,
  bookingsEnabled,
  resources,
  activityFeed,
}: Props) {
  const router = useRouter();
  const [tab, setTabState] = useState<(typeof TABS)[number]>("Overview");

  // Remember the open tab in the address, so a reload or the back button
  // brings the mentor back to the same tab instead of Overview.
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("tab");
    const match = TABS.find((item) => item.toLowerCase() === fromUrl);
    if (match) setTabState(match);
    // A course with no lessons yet opens on the guided setup.
    else if (!modules.some((m) => m.lessons.length)) setTabState("Curriculum");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setTab(next: (typeof TABS)[number]) {
    setTabState(next);
    if (next !== "Curriculum") setGuideRequest(null);
    const url = new URL(window.location.href);
    if (next === "Overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next.toLowerCase());
    window.history.replaceState(window.history.state, "", url);
  }
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selectedLesson, setSelectedLesson] = useState<string | null>(null);
  const [pendingSelectId, setPendingSelectId] = useState<string | null>(null);
  const [sessionMedia, setSessionMedia] = useState<Media[]>([]);

  const lessons = useMemo(() => modules.flatMap((m) => m.lessons), [modules]);

  // Open the duplicated lesson once it appears in the refreshed list
  useEffect(() => {
    if (!pendingSelectId) return;
    const exists = lessons.some((l) => l.id === pendingSelectId);
    if (exists) {
      setSelectedLesson(pendingSelectId);
      setPendingSelectId(null);
    }
  }, [lessons, pendingSelectId]);
  const readyMedia = useMemo(() => {
    const ready = media.filter((item) => item.processing_state === "ready");
    const extra = sessionMedia.filter((item) => !ready.some((readyItem) => readyItem.id === item.id));
    return extra.length ? [...extra, ...ready] : ready;
  }, [media, sessionMedia]);

  function rememberReadyMedia(item: Media) {
    setSessionMedia((prev) => (prev.some((existing) => existing.id === item.id) ? prev : [item, ...prev]));
  }

  async function call(url: string, body: unknown) {
    setBusy(true);
    setError("");
    setMessage("");
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "The change could not be saved.");
      return null;
    }
    setMessage("Saved successfully.");
    router.refresh();
    return payload as Record<string, unknown>;
  }

  async function createModule(fd: FormData): Promise<string | null> {
    const payload = await call(`/api/courses/${course.id}/modules`, {
      title: fd.get("title"),
      description: fd.get("description") || null,
      status: fd.get("status"),
      sortOrder: Number(fd.get("sortOrder")),
      isRequired: fd.get("isRequired") === "on",
    });
    return typeof payload?.moduleId === "string" ? payload.moduleId : null;
  }

  async function createLessonWithBlocks(lesson: LessonWithBlocksInput) {
    return Boolean(await call(`/api/courses/${course.id}/lessons`, lesson));
  }

  // Publishing a course also publishes its sections and lessons (server side).
  async function publishCourse() {
    setBusy(true);
    setError("");
    setMessage("");
    const response = await fetch(`/api/courses/${course.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "published" }),
    });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "The course could not be published.");
      return false;
    }
    setMessage("Your course is published. Students with access can see it now.");
    router.refresh();
    return true;
  }

  const [guideRequest, setGuideRequest] = useState<{
    panel: "add_module" | "add_lesson";
    nonce: number;
  } | null>(null);

  function guideTo(panel: "add_module" | "add_lesson") {
    setTab("Curriculum");
    setGuideRequest({ panel, nonce: Date.now() });
  }

  async function updateModule(
    moduleId: string,
    updates: { requiresPreviousCompletion: boolean },
  ) {
    setBusy(true);
    setError("");
    setMessage("");
    const response = await fetch(`/api/courses/${course.id}/modules/${moduleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "Module could not be updated.");
      return;
    }
    setMessage("Module updated.");
    router.refresh();
  }

  async function duplicateLesson(lessonId: string) {
    setBusy(true);
    setError("");
    setMessage("");
    const res = await fetch(
      `/api/courses/${course.id}/lessons/${lessonId}/duplicate`,
      { method: "POST" },
    );
    if (!res.ok) {
      setBusy(false);
      return;
    }
    const { lessonId: newId } = await res.json();
    setPendingSelectId(newId);
    router.refresh();
    setBusy(false);
  }

  async function deleteItem(kind: "lesson" | "module", id: string) {
    setBusy(true);
    setError("");
    setMessage("");
    const url =
      kind === "lesson"
        ? `/api/courses/${course.id}/lessons/${id}`
        : `/api/courses/${course.id}/modules/${id}`;
    const response = await fetch(url, { method: "DELETE" });
    const payload = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? `The ${kind} could not be deleted.`);
      return false;
    }
    setMessage(
      payload.status === "archived"
        ? `Students have already started this ${kind}, so it was archived instead. They won't see it any more, and their progress is kept.`
        : kind === "lesson"
          ? "Lesson deleted."
          : "Module and its lessons deleted.",
    );
    router.refresh();
    return true;
  }

  async function updateLessonWithBlocks(lessonId: string, lesson: LessonWithBlocksInput) {
    setBusy(true);
    setError("");
    setMessage("");
    const response = await fetch(`/api/courses/${course.id}/lessons/${lessonId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(lesson),
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(payload.error ?? "The lesson could not be updated.");
      return false;
    }
    setMessage("Lesson updated successfully.");
    router.refresh();
    return true;
  }

  async function addBlock(fd: FormData) {
    if (!selectedLesson) return;
    const type = String(fd.get("blockType"));
    const content =
      type === "rich_text"
        ? { html: fd.get("text") }
        : type === "link"
          ? { url: fd.get("url"), label: fd.get("label") }
          : { caption: fd.get("caption") };
    await call(`/api/lessons/${selectedLesson}/blocks`, {
      blockType: type,
      sortOrder: Number(fd.get("sortOrder")),
      mediaId: fd.get("mediaId") || null,
      mediaIds: fd.getAll("galleryMediaIds"),
      content,
      isRequired: fd.get("isRequired") === "on",
    });
  }

  async function addResource(fd: FormData) {
    await call(`/api/courses/${course.id}/resources`, {
      title: fd.get("title"),
      lessonId: fd.get("lessonId") || null,
      mediaId: fd.get("mediaId") || null,
      externalUrl: fd.get("externalUrl") || null,
      status: fd.get("status"),
      sortOrder: Number(fd.get("sortOrder")),
    });
  }

  async function patchCurriculum(payload: {
    modules: Array<{ id: string; sort_order: number; status: string }>;
    lessons: Array<{ id: string; sort_order: number; status: string }>;
    acknowledgeImpact: boolean;
  }) {
    setBusy(true);
    setError("");
    setMessage("");
    let response = await fetch(`/api/courses/${course.id}/curriculum`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    let p = await response.json();
    if (
      response.status === 409 &&
      p.requiresConfirmation &&
      window.confirm(p.error)
    ) {
      response = await fetch(`/api/courses/${course.id}/curriculum`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, acknowledgeImpact: true }),
      });
      p = await response.json();
    }
    setBusy(false);
    if (!response.ok) setError(p.error ?? "The change could not be saved.");
    else {
      setMessage("Curriculum updated.");
      router.refresh();
    }
  }

  async function saveCourse(fd: FormData) {
    fd.set("accessMode", course.access_mode);
    selectedGroupIds.forEach((id) => fd.append("groupIds", id));
    selectedStudentIds.forEach((id) => fd.append("studentIds", id));
    let response = await fetch(`/api/courses/${course.id}`, {
      method: "PATCH",
      body: fd,
    });
    let payload = await response.json();
    if (
      response.status === 409 &&
      payload.requiresConfirmation &&
      window.confirm(payload.error)
    ) {
      fd.set("acknowledgeImpact", "true");
      response = await fetch(`/api/courses/${course.id}`, {
        method: "PATCH",
        body: fd,
      });
      payload = await response.json();
    }
    if (!response.ok) setError(payload.error);
    else {
      setMessage("Course settings updated.");
      router.refresh();
    }
  }

  async function saveAccess(fd: FormData) {
    setBusy(true);
    const response = await fetch(`/api/courses/${course.id}`, {
      method: "PATCH",
      body: (() => {
        const data = new FormData();
        data.set("title", course.title);
        data.set("description", course.description ?? "");
        data.set("status", course.status);
        data.set("sortOrder", String(course.sort_order));
        data.set("accessMode", String(fd.get("accessMode")));
        fd.getAll("groupIds").forEach((v) => data.append("groupIds", v));
        fd.getAll("studentIds").forEach((v) => data.append("studentIds", v));
        data.set("acknowledgeImpact", "true");
        return data;
      })(),
    });
    const p = await response.json();
    setBusy(false);
    if (!response.ok) setError(p.error);
    else {
      setMessage("Course access updated immediately.");
      router.refresh();
    }
  }

  const hasSections = modules.length > 0;
  const hasLessons = lessons.length > 0;
  const isPublished = course.status === "published";
  const setupDone = hasLessons && isPublished;
  const setupSteps = [
    { label: "Course details", done: true },
    { label: "Sections", done: hasSections, optional: true },
    { label: "Lessons", done: hasLessons },
    { label: "Publish", done: isPublished },
  ];
  const currentStep = !hasLessons ? 2 : !isPublished ? 3 : 4;

  return (
    <div className={styles.workspace}>
      {!setupDone ? (
        <section aria-label="Course setup" className={styles.setupGuide}>
          <ol className={styles.setupSteps}>
            {setupSteps.map((step, index) => (
              <li
                className={`${styles.setupStep} ${step.done ? styles.setupStepDone : ""} ${
                  index === currentStep ? styles.setupStepCurrent : ""
                }`}
                key={step.label}
              >
                <span className={styles.setupStepDot}>{step.done ? "✓" : index + 1}</span>
                <span>
                  {step.label}
                  {step.optional && !step.done ? <small> (optional)</small> : null}
                </span>
              </li>
            ))}
          </ol>
          <div className={styles.setupAction}>
            {!hasLessons ? (
              <>
                <p>
                  <strong>Next: add your lessons.</strong> Each lesson can hold a video, PDF,
                  text or images. For a longer course, group lessons into sections first.
                </p>
                <div className={styles.setupButtons}>
                  <button className={styles.guidePrimary} disabled={busy} onClick={() => guideTo("add_lesson")} type="button">
                    Add Lesson 1
                  </button>
                  <button className={styles.guideSecondary} disabled={busy} onClick={() => guideTo("add_module")} type="button">
                    Add a section first
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  <strong>Last step: publish.</strong> Your course has {lessons.length} lesson
                  {lessons.length === 1 ? "" : "s"}. Students can&apos;t see it until you publish it.
                </p>
                <div className={styles.setupButtons}>
                  <button className={styles.guidePrimary} disabled={busy} onClick={() => void publishCourse()} type="button">
                    Publish course
                  </button>
                  <button className={styles.guideSecondary} disabled={busy} onClick={() => guideTo("add_lesson")} type="button">
                    Add another lesson
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      ) : null}

      <nav className={styles.tabs}>
        {TABS.map((item) => (
          <button
            className={tab === item ? styles.activeTab : ""}
            key={item}
            onClick={() => setTab(item)}
            type="button"
          >
            {item}
          </button>
        ))}
        <Link
          className={styles.previewLink}
          href={`/dashboard/courses/${course.id}/preview`}
          target="_blank"
        >
          <Eye size={12} /> Preview
        </Link>
      </nav>

      {error ? <p className={styles.error}>{error}</p> : null}
      {message ? (
        <p className={styles.success}>
          <CheckCircle2 /> {message}
        </p>
      ) : null}

      {tab === "Overview" && (
        <OverviewTab
          modules={modules}
          lessons={lessons}
          progress={progress}
          activityFeed={activityFeed}
        />
      )}

      {tab === "Curriculum" && (
        <CurriculumTab
          course={course}
          modules={modules}
          lessons={lessons}
          readyMedia={readyMedia}
          selectedLesson={selectedLesson}
          setSelectedLesson={setSelectedLesson}
          busy={busy}
          createModule={createModule}
          createLessonWithBlocks={createLessonWithBlocks}
          updateLessonWithBlocks={updateLessonWithBlocks}
          updateModule={updateModule}
          duplicateLesson={duplicateLesson}
          deleteItem={deleteItem}
          publishCourse={publishCourse}
          guideRequest={guideRequest}
          patchCurriculum={patchCurriculum}
          onMediaReady={rememberReadyMedia}
        />
      )}

      {tab === "Resources" && (
        <ResourcesTab
          course={course}
          resources={resources}
          lessons={lessons}
          readyMedia={readyMedia}
          busy={busy}
          addResource={addResource}
        />
      )}

      {tab === "Access" && (
        <AccessTab
          course={course}
          groups={groups}
          students={students}
          selectedGroupIds={selectedGroupIds}
          selectedStudentIds={selectedStudentIds}
          busy={busy}
          saveAccess={saveAccess}
        />
      )}

      {tab === "Students" && (
        <StudentsTab
          bookingsEnabled={bookingsEnabled}
          messagesEnabled={messagesEnabled}
          pulse={pulse}
        />
      )}

      {tab === "Settings" && (
        <SettingsTab
          course={course}
          busy={busy}
          saveCourse={saveCourse}
          thumbnailUrl={course.thumbnailUrl}
        />
      )}
    </div>
  );
}
