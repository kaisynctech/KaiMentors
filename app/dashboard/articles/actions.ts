"use server";

import { revalidatePath } from "next/cache";
import { articleMediaPaths, parseRichArticle, type RichArticleDraft } from "@/lib/article-content";
import { sendDueArticleNotifications, uniqueArticleSlug } from "@/lib/articles-server";
import { isAcademyActive, isSuperAdminUser } from "@/lib/entitlements";
import {
  ARTICLE_MEDIA_BUCKET,
  articleKindFor,
  isArticleMediaPath,
  parseArticleInput,
  slugifyTitle,
  type ArticleBlock,
  type MarketArticleKind,
} from "@/lib/market-articles";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { getMentorWorkspace } from "@/lib/workspace";

async function requireArticlesWorkspace() {
  const workspace = await getMentorWorkspace();
  if (!workspace) throw new Error("Unauthorized.");
  if (
    !isPortalFeatureEnabled(
      workspace.studentPortalFeatures,
      "articles",
      workspace.accessModel,
    )
  ) {
    throw new Error("Articles are turned off for this academy.");
  }
  const bypass = await isSuperAdminUser();
  if (!bypass && !(await isAcademyActive(workspace.traderId))) {
    throw new Error("Subscription inactive. Renew to continue.");
  }
  return workspace;
}

function fieldsFromForm(formData: FormData) {
  return {
    title: formData.get("title"),
    summary: formData.get("summary"),
    body: formData.get("body"),
    yesterday: formData.get("yesterday"),
    today: formData.get("today"),
    published: formData.get("published"),
  };
}

function revalidateArticleSurfaces() {
  revalidatePath("/dashboard/articles");
  revalidatePath("/student/articles");
}

type SaveResult = { ok: true; slug: string | null } | { ok: false; error: string };

/** Removes stored files an article no longer uses. */
async function removeUnusedMedia(traderId: string, before: string[], after: string[]) {
  const keep = new Set(after);
  const drop = before.filter((path) => !keep.has(path) && isArticleMediaPath(traderId, path));
  if (!drop.length) return;
  const admin = createAdminClient();
  if (!admin) return;
  await admin.storage.from(ARTICLE_MEDIA_BUCKET).remove(drop);
}

/**
 * Saves an article written in the editor (pictures, videos, files, cover,
 * category, students-only, schedule, pin, notify). Returns a message instead
 * of throwing, so the editor can show it.
 */
