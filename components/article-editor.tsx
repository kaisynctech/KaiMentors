"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { saveRichArticle } from "@/app/dashboard/articles/actions";
import { RichTextEditor } from "@/components/rich-text-editor";
import { videoEmbedUrl } from "@/lib/community-media";
import {
  ARTICLE_CATEGORY_MAX,
  ARTICLE_MEDIA_ACCEPT,
  ARTICLE_SUMMARY_MAX,
  ARTICLE_TITLE_MAX,
  articleStatus,
  resolveArticleMediaType,
  type ArticleBlock,
  type MarketArticle,
} from "@/lib/market-articles";
import { storageUploadErrorMessage, uploadDirectToStorage } from "@/lib/tus-direct-upload";
import styles from "./article-editor.module.css";

type MediaKind = "image" | "video" | "file";

type EditorBlock =
  | { key: string; type: "text"; html: string }
  | {
      key: string;
      type: MediaKind;
      path: string | null;
      preview: string | null;
      caption: string;
      name: string;
      progress: number | null;
      error: string | null;
    }
  | { key: string; type: "embed"; url: string; caption: string };

let keyCounter = 0;
const nextKey = () => `b${Date.now().toString(36)}${(keyCounter += 1)}`;

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toEditorBlocks(article: MarketArticle | undefined, urls: Record<string, string>): EditorBlock[] {
  if (!article) return [{ key: nextKey(), type: "text", html: "" }];
  const content = Array.isArray(article.content) ? article.content : [];
  if (content.length === 0) {
    // Articles written before pictures and videos: their plain text becomes paragraphs.
    const html = (article.body ?? "")
      .split(/\r?\n\s*\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => `<p>${escapeHtml(part).replace(/\r?\n/g, "<br>")}</p>`)
      .join("");
    return [{ key: nextKey(), type: "text", html }];
  }
  return content.map((block): EditorBlock => {
    switch (block.type) {
      case "text":
        return { key: nextKey(), type: "text", html: block.html };
      case "embed":
        return { key: nextKey(), type: "embed", url: block.url, caption: block.caption ?? "" };
      case "file":
        return {
          key: nextKey(),
          type: "file",
          path: block.path,
          preview: urls[block.path] ?? null,
          caption: "",
          name: block.name,
          progress: null,
          error: null,
        };
      default:
        return {
          key: nextKey(),
          type: block.type,
          path: block.path,
          preview: urls[block.path] ?? null,
          caption: block.caption ?? "",
          name: "",
          progress: null,
          error: null,
        };
    }
  });
}

