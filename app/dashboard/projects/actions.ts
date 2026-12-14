"use server";

import { revalidatePath } from "next/cache";
import { isAcademyActive, isSuperAdminUser } from "@/lib/entitlements";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { safeExternalUrl } from "@/lib/safe-html";
import { normalizeStudentProjectCategory, parseStudentProjectTools } from "@/lib/student-projects";
import { getMentorWorkspace } from "@/lib/workspace";

async function requireProjectsWorkspace() {
  const workspace = await getMentorWorkspace();
  if (!workspace) throw new Error("Unauthorized.");
  if (
    !isPortalFeatureEnabled(
      workspace.studentPortalFeatures,
      "projects",
      workspace.accessModel,
    )
  ) {
    throw new Error("Projects are turned off for this academy.");
  }
  const bypass = await isSuperAdminUser();
  if (!bypass && !(await isAcademyActive(workspace.traderId))) {
    throw new Error("Subscription inactive. Renew to continue.");
  }
  return workspace;
}

export type ProjectActionResult = { error?: string };

type ProjectPayload = {
  title: string;
  student_name: string;
  description: string | null;
  category: string;
  live_url: string | null;
  github_url: string | null;
  thumbnail_url: string | null;
  tools: string[];
  featured: boolean;
  published: boolean;
  show_on_website: boolean;
};

function optionalUrl(formData: FormData, key: string): { value: string | null; bad: boolean } {
  const raw = String(formData.get(key) ?? "").trim();
  if (!raw) return { value: null, bad: false };
  const safe = safeExternalUrl(raw);
  return { value: safe, bad: !safe };
}

function payloadFromForm(formData: FormData): { payload?: ProjectPayload; error?: string } {
  const title = String(formData.get("title") ?? "").trim().slice(0, 200);
  const studentName = String(formData.get("student_name") ?? "").trim().slice(0, 200);
  if (!title) return { error: "Give the project a title." };
  if (!studentName) return { error: "Add the student's name." };
  const live = optionalUrl(formData, "live_url");
  const extra = optionalUrl(formData, "github_url");
  const thumbnail = optionalUrl(formData, "thumbnail_url");
  if (live.bad || extra.bad || thumbnail.bad) {
    return { error: "Links need a full web address starting with https://" };
  }
  return {
    payload: {
      title,
      student_name: studentName,
      description: String(formData.get("description") ?? "").trim().slice(0, 2000) || null,
      category: normalizeStudentProjectCategory(formData.get("category")),
      live_url: live.value,
      github_url: extra.value,
      thumbnail_url: thumbnail.value,
      tools: parseStudentProjectTools(formData.get("tools")).slice(0, 20),
      featured: formData.get("featured") === "on",
      published: formData.get("published") === "on",
      // Projects a mentor adds by hand show in the app and on the website together.
      show_on_website: formData.get("published") === "on",
    },
  };
}

async function run(action: () => Promise<{ error: { message: string } | null }>): Promise<ProjectActionResult> {
  try {
    const { error } = await action();
    if (error) return { error: "Could not save. Please try again." };
    revalidateProjectSurfaces();
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save. Please try again." };
  }
}

function revalidateProjectSurfaces() {
  revalidatePath("/dashboard/projects");
  revalidatePath("/student/projects");
}

export async function createProject(formData: FormData): Promise<ProjectActionResult> {
  const { payload, error } = payloadFromForm(formData);
  if (!payload) return { error };
  return run(async () => {
    const workspace = await requireProjectsWorkspace();
    return workspace.supabase.from("student_projects").insert({
      ...payload,
      trader_id: workspace.traderId,
      created_by: workspace.user.id,
    });
  });
}

export async function updateProject(id: string, formData: FormData): Promise<ProjectActionResult> {
  const { payload, error } = payloadFromForm(formData);
  if (!payload) return { error };
  return run(async () => {
    const workspace = await requireProjectsWorkspace();
    return workspace.supabase
      .from("student_projects")
      .update(payload)
      .eq("id", id)
      .eq("trader_id", workspace.traderId)
      .is("student_user_id", null);
  });
}

export async function deleteProject(id: string): Promise<ProjectActionResult> {
  return run(async () => {
    const workspace = await requireProjectsWorkspace();
    return workspace.supabase
      .from("student_projects")
      .delete()
      .eq("id", id)
      .eq("trader_id", workspace.traderId)
      .is("student_user_id", null);
  });
}

export async function togglePublished(id: string, current: boolean): Promise<ProjectActionResult> {
  return run(async () => {
    const workspace = await requireProjectsWorkspace();
    return workspace.supabase
      .from("student_projects")
      .update({ published: !current, show_on_website: !current })
      .eq("id", id)
      .eq("trader_id", workspace.traderId)
      .is("student_user_id", null);
  });
}

export async function toggleFeatured(id: string, current: boolean): Promise<ProjectActionResult> {
  return run(async () => {
    const workspace = await requireProjectsWorkspace();
    return workspace.supabase
      .from("student_projects")
      .update({ featured: !current })
      .eq("id", id)
      .eq("trader_id", workspace.traderId)
      .is("student_user_id", null);
  });
}
