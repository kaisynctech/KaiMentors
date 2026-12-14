import { NextResponse } from "next/server";
import { z } from "zod";
import { isAcademyActive, isSuperAdminUser } from "@/lib/entitlements";
import {
  ARTICLE_MEDIA_BUCKET,
  ARTICLE_MEDIA_TYPES,
} from "@/lib/market-articles";
import { resumableUploadUrl } from "@/lib/media-limits";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { getMentorWorkspace } from "@/lib/workspace";

const schema = z.object({
  fileName: z.string().min(1).max(300),
  contentType: z.string().min(1).max(100),
  sizeBytes: z.number().int().positive(),
});

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function safeFileName(name: string, ext: string) {
  const base = name
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return `${base || "file"}.${ext}`;
}

/**
 * Starts an upload of a picture, video or PDF for an article. The file goes
 * straight to storage, into this academy's own article folder.
 */
export async function POST(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return fail("Please sign in again.", 401);
  if (!isPortalFeatureEnabled(workspace.studentPortalFeatures, "articles", workspace.accessModel)) {
    return fail("Articles are turned off for this academy.", 403);
  }
  if (!(await isSuperAdminUser()) && !(await isAcademyActive(workspace.traderId))) {
    return fail("Subscription inactive. Renew to continue.", 403);
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("That upload couldn't start. Please try again.");
  const rule = ARTICLE_MEDIA_TYPES[parsed.data.contentType];
  if (!rule) return fail("Use a picture (JPG, PNG, WebP, GIF), a video (MP4, WebM, MOV) or a PDF.");
  if (parsed.data.sizeBytes > rule.maxBytes) {
    const limit = rule.kind === "video" ? "2 GB" : rule.kind === "image" ? "20 MB" : "200 MB";
    return fail(`That file is too big. ${rule.kind === "file" ? "PDFs" : rule.kind === "image" ? "Pictures" : "Videos"} can be up to ${limit}.`);
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return fail("Uploads are unavailable right now.", 503);
  const path = `${workspace.traderId}/${crypto.randomUUID()}-${safeFileName(parsed.data.fileName, rule.ext)}`;
  return NextResponse.json({
    bucket: ARTICLE_MEDIA_BUCKET,
    path,
    kind: rule.kind,
    uploadUrl: resumableUploadUrl(supabaseUrl),
  });
}
