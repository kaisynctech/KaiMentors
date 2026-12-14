"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createProject,
  updateProject,
  deleteProject,
  togglePublished,
  toggleFeatured,
} from "@/app/dashboard/projects/actions";
import {
  studentProjectCategoryLabel,
  studentProjectCategorySuggestions,
  type StudentProject,
} from "@/lib/student-projects";
import { safeExternalUrl } from "@/lib/safe-html";

function ProjectForm({
  initial,
  categories,
  onSubmit,
  onCancel,
  loading,
}: {
  initial?: Partial<StudentProject>;
  categories: string[];
  onSubmit: (fd: FormData) => void;
  onCancel: () => void;
  loading: boolean;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(new FormData(e.currentTarget));
      }}
      style={{ display: "grid", gap: "0.75rem", maxWidth: 560 }}
    >
      <label style={lbl}>
        Title *
        <input name="title" required defaultValue={initial?.title ?? ""} style={inp} />
      </label>
      <label style={lbl}>
        Student name *
        <input name="student_name" required defaultValue={initial?.student_name ?? ""} style={inp} />
      </label>
      <label style={lbl}>
        Category
        <span style={hint}>Name it your way. Categories you&apos;ve used before are suggested as you type.</span>
        <input
          defaultValue={initial?.category ? studentProjectCategoryLabel(initial.category) : ""}
          list="project-category-suggestions"
          maxLength={60}
          name="category"
          placeholder="e.g. Trade analysis"
          style={inp}
        />
        <datalist id="project-category-suggestions">
          {categories.map((name) => <option key={name} value={name} />)}
        </datalist>
      </label>
      <label style={lbl}>
        Description
        <textarea name="description" rows={3} defaultValue={initial?.description ?? ""} style={{ ...inp, resize: "vertical" }} />
      </label>
      <label style={lbl}>
        Main link
        <span style={hint}>Where people can see the work, e.g. a TradingView idea, YouTube video or results page.</span>
        <input name="live_url" type="url" placeholder="https://…" defaultValue={initial?.live_url ?? ""} style={inp} />
      </label>
      <label style={lbl}>
        Extra link
        <span style={hint}>Optional second link.</span>
        <input name="github_url" type="url" placeholder="https://…" defaultValue={initial?.github_url ?? ""} style={inp} />
      </label>
      <label style={lbl}>
        Picture link
        <span style={hint}>Optional link to an image (a chart screenshot works well).</span>
        <input name="thumbnail_url" type="url" placeholder="https://… (image link)" defaultValue={initial?.thumbnail_url ?? ""} style={inp} />
      </label>
      <label style={lbl}>
        Tools used <span style={{ color: "#6b7280", fontSize: "0.78rem" }}>(comma-separated)</span>
        <input name="tools" placeholder="MT5, TradingView, Fibonacci" defaultValue={(initial?.tools ?? []).join(", ")} style={inp} />
      </label>
      <div style={{ display: "flex", gap: "1.5rem" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
          <input type="checkbox" name="published" defaultChecked={initial?.published ?? false} />
          Publish immediately
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
          <input type="checkbox" name="featured" defaultChecked={initial?.featured ?? false} />
          Pin to the top
        </label>
      </div>
      <div style={{ display: "flex", gap: "0.75rem", marginTop: "0.5rem" }}>
        <button type="submit" className="btn primary" disabled={loading} style={{ opacity: loading ? 0.6 : 1 }}>
          {loading ? "Saving…" : "Save project"}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function MentorStudentProjects({ projects }: { projects: StudentProject[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StudentProject | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState("");
  const categories = studentProjectCategorySuggestions(projects.map((p) => p.category));

  function refresh() { router.refresh(); }

  // Run a server action; on failure show its message instead of crashing the page.
  function act(action: () => Promise<{ error?: string }>, onDone?: () => void) {
    setError("");
    startTransition(async () => {
      try {
        const result = await action();
        if (result?.error) { setError(result.error); return; }
        onDone?.();
        refresh();
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  }

  function handleCreate(fd: FormData) {
    act(() => createProject(fd), () => setShowForm(false));
  }

  function handleUpdate(id: string, fd: FormData) {
    act(() => updateProject(id, fd), () => setEditing(null));
  }

  function handleDelete(id: string) {
    act(() => deleteProject(id), () => setConfirmDelete(null));
  }

  function handleTogglePublished(id: string, current: boolean) {
    act(() => togglePublished(id, current));
  }

  function handleToggleFeatured(id: string, current: boolean) {
    act(() => toggleFeatured(id, current));
  }

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <p style={{ margin: 0, color: "var(--muted)" }}>{projects.length} project{projects.length !== 1 ? "s" : ""}</p>
        {!showForm && !editing && (
          <button className="btn primary" onClick={() => setShowForm(true)}>+ New project</button>
        )}
      </div>

      {error ? (
        <p role="alert" style={{ margin: 0, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "0.6rem 0.8rem", fontSize: "0.88rem" }}>
          {error}
        </p>
      ) : null}

      {showForm && (
        <div className="card" style={{ padding: "1.5rem" }}>
          <h3 style={{ marginTop: 0 }}>New project</h3>
          <ProjectForm categories={categories} onSubmit={handleCreate} onCancel={() => setShowForm(false)} loading={isPending} />
        </div>
      )}

      {projects.length === 0 && !showForm && (
        <div className="card" style={{ padding: "2rem", textAlign: "center", color: "var(--muted)" }}>
          No projects yet. Click &ldquo;New project&rdquo; to post the first one.
        </div>
      )}

      {projects.map((p) => (
        <div key={p.id} className="card" style={{ padding: "1.25rem", display: "grid", gap: "0.75rem" }}>
          {editing?.id === p.id ? (
            <>
              <h3 style={{ marginTop: 0 }}>Edit project</h3>
              <ProjectForm
                initial={p}
                categories={categories}
                onSubmit={(fd) => handleUpdate(p.id, fd)}
                onCancel={() => setEditing(null)}
                loading={isPending}
              />
            </>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", gap: "1rem" }}>
                {safeExternalUrl(p.thumbnail_url) && (
                  // External mentor-supplied thumbnail URLs are not in the Next image domain allowlist.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={safeExternalUrl(p.thumbnail_url) ?? undefined} alt={p.title} style={{ width: 80, height: 56, objectFit: "cover", borderRadius: 6, flexShrink: 0 }} />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong>{p.title}</strong>
                    <span style={badge("#f3f4f6", "#4b5563")}>{studentProjectCategoryLabel(p.category)}</span>
                    {p.published
                      ? <span style={badge("#dcfce7", "#166534")}>Published</span>
                      : <span style={badge("#f3f4f6", "#4b5563")}>Draft (hidden)</span>}
                    {p.featured && <span style={badge("#fef3c7", "#92400e")}>Pinned</span>}
                  </div>
                  <div style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                    {p.student_name} · {new Date(p.created_at).toLocaleDateString()}
                  </div>
                  {p.description && <p style={{ margin: "0.3rem 0 0", fontSize: "0.88rem" }}>{p.description}</p>}
                  {p.tools.length > 0 && (
                    <div style={{ marginTop: "0.3rem", display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                      {p.tools.map((t) => <span key={t} style={badge("#f3f4f6", "#4b5563")}>{t}</span>)}
                    </div>
                  )}
                  <div style={{ marginTop: "0.4rem", display: "flex", gap: "1rem", fontSize: "0.82rem" }}>
                    {safeExternalUrl(p.live_url) && <a href={safeExternalUrl(p.live_url)!} target="_blank" rel="noopener noreferrer" style={{ color: "var(--brand, #2563eb)" }}>View ↗</a>}
                    {safeExternalUrl(p.github_url) && <a href={safeExternalUrl(p.github_url)!} target="_blank" rel="noopener noreferrer" style={{ color: "#4b5563" }}>More ↗</a>}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                <button className="btn ghost" style={{ fontSize: "0.8rem", padding: "4px 12px" }} onClick={() => setEditing(p)}>Edit</button>
                <button
                  className="btn ghost"
                  style={{ fontSize: "0.8rem", padding: "4px 12px" }}
                  disabled={isPending}
                  onClick={() => handleTogglePublished(p.id, p.published)}
                >
                  {p.published ? "Unpublish" : "Publish"}
                </button>
                <button
                  className="btn ghost"
                  style={{ fontSize: "0.8rem", padding: "4px 12px" }}
                  disabled={isPending}
                  onClick={() => handleToggleFeatured(p.id, p.featured)}
                >
                  {p.featured ? "Unpin" : "Pin to top"}
                </button>
                {confirmDelete === p.id ? (
                  <>
                    <button className="btn" style={{ fontSize: "0.8rem", padding: "4px 12px", background: "#dc2626", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer" }} disabled={isPending} onClick={() => handleDelete(p.id)}>
                      Confirm delete
                    </button>
                    <button className="btn ghost" style={{ fontSize: "0.8rem", padding: "4px 12px" }} onClick={() => setConfirmDelete(null)}>Cancel</button>
                  </>
                ) : (
                  <button className="btn ghost" style={{ fontSize: "0.8rem", padding: "4px 12px", color: "#dc2626" }} onClick={() => setConfirmDelete(p.id)}>Delete</button>
                )}
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

const lbl: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.3rem", fontSize: "0.88rem", fontWeight: 500 };
const inp: React.CSSProperties = { padding: "0.55rem 0.7rem", borderRadius: 8, border: "1px solid #d1d5db", background: "#fff", color: "#111827", fontSize: "0.9rem", width: "100%", boxSizing: "border-box" };
const hint: React.CSSProperties = { color: "#6b7280", fontSize: "0.78rem", fontWeight: 400 };
function badge(bg: string, color: string): React.CSSProperties {
  return { background: bg, color, borderRadius: 4, padding: "1px 7px", fontSize: "0.74rem", fontWeight: 600, whiteSpace: "nowrap" };
}
