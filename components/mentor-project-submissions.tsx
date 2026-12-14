"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  MAX_PROJECT_FILE_BYTES,
  MAX_PROJECT_FILE_LABEL,
  MAX_PROJECT_FILES,
  PROJECT_FILE_ACCEPT,
  resolveProjectFileType,
  type ProjectBrief,
  type ProjectSubmission,
} from "@/lib/project-submissions";
import { safeExternalUrl } from "@/lib/safe-html";
import { studentProjectCategoryLabel } from "@/lib/student-projects";
import {
  FeedbackThread,
  FileGallery,
  StatusBadge,
  VersionHistory,
  postProjectAction,
  submittedLabel,
  uploadProjectFile,
} from "./project-submission-parts";
import buttons from "./mentor-student-projects.module.css";
import styles from "./project-submissions.module.css";

type Filter = "to_mark" | "needs_changes" | "approved" | "all";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "to_mark", label: "To mark" },
  { key: "needs_changes", label: "Needs changes" },
  { key: "approved", label: "Approved" },
  { key: "all", label: "All" },
];

function matches(project: ProjectSubmission, filter: Filter) {
  if (filter === "all") return true;
  if (filter === "to_mark") return project.review_status === "submitted" || project.review_status === "needs_help";
  return project.review_status === filter;
}

