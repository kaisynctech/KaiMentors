import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { STUDENT_REPLIED_REASON } from "@/lib/students";

const schema = z.object({
  applicationId: z.string().uuid(),
  message: z.string().trim().min(2).max(1000),
});

/**
 * A student types an answer after their mentor asked for more information.
 * The reply is saved on their own application, the mentor's question is kept
 * beside it, and the student goes back into the mentor's Pending queue.
 */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Write a reply of up to 1000 characters." },
      { status: 400 },
    );
  }
  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "Replies are unavailable right now." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const { data: application } = await admin
    .from("student_applications")
    .select("id,trader_id,status,status_reason,review_version")
    .eq("id", parsed.data.applicationId)
    .eq("student_user_id", user.id)
    .maybeSingle();
  if (!application) {
    return NextResponse.json({ error: "Application not found." }, { status: 404 });
  }
  if (application.status !== "needs_more_information") {
    return NextResponse.json(
      { error: "Your mentor hasn't asked for more information." },
      { status: 409 },
    );
  }

  const { data: updated, error } = await admin
    .from("student_applications")
    .update({
      student_reply: parsed.data.message,
      student_reply_at: new Date().toISOString(),
      info_request: application.status_reason ?? null,
      status: "pending",
      status_reason: STUDENT_REPLIED_REASON,
      review_version: (application.review_version ?? 0) + 1,
    })
    .eq("id", application.id)
    .eq("student_user_id", user.id)
    .eq("trader_id", application.trader_id)
    // Only if nothing changed since we read it.
    .eq("status", "needs_more_information")
    .select("id")
    .maybeSingle();
  if (error || !updated) {
    return NextResponse.json(
      { error: "Your reply could not be sent. Refresh and try again." },
      { status: 409 },
    );
  }

  await admin.from("audit_logs").insert({
    trader_id: application.trader_id,
    actor_user_id: user.id,
    actor_role: "student",
    action: "student.verification.replied",
    entity_type: "student_applications",
    entity_id: application.id,
    metadata: { length: parsed.data.message.length },
  });

  return NextResponse.json({ status: "sent" });
}
