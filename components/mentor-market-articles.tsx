"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createMarketArticle,
  deleteMarketArticle,
  setMarketArticlePinned,
  setMarketArticlePublished,
  updateMarketArticle,
} from "@/app/dashboard/articles/actions";
import { ArticleEditor } from "@/components/article-editor";
import { ArticleSectionTabs, GoldNewsPanel } from "@/components/article-section-tabs";
import type { GoldBrief } from "@/lib/fxstreet-gold";
import {
  ARTICLE_BODY_MAX,
  ARTICLE_SUMMARY_MAX,
  ARTICLE_TITLE_MAX,
  NOTE_SECTION_MAX,
  articleStatus,
  readingMinutes,
  type MarketArticle,
  type MarketArticleKind,
} from "@/lib/market-articles";
import styles from "./mentor-market-articles.module.css";

function formatDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function ArticleForm({
  kind,
  initial,
  onSubmit,
  onCancel,
  loading,
}: {
  kind: MarketArticleKind;
  initial?: MarketArticle;
  onSubmit: (formData: FormData) => void;
  onCancel: () => void;
  loading: boolean;
}) {
  const noun = kind === "note" ? "note" : "article";
  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}
    >
      <h3 className={styles.formTitle}>{initial ? `Edit ${noun}` : `New ${noun}`}</h3>
      <label>
        Title
        <input
          name="title"
          required
          minLength={3}
          maxLength={ARTICLE_TITLE_MAX}
          defaultValue={initial?.title ?? ""}
          placeholder={kind === "note" ? "e.g. Gold holds above 2,600" : "e.g. 5 things to check before you launch a website"}
        />
      </label>
      {kind === "note" ? (
        <>
          <label>
            What happened yesterday
            <textarea name="yesterday" required rows={5} maxLength={NOTE_SECTION_MAX} defaultValue={initial?.yesterday ?? ""} />
          </label>
          <label>
            What we are watching today
            <textarea name="today" required rows={5} maxLength={NOTE_SECTION_MAX} defaultValue={initial?.today ?? ""} />
          </label>
        </>
      ) : (
        <>
          <label>
            Short summary
            <span className={styles.hint}>Optional. One or two sentences shown above the article and on the website list.</span>
            <textarea name="summary" rows={2} maxLength={ARTICLE_SUMMARY_MAX} defaultValue={initial?.summary ?? ""} />
          </label>
          <label>
            Article
            <span className={styles.hint}>Write in your own words. Leave an empty line between paragraphs.</span>
            <textarea name="body" required rows={14} maxLength={ARTICLE_BODY_MAX} defaultValue={initial?.body ?? ""} />
          </label>
        </>
      )}
      <label className={styles.checkRow}>
        <input type="checkbox" name="published" defaultChecked={initial?.published ?? true} />
        Publish on the website and in the student portal
      </label>
      <div className={styles.formActions}>
        <button className={styles.ghostBtn} type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className={styles.primaryBtn} type="submit" disabled={loading}>
          {loading ? "Saving…" : initial ? "Save changes" : `Post ${noun}`}
        </button>
      </div>
    </form>
  );
}

function ArticleContent({ article }: { article: MarketArticle }) {
  if (article.kind === "note") {
    return (
      <>
        <p className={styles.sectionLabel}>Yesterday</p>
        <p className={`${styles.bodyText} ${styles.clamp}`}>{article.yesterday}</p>
        <p className={styles.sectionLabel}>Today</p>
        <p className={`${styles.bodyText} ${styles.clamp}`}>{article.today}</p>
      </>
    );
  }
  return (
    <>
      {article.summary ? <p className={styles.summary}>{article.summary}</p> : null}
      <p className={`${styles.bodyText} ${styles.clamp}`}>{article.body}</p>
    </>
  );
}

function mediaCounts(article: MarketArticle) {
  const counts = { image: 0, video: 0, file: 0 };
  for (const block of Array.isArray(article.content) ? article.content : []) {
    if (block.type === "image") counts.image += 1;
    if (block.type === "video" || block.type === "embed") counts.video += 1;
    if (block.type === "file") counts.file += 1;
  }
  const parts = [];
  if (counts.image) parts.push(`${counts.image} 🖼`);
  if (counts.video) parts.push(`${counts.video} 🎬`);
  if (counts.file) parts.push(`${counts.file} 📄`);
  return parts.join("  ");
}

