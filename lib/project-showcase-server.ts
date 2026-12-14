import "server-only";
import { isPortalSlug } from "@/lib/academy-routes";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { showcaseCoverUrls } from "@/lib/project-submissions-server";
import { safeExternalUrl } from "@/lib/safe-html";
import { studentProjectCategoryLabel } from "@/lib/student-projects";
import { createAdminClient } from "@/lib/supabase/admin";

export type ShowcaseProject = {
  id: string;
  title: string;
  student_name: string;
  description: string | null;
  category: string;
  category_label: string;
  live_url: string | null;
  github_url: string | null;
  thumbnail_url: string | null;
  tools: string[];
  featured: boolean;
  published: true;
  created_at: string;
};

/**
 * The projects an academy shows on its public website: switched on for the
 * website by a mentor, and (for a student's own work) allowed by the student.
 * null when the academy doesn't exist or isn't published.
 */
export async function loadPublicShowcase(
  portalSlug: string | null | undefined,
): Promise<{ portalName: string; enabled: boolean; projects: ShowcaseProject[] } | null> {
  if (!isPortalSlug(portalSlug)) return null;
  const admin = createAdminClient();
  if (!admin) return null;

  const { data: portal } = await admin
    .from("portals")
    .select("trader_id,portal_name,is_published,access_model,student_portal_features")
    .eq("slug", portalSlug)
    .maybeSingle();
  if (!portal?.trader_id || !portal.is_published) return null;

  const enabled = isPortalFeatureEnabled(
    (portal.student_portal_features ?? {}) as Record<string, boolean>,
    "projects",
    portal.access_model as "verification" | "subscription",
  );
  if (!enabled) return { portalName: portal.portal_name as string, enabled, projects: [] };

  const { data, error } = await admin
    .from("student_projects")
    .select(
      "id,trader_id,student_user_id,showcase_consent,file_paths,title,student_name,description,category,live_url,github_url,thumbnail_url,tools,featured,created_at",
    )
    .eq("trader_id", portal.trader_id)
    .eq("show_on_website", true)
    .order("featured", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw new Error("Projects could not be loaded.");

  // A student's own work is only shown when they allowed it.
  const rows = (data ?? []).filter((project) => !project.student_user_id || project.showcase_consent);
  const covers = await showcaseCoverUrls(rows);
  return {
    portalName: portal.portal_name as string,
    enabled,
    projects: rows.map((project) => ({
      id: project.id as string,
      title: project.title as string,
      student_name: project.student_name as string,
      description: (project.description as string | null) ?? null,
      category: project.category as string,
      category_label: studentProjectCategoryLabel(project.category as string),
      live_url: safeExternalUrl(project.live_url),
      github_url: safeExternalUrl(project.github_url),
      thumbnail_url: safeExternalUrl(project.thumbnail_url) ?? covers.get(project.id as string) ?? null,
      tools: Array.isArray(project.tools) ? (project.tools as string[]) : [],
      featured: !!project.featured,
      published: true,
      created_at: project.created_at as string,
    })),
  };
}