/** The browser's local time as the value a datetime-local input wants. */
function toLocalInput(iso: string | null) {
  const date = iso ? new Date(iso) : new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function startUpload(file: File): Promise<{ path: string; uploadUrl: string; bucket: string; contentType: string }> {
  const contentType = resolveArticleMediaType(file);
  if (!contentType) throw new Error("Use a picture (JPG, PNG, WebP, GIF), a video (MP4, WebM, MOV) or a PDF.");
  const response = await fetch("/api/articles/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, contentType, sizeBytes: file.size }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
    path?: string;
    uploadUrl?: string;
    bucket?: string;
  };
  if (!response.ok || !data.path || !data.uploadUrl || !data.bucket) {
    throw new Error(data.error ?? "That upload couldn't start. Please try again.");
  }
  return { path: data.path, uploadUrl: data.uploadUrl, bucket: data.bucket, contentType };
}

async function uploadArticleFile(file: File, onProgress: (percent: number) => void) {
  const start = await startUpload(file);
  try {
    await uploadDirectToStorage({
      file,
      uploadUrl: start.uploadUrl,
      bucketName: start.bucket,
      objectName: start.path,
      contentType: start.contentType,
      onProgress: (percent) => onProgress(percent),
    });
  } catch (error) {
    const message = storageUploadErrorMessage(error);
    throw new Error(/video/i.test(message) ? `“${file.name}” didn't upload. Please try again.` : message);
  }
  return start.path;
}

const KIND_LABEL: Record<MediaKind, string> = { image: "Picture", video: "Video", file: "PDF" };

export function ArticleEditor({
  article,
  urls,
  categories,
  onSaved,
  onCancel,
}: {
  article?: MarketArticle;
  urls: Record<string, string>;
  categories: string[];
  onSaved: (message: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(article?.title ?? "");
  const [summary, setSummary] = useState(article?.summary ?? "");
  const [category, setCategory] = useState(article?.category ?? "");
  const [visibility, setVisibility] = useState<"public" | "students">(article?.visibility ?? "public");
  const [blocks, setBlocks] = useState<EditorBlock[]>(() => toEditorBlocks(article, urls));
  const [cover, setCover] = useState<{ path: string | null; preview: string | null; progress: number | null }>(() => ({
    path: article?.cover_path ?? null,
    preview: article?.cover_path ? urls[article.cover_path] ?? null : null,
    progress: null,
  }));
  const status = article ? articleStatus(article) : "draft";
  const [publishMode, setPublishMode] = useState<"draft" | "now" | "schedule">(
    !article ? "now" : status === "scheduled" ? "schedule" : status === "published" ? "now" : "draft",
  );
  const [publishAt, setPublishAt] = useState(() =>
    toLocalInput(status === "scheduled" ? article?.published_at ?? null : null),
  );
  const [pinned, setPinned] = useState(article?.pinned ?? false);
  const [notifyStudents, setNotifyStudents] = useState(article?.notify_students ?? !article);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [embedDraft, setEmbedDraft] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingKind = useRef<MediaKind>("image");
  const coverInput = useRef<HTMLInputElement>(null);

  const uploading = cover.progress !== null || blocks.some((block) => "progress" in block && block.progress !== null);

  function update(key: string, patch: Partial<EditorBlock>) {
    setBlocks((current) =>
      current.map((block) => (block.key === key ? ({ ...block, ...patch } as EditorBlock) : block)),
    );
  }

  function move(key: string, delta: number) {
    setBlocks((current) => {
      const index = current.findIndex((block) => block.key === key);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function remove(key: string) {
    setBlocks((current) => current.filter((block) => block.key !== key));
  }

  function pickFile(kind: MediaKind) {
    pendingKind.current = kind;
    if (fileInput.current) {
      fileInput.current.accept = ARTICLE_MEDIA_ACCEPT[kind];
      fileInput.current.value = "";
      fileInput.current.click();
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    for (const file of Array.from(files)) {
      const contentType = resolveArticleMediaType(file);
      const kind: MediaKind = contentType?.startsWith("image/")
        ? "image"
        : contentType?.startsWith("video/")
          ? "video"
          : contentType === "application/pdf"
            ? "file"
            : pendingKind.current;
      const key = nextKey();
      const preview = kind === "file" ? null : URL.createObjectURL(file);
      setBlocks((current) => [
        ...current,
        { key, type: kind, path: null, preview, caption: "", name: file.name, progress: 0, error: null },
      ]);
      try {
        const path = await uploadArticleFile(file, (percent) => update(key, { progress: percent }));
        update(key, { path, progress: null });
      } catch (caught) {
        update(key, {
          progress: null,
          error: caught instanceof Error ? caught.message : "That file didn't upload. Please try again.",
        });
      }
    }
  }

  async function setCoverFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!resolveArticleMediaType(file)?.startsWith("image/")) {
      setError("The cover must be a picture (JPG, PNG, WebP or GIF).");
      return;
    }
    const preview = URL.createObjectURL(file);
    setCover({ path: null, preview, progress: 0 });
    try {
      const path = await uploadArticleFile(file, (percent) => setCover((c) => ({ ...c, progress: percent })));
      setCover({ path, preview, progress: null });
    } catch (caught) {
      setCover({ path: null, preview: null, progress: null });
      setError(caught instanceof Error ? caught.message : "The cover didn't upload. Please try again.");
    }
  }

  function addEmbed() {
    const url = (embedDraft ?? "").trim();
    if (!videoEmbedUrl(url)) {
      setError("Paste a YouTube or Vimeo link, e.g. https://youtu.be/…");
      return;
    }
    setError(null);
    setBlocks((current) => [...current, { key: nextKey(), type: "embed", url, caption: "" }]);
    setEmbedDraft(null);
  }

  const failedUpload = blocks.some((block) => "error" in block && block.error);

  function save() {
    setError(null);
    if (uploading) {
      setError("Wait for the uploads to finish, then save.");
      return;
    }
    if (failedUpload) {
      setError("Remove or re-add the file that didn't upload, then save.");
      return;
    }
    const payload: ArticleBlock[] = blocks.flatMap((block): ArticleBlock[] => {
      if (block.type === "text") return [{ type: "text", html: block.html }];
      if (block.type === "embed") return [{ type: "embed", url: block.url, caption: block.caption || undefined }];
      if (!block.path) return [];
      if (block.type === "file") return [{ type: "file", path: block.path, name: block.name || "Document.pdf" }];
      return [{ type: block.type, path: block.path, caption: block.caption || undefined }];
    });
    const scheduledIso = publishMode === "schedule" ? new Date(publishAt).toISOString() : null;
    startTransition(async () => {
      const result = await saveRichArticle(article?.id ?? null, {
        title,
        summary,
        category,
        visibility,
        coverPath: cover.path,
        blocks: payload,
        publishMode,
        publishAt: scheduledIso,
        pinned,
        notifyStudents,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSaved(
        publishMode === "draft"
          ? "Saved as a draft."
          : publishMode === "schedule"
            ? `Scheduled for ${new Date(publishAt).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })}.`
            : article && status === "published"
              ? "Changes saved."
              : "Your article is published.",
      );
    });
  }

  const categoryOptions = useMemo(() => categories.filter(Boolean), [categories]);

  return (
    <div className={styles.editor}>
      <div className={styles.head}>
        <h3 className={styles.heading}>{article ? "Edit article" : "New article"}</h3>
      </div>

      <label className={styles.field}>
        Title
        <input
          maxLength={ARTICLE_TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. 5 things to check before you launch a website"
          value={title}
        />
      </label>

      <label className={styles.field}>
        Short summary
        <span className={styles.hint}>Optional. Shown under the title, on article cards and when the link is shared.</span>
        <textarea
          maxLength={ARTICLE_SUMMARY_MAX}
          onChange={(event) => setSummary(event.target.value)}
          rows={2}
          value={summary}
        />
      </label>

      <div className={styles.field}>
        Cover picture
        <span className={styles.hint}>Optional. Shown at the top of the article, on cards and on WhatsApp/social previews.</span>
        <div className={styles.coverRow}>
          {cover.preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="" className={styles.coverPreview} src={cover.preview} />
          ) : (
            <div className={styles.coverEmpty}>No cover</div>
          )}
          <div className={styles.coverActions}>
            <button className={styles.ghostBtn} disabled={cover.progress !== null} onClick={() => coverInput.current?.click()} type="button">
              {cover.preview ? "Change cover" : "Add cover"}
            </button>
            {cover.preview && cover.progress === null ? (
              <button className={styles.linkBtn} onClick={() => setCover({ path: null, preview: null, progress: null })} type="button">
                Remove
              </button>
            ) : null}
            {cover.progress !== null ? <span className={styles.progress}>Uploading {cover.progress}%</span> : null}
          </div>
          <input
            accept={ARTICLE_MEDIA_ACCEPT.image}
            hidden
            onChange={(event) => void setCoverFile(event.target.files?.[0])}
            ref={coverInput}
            type="file"
          />
        </div>
      </div>

      <div className={styles.field}>
        Article
        <span className={styles.hint}>Add text, pictures, videos and PDFs in the order you want them. Use ↑ ↓ to move a part.</span>
        <div className={styles.blocks}>
          {blocks.map((block, index) => (
            <div className={styles.block} key={block.key}>
              <div className={styles.blockBar}>
                <span className={styles.blockLabel}>
                  {block.type === "text" ? "Text" : block.type === "embed" ? "YouTube / Vimeo" : KIND_LABEL[block.type]}
                </span>
                <span className={styles.blockTools}>
                  <button aria-label="Move up" disabled={index === 0} onClick={() => move(block.key, -1)} type="button">↑</button>
                  <button aria-label="Move down" disabled={index === blocks.length - 1} onClick={() => move(block.key, 1)} type="button">↓</button>
                  <button aria-label="Remove" onClick={() => remove(block.key)} type="button">✕</button>
                </span>
              </div>
              {block.type === "text" ? (
                <RichTextEditor
                  allowLinks
                  defaultContent={block.html}
                  onChange={(html) => update(block.key, { html })}
                />
              ) : block.type === "embed" ? (
                <div className={styles.mediaBody}>
                  {videoEmbedUrl(block.url) ? (
                    <div className={styles.embed}>
                      <iframe
                        allow="encrypted-media; picture-in-picture; fullscreen"
                        allowFullScreen
                        src={videoEmbedUrl(block.url) ?? undefined}
                        title="Video"
                      />
                    </div>
                  ) : null}
                  <input
                    className={styles.caption}
                    maxLength={200}
                    onChange={(event) => update(block.key, { caption: event.target.value })}
                    placeholder="Caption (optional)"
                    value={block.caption}
                  />
                </div>
              ) : (
                <div className={styles.mediaBody}>
                  {block.type === "image" && block.preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img alt="" className={styles.mediaPreview} src={block.preview} />
                  ) : null}
                  {block.type === "video" && block.preview ? (
                    <video className={styles.mediaPreview} controls preload="metadata" src={block.preview} />
                  ) : null}
                  {block.type === "file" ? (
                    <p className={styles.fileRow}>📄 {block.name || "PDF"}</p>
                  ) : null}
                  {block.progress !== null ? (
                    <div className={styles.progressBar} aria-label={`Uploading ${block.progress}%`}>
                      <span style={{ width: `${block.progress}%` }} />
                      <em>Uploading {block.progress}%</em>
                    </div>
                  ) : null}
                  {block.error ? <p className={styles.blockError}>{block.error}</p> : null}
                  {block.type === "file" ? (
                    <input
                      className={styles.caption}
                      maxLength={120}
                      onChange={(event) => update(block.key, { name: event.target.value })}
                      placeholder="File name shown to readers"
                      value={block.name}
                    />
                  ) : (
                    <input
                      className={styles.caption}
                      maxLength={200}
                      onChange={(event) => update(block.key, { caption: event.target.value })}
                      placeholder="Caption (optional)"
                      value={block.caption}
                    />
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className={styles.addBar}>
          <span className={styles.addLabel}>Add:</span>
          <button className={styles.addBtn} onClick={() => setBlocks((c) => [...c, { key: nextKey(), type: "text", html: "" }])} type="button">
            ¶ Text
          </button>
          <button className={styles.addBtn} onClick={() => pickFile("image")} type="button">🖼 Picture</button>
          <button className={styles.addBtn} onClick={() => pickFile("video")} type="button">🎬 Video</button>
          <button className={styles.addBtn} onClick={() => setEmbedDraft("")} type="button">▶ YouTube / Vimeo</button>
          <button className={styles.addBtn} onClick={() => pickFile("file")} type="button">📄 PDF</button>
          <input hidden multiple onChange={(event) => void addFiles(event.target.files)} ref={fileInput} type="file" />
        </div>
        {embedDraft !== null ? (
          <div className={styles.embedBar}>
            <input
              autoFocus
              onChange={(event) => setEmbedDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addEmbed();
                }
              }}
              placeholder="Paste a YouTube or Vimeo link"
              type="url"
              value={embedDraft}
            />
            <button className={styles.primaryBtn} onClick={addEmbed} type="button">Add video</button>
            <button className={styles.ghostBtn} onClick={() => setEmbedDraft(null)} type="button">Cancel</button>
          </div>
        ) : null}
      </div>

      <div className={styles.twoCol}>
        <label className={styles.field}>
          Category
          <span className={styles.hint}>Optional. Pick one you used before or type a new one.</span>
          <input
            list="article-categories"
            maxLength={ARTICLE_CATEGORY_MAX}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="e.g. Web design"
            value={category}
          />
          <datalist id="article-categories">
            {categoryOptions.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        </label>

        <fieldset className={styles.fieldset}>
          <legend>Who can read it</legend>
          <label className={styles.radio}>
            <input checked={visibility === "public"} name="visibility" onChange={() => setVisibility("public")} type="radio" />
            <span>
              <strong>Public</strong>
              <small>Your website and the student portal</small>
            </span>
          </label>
          <label className={styles.radio}>
            <input checked={visibility === "students"} name="visibility" onChange={() => setVisibility("students")} type="radio" />
            <span>
              <strong>Students only</strong>
              <small>Only signed-in students, in the portal</small>
            </span>
          </label>
        </fieldset>
      </div>

      <fieldset className={styles.fieldset}>
        <legend>When</legend>
        <div className={styles.modeRow}>
          {(
            [
              ["now", status === "published" ? "Published" : "Publish now"],
              ["schedule", "Schedule"],
              ["draft", "Save as draft"],
            ] as const
          ).map(([mode, label]) => (
            <label className={`${styles.mode} ${publishMode === mode ? styles.modeOn : ""}`} key={mode}>
              <input checked={publishMode === mode} hidden name="publishMode" onChange={() => setPublishMode(mode)} type="radio" />
              {label}
            </label>
          ))}
        </div>
        {publishMode === "schedule" ? (
          <label className={styles.field}>
            Publish on
            <input onChange={(event) => setPublishAt(event.target.value)} type="datetime-local" value={publishAt} />
          </label>
        ) : null}
        <label className={styles.check}>
          <input checked={notifyStudents} onChange={(event) => setNotifyStudents(event.target.checked)} type="checkbox" />
          Notify my students when it goes out
          {article?.notify_students && status === "published" ? <small> (already sent)</small> : null}
        </label>
        <label className={styles.check}>
          <input checked={pinned} onChange={(event) => setPinned(event.target.checked)} type="checkbox" />
          📌 Pin to the top
        </label>
      </fieldset>

      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <div className={styles.actions}>
        <button className={styles.ghostBtn} onClick={onCancel} type="button">Cancel</button>
        <button className={styles.primaryBtn} disabled={isPending || uploading} onClick={save} type="button">
          {isPending
            ? "Saving…"
            : uploading
              ? "Uploading…"
              : publishMode === "draft"
                ? "Save draft"
                : publishMode === "schedule"
                  ? "Schedule"
                  : article && status === "published"
                    ? "Save changes"
                    : "Publish"}
        </button>
      </div>
    </div>
  );
}