function SubmissionCard({
  project,
  brief,
  traderId,
  highlighted,
  onChanged,
}: {
  project: ProjectSubmission;
  brief?: ProjectBrief;
  traderId: string;
  highlighted: boolean;
  onChanged: (message?: string) => void;
}) {
  const [open, setOpen] = useState(highlighted || project.review_status === "needs_help");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [checks, setChecks] = useState<Record<string, boolean | undefined>>({});
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const ref = useRef<HTMLElement>(null);
  const checklistItems = brief?.checklist ?? [];

  function addFiles(list: FileList | null) {
    if (!list) return;
    setError("");
    const next = [...files];
    for (const file of Array.from(list)) {
      if (!resolveProjectFileType(file)) {
        setError(`“${file.name}” can't be attached. Use PDF, pictures, videos, Office files, text, CSV, ZIP, RAR or 7z.`);
        continue;
      }
      if (file.size > MAX_PROJECT_FILE_BYTES) {
        setError(`“${file.name}” is bigger than ${MAX_PROJECT_FILE_LABEL}.`);
        continue;
      }
      next.push(file);
    }
    setFiles(next.slice(0, MAX_PROJECT_FILES));
    if (fileInput.current) fileInput.current.value = "";
  }

  async function uploadAll(): Promise<string[]> {
    const paths: string[] = [];
    for (const [index, file] of files.entries()) {
      setStatus(`Uploading file ${index + 1} of ${files.length}…`);
      paths.push(
        await uploadProjectFile(traderId, file, {
          feedbackProjectId: project.id,
          onProgress: (percent) => setStatus(`Uploading file ${index + 1} of ${files.length} (${file.name}) · ${percent}%`),
        }),
      );
    }
    setStatus("");
    return paths;
  }

  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlighted]);

  async function run(payload: Record<string, unknown>, done?: string) {
    setBusy(true);
    setError("");
    const result = await postProjectAction({ traderId, projectId: project.id, ...payload });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return false;
    }
    onChanged(done);
    return true;
  }

  async function withFiles(payload: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    let filePaths: string[] = [];
    try {
      filePaths = await uploadAll();
    } catch (err) {
      setBusy(false);
      setStatus("");
      setError(err instanceof Error ? err.message : "A file didn't upload. Please try again.");
      return false;
    }
    const ok = await run({ ...payload, filePaths }, done);
    if (ok) {
      setFeedback("");
      setFiles([]);
      setChecks({});
    }
    return ok;
  }

  async function mark(verdict: "approved" | "needs_changes") {
    const unmarked = checklistItems.filter((item) => checks[item] === undefined);
    if (checklistItems.length && unmarked.length) {
      setError(`Tick ✓ or ✗ for every checklist point first (${unmarked.length} left).`);
      return;
    }
    const failed = checklistItems.some((item) => checks[item] === false);
    if (verdict === "needs_changes" && !feedback.trim() && !failed) {
      setError("Write what the student should change, then press Needs changes.");
      return;
    }
    await withFiles(
      {
        action: "review",
        verdict,
        body: feedback,
        checklist: checklistItems.map((item) => ({ item, passed: checks[item] === true })),
      },
      verdict === "approved" ? `“${project.title}” approved. The student has been told.` : `Sent back to ${project.student_name} with your feedback.`,
    );
  }

  async function showcase(next: { published?: boolean; showOnWebsite?: boolean; featured?: boolean }) {
    await run({
      action: "showcase",
      published: next.published ?? project.published,
      showOnWebsite: next.showOnWebsite ?? project.show_on_website,
      featured: next.featured ?? project.featured,
    });
  }

  const live = safeExternalUrl(project.live_url);
  const extra = safeExternalUrl(project.github_url);
  const approved = project.review_status === "approved";
  const canShow = approved && project.showcase_consent;

  return (
    <article className={`${styles.card} ${highlighted ? styles.highlight : ""}`} ref={ref}>
      <div className={styles.cardTop}>
        <div>
          <p className={styles.cardTitle}>{project.title}</p>
          <p className={styles.meta}>
            {project.student_name} · {studentProjectCategoryLabel(project.category)} · {submittedLabel(project.submitted_at)}
            {project.files.length ? ` · ${project.files.length} file${project.files.length === 1 ? "" : "s"}` : ""}
          </p>
          {project.brief_title ? <span className={styles.briefTag}>📋 {project.brief_title}</span> : null}
        </div>
        <div className={styles.badges}>
          <StatusBadge status={project.review_status} />
          {project.published ? <span className={`${styles.badge} ${styles.badgeApproved}`}>In the app</span> : null}
          {project.show_on_website ? <span className={`${styles.badge} ${styles.badgeApproved}`}>On website</span> : null}
          <button className={`${buttons.ghost} ${buttons.small}`} onClick={() => setOpen((value) => !value)} type="button">
            {open ? "Close" : approved ? "Open" : "Open and mark"}
          </button>
        </div>
      </div>
      {open ? (
        <>
          {project.description ? <p className={styles.desc}>{project.description}</p> : null}
          {live || extra ? (
            <div className={styles.links}>
              {live ? <a href={live} rel="noopener noreferrer" target="_blank">Main link ↗</a> : null}
              {extra ? <a href={extra} rel="noopener noreferrer" target="_blank">Extra link ↗</a> : null}
            </div>
          ) : null}
          <FileGallery files={project.files} />
          <VersionHistory versions={project.versions} />
          <FeedbackThread messages={project.messages} />
          {checklistItems.length ? (
            <div className={styles.toggles}>
              <p className={styles.threadTitle}>Marking checklist</p>
              {checklistItems.map((item) => (
                <div className={styles.checkRow} key={item}>
                  <button
                    className={`${styles.checkToggle} ${checks[item] === true ? styles.checkToggleOn : ""}`}
                    onClick={() => setChecks((prev) => ({ ...prev, [item]: true }))}
                    type="button"
                  >
                    ✓
                  </button>
                  <button
                    className={`${styles.checkToggle} ${checks[item] === false ? styles.checkToggleOff : ""}`}
                    onClick={() => setChecks((prev) => ({ ...prev, [item]: false }))}
                    type="button"
                  >
                    ✗
                  </button>
                  <span>{item}</span>
                </div>
              ))}
            </div>
          ) : null}
          <label className={styles.label}>
            Your feedback
            <span className={styles.hint}>
              {project.review_status === "needs_help"
                ? "The student asked for help. Give advice, then send it as a message."
                : "Say what's good and what to improve. The student is notified straight away."}
            </span>
            <textarea className={styles.input} maxLength={5000} onChange={(e) => setFeedback(e.target.value)} rows={4} style={{ resize: "vertical" }} value={feedback} />
          </label>
          <label className={styles.label}>
            Attach files to your feedback
            <span className={styles.hint}>Optional. e.g. a marked-up chart, a PDF or a short screen recording.</span>
            <input accept={PROJECT_FILE_ACCEPT} className={styles.input} multiple onChange={(e) => addFiles(e.target.files)} ref={fileInput} type="file" />
          </label>
          {files.length ? (
            <div className={styles.pickedList}>
              {files.map((file, index) => (
                <div className={styles.picked} key={`${file.name}-${index}`}>
                  <span>⬆ {file.name}</span>
                  <button className={styles.linkDanger} onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))} type="button">Remove</button>
                </div>
              ))}
            </div>
          ) : null}
          <div className={styles.actions}>
            <button className={buttons.primary} disabled={busy} onClick={() => void mark("approved")} type="button">✓ Approve</button>
            <button className={buttons.ghost} disabled={busy} onClick={() => void mark("needs_changes")} type="button">Needs changes</button>
            <button
              className={buttons.ghost}
              disabled={busy || (!feedback.trim() && files.length === 0)}
              onClick={() => void withFiles({ action: "message", body: feedback }, `Message sent to ${project.student_name}.`)}
              type="button"
            >
              Send as message only
            </button>
            {status ? <span className={styles.status}>{status}</span> : null}
          </div>
          <div className={styles.toggles}>
            <p className={styles.threadTitle}>Show this project</p>
            {!approved ? (
              <p className={styles.hint}>Approve the project first, then you can show it.</p>
            ) : !project.showcase_consent ? (
              <p className={styles.hint}>{project.student_name} hasn&apos;t allowed this project to be shown publicly.</p>
            ) : null}
            <label className={styles.toggleRow}>
              <input checked={project.published} disabled={busy || (!canShow && !project.published)} onChange={(e) => void showcase({ published: e.target.checked })} type="checkbox" />
              Show to students in the app
            </label>
            <label className={styles.toggleRow}>
              <input checked={project.show_on_website} disabled={busy || (!canShow && !project.show_on_website)} onChange={(e) => void showcase({ showOnWebsite: e.target.checked })} type="checkbox" />
              Show on my website
            </label>
            <label className={styles.toggleRow}>
              <input checked={project.featured} disabled={busy} onChange={(e) => void showcase({ featured: e.target.checked })} type="checkbox" />
              Pin to the top
            </label>
          </div>
          {error ? <p className={styles.error}>{error}</p> : null}
          <div className={styles.actions}>
            {confirmDelete ? (
              <>
                <span className={styles.status}>Delete this project and the student&apos;s files? This can&apos;t be undone.</span>
                <button className={`${buttons.primary} ${buttons.danger} ${buttons.small}`} disabled={busy} onClick={() => void run({ action: "delete" }, "Project deleted.")} type="button">Yes, delete</button>
                <button className={`${buttons.ghost} ${buttons.small}`} onClick={() => setConfirmDelete(false)} type="button">Keep it</button>
              </>
            ) : (
              <button className={styles.linkDanger} onClick={() => setConfirmDelete(true)} type="button">Delete project</button>
            )}
          </div>
        </>
      ) : error ? (
        <p className={styles.error}>{error}</p>
      ) : null}
    </article>
  );
}

