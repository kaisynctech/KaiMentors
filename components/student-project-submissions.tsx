"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  MAX_PROJECT_FILE_BYTES,
  MAX_PROJECT_FILE_LABEL,
  MAX_PROJECT_FILES,
  PROJECT_FILE_ACCEPT,
  dueLabel,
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

type KeptFile = { path: string; name: string };

function SubmitForm({
  traderId,
  categories,
  briefs,
  initialBriefId,
  initial,
  onDone,
  onCancel,
}: {
  traderId: string;
  categories: string[];
  briefs: ProjectBrief[];
  initialBriefId?: string | null;
  initial?: ProjectSubmission;
  onDone: (message: string, projectId?: string) => void;
  onCancel: () => void;
}) {
  const [briefId, setBriefId] = useState<string>(initial?.brief_id ?? initialBriefId ?? "");
  const brief = briefs.find((item) => item.id === briefId);
  const [title, setTitle] = useState(initial?.title ?? brief?.title ?? "");
  const [category, setCategory] = useState(initial ? studentProjectCategoryLabel(initial.category) : "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [liveUrl, setLiveUrl] = useState(initial?.live_url ?? "");
  const [extraUrl, setExtraUrl] = useState(initial?.github_url ?? "");
  const [kept, setKept] = useState<KeptFile[]>(initial?.files.map((file) => ({ path: file.path, name: file.name })) ?? []);
  const [picked, setPicked] = useState<File[]>([]);
  const [needsHelp, setNeedsHelp] = useState(initial?.review_status === "needs_help");
  const [consent, setConsent] = useState(initial?.showcase_consent ?? false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  function addFiles(list: FileList | null) {
    if (!list) return;
    setError("");
    const next = [...picked];
    for (const file of Array.from(list)) {
      if (!resolveProjectFileType(file)) {
        setError(`“${file.name}” can't be uploaded. Use PDF, pictures, videos, Word, Excel, PowerPoint, text, CSV, ZIP, RAR or 7z.`);
        continue;
      }
      if (file.size > MAX_PROJECT_FILE_BYTES) {
        setError(`“${file.name}” is bigger than ${MAX_PROJECT_FILE_LABEL}. Zip it smaller or share it as a Google Drive link.`);
        continue;
      }
      next.push(file);
    }
    if (kept.length + next.length > MAX_PROJECT_FILES) {
      setError(`You can attach up to ${MAX_PROJECT_FILES} files.`);
      setPicked(next.slice(0, Math.max(0, MAX_PROJECT_FILES - kept.length)));
    } else {
      setPicked(next);
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  async function uploadOne(file: File, position: number, total: number): Promise<string> {
    setStatus(`Uploading file ${position} of ${total}…`);
    return uploadProjectFile(traderId, file, {
      onProgress: (percent) => setStatus(`Uploading file ${position} of ${total} (${file.name}) · ${percent}%`),
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setError("Give your project a title.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const uploaded: string[] = [];
      for (const [index, file] of picked.entries()) {
        uploaded.push(await uploadOne(file, index + 1, picked.length));
      }
      setStatus(initial ? "Saving…" : "Submitting…");
      const result = await postProjectAction<{ projectId: string }>({
        action: "submit",
        traderId,
        projectId: initial?.id,
        briefId: briefId || null,
        title,
        category,
        description,
        liveUrl,
        extraUrl,
        filePaths: [...kept.map((file) => file.path), ...uploaded],
        needsHelp,
        consent,
        note,
      });
      if (result.error) throw new Error(result.error);
      onDone(
        needsHelp
          ? "Sent. Your mentor will see that you need help."
          : initial
            ? "Saved and sent back to your mentor for marking."
            : "Submitted. Your mentor will mark it and give feedback.",
        result.projectId,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
      setStatus("");
    }
  }

  return (
    <form className={`${styles.card} ${styles.form}`} onSubmit={submit}>
      <h3 className={styles.sectionTitle}>{initial ? "Update your project" : "Submit a project"}</h3>
      {briefs.length > 0 || briefId ? (
        <label className={styles.label}>
          Assignment
          <span className={styles.hint}>Is this for an assignment your mentor set? Pick it, or leave it as your own project.</span>
          <select className={styles.input} onChange={(e) => setBriefId(e.target.value)} value={briefId}>
            <option value="">My own project (no assignment)</option>
            {briefs.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
                {item.due_at ? ` (${dueLabel(item.due_at)})` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {brief ? (
        <div className={`${styles.card} ${styles.brief}`}>
          {brief.instructions ? <p className={styles.desc}>{brief.instructions}</p> : null}
          {brief.checklist.length ? (
            <>
              <p className={styles.threadTitle}>Your mentor will check</p>
              <ul className={styles.checklist}>
                {brief.checklist.map((item) => <li key={item}>☐ {item}</li>)}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
      <label className={styles.label}>
        Project title *
        <span className={styles.hint}>What is your project called?</span>
        <input className={styles.input} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. My gold breakout strategy" value={title} />
      </label>
      <label className={styles.label}>
        Category
        <span className={styles.hint}>Pick one of your academy&apos;s categories or type your own.</span>
        <input className={styles.input} list="student-project-categories" maxLength={60} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Trade analysis" value={category} />
        <datalist id="student-project-categories">
          {categories.map((name) => <option key={name} value={name} />)}
        </datalist>
      </label>
      <label className={styles.label}>
        Description
        <span className={styles.hint}>What did you do, and what should your mentor look at?</span>
        <textarea className={styles.input} maxLength={5000} onChange={(e) => setDescription(e.target.value)} rows={4} style={{ resize: "vertical" }} value={description} />
      </label>
      <label className={styles.label}>
        Files
        <span className={styles.hint}>PDFs, chart screenshots, videos, Word, Excel, PowerPoint, or a zipped folder (e.g. your code). ZIP, RAR or 7z for whole folders. Up to {MAX_PROJECT_FILES} files, {MAX_PROJECT_FILE_LABEL} each.</span>
        <input accept={PROJECT_FILE_ACCEPT} className={styles.input} multiple onChange={(e) => addFiles(e.target.files)} ref={fileInput} type="file" />
      </label>
      {kept.length + picked.length > 0 ? (
        <div className={styles.pickedList}>
          {kept.map((file) => (
            <div className={styles.picked} key={file.path}>
              <span>📎 {file.name}</span>
              <button className={styles.linkDanger} onClick={() => setKept((prev) => prev.filter((item) => item.path !== file.path))} type="button">Remove</button>
            </div>
          ))}
          {picked.map((file, index) => (
            <div className={styles.picked} key={`${file.name}-${index}`}>
              <span>⬆ {file.name} (new)</span>
              <button className={styles.linkDanger} onClick={() => setPicked((prev) => prev.filter((_, i) => i !== index))} type="button">Remove</button>
            </div>
          ))}
        </div>
      ) : null}
      <label className={styles.label}>
        Main link
        <span className={styles.hint}>Optional. e.g. a TradingView idea, YouTube video or Google Drive folder.</span>
        <input className={styles.input} onChange={(e) => setLiveUrl(e.target.value)} placeholder="https://…" type="url" value={liveUrl} />
      </label>
      <label className={styles.label}>
        Extra link
        <span className={styles.hint}>Optional second link.</span>
        <input className={styles.input} onChange={(e) => setExtraUrl(e.target.value)} placeholder="https://…" type="url" value={extraUrl} />
      </label>
      <div className={styles.label}>
        What do you need?
        <div className={styles.choiceRow}>
          <label className={`${styles.choice} ${!needsHelp ? styles.choiceOn : ""}`}>
            <input checked={!needsHelp} name="need" onChange={() => setNeedsHelp(false)} type="radio" />
            <span>Ready for marking<small>My project is finished. Please mark it.</small></span>
          </label>
          <label className={`${styles.choice} ${needsHelp ? styles.choiceOn : ""}`}>
            <input checked={needsHelp} name="need" onChange={() => setNeedsHelp(true)} type="radio" />
            <span>I need help<small>I&apos;m stuck and want my mentor&apos;s advice.</small></span>
          </label>
        </div>
      </div>
      <label className={styles.label}>
        Message to your mentor
        <span className={styles.hint}>Optional. e.g. what you&apos;re stuck on.</span>
        <textarea className={styles.input} maxLength={5000} onChange={(e) => setNote(e.target.value)} rows={3} style={{ resize: "vertical" }} value={note} />
      </label>
      <label className={styles.check}>
        <input checked={consent} onChange={(e) => setConsent(e.target.checked)} type="checkbox" />
        <span>
          My mentor may show this project publicly
          <small>If it&apos;s approved, it can appear on the academy website and in the app with your name. You can change this later.</small>
        </span>
      </label>
      {error ? <p className={styles.error}>{error}</p> : null}
      <div className={styles.actions}>
        <button className={buttons.primary} disabled={busy} type="submit">
          {busy ? "Please wait…" : initial ? "Save and send" : needsHelp ? "Ask for help" : "Submit for marking"}
        </button>
        <button className={buttons.ghost} disabled={busy} onClick={onCancel} type="button">Cancel</button>
        {status ? <span className={styles.status}>{status}</span> : null}
      </div>
    </form>
  );
}

function MyProject({
  project,
  traderId,
  highlighted,
  onEdit,
  onChanged,
}: {
  project: ProjectSubmission;
  traderId: string;
  highlighted: boolean;
  onEdit: () => void;
  onChanged: (message?: string) => void;
}) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ref = useRef<HTMLElement>(null);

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

  const live = safeExternalUrl(project.live_url);
  const extra = safeExternalUrl(project.github_url);
  const approved = project.review_status === "approved";
  const shown = [project.published ? "in the app" : "", project.show_on_website ? "on the website" : ""].filter(Boolean);

  return (
    <article className={`${styles.card} ${highlighted ? styles.highlight : ""}`} ref={ref}>
      <div className={styles.cardTop}>
        <div>
          <p className={styles.cardTitle}>{project.title}</p>
          <p className={styles.meta}>
            {studentProjectCategoryLabel(project.category)} · {submittedLabel(project.submitted_at)}
          </p>
          {project.brief_title ? <span className={styles.briefTag}>📋 {project.brief_title}</span> : null}
        </div>
        <div className={styles.badges}>
          <StatusBadge status={project.review_status} />
          {shown.length ? <span className={`${styles.badge} ${styles.badgeApproved}`}>Shown {shown.join(" and ")}</span> : null}
        </div>
      </div>
      {project.description ? <p className={styles.desc}>{project.description}</p> : null}
      {live || extra ? (
        <div className={styles.links}>
          {live ? <a href={live} rel="noopener noreferrer" target="_blank">Main link ↗</a> : null}
          {extra ? <a href={extra} rel="noopener noreferrer" target="_blank">Extra link ↗</a> : null}
        </div>
      ) : null}
      <FileGallery files={project.files} />
      <FeedbackThread messages={project.messages} />
      <VersionHistory versions={project.versions} />
      <form
        className={styles.actions}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!reply.trim()) return;
          if (await run({ action: "message", body: reply }, "Message sent to your mentor.")) setReply("");
        }}
      >
        <input className={styles.input} maxLength={5000} onChange={(e) => setReply(e.target.value)} placeholder="Write a message to your mentor…" style={{ flex: "1 1 260px", width: "auto" }} value={reply} />
        <button className={`${buttons.ghost} ${buttons.small}`} disabled={busy || !reply.trim()} type="submit">Send</button>
      </form>
      <label className={styles.check}>
        <input
          checked={project.showcase_consent}
          disabled={busy}
          onChange={(e) => void run({ action: "consent", consent: e.target.checked })}
          type="checkbox"
        />
        <span>
          My mentor may show this project publicly
          {project.showcase_consent && shown.length ? <small>Unticking this takes it off display straight away.</small> : null}
        </span>
      </label>
      {error ? <p className={styles.error}>{error}</p> : null}
      <div className={styles.actions}>
        {!approved ? (
          <button className={`${buttons.ghost} ${buttons.small}`} disabled={busy} onClick={onEdit} type="button">
            {project.review_status === "needs_changes" ? "Make changes and resubmit" : "Edit"}
          </button>
        ) : null}
        {!approved ? (
          confirmDelete ? (
            <>
              <span className={styles.status}>Delete this project and its files?</span>
              <button className={`${buttons.primary} ${buttons.danger} ${buttons.small}`} disabled={busy} onClick={() => void run({ action: "delete" }, "Project deleted.")} type="button">Yes, delete</button>
              <button className={`${buttons.ghost} ${buttons.small}`} onClick={() => setConfirmDelete(false)} type="button">Keep it</button>
            </>
          ) : (
            <button className={styles.linkDanger} onClick={() => setConfirmDelete(true)} type="button">Delete</button>
          )
        ) : null}
      </div>
    </article>
  );
}

function BriefCard({
  brief,
  submission,
  highlighted,
  onSubmit,
  onOpen,
}: {
  brief: ProjectBrief;
  submission?: ProjectSubmission;
  highlighted: boolean;
  onSubmit: () => void;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlighted]);
  return (
    <article className={`${styles.card} ${styles.brief} ${highlighted ? styles.highlight : ""}`} ref={ref}>
      <div className={styles.cardTop}>
        <div>
          <p className={styles.cardTitle}>{brief.title}</p>
          <div className={styles.briefMeta}>
            {brief.due_at ? <span>{dueLabel(brief.due_at)}</span> : null}
            {brief.course_title ? <span>Course: {brief.course_title}</span> : null}
          </div>
        </div>
        <div className={styles.badges}>
          {submission ? <StatusBadge status={submission.review_status} /> : <span className={`${styles.badge} ${styles.badgeNeutral}`}>Not submitted</span>}
        </div>
      </div>
      {brief.instructions ? <p className={styles.desc}>{brief.instructions}</p> : null}
      {brief.checklist.length ? (
        <>
          <p className={styles.threadTitle}>Your mentor will check</p>
          <ul className={styles.checklist}>
            {brief.checklist.map((item) => <li key={item}>☐ {item}</li>)}
          </ul>
        </>
      ) : null}
      <div className={styles.actions}>
        {submission ? (
          <button className={`${buttons.ghost} ${buttons.small}`} onClick={onOpen} type="button">View my submission</button>
        ) : (
          <button className={`${buttons.primary} ${buttons.small}`} onClick={onSubmit} type="button">Submit for this assignment</button>
        )}
      </div>
    </article>
  );
}

export function StudentProjectSubmissions({
  traderId,
  projects,
  categories,
  briefs,
  focusProjectId,
  focusBriefId,
}: {
  traderId: string;
  projects: ProjectSubmission[];
  categories: string[];
  briefs: ProjectBrief[];
  focusProjectId?: string | null;
  focusBriefId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"list" | "new" | string>("list");
  const [newBriefId, setNewBriefId] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(focusProjectId ?? null);
  const openBriefs = briefs.filter((brief) => brief.status === "open");
  const approvedCount = projects.filter((project) => project.review_status === "approved").length;
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("sent")) {
      setNotice("Sent to your mentor. You'll get a notification when they reply.");
    }
  }, []);
  const editing = projects.find((project) => project.id === mode);

  function done(message?: string, projectId?: string) {
    if (projectId) {
      // Load the page fresh, opened on this project, so it shows straight away.
      const url = new URL(window.location.href);
      url.searchParams.set("project", projectId);
      if (message) url.searchParams.set("sent", "1");
      window.location.assign(url.toString());
      return;
    }
    setMode("list");
    if (message) setNotice(message);
    router.refresh();
  }

  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <div>
          <h2 className={styles.sectionTitle}>My projects</h2>
          <p className={styles.sectionHint}>Send your work to your mentor for marking, or ask for help when you&apos;re stuck.</p>
          {approvedCount > 0 ? (
            <p className={styles.briefTag} style={{ marginTop: "0.4rem" }}>
              🏅 {approvedCount} approved project{approvedCount === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>
        {mode === "list" ? (
          <button className={buttons.primary} onClick={() => { setNotice(""); setNewBriefId(null); setMode("new"); }} type="button">+ Submit a project</button>
        ) : null}
      </div>
      {notice ? <p className={styles.notice}>{notice}</p> : null}
      {mode === "list" && openBriefs.length > 0 ? (
        <>
          <h3 className={styles.sectionTitle} style={{ fontSize: "1rem" }}>Assignments from your mentor</h3>
          {openBriefs.map((brief) => (
            <BriefCard
              brief={brief}
              highlighted={brief.id === focusBriefId}
              key={brief.id}
              onOpen={() => {
                const mine = projects.find((project) => project.brief_id === brief.id);
                if (mine) setFocused(mine.id);
              }}
              onSubmit={() => { setNotice(""); setNewBriefId(brief.id); setMode("new"); }}
              submission={projects.find((project) => project.brief_id === brief.id)}
            />
          ))}
          <h3 className={styles.sectionTitle} style={{ fontSize: "1rem" }}>Your submissions</h3>
        </>
      ) : null}
      {mode === "new" ? (
        <SubmitForm briefs={openBriefs} categories={categories} initialBriefId={newBriefId} onCancel={() => setMode("list")} onDone={done} traderId={traderId} />
      ) : editing ? (
        <SubmitForm briefs={briefs} categories={categories} initial={editing} onCancel={() => setMode("list")} onDone={done} traderId={traderId} />
      ) : projects.length === 0 ? (
        <div className={`${styles.card} ${styles.empty}`}>You haven&apos;t submitted a project yet.</div>
      ) : (
        projects.map((project) => (
          <MyProject
            highlighted={project.id === focused}
            key={project.id}
            onChanged={(message) => { if (message) setNotice(message); router.refresh(); }}
            onEdit={() => { setNotice(""); setMode(project.id); }}
            project={project}
            traderId={traderId}
          />
        ))
      )}
    </section>
  );
}
