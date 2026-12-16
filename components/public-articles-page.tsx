import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleCardGrid, ArticleReader, articleCategories } from "@/components/article-reader";
import { articleMediaPaths } from "@/lib/article-content";
import {
  articleExcerpt,
  loadPublicArticle,
  loadPublicArticleAcademy,
  loadPublicArticles,
  signArticleCovers,
  signArticleMedia,
} from "@/lib/articles-server";
import styles from "./project-showcase.module.css";

/** Public article list for any academy's website. */
export async function PublicArticlesPage({
  portalSlug,
  homeHref,
  joinHref,
  readBase,
  category,
}: {
  portalSlug: string;
  homeHref: string;
  joinHref: string;
  /** Where article pages live, e.g. /portal/ksi/read or /read. */
  readBase: string;
  category?: string;
}) {
  const academy = await loadPublicArticleAcademy(portalSlug);
  if (!academy || !academy.enabled) notFound();
  const articles = await loadPublicArticles(academy.traderId);
  const covers = await signArticleCovers(academy.traderId, articles);
  const categories = articleCategories(articles);
  const active = category && categories.includes(category) ? category : null;
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.back} href={homeHref}>← {academy.portalName}</Link>
        <p className={styles.eyebrow}>Articles</p>
        <h1 className={styles.heading}>Articles from {academy.portalName}</h1>
      </header>
      <ArticleCardGrid
        activeCategory={active}
        articles={articles}
        categories={categories}
        covers={covers}
        emptyText={active ? `No articles in ${active} yet.` : "No articles yet. Check back soon."}
        excerptFor={(article) => articleExcerpt(article)}
        filterHref={(value) => (value ? `${readBase}?category=${encodeURIComponent(value)}` : readBase)}
        hrefFor={(article) => `${readBase}/${article.slug ?? article.id}`}
      />
      <footer className={styles.footer}>
        <p>Want to learn with us?</p>
        <Link className={styles.cta} href={joinHref}>Join {academy.portalName}</Link>
      </footer>
    </main>
  );
}

/** One public article, on its own page. */
export async function PublicArticlePage({
  portalSlug,
  articleSlug,
  readBase,
  joinHref,
}: {
  portalSlug: string;
  articleSlug: string;
  readBase: string;
  joinHref: string;
}) {
  const academy = await loadPublicArticleAcademy(portalSlug);
  if (!academy || !academy.enabled) notFound();
  const article = await loadPublicArticle(academy.traderId, articleSlug);
  if (!article) notFound();
  const urls = await signArticleMedia(academy.traderId, articleMediaPaths(article));
  return (
    <main className={styles.page}>
      <ArticleReader article={article} backHref={readBase} backLabel={`← All articles from ${academy.portalName}`} urls={urls} />
      <footer className={styles.footer}>
        <p>Enjoyed this? There&apos;s more inside the academy.</p>
        <Link className={styles.cta} href={joinHref}>Join {academy.portalName}</Link>
      </footer>
    </main>
  );
}

/** Title, description and share picture for an article's own page. */
export async function publicArticleMetadata(
  portalSlug: string,
  articleSlug: string,
  pageUrl: string,
  coverUrl: string,
): Promise<Metadata> {
  const academy = await loadPublicArticleAcademy(portalSlug);
  if (!academy || !academy.enabled) return { title: "Article" };
  const article = await loadPublicArticle(academy.traderId, articleSlug);
  if (!article) return { title: "Article" };
  const description = articleExcerpt(article, 200);
  const images = article.cover_path ? [{ url: coverUrl }] : undefined;
  return {
    title: `${article.title} | ${academy.portalName}`,
    description,
    alternates: { canonical: pageUrl },
    openGraph: {
      type: "article",
      title: article.title,
      description,
      url: pageUrl,
      siteName: academy.portalName,
      publishedTime: article.published_at ?? undefined,
      images,
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title: article.title,
      description,
      images: images?.map((image) => image.url),
    },
  };
}
