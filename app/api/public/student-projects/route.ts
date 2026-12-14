import { NextResponse } from "next/server";
import { isPortalSlug } from "@/lib/academy-routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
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
      "id,title,student_name,description,category,live_url,github_url,thumbnail_url,tools,featured,published,created_at",
    )
    .eq("trader_id", portal.trader_id)
    .eq("published", true)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Projects could not be loaded." }, { status: 400 });
  }

  return NextResponse.json(
    (data ?? []).map((project) => ({
      ...project,
      live_url: safeExternalUrl(project.live_url),
      github_url: safeExternalUrl(project.github_url),
      thumbnail_url: safeExternalUrl(project.thumbnail_url),
    })),
  );
}
