import { NextResponse } from "next/server";
import { z } from "zod";
import { createNotification } from "@/lib/notifications";
import {
  MAX_PROJECT_FILE_BYTES,
  MAX_PROJECT_FILE_LABEL,
  MAX_PROJECT_FILES,
  PROJECT_FILE_TYPES,
  PROJECT_FILES_BUCKET,
  MAX_CHECKLIST_ITEMS,
  isMentorFeedbackFilePath,
  isStudentProjectFilePath,
  normalizeChecklist,
  safeProjectFileName,
} from "@/lib/project-submissions";
import { mentorUserIds, requireProjectsCaller, type ProjectsCaller } from "@/lib/project-submissions-server";
import { safeExternalUrl } from "@/lib/safe-html";
import { normalizeStudentProjectCategory } from "@/lib/student-projects";
import { resumableUploadUrl } from "@/lib/media-limits";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const uuid = z.string().uuid();
const link = z.string().max(2000).optional().default("");

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upload"),
    traderId: uuid,
    fileName: z.string().min(1).max(200),
    contentType: z.string().max(200),
    sizeBytes: z.number().int().positive(),
    // Mentors attach files to feedback on a project.
    feedbackProjectId: uuid.optional(),
  }),
  z.object({
    action: z.literal("submit"),
    traderId: uuid,
    projectId: uuid.optional(),
    briefId: uuid.nullable().optional(),
    title: z.string().max(200),
    description: z.string().max(5000).optional().default(""),
    category: z.string().max(200).optional().default(""),
    liveUrl: link,
    extraUrl: link,
    filePaths: z.array(z.string().max(400)).max(MAX_PROJECT_FILES).default([]),
    needsHelp: z.boolean().default(false),
    consent: z.boolean().default(false),
    note: z.string().max(5000).optional().default(""),
  }),
  z.object({ action: z.literal("consent"), traderId: uuid, projectId: uuid, consent: z.boolean() }),
  z.object({
    action: z.literal("message"),
    traderId: uuid,
    projectId: uuid,
    body: z.string().max(5000),
    filePaths: z.array(z.string().max(400)).max(MAX_PROJECT_FILES).default([]),
  }),
  z.object({
    action: z.literal("review"),
    traderId: uuid,
    projectId: uuid,
    verdict: z.enum(["approved", "needs_changes"]),
    body: z.string().max(5000).optional().default(""),
    filePaths: z.array(z.string().max(400)).max(MAX_PROJECT_FILES).default([]),
    checklist: z
      .array(z.object({ item: z.string().max(200), passed: z.boolean() }))
      .max(MAX_CHECKLIST_ITEMS)
      .default([]),
  }),
  z.object({
    action: z.literal("brief_save"),
    traderId: uuid,
    briefId: uuid.optional(),
    title: z.string().max(200),
    instructions: z.string().max(10000).optional().default(""),
    courseId: uuid.nullable().optional(),
    dueAt: z.string().max(40).nullable().optional(),
    checklist: z.array(z.string().max(200)).max(50).default([]),
    status: z.enum(["open", "closed"]).default("open"),
  }),
  z.object({ action: z.literal("brief_delete"), traderId: uuid, briefId: uuid }),
  z.object({
    action: z.literal("showcase"),
    traderId: uuid,
    projectId: uuid,
    published: z.boolean(),
    showOnWebsite: z.boolean(),
    featured: z.boolean(),
  }),
  z.object({ action: z.literal("delete"), traderId: uuid, projectId: uuid }),
]);

type ProjectRow = {
  id: string;
  trader_id: string;
  student_user_id: string | null;
  brief_id: string | null;
  title: string;
  student_name: string;
  description: string | null;
  category: string | null;
  live_url: string | null;
  github_url: string | null;
  review_status: string | null;
  showcase_consent: boolean;
  file_paths: string[] | null;
  submitted_at: string | null;
};

const PROJECT_ROW =
  "id,trader_id,student_user_id,brief_id,title,student_name,description,category,live_url,github_url,review_status,showcase_consent,file_paths,submitted_at";