export async function saveRichArticle(id: string | null, draft: RichArticleDraft): Promise<SaveResult> {
  try {
    const workspace = await requireArticlesWorkspace();
    if (articleKindFor(workspace.portal.slug) !== "article") {
      return { ok: false, error: "This academy posts morning notes." };
    }
    const input = parseRichArticle(workspace.traderId, draft);
    const admin = createAdminClient();
    if (!admin) return { ok: false, error: "Articles are unavailable right now." };

    if (!id) {
      const slug = await uniqueArticleSlug(admin, workspace.traderId, slugifyTitle(input.title));
      const { error } = await workspace.supabase.from("market_articles").insert({
        ...input,
        slug,
        trader_id: workspace.traderId,
        created_by: workspace.user.id,
      });
      if (error) return { ok: false, error: "Could not save the article. Please try again." };
      await sendDueArticleNotifications(workspace.traderId);
      revalidateArticleSurfaces();
      return { ok: true, slug };
    }

    const { data: existing } = await workspace.supabase
      .from("market_articles")
      .select("id, kind, slug, title, published, published_at, content, cover_path, notified_at")
      .eq("id", id)
      .eq("trader_id", workspace.traderId)
      .maybeSingle();
    if (!existing) return { ok: false, error: "That article no longer exists." };

    // A published article keeps its first publish date when edited.
    const wasLive =
      existing.published && existing.published_at && new Date(existing.published_at as string) <= new Date();
    const publishedAt =
      input.published && wasLive && draft.publishMode === "now"
        ? (existing.published_at as string)
        : input.published_at;
    const slug =
      (existing.slug as string | null) ??
      (await uniqueArticleSlug(admin, workspace.traderId, slugifyTitle(input.title), id));
    const { error } = await workspace.supabase
      .from("market_articles")
      .update({
        ...input,
        slug,
        published_at: publishedAt,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("trader_id", workspace.traderId);
    if (error) return { ok: false, error: "Could not save the article. Please try again." };
    await removeUnusedMedia(
      workspace.traderId,
      articleMediaPaths({
        content: (existing.content ?? []) as ArticleBlock[],
        cover_path: existing.cover_path as string | null,
      }),
      articleMediaPaths({ content: input.content, cover_path: input.cover_path }),
    );
    await sendDueArticleNotifications(workspace.traderId);
    revalidateArticleSurfaces();
    return { ok: true, slug };
  } catch (caught) {
    return { ok: false, error: caught instanceof Error ? caught.message : "Could not save the article." };
  }
}

export async function setMarketArticlePinned(id: string, pinned: boolean) {
  const workspace = await requireArticlesWorkspace();
  const { error } = await workspace.supabase
    .from("market_articles")
    .update({ pinned, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("trader_id", workspace.traderId);
  if (error) throw new Error("Could not change the article. Please try again.");
  revalidateArticleSurfaces();
}

export async function createMarketArticle(formData: FormData) {
  const workspace = await requireArticlesWorkspace();
  const input = parseArticleInput(
    articleKindFor(workspace.portal.slug),
    fieldsFromForm(formData),
  );
  const admin = createAdminClient();
  const slug = admin
    ? await uniqueArticleSlug(admin, workspace.traderId, slugifyTitle(input.title))
    : null;
  const { error } = await workspace.supabase.from("market_articles").insert({
    ...input,
    slug,
    published_at: input.published ? new Date().toISOString() : null,
    trader_id: workspace.traderId,
    created_by: workspace.user.id,
  });
  if (error) throw new Error("Could not save the article. Please try again.");
  revalidateArticleSurfaces();
}

async function loadOwnArticle(
  workspace: Awaited<ReturnType<typeof requireArticlesWorkspace>>,
  id: string,
) {
  const { data } = await workspace.supabase
    .from("market_articles")
    .select("id, kind, published, published_at")
    .eq("id", id)
    .eq("trader_id", workspace.traderId)
    .maybeSingle();
  if (!data) throw new Error("That article no longer exists.");
  return data as {
    id: string;
    kind: MarketArticleKind;
    published: boolean;
    published_at: string | null;
  };
}

export async function updateMarketArticle(id: string, formData: FormData) {
  const workspace = await requireArticlesWorkspace();
  const existing = await loadOwnArticle(workspace, id);
  // An article keeps the format it was written in.
  const input = parseArticleInput(existing.kind, fieldsFromForm(formData));
  const { error } = await workspace.supabase
    .from("market_articles")
    .update({
      ...input,
      published_at: input.published
        ? existing.published_at ?? new Date().toISOString()
        : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("trader_id", workspace.traderId);
  if (error) throw new Error("Could not save the article. Please try again.");
  revalidateArticleSurfaces();
}

export async function setMarketArticlePublished(id: string, published: boolean) {
  const workspace = await requireArticlesWorkspace();
  const existing = await loadOwnArticle(workspace, id);
  const { error } = await workspace.supabase
    .from("market_articles")
    .update({
      published,
      published_at: published
        ? existing.published_at ?? new Date().toISOString()
        : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("trader_id", workspace.traderId);
  if (error) throw new Error("Could not change the article. Please try again.");
  await sendDueArticleNotifications(workspace.traderId);
  revalidateArticleSurfaces();
}

export async function deleteMarketArticle(id: string) {
  const workspace = await requireArticlesWorkspace();
  const { data: existing } = await workspace.supabase
    .from("market_articles")
    .select("content, cover_path")
    .eq("id", id)
    .eq("trader_id", workspace.traderId)
    .maybeSingle();
  const { error } = await workspace.supabase
    .from("market_articles")
    .delete()
    .eq("id", id)
    .eq("trader_id", workspace.traderId);
  if (error) throw new Error("Could not delete the article. Please try again.");
  if (existing) {
    await removeUnusedMedia(
      workspace.traderId,
      articleMediaPaths({
        content: (existing.content ?? []) as ArticleBlock[],
        cover_path: existing.cover_path as string | null,
      }),
      [],
    );
  }
  revalidateArticleSurfaces();
}
