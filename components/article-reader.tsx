import Link from "next/link";
import { videoEmbedUrl } from "@/lib/community-media";
import {
  readingMinutes,
  type ArticleBlock,
  type MarketArticle,
} from "@/lib/market-articles";
import { sanitizeArticleHtml } from "@/lib/safe-html";
import styles from "./article-reader.module.css";

export function formatArticleDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  });
}

function Block({ block, urls }: { block: ArticleBlock; urls: Record<string, string> }) {
  switch (block.type) {
    case "text":
      // Cleaned when saved, and cleaned again here in case anything older or
      // edited outside the app slipped through.
      return <div className={styles.text} dangerouslySetInnerHTML={{ __html: sanitizeArticleHtml(block.html) }} />;
    case "image": {
      const src = urls[block.path];
      if (!src) return <p className={styles.missing}>This picture is no longer available.</p>;
      return (
        <figure className={styles.figure}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={block.caption ?? ""} loading="lazy" />
          {block.caption ? <figcaption className={styles.caption}>{block.caption}</figcaption> : null}
        </figure>
      );
    }
    case "video": {
      const src = urls[block.path];
      if (!src) return <p className={styles.missing}>This video is no longer available.</p>;
      return (
        <figure className={styles.figure}>
          <video src={src} controls playsInline preload="metadata" controlsList="nodownload" />
          {block.caption ? <figcaption className={styles.caption}>{block.caption}</figcaption> : null}
        </figure>
      );
    }
    case "embed": {
      const src = videoEmbedUrl(block.url);
      if (!src) return null;
      return (
        <figure className={styles.figure}>
          <div className={styles.embed}>
            <iframe
              src={src}
              title={block.caption || "Video"}
              loading="lazy"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          {block.caption ? <figcaption className={styles.caption}>{block.caption}</figcaption> : null}
        </figure>
      );
    }
    case "file": {
      const href = urls[block.path];
      if (!href) return <p className={styles.missing}>This file is no longer available.</p>;
      return (
        <a className={styles.file} href={href} target="_blank" rel="noopener noreferrer">
          <span className={styles.fileIcon} aria-hidden="true">📄</span>
          <span>
            <span className={styles.fileName}>{block.name}</span>
            <br />
            <span className={styles.fileHint}>Open PDF</span>
          </span>
        </a>
      );
    }
    default:
      return null;
  }
}

/** The body of an article: its pictures, videos, files and text, in order. */
export function ArticleContent({
  article,
  urls,
}: {
  article: Pick<MarketArticle, "kind" | "content" | "body" | "yesterday" | "today">;
  urls: Record<string, string>;
}) {
  if (article.kind === "note") {
    return (
      <div className={styles.content}>
        <h2 className={styles.sectionLabel}>Yesterday</h2>
        <p className={styles.noteText}>{article.yesterday}</p>
        <h2 className={styles.sectionLabel}>Today</h2>
        <p className={styles.noteText}>{article.today}</p>
      </div>
    );
  }
  const blocks = Array.isArray(article.content) ? article.content : [];
  if (blocks.length === 0) {
    // Articles written before pictures and videos were possible.
    return (
      <div className={styles.content}>
        {(article.body ?? "")
          .split(/\r?\n\s*\r?\n/)
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part, index) => (
            <p className={styles.noteText} key={index}>
              {part}
            </p>
          ))}
      </div>
    );
  }
  return (
    <div className={styles.content}>
      {blocks.map((block, index) => (
        <Block block={block} key={index} urls={urls} />
      ))}
    </div>
  );
}

/** A full article page: back link, header, cover and body. */
export function ArticleReader({
  article,
  urls,
  backHref,
  backLabel = "← All articles",
}: {
  article: MarketArticle;
  urls: Record<string, string>;
  backHref: string;
  backLabel?: string;
}) {
  const cover = article.cover_path ? urls[article.cover_path] : null;
  return (
    <article className={styles.article}>
      <Link className={styles.back} href={backHref}>
        {backLabel}
      </Link>
      <header className={styles.header}>
        <div className={styles.chips}>
          {article.category ? <span className={styles.chip}>{article.category}</span> : null}
          {article.pinned ? <span className={`${styles.chip} ${styles.chipPinned}`}>📌 Pinned</span> : null}
          {article.visibility === "students" ? (
            <span className={`${styles.chip} ${styles.chipPrivate}`}>Students only</span>
          ) : null}
        </div>
        <h1 className={styles.title}>{article.title}</h1>
        <p className={styles.meta}>
          {formatArticleDate(article.published_at)}
          {article.kind === "article" ? ` · ${readingMinutes(article.body)} min read` : ""}
        </p>
        {article.summary ? <p className={styles.summary}>{article.summary}</p> : null}
      </header>
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className={styles.cover} src={cover} alt="" />
      ) : null}
      <ArticleContent article={article} urls={urls} />
    </article>
  );
}

/** Article cards with optional category filters (links, so no script needed). */
export function ArticleCardGrid({
  articles,
  covers,
  hrefFor,
  categories,
  activeCategory,
  filterHref,
  emptyText,
  excerptFor,
}: {
  articles: MarketArticle[];
  covers: Record<string, string>;
  hrefFor: (article: MarketArticle) => string;
  categories: string[];
  activeCategory: string | null;
  filterHref: (category: string | null) => string;
  emptyText: string;
  excerptFor: (article: MarketArticle) => string;
}) {
  const shown = activeCategory ? articles.filter((article) => article.category === activeCategory) : articles;
  return (
    <div style={{ display: "grid", gap: "1.1rem" }}>
      {categories.length > 1 ? (
        <nav className={styles.filters} aria-label="Article categories">
          <Link className={`${styles.filter} ${!activeCategory ? styles.filterActive : ""}`} href={filterHref(null)}>
            All
          </Link>
          {categories.map((category) => (
            <Link
              className={`${styles.filter} ${activeCategory === category ? styles.filterActive : ""}`}
              href={filterHref(category)}
              key={category}
            >
              {category}
            </Link>
          ))}
        </nav>
      ) : null}
      {shown.length === 0 ? <p className={styles.empty}>{emptyText}</p> : null}
      <div className={styles.grid}>
        {shown.map((article) => {
          const cover = article.cover_path ? covers[article.cover_path] : null;
          const excerpt = excerptFor(article);
          return (
            <Link className={styles.card} href={hrefFor(article)} key={article.id}>
              {cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.cardCover} src={cover} alt="" loading="lazy" />
              ) : (
                <span className={styles.cardCoverEmpty} aria-hidden="true">📰</span>
              )}
              <span className={styles.cardBody}>
                <span className={styles.chips}>
                  {article.pinned ? <span className={`${styles.chip} ${styles.chipPinned}`}>📌 Pinned</span> : null}
                  {article.category ? <span className={styles.chip}>{article.category}</span> : null}
                  {article.visibility === "students" ? (
                    <span className={`${styles.chip} ${styles.chipPrivate}`}>Students only</span>
                  ) : null}
                </span>
                <strong className={styles.cardTitle}>{article.title}</strong>
                {excerpt ? <span className={styles.cardExcerpt}>{excerpt}</span> : null}
                <span className={styles.cardMeta}>
                  {formatArticleDate(article.published_at)}
                  {article.kind === "article" ? ` · ${readingMinutes(article.body)} min read` : ""}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function articleCategories(articles: Pick<MarketArticle, "category">[]) {
  return [...new Set(articles.map((article) => article.category).filter((c): c is string => Boolean(c)))].sort(
    (a, b) => a.localeCompare(b),
  );
}