export function MentorProjectSubmissions({
  traderId,
  projects,
  briefs,
  focusProjectId,
}: {
  traderId: string;
  projects: ProjectSubmission[];
  briefs: ProjectBrief[];
  focusProjectId?: string | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>(() => {
    const focused = projects.find((project) => project.id === focusProjectId);
    return focused && !matches(focused, "to_mark") ? "all" : "to_mark";
  });
  const [notice, setNotice] = useState("");
  const visible = projects.filter((project) => matches(project, filter));
  const toMark = projects.filter((project) => matches(project, "to_mark")).length;

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <div>
          <h2 className={styles.sectionTitle}>Student submissions{toMark ? ` · ${toMark} to mark` : ""}</h2>
          <p className={styles.sectionHint}>Projects your students sent in. Open one to give feedback and mark it.</p>
        </div>
      </div>
      <div className={styles.tabs}>
        {FILTERS.map((item) => (
          <button className={`${styles.tab} ${filter === item.key ? styles.tabOn : ""}`} key={item.key} onClick={() => setFilter(item.key)} type="button">
            {item.label} ({projects.filter((project) => matches(project, item.key)).length})
          </button>
        ))}
      </div>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
      {visible.length === 0 ? (
        <div className={`${styles.card} ${styles.empty}`}>
          {projects.length === 0 ? "No student has submitted a project yet. They can submit from the Projects tab in their portal." : "Nothing here right now."}
        </div>
      ) : (
        visible.map((project) => (
          <SubmissionCard
            brief={briefs.find((brief) => brief.id === project.brief_id)}
            highlighted={project.id === focusProjectId}
            key={project.id}
            onChanged={(message) => { if (message) setNotice(message); router.refresh(); }}
            project={project}
            traderId={traderId}
          />
        ))
      )}
    </section>
  );
}
