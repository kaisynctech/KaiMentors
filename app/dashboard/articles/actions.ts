"use server";

import { revalidatePath } from "next/cache";
import { isAcademyActive, isSuperAdminUser } from "@/lib/entitlements";
import {
  articleKindFor,
  parseArticleInput,
  type MarketArticleKind,
} from "@/lib/market-articles";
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

export async function createMarketArticle(formData: FormData) {
  const workspace = await requireArticlesWorkspace();
  const input = parseArticleInput(
    articleKindFor(workspace.portal.slug),
    fieldsFromForm(formData),
  );
  const { error } = await workspace.supabase.from("market_articles").insert({
    ...input,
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
  revalidateArticleSurfaces();
}

export async function deleteMarketArticle(id: string) {
  const workspace = await requireArticlesWorkspace();
  const { error } = await workspace.supabase
    .from("market_articles")
    .delete()
    .eq("id", id)
    .eq("trader_id", workspace.traderId);
  if (error) throw new Error("Could not delete the article. Please try again.");
  revalidateArticleSurfaces();
}
