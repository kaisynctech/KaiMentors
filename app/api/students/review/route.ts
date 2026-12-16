import { NextResponse } from "next/server";
import { z } from "zod";
import { activeCustomDomainForPortalSlug } from "@/lib/domains/portal-domain";
import { sendMoreInformationRequested } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const reviewSchema = z
  .object({
    applications: z
      .array(
        z.object({
          id: z.string().uuid(),
          expectedVersion: z.number().int().min(0),
        }),
      )
      .min(1)
      .max(100),
    status: z.enum(["verified", "rejected", "needs_more_information"]),
    reason: z.string().trim().max(500).nullable(),
  })
  .superRefine((value, context) => {
    if (
      value.status !== "verified" &&
      (!value.reason || value.reason.length < 3)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A reason is required.",
        path: ["reason"],
      });
    }
  });

export async function POST(request: Request) {
  const parsed = reviewSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide the required review details." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Student review is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const { data, error } = await supabase.rpc("review_student_applications", {
    target_application_ids: parsed.data.applications.map(
      (application) => application.id,
    ),
    target_expected_versions: parsed.data.applications.map(
      (application) => application.expectedVersion,
    ),
    target_status: parsed.data.status,
    target_reason: parsed.data.reason,
  });
  if (error) {
    // student_applications_verified_broker_id_key (20261130120000)
    if (error.code === "23505") {
      return NextResponse.json(
        {
          error:
            "Another student in this academy is already verified with the same broker account number. Check the number before verifying.",
        },
        { status: 409 },
      );
    }
    const isStale = error.message
      .toLowerCase()
      .includes("changed; refresh");
    return NextResponse.json(
      {
        error: isStale
          ? "One or more students changed while you were reviewing them. Refresh and try again."
          : "The student status could not be updated.",
      },
      { status: isStale ? 409 : 400 },
    );
  }

  // The mentor decided by hand, so a plan running out no longer changes this student's status.
  const admin = createAdminClient();
  if (admin) {
    await admin
      .from("student_applications")
      .update({ subscription_verified: false })
      .in("id", parsed.data.applications.map((application) => application.id))
      .eq("subscription_verified", true);
  }

  let emailedCount = 0;
  if (parsed.data.status === "needs_more_information" && parsed.data.reason) {
    emailedCount = await emailStudentsForMoreInformation(
      parsed.data.applications.map((application) => application.id),
      parsed.data.reason,
    ).catch((emailError) => {
      console.error("More-information emails failed:", emailError);
      return 0;
    });
  }

  return NextResponse.json({
    result: data,
    status: parsed.data.status,
    updatedCount: parsed.data.applications.length,
    emailedCount,
  });
}

/**
 * Emails each student the mentor's note. Runs after the RPC, which has
 * already checked that the mentor belongs to these applications' academy,
 * and every lookup below stays inside that one academy.
 */
async function emailStudentsForMoreInformation(
  applicationIds: string[],
  note: string,
) {
  const admin = createAdminClient();
  if (!admin) return 0;

  const { data: applications } = await admin
    .from("student_applications")
    .select("id,trader_id,portal_id,student_user_id,full_name,status")
    .in("id", applicationIds)
    .eq("status", "needs_more_information");
  if (!applications?.length) return 0;

  const traderIds = new Set(applications.map((application) => application.trader_id));
  if (traderIds.size !== 1) return 0;

  const portalIds = Array.from(
    new Set(applications.map((application) => application.portal_id).filter(Boolean)),
  );
  const { data: portals } = await admin
    .from("portals")
    .select("id,slug,portal_name,trader_id")
    .in("id", portalIds)
    .in("trader_id", Array.from(traderIds));
  const portalById = new Map((portals ?? []).map((portal) => [portal.id, portal]));

  const { data: profiles } = await admin
    .from("profiles")
    .select("id,email,full_name")
    .in(
      "id",
      applications.map((application) => application.student_user_id),
    );
  const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
  const linkCache = new Map<string, string>();
  async function academyLink(slug: string) {
    const cached = linkCache.get(slug);
    if (cached) return cached;
    const hostname = await activeCustomDomainForPortalSlug(slug);
    const link = hostname
      ? `https://${hostname}/academy`
      : `${siteUrl}/student?portal=${encodeURIComponent(slug)}`;
    linkCache.set(slug, link);
    return link;
  }

  const results = await Promise.allSettled(
    applications.map(async (application) => {
      const profile = profileById.get(application.student_user_id);
      const portal = portalById.get(application.portal_id);
      if (!profile?.email || !portal) return false;
      await sendMoreInformationRequested({
        to: profile.email,
        studentName: application.full_name ?? profile.full_name ?? "there",
        academyName: portal.portal_name ?? "Your academy",
        note,
        dashboardUrl: await academyLink(portal.slug),
      });
      return true;
    }),
  );
  return results.filter(
    (result) => result.status === "fulfilled" && result.value,
  ).length;
}
