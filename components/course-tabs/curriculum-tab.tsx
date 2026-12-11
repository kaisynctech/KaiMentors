"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Copy,
  Eye,
  Layers,
  Lock,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { formatDuration } from "@/lib/courses";
import type { LessonWithBlocksInput } from "@/lib/courses";
import { AddLessonPanel } from "./add-lesson-panel";
import { EditLessonPanel } from "./edit-lesson-panel";
import styles from "../course-detail-manager.module.css";

type Status = "draft" | "published" | "archived";
type BlockType = { id: string; block_type: string; sort_order: number; media_id: string | null };
type Media = { id: string; title: string; media_type: "video" | "pdf" | "image"; processing_state: string };

interface Lesson {
  id: string;
  module_id: string;
  title: string;
  description: string | null;
  status: Status;
  sort_order: number;
  duration_seconds: number | null;
  is_required: boolean;
  blocks: BlockType[];
}

interface Module {
  id: string;
  title: string;
  description: string | null;
  status: Status;
  sort_order: number;
  is_required: boolean;
  requires_previous_completion: boolean;
  lessons: Lesson[];
}

interface CurriculumPatch {
  modules: Array<{ id: string; sort_order: number; status: string }>;
  lessons: Array<{ id: string; sort_order: number; status: string }>;
  acknowledgeImpact: boolean;
}

interface Props {
  course: { id: string; title: string; status?: Status };
  modules: Module[];
  lessons: Lesson[];
  readyMedia: Media[];
  selectedLesson: string | null;
  setSelectedLesson: (id: string | null) => void;
  busy: boolean;
  createModule: (fd: FormData) => Promise<string | null>;
  publishCourse?: () => Promise<boolean>;
  /** Set by the setup guide to open a panel here (the nonce re-triggers it). */
  guideRequest?: { panel: "add_module" | "add_lesson"; nonce: number } | null;
  createLessonWithBlocks: (lesson: LessonWithBlocksInput) => Promise<boolean>;
  updateLessonWithBlocks: (lessonId: string, lesson: LessonWithBlocksInput) => Promise<boolean>;
  updateModule: (moduleId: string, updates: { requiresPreviousCompletion: boolean }) => Promise<void>;
  duplicateLesson: (lessonId: string) => Promise<void>;
  deleteItem: (kind: "lesson" | "module", id: string) => Promise<boolean>;
  patchCurriculum: (payload: CurriculumPatch) => Promise<void>;
  onMediaReady?: (media: Media) => void;
}

