"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  Plus,
  Users,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./course-manager.module.css";

interface CourseListItem {
  id: string;
  title: string;
  description: string | null;
  status: "draft" | "published" | "archived";
  sort_order: number;
  thumbnailUrl: string | null;
  lessonCount: number;
  publishedLessonCount: number;
  moduleCount: number;
  activeLearnerCount: number;
}

interface CourseStats {
  totalCourses: number;
  published: number;
  totalLessons: number;
  activeLearners: number;
}

type FilterStatus = "all" | "published" | "draft" | "archived";

const FILTERS: Array<{ label: string; value: FilterStatus }> = [
  { label: "All", value: "all" },
  { label: "Published", value: "published" },
  { label: "Draft", value: "draft" },
  { label: "Archived", value: "archived" },
];

function CourseLibraryCard({ course }: { course: CourseListItem }) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [learnerCount, setLearnerCount] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [menuOpen]);

  async function handleToggleStatus() {
    setMenuOpen(false);
    setBusy(true);
    const next = course.status === "published" ? "draft" : "published";
    await fetch(`/api/courses/${course.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    router.refresh();
    setBusy(false);
  }

  async function handleDelete(acknowledge: boolean) {
    setBusy(true);
    setDeleteError("");
    const res = await fetch(`/api/courses/${course.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acknowledgeImpact: acknowledge }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.status === 409 && body.requiresConfirmation) {
      setLearnerCount(body.learnerCount ?? 0);
      return;
    }
    if (!res.ok) {
      setDeleteError(body.error ?? "The course could not be deleted.");
      return;
    }
    setConfirmDelete(false);
    setLearnerCount(null);
    router.refresh();
  }

  const completionPct =
    course.lessonCount > 0
      ? Math.round((course.publishedLessonCount / course.lessonCount) * 100)
      : 0;

  return (
    <>
      <div className={`${styles.cardWrap} ${busy ? styles.cardWrapBusy : ""}`}>
        <Link
          className={styles.card}
          href={`/dashboard/courses/${course.id}${course.lessonCount === 0 ? "?tab=curriculum" : ""}`}
        >
          <div className={styles.cardThumb}>
            {course.thumbnailUrl ? (
              <Image
                alt=""
                fill
                sizes="(max-width: 700px) 50vw, 200px"
                src={course.thumbnailUrl}
                unoptimized
              />
            ) : (
              <BookOpen size={22} />
            )}
          </div>
          <div className={styles.cardBody}>
            <span className={`${styles.cardStatus} ${styles[course.status]}`}>
              {course.status === "published" ? <CheckCircle2 size={9} /> : null}
              {course.status}
            </span>
            <p className={styles.cardTitle}>{course.title}</p>
            <p className={styles.cardMeta}>
              {course.moduleCount} section{course.moduleCount === 1 ? "" : "s"} ·{" "}
              {course.lessonCount} lesson{course.lessonCount === 1 ? "" : "s"}
            </p>
            {course.lessonCount === 0 ? (
              <p className={styles.cardContinue}>Continue setting up →</p>
            ) : null}
            <div className={styles.cardProgress}>
              <span style={{ width: `${completionPct}%` }} />
            </div>
            {course.activeLearnerCount > 0 ? (
              <p className={styles.cardLearners}>
                <Users size={10} style={{ marginRight: 3, verticalAlign: "middle" }} />
                {course.activeLearnerCount} active learner
                {course.activeLearnerCount === 1 ? "" : "s"}
              </p>
            ) : (
              <p className={styles.cardLearnersNone}>No learners yet</p>
            )}
          </div>
        </Link>

        <button
          aria-label="Course actions"
          className={`${styles.cardMenuBtn} ${menuOpen ? styles.cardMenuBtnOpen : ""}`}
          disabled={busy}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen((o) => !o); }}
          type="button"
        >
          <MoreHorizontal size={15} />
        </button>

        {menuOpen && (
          <div className={styles.cardMenu} ref={menuRef}>
            <button onClick={handleToggleStatus} type="button">
              {course.status === "published" ? "Unpublish" : "Publish"}
            </button>
            <button
              className={styles.cardMenuDelete}
              onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}
              type="button"
            >
              Delete
            </button>
          </div>
        )}
      </div>

      {confirmDelete && (
        <div
          className={styles.confirmBackdrop}
          onClick={(e) => { if (e.target === e.currentTarget) { setConfirmDelete(false); setLearnerCount(null); } }}
        >
          <div className={styles.confirmModal}>
            <h3>Delete &ldquo;{course.title}&rdquo;?</h3>
            {learnerCount !== null && learnerCount > 0 ? (
              <p className={styles.confirmWarning}>
                {learnerCount} student{learnerCount === 1 ? " has" : "s have"} progress on this course, so it
                will be archived instead. Students won&apos;t see it any more, but their progress and
                certificates are kept.
              </p>
            ) : (
              <p>This will permanently remove the course, all its sections, lessons and content.</p>
            )}
            {deleteError ? <p className={styles.confirmWarning}>{deleteError}</p> : null}
            <div className={styles.confirmActions}>
              <button
                className={styles.confirmCancel}
                onClick={() => { setConfirmDelete(false); setLearnerCount(null); setDeleteError(""); }}
                type="button"
              >
                Cancel
              </button>
              <button
                className={styles.confirmDelete}
                disabled={busy}
                onClick={() => handleDelete(learnerCount !== null)}
                type="button"
              >
                {busy
                  ? "Working…"
                  : learnerCount !== null && learnerCount > 0
                    ? "Archive course"
                    : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function CourseManager({
  courses,
  stats,
}: {
  courses: CourseListItem[];
  stats: CourseStats;
}) {
  const router = useRouter();
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [showNewCourse, setShowNewCourse] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const triggerRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  // Focus first focusable element in modal on open; return focus on close
  useEffect(() => {
    if (showNewCourse) {
      const first = modalRef.current?.querySelector<HTMLElement>(
        "button, input, select, textarea, [tabindex]",
      );
      first?.focus();
    } else {
      triggerRef.current?.focus();
    }
  }, [showNewCourse]);

  // Escape key closes modal
  useEffect(() => {
    if (!showNewCourse) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setShowNewCourse(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showNewCourse]);

  async function createCourse(fd: FormData) {
    setSaving(true);
    setFormError("");
    const response = await fetch("/api/courses", {
      method: "POST",
      body: fd,
    });
    const payload = await response.json();
    setSaving(false);
    if (!response.ok) {
      setFormError(payload.error ?? "The course could not be created.");
      return;
    }
    setShowNewCourse(false);
    // Straight into the guided setup: sections and lessons come next.
    router.push(`/dashboard/courses/${payload.courseId}?tab=curriculum`);
    router.refresh();
  }

  const filtered =
    filterStatus === "all"
      ? courses
      : courses.filter((c) => c.status === filterStatus);

  return (
    <div className={styles.page}>
      {/* Page header */}
      <div className={styles.pageHeader}>
        <div>
          <p className="eyebrow">Content library</p>
          <h1>Courses</h1>
        </div>
        <button
          className={styles.newCourseBtn}
          onClick={() => setShowNewCourse(true)}
          ref={triggerRef}
          type="button"
        >
          <Plus size={14} />
          New course
        </button>
      </div>

      {/* Stats row */}
      <div className={styles.statsRow}>
        <div className={styles.statCard}>
          <p>Total courses</p>
          <strong>{stats.totalCourses}</strong>
        </div>
        <div className={styles.statCard}>
          <p>Published</p>
          <strong>{stats.published}</strong>
        </div>
        <div className={styles.statCard}>
          <p>Total lessons</p>
          <strong>{stats.totalLessons}</strong>
        </div>
        <div className={styles.statCard}>
          <p>Active learners</p>
          <strong>{stats.activeLearners}</strong>
        </div>
      </div>

      {/* Filter tabs */}
      <div className={styles.filterRow}>
        {FILTERS.map((f) => (
          <button
            aria-pressed={filterStatus === f.value}
            className={
              filterStatus === f.value ? styles.activeFilter : styles.filter
            }
            key={f.value}
            onClick={() => setFilterStatus(f.value)}
            type="button"
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Course grid or empty state */}
      {courses.length === 0 ? (
        <div className={styles.emptyState}>
          <BookOpen size={32} />
          <h3>No courses yet</h3>
          <p>
            Build your first course — add sections, lessons, and mixed-media
            content to create a learning experience.
          </p>
          <button
            className={styles.emptyStateBtn}
            onClick={() => setShowNewCourse(true)}
            type="button"
          >
            <Plus size={14} />
            Create your first course
          </button>
        </div>
      ) : (
        <div className={styles.grid}>
          {filtered.length === 0 ? (
            <p className={styles.filterEmpty}>
              No {filterStatus} courses.
            </p>
          ) : (
            filtered.map((course) => (
              <CourseLibraryCard key={course.id} course={course} />
            ))
          )}
          <button
            className={styles.addCard}
            onClick={() => setShowNewCourse(true)}
            type="button"
          >
            <Plus size={20} />
            New course
          </button>
        </div>
      )}

      {/* New course modal */}
      {showNewCourse && (
        <div
          className={styles.backdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowNewCourse(false);
          }}
        >
          <div className={styles.modal} ref={modalRef} role="dialog" aria-modal="true" aria-label="Create new course">
            <div className={styles.modalHeader}>
              <div>
                <p className="eyebrow">Step 1 of 4</p>
                <h2>Create a course</h2>
              </div>
              <button
                aria-label="Close"
                className={styles.modalClose}
                onClick={() => setShowNewCourse(false)}
                type="button"
              >
                <X size={16} />
              </button>
            </div>

            <form action={createCourse} className={styles.modalForm}>
              <label>
                Course name
                <small className={styles.fieldHint}>
                  What is the name of your course? This is the title students see, for example
                  &ldquo;Beginner Trading&rdquo;.
                </small>
                <input maxLength={160} name="title" placeholder="e.g. Beginner Trading" required />
              </label>
              <label>
                Description
                <small className={styles.fieldHint}>
                  Optional. One or two lines on what students will learn.
                </small>
                <textarea
                  maxLength={1200}
                  name="description"
                  placeholder="What will students learn in this course?"
                />
              </label>
              {/* New courses start hidden; the guide ends with a Publish step. */}
              <input name="status" type="hidden" value="draft" />
              <input name="sortOrder" type="hidden" value="0" />
              <label className={styles.uploadLabel}>
                <ImagePlus size={19} />
                <span>
                  <strong>Course thumbnail</strong>
                  <small>Optional PNG, JPG, or WebP up to 5 MB.</small>
                </span>
                <input
                  accept="image/png,image/jpeg,image/webp"
                  name="thumbnail"
                  type="file"
                />
              </label>
              {formError ? (
                <p className={styles.formError}>{formError}</p>
              ) : null}
              <button
                className={styles.submitBtn}
                disabled={saving}
                type="submit"
              >
                {saving ? <Loader2 className={styles.spin} size={15} /> : null}
                Next: add lessons →
              </button>
              <p className={styles.modalHint}>
                Next you&apos;ll add your lessons (videos, PDFs, text). Students won&apos;t see the
                course until you publish it at the end.
              </p>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
