import { NextResponse } from "next/server";
import { loadPublicArticle, loadPublicArticleAcademy, signArticleMedia } from "@/lib/articles-server";

export const dynamic = "force-dynamic";

/**
 * A stable address for a public article's cover picture, for WhatsApp and
 * social previews: it sends the reader on to a fresh short-lived link.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const academy = await loadPublicArticleAcademy(params.get("portal"));
  if (!academy || !academy.enabled) return new NextResponse(null, { status: 404 });
  const article = await loadPublicArticle(academy.traderId, params.get("article") ?? "");
  if (!article?.cover_path) return new NextResponse(null, { status: 404 });
  const urls = await signArticleMedia(academy.traderId, [article.cover_path]);
  const url = urls[article.cover_path];
  if (!url) return new NextResponse(null, { status: 404 });
  const response = NextResponse.redirect(url, 302);
  response.headers.set("Cache-Control", "public, max-age=300");
  return response;
}
