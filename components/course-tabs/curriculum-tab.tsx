"use client";

import { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Copy,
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
  course: { id: string; title: string };
  modules: Module[];
  lessons: Lesson[];
  readyMedia: Media[];
  selectedLesson: string | null;
  setSelectedLesson: (id: string | null) => void;
  busy: boolean;
  createModule: (fd: FormData) => Promise<void>;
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
            {kind === "module" ? "Delete module and its lessons" : "Delete lesson"}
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
        title={kind === "module" ? "Delete module" : "Delete lesson"}
        type="button"
      >
        <Trash2 size={12} />
      </button>
    );
  }

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [activePanel, setActivePanel] = useState<"add_module" | "add_lesson" | "edit_lesson" | null>(null);
  const [pendingModuleId, setPendingModuleId] = useState<string | null>(null);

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
    const fd = new FormData(e.currentTarget);
    await createModule(fd);
    setActivePanel(null);
    e.currentTarget.reset();
  }

  async function handleCreateLessonWithBlocks(lesson: LessonWithBlocksInput) {
    const ok = await createLessonWithBlocks(lesson);
    if (ok) {
      setActivePanel(null);
      setPendingModuleId(null);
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
          <h3>Modules and lessons</h3>
          <button
            className={styles.ghostBtn}
            disabled={busy}
            onClick={() => {
              setActivePanel("add_module");
              setSelectedLesson(null);
            }}
            type="button"
          >
            <Plus size={13} /> Add module
          </button>
        </div>

        {modules.length === 0 && (
          <p className={styles.treeEmpty}>Create the first module to begin.</p>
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
                        ? "Sequential gating ON — click to disable"
                        : "Sequential gating OFF — click to enable"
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
                    onClick={() => {
                      setActivePanel("add_lesson");
                      setPendingModuleId(module.id);
                      setSelectedLesson(null);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        setActivePanel("add_lesson");
                        setPendingModuleId(module.id);
                        setSelectedLesson(null);
                      }
                    }}
                  >
                    <Plus size={11} /> Add lesson
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div
          className={styles.addModuleRow}
          onClick={() => {
            setActivePanel("add_module");
            setSelectedLesson(null);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              setActivePanel("add_module");
              setSelectedLesson(null);
            }
          }}
        >
          <Plus size={12} /> Add module
        </div>
      </div>

      {/* Right: active panel */}
      <div className={styles.formStack}>
        {activePanel === null && !selectedLesson && (
          <div className={styles.panelEmpty}>
            <p>Select a lesson to edit, or use <strong>+ Add module</strong> to begin.</p>
          </div>
        )}

        {activePanel === "add_module" && (
          <form onSubmit={handleCreateModule} className={styles.panel}>
            <h3>
              <Plus size={15} /> Add module
            </h3>
            <label>
              Title
              <input name="title" required />
            </label>
            <label>
              Description
              <textarea name="description" />
            </label>
            <div className={styles.columns}>
              <label>
                Status
                <select name="status">
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </label>
              <label>
                Order
                <input defaultValue="0" min="0" name="sortOrder" type="number" />
              </label>
            </div>
            <label className={styles.check}>
              <input defaultChecked name="isRequired" type="checkbox" /> Required
            </label>
            <button disabled={busy} type="submit">
              Create module
            </button>
          </form>
        )}

        {activePanel === "add_lesson" && (
          <AddLessonPanel
            key={pendingModuleId ?? "add-lesson"}
            modules={modules}
            defaultModuleId={pendingModuleId}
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
