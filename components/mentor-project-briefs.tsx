"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { dueLabel, type ProjectBrief, type ProjectSubmission } from "@/lib/project-submissions";
import { StatusBadge, postProjectAction } from "./project-submission-parts";
import buttons from "./mentor-student-projects.module.css";
import styles from "./project-submissions.module.css";

type Course = { id: string; title: string };

function toDateInput(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 10);
}

function BriefForm({
  traderId,
  courses,
  initial,
  onDone,
  onCancel,
}: {
  traderId: string;
  courses: Course[];
  initial?: ProjectBrief;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [courseId, setCourseId] = useState(initial?.course_id ?? "");
  const [due, setDue] = useState(toDateInput(initial?.due_at ?? null));
  const [checklist, setChecklist] = useState((initial?.checklist ?? []).join("\n"));
  const [open, setOpen] = useState(initial ? initial.status === "open" : true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the assignment a title.");
      return;
    }
    setBusy(true);
    setError("");
    const result = await postProjectAction<{ briefId: string }>({
      action: "brief_save",
      traderId,
      briefId: initial?.id,
      title,
      instructions,
      courseId: courseId || null,
      // End of the chosen day, in the mentor's own time zone.
      dueAt: due ? new Date(`${due}T23:59:00`).toISOString() : null,
      checklist: checklist.split("\n"),
      status: open ? "open" : "closed",
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onDone(initial ? "Assignment saved." : open ? "Assignment posted. Your students have been notified." : "Assignment saved as closed.");
  }

  return (
    <form className={`${styles.card} ${styles.form}`} onSubmit={save}>
      <h3 className={styles.sectionTitle}>{initial ? "Edit assignment" : "New assignment"}</h3>
      <label className={styles.label}>
        Assignment title *
        <span className={styles.hint}>What should students make? e.g. Backtest a gold breakout strategy</span>
        <input className={styles.input} maxLength={200} onChange={(e) => setTitle(e.target.value)} value={title} />
      </label>
      <label className={styles.label}>
        Instructions
        <span className={styles.hint}>Explain what to do and what to hand in (files, links, screenshots).</span>
        <textarea className={styles.input} maxLength={10000} onChange={(e) => setInstructions(e.target.value)} rows={5} style={{ resize: "vertical" }} value={instructions} />
      </label>
      <label className={styles.label}>
        Linked course
        <span className={styles.hint}>Optional. Which course is this assignment for?</span>
        <select className={styles.input} onChange={(e) => setCourseId(e.target.value)} value={courseId}>
          <option value="">No course</option>
          {courses.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
        </select>
      </label>
      <label className={styles.label}>
        Due date
        <span className={styles.hint}>Optional. Students see it on the assignment.</span>
        <input className={styles.input} onChange={(e) => setDue(e.target.value)} type="date" value={due} />
      </label>
      <label className={styles.label}>
        Marking checklist
        <span className={styles.hint}>One point per line. You tick each one when you mark, and the student sees what passed. e.g. Entry rule is clear</span>
        <textarea className={styles.input} onChange={(e) => setChecklist(e.target.value)} placeholder={"Entry rule is clear\nStop loss is logical\nRisk is under 2%"} rows={4} style={{ resize: "vertical" }} value={checklist} />
      </label>
      <label className={styles.check}>
        <input checked={open} onChange={(e) => setOpen(e.target.checked)} type="checkbox" />
        <span>
          Open for submissions
          <small>Untick to close it. Students can no longer pick a closed assignment.</small>
        </span>
      </label>
      {error ? <p className={styles.error}>{error}</p> : null}
      <div className={styles.actions}>
        <button className={buttons.primary} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save assignment" : "Post assignment"}</button>
        <button className={buttons.ghost} disabled={busy} onClick={onCancel} type="button">Cancel</button>
      </div>
    </form>
  );
}

function BriefRow({
  brief,
  traderId,
  submissions,
  students,
  highlighted,
  onEdit,
  onChanged,
}: {
  brief: ProjectBrief;
  traderId: string;
  submissions: ProjectSubmission[];
  students: { id: string; name: string }[];
  highlighted: boolean;
  onEdit: () => void;
  onChanged: (message?: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlighted]);

  const forBrief = submissions.filter((item) => item.brief_id === brief.id);
  const submitted = new Set(forBrief.map((item) => item.student_user_id));
  const missing = students.filter((student) => !submitted.has(student.id));

  async function remove() {
    setBusy(true);
    const result = await postProjectAction({ action: "brief_delete", traderId, briefId: brief.id });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onChanged("Assignment deleted. Projects already submitted for it are kept.");
  }

  return (
    <article className={`${styles.card} ${styles.brief} ${highlighted ? styles.highlight : ""}`} ref={ref}>
      <div className={styles.cardTop}>
        <div>
          <p className={styles.cardTitle}>{brief.title}</p>
          <div className={styles.briefMeta}>
            {brief.due_at ? <span>{dueLabel(brief.due_at)}</span> : <span>No due date</span>}
            {brief.course_title ? <span>Course: {brief.course_title}</span> : null}
            <span>{forBrief.length} submitted</span>
            {brief.checklist.length ? <span>{brief.checklist.length} checklist points</span> : null}
          </div>
        </div>
        <div className={styles.badges}>
          <span className={`${styles.badge} ${brief.status === "open" ? styles.badgeApproved : styles.badgeNeutral}`}>
            {brief.status === "open" ? "Open" : "Closed"}
          </span>
          <button className={`${buttons.ghost} ${buttons.small}`} onClick={onEdit} type="button">Edit</button>
        </div>
      </div>
      {forBrief.length ? (
        <div className={styles.badges}>
          {forBrief.map((item) => (
            <span className={styles.status} key={item.id}>
              {item.student_name} <StatusBadge status={item.review_status} />
            </span>
          ))}
        </div>
      ) : null}
      {students.length ? (
        <details className={styles.missing}>
          <summary>
            {missing.length === 0 ? "Every verified student has submitted" : `${missing.length} of ${students.length} students haven't submitted yet`}
          </summary>
          {missing.length ? <p>{missing.map((student) => student.name).join(", ")}</p> : null}
        </details>
      ) : null}
      {error ? <p className={styles.error}>{error}</p> : null}
      <div className={styles.actions}>
        {confirm ? (
          <>
            <span className={styles.status}>Delete this assignment? Submitted projects stay.</span>
            <button className={`${buttons.primary} ${buttons.danger} ${buttons.small}`} disabled={busy} onClick={() => void remove()} type="button">Yes, delete</button>
            <button className={`${buttons.ghost} ${buttons.small}`} onClick={() => setConfirm(false)} type="button">Keep it</button>
          </>
        ) : (
          <button className={styles.linkDanger} onClick={() => setConfirm(true)} type="button">Delete assignment</button>
        )}
      </div>
    </article>
  );
}

export function MentorProjectBriefs({
  traderId,
  briefs,
  courses,
  submissions,
  students,
  focusBriefId,
}: {
  traderId: string;
  briefs: ProjectBrief[];
  courses: Course[];
  submissions: ProjectSubmission[];
  students: { id: string; name: string }[];
  focusBriefId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "new" | string>("list");
  const [notice, setNotice] = useState("");
  const editing = briefs.find((brief) => brief.id === mode);

  function done(message?: string) {
    setMode("list");
    if (message) setNotice(message);
    router.refresh();
  }

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <div>
          <h2 className={styles.sectionTitle}>Assignments</h2>
          <p className={styles.sectionHint}>Set a project for your students. They submit against it, and you see who hasn&apos;t yet.</p>
        </div>
        {mode === "list" ? (
          <button className={buttons.primary} onClick={() => { setNotice(""); setMode("new"); }} type="button">+ New assignment</button>
        ) : null}
      </div>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
      {mode === "new" ? (
        <BriefForm courses={courses} onCancel={() => setMode("list")} onDone={done} traderId={traderId} />
      ) : editing ? (
        <BriefForm courses={courses} initial={editing} onCancel={() => setMode("list")} onDone={done} traderId={traderId} />
      ) : briefs.length === 0 ? (
        <div className={`${styles.card} ${styles.empty}`}>No assignments yet. Students can still submit their own projects.</div>
      ) : (
        briefs.map((brief) => (
          <BriefRow
            brief={brief}
            highlighted={brief.id === focusBriefId}
            key={brief.id}
            onChanged={done}
            onEdit={() => { setNotice(""); setMode(brief.id); }}
            students={students}
            submissions={submissions}
            traderId={traderId}
          />
        ))
      )}
    </section>
  );
}