export function CurriculumTab({
  course,
  modules,
  lessons,
  readyMedia,
  selectedLesson,
  setSelectedLesson,
  busy,
  createModule,
  publishCourse,
  guideRequest,
  createLessonWithBlocks,
  updateLessonWithBlocks,
  updateModule,
  duplicateLesson,
  deleteItem,
  patchCurriculum,
  onMediaReady,
}: Props) {
  const [confirming, setConfirming] = useState<string | null>(null);

  async function confirmDelete(kind: "lesson" | "module", id: string) {
    const ok = await deleteItem(kind, id);
    setConfirming(null);
    if (ok && (selectedLesson === id || kind === "module")) {
      setSelectedLesson(null);
      setActivePanel(null);
    }
  }

  function deleteControl(kind: "lesson" | "module", id: string, title: string) {
    if (confirming === id) {
      return (
        <span className={styles.deleteConfirm} onClick={(e) => e.stopPropagation()}>
          <button
            className={styles.deleteConfirmYes}
            disabled={busy}
            onClick={() => confirmDelete(kind, id)}
            type="button"
          >
            {kind === "module" ? "Delete section and its lessons" : "Delete lesson"}
          </button>
          <button
            aria-label="Keep it"
            className={styles.lessonDuplicateBtn}
            onClick={() => setConfirming(null)}
            type="button"
          >
            <X size={12} />
          </button>
        </span>
      );
    }
    return (
      <button
        aria-label={`Delete ${title}`}
        className={`${styles.lessonDuplicateBtn} ${kind === "module" ? styles.moduleDeleteBtn : ""}`}
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          setConfirming(id);
        }}
        title={kind === "module" ? "Delete section" : "Delete lesson"}
        type="button"
      >
        <Trash2 size={12} />
      </button>
    );
  }

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [activePanel, setActivePanel] = useState<
    "add_module" | "add_lesson" | "edit_lesson" | "next_steps" | null
  >(null);
  const [pendingModuleId, setPendingModuleId] = useState<string | null>(null);
  const [lastLessonTitle, setLastLessonTitle] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const defaultStatus = course.status === "published" ? "published" : "draft";

  function lessonCountFor(moduleId: string) {
    return lessons.filter((lesson) => lesson.module_id === moduleId).length;
  }

  function openPanel(panel: "add_module" | "add_lesson" | "next_steps", moduleId?: string | null) {
    setSelectedLesson(null);
    setActivePanel(panel);
    if (moduleId !== undefined) setPendingModuleId(moduleId);
    // Bring the form into view: on phones it sits below the list.
    requestAnimationFrame(() =>
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  // Lessons always live in a section. A mentor who only wants a few videos
  // shouldn't have to think about that, so make "Section 1" for them.
  async function startFirstLesson() {
    if (modules.length) {
      openPanel("add_lesson", modules[modules.length - 1].id);
      return;
    }
    const fd = new FormData();
    fd.set("title", "Section 1");
    fd.set("status", defaultStatus);
    fd.set("sortOrder", "0");
    fd.set("isRequired", "on");
    const id = await createModule(fd);
    if (id) openPanel("add_lesson", id);
  }

  const lastNonce = useRef(0);
  useEffect(() => {
    if (!guideRequest || guideRequest.nonce === lastNonce.current) return;
    lastNonce.current = guideRequest.nonce;
    if (guideRequest.panel === "add_lesson") void startFirstLesson();
    else openPanel("add_module");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideRequest]);

  function toggleModule(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function isCollapsed(id: string) {
    return Boolean(collapsed[id]);
  }

  function selectLesson(id: string | null) {
    setSelectedLesson(id);
    setActivePanel(id ? "edit_lesson" : null);
  }

  function handleModuleStatusChange(module: Module, status: string) {
    patchCurriculum({
      modules: [{ id: module.id, sort_order: module.sort_order, status }],
      lessons: [],
      acknowledgeImpact: false,
    });
  }

  async function handleCreateModule(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const id = await createModule(fd);
    if (!id) return;
    form.reset();
    // Straight on to the section's first lesson.
    openPanel("add_lesson", id);
  }

  async function handleCreateLessonWithBlocks(lesson: LessonWithBlocksInput) {
    const ok = await createLessonWithBlocks(lesson);
    if (ok) {
      setLastLessonTitle(lesson.title);
      openPanel("next_steps", lesson.moduleId);
    }
    return ok;
  }

  async function handleUpdateLesson(lessonId: string, lesson: LessonWithBlocksInput) {
    const ok = await updateLessonWithBlocks(lessonId, lesson);
    if (ok) {
      setActivePanel(null);
      setSelectedLesson(null);
    }
    return ok;
  }

  async function handleUpdateModule(moduleId: string, requiresPreviousCompletion: boolean) {
    await updateModule(moduleId, { requiresPreviousCompletion });
  }

  return (
    <div className={styles.split}>
      {/* Left: Module/lesson tree */}
      <div className={styles.treePanel}>
        <div className={styles.treePanelHeader}>
          <h3>Sections and lessons</h3>
          <button
            className={styles.ghostBtn}
            disabled={busy}
            onClick={() => {
              openPanel("add_module");
            }}
            type="button"
          >
            <Plus size={13} /> Add section
          </button>
        </div>

        {modules.length === 0 && (
          <div className={styles.treeEmpty}>
            <p>No lessons yet.</p>
            <button className={styles.guidePrimary} disabled={busy} onClick={() => void startFirstLesson()} type="button">
              <Plus size={13} /> Add your first lesson
            </button>
            <button className={styles.guideLink} disabled={busy} onClick={() => openPanel("add_module")} type="button">
              or start with a section (for longer courses)
            </button>
          </div>
        )}

        {modules.map((module, moduleIndex) => {
          const open = !isCollapsed(module.id);
          const moduleLessons = lessons.filter((l) => l.module_id === module.id);
          return (
            <div className={styles.moduleSection} key={module.id}>
              <div
                className={styles.moduleRow}
                onClick={() => toggleModule(module.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && toggleModule(module.id)}
              >
                <ChevronRight
                  className={`${styles.moduleChevron} ${open ? styles.moduleChevronOpen : ""}`}
                  size={14}
                />
                <span className={styles.moduleTitle}>{module.title}</span>
                <select
                  className={styles.moduleStatusSelect}
                  key={module.status}
                  defaultValue={module.status}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    e.stopPropagation();
                    handleModuleStatusChange(module, e.target.value);
                  }}
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </select>
                {moduleIndex > 0 && (
                  <button
                    className={`${styles.gateBtn} ${module.requires_previous_completion ? styles.gateBtnActive : ""}`}
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleUpdateModule(module.id, !module.requires_previous_completion);
                    }}
                    title={
                      module.requires_previous_completion
                        ? "Locked until the previous section is finished. Click to unlock."
                        : "Students can open this section any time. Click to lock it until the previous section is finished."
                    }
                    type="button"
                  >
                    <Lock size={12} />
                  </button>
                )}
                {deleteControl("module", module.id, module.title)}
              </div>

              {open && (
                <div className={styles.lessonTree}>
                  {moduleLessons.map((lesson) => (
                    <div
                      className={`${styles.lessonTreeRow} ${selectedLesson === lesson.id ? styles.selectedLesson : ""}`}
                      key={lesson.id}
                      onClick={() => selectLesson(lesson.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === "Enter" && selectLesson(lesson.id)}
                    >
                      <span className={`${styles.lessonTreeIcon} ${lesson.status === "published" ? styles.lessonTreeIconPublished : ""}`}>
                        {lesson.status === "published" ? (
                          <CheckCircle2 size={14} />
                        ) : (
                          <Circle size={14} />
                        )}
                      </span>
                      <span className={styles.lessonTreeTitle}>{lesson.title}</span>
                      <Link
                        aria-label="Play lesson"
                        className={styles.lessonDuplicateBtn}
                        href={`/dashboard/courses/${course.id}/preview/lessons/${lesson.id}`}
                        onClick={(event) => event.stopPropagation()}
                        title="Play lesson"
                      >
                        <Play size={12} />
                      </Link>
                      <span className={styles.lessonTreeDuration}>
                        <Clock size={10} />
                        {formatDuration(lesson.duration_seconds)}
                      </span>
                      <button
                        aria-label="Duplicate lesson"
                        className={styles.lessonDuplicateBtn}
                        disabled={busy}
                        title="Duplicate lesson"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateLesson(lesson.id);
                        }}
                        type="button"
                      >
                        <Copy size={12} />
                      </button>
                      {deleteControl("lesson", lesson.id, lesson.title)}
                    </div>
                  ))}
                  <div
                    className={styles.addLessonRow}
                    onClick={() => openPanel("add_lesson", module.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") openPanel("add_lesson", module.id);
                    }}
                  >
                    <Plus size={11} /> Add lesson to {module.title}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div
          className={styles.addModuleRow}
          onClick={() => openPanel("add_module")}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter") openPanel("add_module");
          }}
        >
          <Plus size={12} /> Add section
        </div>
      </div>

      {/* Right: active panel */}
      <div className={styles.formStack} ref={panelRef}>
        {activePanel === null && !selectedLesson && (
          <div className={styles.panelEmpty}>
            <p>
              {lessons.length
                ? "Click a lesson to edit it, or add another lesson or section."
                : "Add your first lesson to get started."}
            </p>
          </div>
        )}

        {activePanel === "next_steps" && (
          <div className={styles.panel}>
            <h3>
              <CheckCircle2 size={15} /> &ldquo;{lastLessonTitle}&rdquo; is saved
            </h3>
            <p className={styles.guideHint}>What would you like to do next?</p>
            <div className={styles.nextSteps}>
              {pendingModuleId && modules.some((m) => m.id === pendingModuleId) ? (
                <button className={styles.guidePrimary} onClick={() => openPanel("add_lesson", pendingModuleId)} type="button">
                  <Plus size={14} /> Add Lesson {lessonCountFor(pendingModuleId) + 1} to{" "}
                  {modules.find((m) => m.id === pendingModuleId)?.title}
                </button>
              ) : null}
              <button className={styles.guideSecondary} onClick={() => openPanel("add_module")} type="button">
                <Layers size={14} /> Start a new section
              </button>
              <Link className={styles.guideSecondary} href={`/dashboard/courses/${course.id}/preview`}>
                <Eye size={14} /> Preview the course as a student
              </Link>
              {course.status !== "published" && publishCourse ? (
                <button
                  className={styles.guideSecondary}
                  disabled={busy}
                  onClick={async () => {
                    if (await publishCourse()) setActivePanel(null);
                  }}
                  type="button"
                >
                  <CheckCircle2 size={14} /> I&apos;m done: publish the course
                </button>
              ) : null}
            </div>
          </div>
        )}

        {activePanel === "add_module" && (
          <form onSubmit={handleCreateModule} className={styles.panel}>
            <h3>
              <Plus size={15} /> Add a section
            </h3>
            <p className={styles.guideHint}>
              Sections group your lessons, like chapters in a book. For example
              &ldquo;Section 1: Getting started&rdquo; with Lessons 1 to 3 inside it.
            </p>
            <label>
              Section title
              <input
                defaultValue={modules.length ? `Section ${modules.length + 1}: ` : "Section 1: Getting started"}
                key={`section-${modules.length}`}
                name="title"
                required
              />
            </label>
            <label>
              Description
              <textarea name="description" />
            </label>
            <div className={styles.columns}>
              <label>
                Status
                <select defaultValue={defaultStatus} key={`status-${defaultStatus}`} name="status">
                  <option value="draft">Draft (hidden from students)</option>
                  <option value="published">Published</option>
                </select>
              </label>
              <label>
                Order
                <input defaultValue={modules.length} key={`order-${modules.length}`} min="0" name="sortOrder" type="number" />
              </label>
            </div>
            <label className={styles.check}>
              <input defaultChecked name="isRequired" type="checkbox" /> Required
            </label>
            <button disabled={busy} type="submit">
              Create section and add its first lesson
            </button>
          </form>
        )}

        {activePanel === "add_lesson" && (
          <AddLessonPanel
            key={pendingModuleId ?? "add-lesson"}
            modules={modules}
            defaultModuleId={pendingModuleId}
            defaultStatus={defaultStatus}
            lessonCountFor={lessonCountFor}
            readyMedia={readyMedia}
            busy={busy}
            onSubmit={handleCreateLessonWithBlocks}
            onMediaReady={onMediaReady}
          />
        )}

        {activePanel === "edit_lesson" && selectedLesson && (
          <EditLessonPanel
            courseId={course.id}
            lessonId={selectedLesson}
            modules={modules}
            readyMedia={readyMedia}
            busy={busy}
            onSubmit={handleUpdateLesson}
            onMediaReady={onMediaReady}
            onCancel={() => {
              setActivePanel(null);
              setSelectedLesson(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