function fail(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

async function loadProject(traderId: string, projectId: string): Promise<ProjectRow | null> {
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin
    .from("student_projects")
    .select(PROJECT_ROW)
    .eq("id", projectId)
    .eq("trader_id", traderId)
    .not("student_user_id", "is", null)
    .maybeSingle();
  return (data as ProjectRow | null) ?? null;
}

async function studentName(caller: ProjectsCaller): Promise<string> {
  const admin = createAdminClient();
  if (!admin) return "Student";
  const [{ data: application }, { data: profile }] = await Promise.all([
    admin
      .from("student_applications")
      .select("full_name")
      .eq("trader_id", caller.traderId)
      .eq("student_user_id", caller.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", caller.user.id).maybeSingle(),
  ]);
  return (
    (application?.full_name as string | null)?.trim() ||
    (profile?.full_name as string | null)?.trim() ||
    caller.user.email?.split("@")[0] ||
    "Student"
  ).slice(0, 200);
}

async function notifyMentors(caller: ProjectsCaller, title: string, body: string, projectId: string) {
  const ids = (await mentorUserIds(caller.traderId)).filter((id) => id !== caller.user.id);
  await Promise.all(
    ids.map((userId) =>
      createNotification({
        userId,
        traderId: caller.traderId,
        type: "project_submission",
        title,
        body,
        metadata: { projectId },
      }),
    ),
  );
}

async function notifyStudent(project: ProjectRow, title: string, body: string) {
  if (!project.student_user_id) return;
  await createNotification({
    userId: project.student_user_id,
    traderId: project.trader_id,
    type: "project_feedback",
    title,
    body,
    metadata: { projectId: project.id },
  });
}

function preview(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}…` : clean;
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const input = parsed.data;

  const access = await requireProjectsCaller(input.traderId);
  if ("error" in access) return fail(access.error, access.status);
  const caller = access.caller;
  const { user, traderId, isMentor } = caller;

  const admin = createAdminClient();
  if (!admin) return fail("Projects are unavailable right now.", 503);

  switch (input.action) {
    case "upload": {
      const ext = PROJECT_FILE_TYPES[input.contentType];
      if (!ext) {
        return fail("That file type can't be uploaded. Use PDF, pictures, videos, Word, Excel, PowerPoint, text, CSV, ZIP, RAR or 7z.");
      }
      if (input.sizeBytes > MAX_PROJECT_FILE_BYTES) return fail(`Each file can be up to ${MAX_PROJECT_FILE_LABEL}.`);
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!supabaseUrl) return fail("Uploads are unavailable right now.", 503);
      const fileName = `${crypto.randomUUID()}-${safeProjectFileName(input.fileName, ext)}`;
      let path: string;
      if (input.feedbackProjectId) {
        // Mentors attach files to feedback in the academy's feedback folder.
        if (!isMentor) return fail("Only mentors can attach files to feedback.", 403);
        const project = await loadProject(traderId, input.feedbackProjectId);
        if (!project) return fail("Project not found.", 404);
        path = `${traderId}/feedback/${project.id}/${fileName}`;
      } else {
        // Every student uploads into their own folder inside this academy; the
        // storage rules only allow that folder.
        path = `${traderId}/${user.id}/${fileName}`;
      }
      return NextResponse.json({ bucket: PROJECT_FILES_BUCKET, path, uploadUrl: resumableUploadUrl(supabaseUrl) });
    }

    case "submit": {
      const title = input.title.trim();
      if (!title) return fail("Give your project a title.");
      const liveRaw = input.liveUrl.trim();
      const extraRaw = input.extraUrl.trim();
      const liveUrl = liveRaw ? safeExternalUrl(liveRaw) : null;
      const extraUrl = extraRaw ? safeExternalUrl(extraRaw) : null;
      if ((liveRaw && !liveUrl) || (extraRaw && !extraUrl)) {
        return fail("Links need a full web address starting with https://");
      }
      const filePaths = [...new Set(input.filePaths)];
      if (filePaths.some((path) => !isStudentProjectFilePath(traderId, user.id, path))) {
        return fail("A file couldn't be used. Please upload it again.");
      }
      const description = input.description.trim() || null;
      const category = normalizeStudentProjectCategory(input.category);
      let briefId: string | null = null;
      if (input.briefId) {
        const { data: brief } = await admin
          .from("project_briefs")
          .select("id,status")
          .eq("id", input.briefId)
          .eq("trader_id", traderId)
          .maybeSingle();
        if (!brief) return fail("That assignment is no longer available.");
        if (brief.status !== "open" && !input.projectId) {
          return fail("That assignment is closed. Ask your mentor if you still want to submit.");
        }
        briefId = brief.id as string;
      }
      const reviewStatus = input.needsHelp ? "needs_help" : "submitted";
      const now = new Date().toISOString();

      let project: ProjectRow | null = null;
      let isNew = false;
      if (input.projectId) {
        project = await loadProject(traderId, input.projectId);
        if (!project || project.student_user_id !== user.id) return fail("Project not found.", 404);
        if (project.review_status === "approved") {
          return fail("This project is already approved. Send your mentor a message if you want to change it.");
        }
        // Keep the version the mentor saw, so they can compare after a resubmit.
        const { count: earlier } = await admin
          .from("student_project_versions")
          .select("id", { count: "exact", head: true })
          .eq("project_id", project.id);
        await admin.from("student_project_versions").insert({
          project_id: project.id,
          trader_id: traderId,
          version: (earlier ?? 0) + 1,
          title: project.title,
          description: project.description,
          category: project.category,
          live_url: project.live_url,
          github_url: project.github_url,
          file_paths: project.file_paths ?? [],
          review_status: project.review_status,
          submitted_at: project.submitted_at,
        });
        const { error } = await admin
          .from("student_projects")
          .update({
            title,
            description,
            category,
            brief_id: briefId ?? project.brief_id,
            live_url: liveUrl,
            github_url: extraUrl,
            file_paths: filePaths,
            review_status: reviewStatus,
            showcase_consent: input.consent,
            ...(input.consent ? {} : { published: false, show_on_website: false }),
            submitted_at: now,
            updated_at: now,
          })
          .eq("id", project.id)
          .eq("trader_id", traderId)
          .eq("student_user_id", user.id);
        if (error) return fail("Could not save your project. Please try again.", 500);
      } else {
        const name = await studentName(caller);
        const { data, error } = await admin
          .from("student_projects")
          .insert({
            trader_id: traderId,
            student_user_id: user.id,
            created_by: user.id,
            student_name: name,
            brief_id: briefId,
            title,
            description,
            category,
            live_url: liveUrl,
            github_url: extraUrl,
            file_paths: filePaths,
            review_status: reviewStatus,
            showcase_consent: input.consent,
            published: false,
            show_on_website: false,
            featured: false,
            submitted_at: now,
          })
          .select(PROJECT_ROW)
          .single();
        if (error || !data) return fail("Could not submit your project. Please try again.", 500);
        project = data as ProjectRow;
        isNew = true;
      }

      const note = input.note.trim();
      if (note) {
        await admin.from("student_project_messages").insert({
          project_id: project.id,
          trader_id: traderId,
          author_id: user.id,
          author_role: "student",
          body: note,
        });
      }

      const who = project.student_name || "A student";
      const heading = input.needsHelp
        ? `${who} needs help with “${title}”`
        : isNew
          ? `${who} submitted “${title}” for marking`
          : `${who} updated “${title}”`;
      await notifyMentors(caller, heading, preview(note || description || ""), project.id);
      return NextResponse.json({ ok: true, projectId: project.id });
    }

    case "consent": {
      const project = await loadProject(traderId, input.projectId);
      if (!project || project.student_user_id !== user.id) return fail("Project not found.", 404);
      const { error } = await admin
        .from("student_projects")
        .update({
          showcase_consent: input.consent,
          ...(input.consent ? {} : { published: false, show_on_website: false }),
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id)
        .eq("trader_id", traderId);
      if (error) return fail("Could not save that. Please try again.", 500);
      return NextResponse.json({ ok: true });
    }

    case "message": {
      const body = input.body.trim();
      const project = await loadProject(traderId, input.projectId);
      if (!project) return fail("Project not found.", 404);
      const asStudent = project.student_user_id === user.id;
      if (!asStudent && !isMentor) return fail("Project not found.", 404);
      const files = asStudent ? [] : [...new Set(input.filePaths)];
      if (files.some((path) => !isMentorFeedbackFilePath(traderId, project.id, path))) {
        return fail("A file couldn't be used. Please upload it again.");
      }
      if (!body && files.length === 0) return fail("Write a message first.");
      const { error } = await admin.from("student_project_messages").insert({
        project_id: project.id,
        trader_id: traderId,
        author_id: user.id,
        author_role: asStudent ? "student" : "mentor",
        body,
        file_paths: files,
      });
      if (error) return fail("Could not send your message. Please try again.", 500);
      if (asStudent) {
        await notifyMentors(caller, `${project.student_name} replied on “${project.title}”`, preview(body), project.id);
      } else {
        await notifyStudent(project, `New feedback on “${project.title}”`, preview(body || "Your mentor sent you a file."));
      }
      return NextResponse.json({ ok: true });
    }

    case "review": {
      if (!isMentor) return fail("Only mentors can mark projects.", 403);
      const project = await loadProject(traderId, input.projectId);
      if (!project) return fail("Project not found.", 404);
      const body = input.body.trim();
      const files = [...new Set(input.filePaths)];
      if (files.some((path) => !isMentorFeedbackFilePath(traderId, project.id, path))) {
        return fail("A file couldn't be used. Please upload it again.");
      }
      const checklist = input.checklist
        .map((row) => ({ item: row.item.replace(/\s+/g, " ").trim().slice(0, 200), passed: row.passed }))
        .filter((row) => row.item);
      if (input.verdict === "needs_changes" && !body && checklist.every((row) => row.passed)) {
        return fail("Tell the student what to change.");
      }
      const now = new Date().toISOString();
      const { error } = await admin
        .from("student_projects")
        .update({
          review_status: input.verdict,
          // A project sent back for changes comes off display until it's approved again.
          ...(input.verdict === "needs_changes" ? { published: false, show_on_website: false } : {}),
          updated_at: now,
        })
        .eq("id", project.id)
        .eq("trader_id", traderId);
      if (error) return fail("Could not save the marking. Please try again.", 500);
      await admin.from("student_project_messages").insert({
        project_id: project.id,
        trader_id: traderId,
        author_id: user.id,
        author_role: "mentor",
        body,
        verdict: input.verdict,
        checklist: checklist.length ? checklist : null,
        file_paths: files,
      });
      await notifyStudent(
        project,
        input.verdict === "approved"
          ? `Your project “${project.title}” was approved`
          : `Your project “${project.title}” needs some changes`,
        preview(body),
      );
      return NextResponse.json({ ok: true });
    }

    case "showcase": {
      if (!isMentor) return fail("Only mentors can publish projects.", 403);
      const project = await loadProject(traderId, input.projectId);
      if (!project) return fail("Project not found.", 404);
      const turningOn = input.published || input.showOnWebsite;
      if (turningOn && !project.showcase_consent) {
        return fail("The student hasn't allowed this project to be shown.");
      }
      if (turningOn && project.review_status !== "approved") {
        return fail("Approve the project before you show it.");
      }
      const { error } = await admin
        .from("student_projects")
        .update({
          published: input.published,
          show_on_website: input.showOnWebsite,
          featured: input.featured,
          updated_at: new Date().toISOString(),
        })
        .eq("id", project.id)
        .eq("trader_id", traderId);
      if (error) return fail("Could not save that. Please try again.", 500);
      return NextResponse.json({ ok: true });
    }

    case "brief_save": {
      if (!isMentor) return fail("Only mentors can set assignments.", 403);
      const title = input.title.replace(/\s+/g, " ").trim();
      if (!title) return fail("Give the assignment a title.");
      let courseId: string | null = null;
      if (input.courseId) {
        const { data: course } = await admin
          .from("courses")
          .select("id")
          .eq("id", input.courseId)
          .eq("trader_id", traderId)
          .maybeSingle();
        if (!course) return fail("That course isn't in this academy.");
        courseId = course.id as string;
      }
      let dueAt: string | null = null;
      if (input.dueAt) {
        const due = new Date(input.dueAt);
        if (Number.isNaN(due.getTime())) return fail("That due date isn't valid.");
        dueAt = due.toISOString();
      }
      const row = {
        title,
        instructions: input.instructions.trim(),
        course_id: courseId,
        due_at: dueAt,
        checklist: normalizeChecklist(input.checklist),
        status: input.status,
        updated_at: new Date().toISOString(),
      };
      if (input.briefId) {
        const { data, error } = await admin
          .from("project_briefs")
          .update(row)
          .eq("id", input.briefId)
          .eq("trader_id", traderId)
          .select("id");
        if (error || !data?.length) return fail("Could not save the assignment. Please try again.", 500);
        return NextResponse.json({ ok: true, briefId: input.briefId });
      }
      const { data, error } = await admin
        .from("project_briefs")
        .insert({ ...row, trader_id: traderId, created_by: user.id })
        .select("id")
        .single();
      if (error || !data) return fail("Could not save the assignment. Please try again.", 500);
      // Tell this academy's students there's a new assignment.
      if (input.status === "open") {
        const { data: students } = await admin
          .from("student_applications")
          .select("student_user_id")
          .eq("trader_id", traderId)
          .eq("status", "verified")
          .not("student_user_id", "is", null)
          .limit(2000);
        const ids = [...new Set((students ?? []).map((s) => s.student_user_id as string))];
        if (ids.length) {
          await admin.from("notifications").insert(
            ids.map((userId) => ({
              user_id: userId,
              trader_id: traderId,
              type: "project_brief",
              title: `New assignment: ${title}`,
              body: preview(input.instructions) || null,
              metadata: { briefId: data.id },
            })),
          );
        }
      }
      return NextResponse.json({ ok: true, briefId: data.id });
    }

    case "brief_delete": {
      if (!isMentor) return fail("Only mentors can delete assignments.", 403);
      const { data, error } = await admin
        .from("project_briefs")
        .delete()
        .eq("id", input.briefId)
        .eq("trader_id", traderId)
        .select("id");
      if (error || !data?.length) return fail("Could not delete the assignment. Please try again.", 500);
      return NextResponse.json({ ok: true });
    }

    case "delete": {
      const project = await loadProject(traderId, input.projectId);
      if (!project) return fail("Project not found.", 404);
      const asStudent = project.student_user_id === user.id;
      if (!asStudent && !isMentor) return fail("Project not found.", 404);
      if (asStudent && !isMentor && project.review_status === "approved") {
        return fail("This project is approved. Ask your mentor if you want it removed.");
      }
      const owner = project.student_user_id ?? "";
      // Collect every file this project used (before the rows go), in its own folders only.
      const [{ data: versionFiles }, { data: messageFiles }] = await Promise.all([
        admin.from("student_project_versions").select("file_paths").eq("project_id", project.id),
        admin.from("student_project_messages").select("file_paths").eq("project_id", project.id),
      ]);
      const files = [
        ...new Set([
          ...(project.file_paths ?? []),
          ...(versionFiles ?? []).flatMap((row) => (row.file_paths as string[] | null) ?? []),
          ...(messageFiles ?? []).flatMap((row) => (row.file_paths as string[] | null) ?? []),
        ]),
      ].filter(
        (path) => isStudentProjectFilePath(traderId, owner, path) || isMentorFeedbackFilePath(traderId, project.id, path),
      );
      const { data: deleted, error } = await admin
        .from("student_projects")
        .delete()
        .eq("id", project.id)
        .eq("trader_id", traderId)
        .select("id");
      if (error || !deleted?.length) return fail("Could not delete the project. Please try again.", 500);
      if (files.length) await admin.storage.from(PROJECT_FILES_BUCKET).remove(files);
      return NextResponse.json({ ok: true });
    }
  }
}
