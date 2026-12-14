import { NextResponse } from "next/server";
import { isPortalSlug } from "@/lib/academy-routes";
import { loadPublicShowcase } from "@/lib/project-showcase-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const portalSlug = new URL(request.url).searchParams.get("portal");
  if (!isPortalSlug(portalSlug)) {
    return NextResponse.json({ error: "Invalid academy." }, { status: 400 });
  }
  try {
    const showcase = await loadPublicShowcase(portalSlug);
    if (!showcase) return NextResponse.json({ error: "Academy not found." }, { status: 404 });
    // Respect the academy's choice to turn Projects off.
    return NextResponse.json(showcase.projects);
  } catch {
    return NextResponse.json({ error: "Projects could not be loaded." }, { status: 400 });
  }
}
