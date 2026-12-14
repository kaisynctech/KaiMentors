import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { loadCommunityPeople } from "@/lib/community-posts";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  PROJECT_FILES_BUCKET,
  projectFileDisplayName,
  projectFileKind,
  type ProjectFile,
  type ProjectMessage,
  type ProjectReviewStatus,
  type ProjectSubmission,
} from "@/lib/project-submissions";

const SIGNED_URL_SECONDS = 60 * 60;

export const SUBMISSION_COLUMNS =
  "id,trader_id,student_user_id,title,student_name,description,category,live_url,github_url,tools,review_status,showcase_consent,published,show_on_website,featured,file_paths,submitted_at,created_at";

type SubmissionRow = {
  id: string;
  trader_id: string;
  student_user_id: string | null;
  title: string;
  student_name: string;
  description: string | null;
  category: string;
  live_url: string | null;
  github_url: string | null;
  tools: string[] | null;
  review_status: string | null;
  showcase_consent: boolean;
  published: boolean;
  show_on_website: boolean;
  featured: boolean;
  file_paths: string[] | null;
  submitted_at: string | null;
  created_at: string;
};

export type ProjectsCaller = {
  supabase: SupabaseClient;
  user: User;
  traderId: string;
  isMentor: boolean;
};

/** Is the Projects area turned on for this academy? */
export async function projectsEnabledFor(traderId: string): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;
  const { data } = await admin
    .from("portals")
    .select("access_model,student_portal_features")
    .eq("trader_id", traderId)
    .maybeSingle();
  if (!data) return false;
  return isPortalFeatureEnabled(
    (data.student_portal_features ?? {}) as Record<string, boolean>,
    "projects",
    data.access_model as "verification" | "subscription",
  );
}

/**
 * The signed-in person, whether they belong to this academy (as a student
 * with access, or as a mentor), and whether Projects is on there.
 */
export async function requireProjectsCaller(
  traderId: string,
): Promise<{ caller: ProjectsCaller } | { error: string; status: number }> {
  const supabase = await createClient();
  if (!supabase) return { error: "Please sign in again.", status: 401 };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Please sign in again.", status: 401 };

  const [{ data: isMentor }, { data: hasAccess }, enabled] = await Promise.all([
    supabase.rpc("is_trader_member", { target_trader_id: traderId }),
    supabase.rpc("has_student_module_access", { target_trader_id: traderId }),
    projectsEnabledFor(traderId),
  ]);
  if (!isMentor && !hasAccess) {
    return { error: "You don't have access to this academy's projects.", status: 403 };
  }
  if (!enabled) return { error: "Projects are turned off for this academy.", status: 403 };
  return { caller: { supabase, user, traderId, isMentor: !!isMentor } };
}

async function signFiles(admin: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) return urls;
  const { data } = await admin.storage.from(PROJECT_FILES_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

/**
 * Student submissions for one academy, newest first, with signed file links
 * and the feedback thread. Pass studentId to load only that student's own.
 */
export async function loadProjectSubmissions(
  traderId: string,
  options: { studentId?: string } = {},
): Promise<ProjectSubmission[]> {
  const admin = createAdminClient();
  if (!admin) return [];

  let query = admin
    .from("student_projects")
    .select(SUBMISSION_COLUMNS)
    .eq("trader_id", traderId)
    .not("student_user_id", "is", null)
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .limit(200);
  if (options.studentId) query = query.eq("student_user_id", options.studentId);
  const { data: rows } = await query;
  const projects = (rows ?? []) as SubmissionRow[];
  if (projects.length === 0) return [];

  const { data: messageRows } = await admin
    .from("student_project_messages")
    .select("id,project_id,author_id,author_role,body,verdict,created_at")
    .eq("trader_id", traderId)
    .in("project_id", projects.map((project) => project.id))
    .order("created_at", { ascending: true });
  const messages = (messageRows ?? []) as {
    id: string;
    project_id: string;
    author_id: string | null;
    author_role: "mentor" | "student";
    body: string;
    verdict: "approved" | "needs_changes" | null;
    created_at: string;
  }[];

  const people = await loadCommunityPeople(
    traderId,
    messages.filter((message) => message.author_role === "mentor").map((message) => message.author_id),
  );

  // Only sign files that really are in the student's own folder for this academy.
  const allPaths = projects.flatMap((project) =>
    (project.file_paths ?? []).filter((path) => path.startsWith(`${traderId}/${project.student_user_id}/`)),
  );
  const urls = await signFiles(admin, allPaths);

  return projects.map((project) => {
    const files: ProjectFile[] = (project.file_paths ?? [])
      .filter((path) => path.startsWith(`${traderId}/${project.student_user_id}/`))
      .map((path) => ({
        path,
        name: projectFileDisplayName(path),
        url: urls.get(path) ?? null,
        kind: projectFileKind(path),
      }));
    const thread: ProjectMessage[] = messages
      .filter((message) => message.project_id === project.id)
      .map((message) => ({
        id: message.id,
        author_role: message.author_role,
        author_name:
          message.author_role === "student"
            ? project.student_name
            : (message.author_id && people.get(message.author_id)?.name) || "Mentor",
        body: message.body,
        verdict: message.verdict,
        created_at: message.created_at,
      }));
    return {
      id: project.id,
      title: project.title,
      student_name: project.student_name,
      description: project.description,
      category: project.category,
      live_url: project.live_url,
      github_url: project.github_url,
      tools: Array.isArray(project.tools) ? project.tools : [],
      review_status: (project.review_status ?? "submitted") as ProjectReviewStatus,
      showcase_consent: project.showcase_consent,
      published: project.published,
      show_on_website: project.show_on_website,
      featured: project.featured,
      submitted_at: project.submitted_at,
      created_at: project.created_at,
      files,
      messages: thread,
    };
  });
}

/**
 * A cover picture for showcased student projects that have no picture link:
 * the first image the student uploaded (they allowed it to be shown).
 */
export async function showcaseCoverUrls(
  rows: { id: string; trader_id: string; student_user_id: string | null; file_paths: string[] | null; showcase_consent: boolean }[],
): Promise<Map<string, string>> {
  const covers = new Map<string, string>();
  const admin = createAdminClient();
  if (!admin) return covers;
  const picks: { id: string; path: string }[] = [];
  for (const row of rows) {
    if (!row.student_user_id || !row.showcase_consent) continue;
    const path = (row.file_paths ?? []).find(
      (item) => item.startsWith(`${row.trader_id}/${row.student_user_id}/`) && projectFileKind(item) === "image",
    );
    if (path) picks.push({ id: row.id, path });
  }
  const urls = await signFiles(admin, picks.map((pick) => pick.path));
  for (const pick of picks) {
    const url = urls.get(pick.path);
    if (url) covers.set(pick.id, url);
  }
  return covers;
}

export async function mentorUserIds(traderId: string): Promise<string[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  const { data } = await admin.from("trader_members").select("user_id").eq("trader_id", traderId);
  return (data ?? []).map((row) => row.user_id as string);
}