function statusLine(article: MarketArticle) {
  const status = articleStatus(article);
  if (status === "published") return `Published ${formatDate(article.published_at)}`;
  if (status === "scheduled") {
    return `Goes live ${new Date(article.published_at as string).toLocaleString("en-ZA", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  }
  return `Draft · written ${formatDate(article.created_at)}`;
}

function pillLabel(article: MarketArticle) {
  const status = articleStatus(article);
  return status === "published" ? "Published" : status === "scheduled" ? "Scheduled" : "Draft";
}

function pillClass(article: MarketArticle) {
  const status = articleStatus(article);
  return status === "published" ? styles.pillLive : status === "scheduled" ? styles.pillScheduled : styles.pillDraft;
}

export function MentorMarketArticles({
  articles,
  gold,
  notesLabel,
  kind,
  urls = {},
  publicBase,
}: {
  articles: MarketArticle[];
  gold?: Pick<GoldBrief, "items" | "sourceUrl"> | null;
  notesLabel: string;
  kind: MarketArticleKind;
  /** Links to the pictures, videos and files the articles use. */
  urls?: Record<string, string>;
  /** Where public article pages live, e.g. /portal/ksi/read. */
  publicBase?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const noun = kind === "note" ? "note" : "article";
  const nouns = kind === "note" ? "notes" : "articles";

  function run(action: () => Promise<void>, done: string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        await action();
        setEditing(null);
        setCreating(false);
        setConfirmDelete(null);
        setNotice(done);
        router.refresh();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : `Could not save the ${noun}.`);
      }
    });
  }

  const statuses = articles.map((article) => articleStatus(article));
  const publishedCount = statuses.filter((status) => status === "published").length;
  const scheduledCount = statuses.filter((status) => status === "scheduled").length;
  const draftCount = statuses.filter((status) => status === "draft").length;
  const categories = [...new Set(articles.map((article) => article.category).filter((c): c is string => Boolean(c)))].sort();
  const rich = kind === "article";

  const notes = (
    <div className={styles.wrapper}>
      <p className={styles.intro}>
        {gold
          ? `Write the morning note in your own words. Published notes appear on the website under ${notesLabel}. The News tab is the FXStreet gold brief, and those articles stay on FXStreet.`
          : "Write articles in your own words. Published articles appear on your website and in the student portal. Drafts stay here until you publish them."}
      </p>

      <div className={styles.actionRow}>
        <p className={styles.count}>
          {publishedCount} published
          {scheduledCount ? ` · ${scheduledCount} scheduled` : ""} · {draftCount} {draftCount === 1 ? "draft" : "drafts"}
        </p>
        {!creating ? (
          <button
            className={styles.primaryBtn}
            type="button"
            onClick={() => {
              setCreating(true);
              setEditing(null);
              setNotice(null);
            }}
          >
            + New {noun}
          </button>
        ) : null}
      </div>

      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      {creating && rich ? (
        <ArticleEditor
          categories={categories}
          onCancel={() => setCreating(false)}
          onSaved={(message) => {
            setCreating(false);
            setNotice(message);
            router.refresh();
          }}
          urls={urls}
        />
      ) : null}

      {creating && !rich ? (
        <ArticleForm
          kind={kind}
          loading={isPending}
          onCancel={() => setCreating(false)}
          onSubmit={(formData) =>
            run(
              () => createMarketArticle(formData),
              formData.get("published") === "on"
                ? `Your ${noun} is published.`
                : `Your ${noun} is saved as a draft.`,
            )
          }
        />
      ) : null}

      {articles.length === 0 && !creating ? (
        <p className={styles.empty}>No {nouns} yet. Click “New {noun}” to write the first one.</p>
      ) : null}

      <div className={styles.list}>
        {articles.map((article) =>
          editing === article.id && article.kind === "article" && rich ? (
            <ArticleEditor
              article={article}
              categories={categories}
              key={article.id}
              onCancel={() => setEditing(null)}
              onSaved={(message) => {
                setEditing(null);
                setNotice(message);
                router.refresh();
              }}
              urls={urls}
            />
          ) : editing === article.id ? (
            <ArticleForm
              key={article.id}
              kind={article.kind}
              initial={article}
              loading={isPending}
              onCancel={() => setEditing(null)}
              onSubmit={(formData) =>
                run(() => updateMarketArticle(article.id, formData), "Changes saved.")
              }
            />
          ) : (
            <article className={styles.card} key={article.id}>
              <div className={styles.cardHead}>
                <div className={styles.cardMain}>
                  {article.cover_path && urls[article.cover_path] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img alt="" className={styles.thumb} src={urls[article.cover_path]} />
                  ) : null}
                  <div>
                    <h3 className={styles.cardTitle}>{article.title}</h3>
                    <p className={styles.meta}>
                      {statusLine(article)}
                      {article.kind === "article" ? ` · ${readingMinutes(article.body)} min read` : ""}
                      {article.kind === "article" && mediaCounts(article) ? ` · ${mediaCounts(article)}` : ""}
                    </p>
                    <div className={styles.tags}>
                      {article.pinned ? <span className={`${styles.tag} ${styles.tagPin}`}>📌 Pinned</span> : null}
                      {article.category ? <span className={styles.tag}>{article.category}</span> : null}
                      {article.visibility === "students" ? (
                        <span className={`${styles.tag} ${styles.tagPrivate}`}>Students only</span>
                      ) : null}
                    </div>
                  </div>
                </div>
                <span className={`${styles.pill} ${pillClass(article)}`}>{pillLabel(article)}</span>
              </div>
              {article.kind === "article" && rich ? (
                article.summary ? <p className={styles.summary}>{article.summary}</p> : null
              ) : (
                <ArticleContent article={article} />
              )}
              <div className={styles.cardActions}>
                <button
                  className={styles.ghostBtn}
                  type="button"
                  onClick={() => {
                    setEditing(article.id);
                    setCreating(false);
                    setNotice(null);
                  }}
                >
                  Edit
                </button>
                {rich && article.slug && publicBase && article.visibility === "public" && articleStatus(article) === "published" ? (
                  <a
                    className={styles.ghostBtn}
                    href={`${publicBase}/${article.slug}`}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    View ↗
                  </a>
                ) : null}
                {rich ? (
                  <button
                    className={styles.ghostBtn}
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      run(
                        () => setMarketArticlePinned(article.id, !article.pinned),
                        article.pinned ? "Unpinned." : `“${article.title}” is pinned to the top.`,
                      )
                    }
                  >
                    {article.pinned ? "Unpin" : "📌 Pin"}
                  </button>
                ) : null}
                <button
                  className={styles.ghostBtn}
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    run(
                      () => setMarketArticlePublished(article.id, !article.published),
                      article.published
                        ? `“${article.title}” is now a draft and hidden from students and the website.`
                        : `“${article.title}” is published.`,
                    )
                  }
                >
                  {article.published ? "Unpublish" : "Publish"}
                </button>
                {confirmDelete === article.id ? (
                  <>
                    <span className={styles.confirmText}>Delete for good?</span>
                    <button
                      className={styles.dangerBtn}
                      type="button"
                      disabled={isPending}
                      onClick={() => run(() => deleteMarketArticle(article.id), `${noun[0].toUpperCase()}${noun.slice(1)} deleted.`)}
                    >
                      Yes, delete
                    </button>
                    <button className={styles.ghostBtn} type="button" onClick={() => setConfirmDelete(null)}>
                      Keep it
                    </button>
                  </>
                ) : (
                  <button className={styles.linkBtn} type="button" onClick={() => setConfirmDelete(article.id)}>
                    Delete
                  </button>
                )}
              </div>
            </article>
          ),
        )}
      </div>
    </div>
  );

  return (
    <ArticleSectionTabs
      notesLabel={notesLabel}
      notes={notes}
      news={gold ? <GoldNewsPanel gold={gold} /> : undefined}
    />
  );
}
