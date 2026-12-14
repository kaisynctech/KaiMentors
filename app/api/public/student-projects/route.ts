import { NextResponse } from "next/server";
import { isPortalSlug } from "@/lib/academy-routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { showcaseCoverUrls } from "@/lib/project-submissions-server";
import { safeExternalUrl } from "@/lib/safe-html";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const portalSlug = new URL(request.url).searchParams.get("portal");
  if (!isPortalSlug(portalSlug)) {
    return NextResponse.json({ error: "Invalid academy." }, { status: 400 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Projects are unavailable." }, { status: 503 });
  }

  const { data: portal } = await admin
    .from("portals")
    .select("trader_id,is_published,access_model,student_portal_features")
    .eq("slug", portalSlug)
    .maybeSingle();
  if (!portal?.trader_id || !portal.is_published) {
    return NextResponse.json({ error: "Academy not found." }, { status: 404 });
  }
  // Respect the academy's choice to turn Projects off.
  if (
    !isPortalFeatureEnabled(
      (portal.student_portal_features ?? {}) as Record<string, boolean>,
      "projects",
      portal.access_model as "verification" | "subscription",
    )
  ) {
    return NextResponse.json([]);
  }

  const { data, error } = await admin
    .from("student_projects")
    .select(
      "id,trader_id,student_user_id,showcase_consent,file_paths,title,student_name,description,category,live_url,github_url,thumbnail_url,tools,featured,created_at",
    )
    .eq("trader_id", portal.trader_id)
    .eq("show_on_website", true)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Projects could not be loaded." }, { status: 400 });
  }

  // A student's own work is only shown when they allowed it.
  const rows = (data ?? []).filter((project) => !project.student_user_id || project.showcase_consent);
  const covers = await showcaseCoverUrls(rows);
  return NextResponse.json(
    rows.map((project) => ({
      id: project.id,
      title: project.title,
      student_name: project.student_name,
      description: project.description,
      category: project.category,
      live_url: safeExternalUrl(project.live_url),
      github_url: safeExternalUrl(project.github_url),
      thumbnail_url: safeExternalUrl(project.thumbnail_url) ?? covers.get(project.id) ?? null,
      tools: project.tools,
      featured: project.featured,
      published: true,
      created_at: project.created_at,
    })),
  );
}
