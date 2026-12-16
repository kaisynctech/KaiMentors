import { NextResponse } from "next/server";
import { z } from "zod";
import { getActivePlan } from "@/lib/academy-plans-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const fieldsSchema = z.object({
  planId: z.string().trim().min(1).max(60),
  portalId: z.string().uuid(),
});

/**
 * Subscription academies: a student who paid by EFT sends proof of payment.
 * It is stored in the academy's private proof folder and the mentor sees it
 * on the student in the Students tab, where they switch the plan on.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "Uploads are not available right now." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const form = await request.formData().catch(() => null);
  const fields = fieldsSchema.safeParse({
    planId: form?.get("planId"),
    portalId: form?.get("portalId"),
  });
  const file = form?.get("file");
  if (!fields.success || !(file instanceof File)) {
    return NextResponse.json({ error: "Choose a plan and a file." }, { status: 400 });
  }
  const extension = TYPES[file.type];
  if (!extension) {
    return NextResponse.json(
      { error: "Send a picture (PNG, JPG, WEBP) or a PDF." },
      { status: 400 },
    );
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "The file must be smaller than 10 MB." }, { status: 400 });
  }

  // Only the student's own application, on a subscription academy.
  const { data: application } = await supabase
    .from("student_applications")
    .select("id,trader_id,portal:portals!inner(id,trader_id,access_model)")
    .eq("student_user_id", user.id)
    .eq("portal_id", fields.data.portalId)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const portal = Array.isArray(application?.portal)
    ? application?.portal[0]
    : application?.portal;
  if (
    !application ||
    portal?.access_model !== "subscription" ||
    portal.trader_id !== application.trader_id
  ) {
    return NextResponse.json({ error: "No subscription found for this academy." }, { status: 404 });
  }
  if (!(await getActivePlan(admin, fields.data.portalId, fields.data.planId))) {
    return NextResponse.json({ error: "That plan isn't available any more." }, { status: 400 });
  }

  const path = `${application.trader_id}/${user.id}/payment/${Date.now()}.${extension}`;
  const { error: uploadError } = await admin.storage
    .from("verification-proofs")
    .upload(path, await file.arrayBuffer(), { contentType: file.type, upsert: false });
  if (uploadError) {
    return NextResponse.json({ error: "The file could not be uploaded. Try again." }, { status: 500 });
  }

  const { error: updateError } = await admin
    .from("student_applications")
    .update({
      payment_proof_path: path,
      payment_proof_plan_id: fields.data.planId,
      payment_proof_at: new Date().toISOString(),
    })
    .eq("id", application.id)
    .eq("trader_id", application.trader_id)
    .eq("student_user_id", user.id);
  if (updateError) {
    return NextResponse.json({ error: "The proof could not be saved. Try again." }, { status: 500 });
  }

  await admin.from("audit_logs").insert({
    trader_id: application.trader_id,
    actor_user_id: user.id,
    actor_role: "student",
    action: "student.subscription.payment_proof_submitted",
    entity_type: "student_applications",
    entity_id: application.id,
    metadata: { plan_id: fields.data.planId },
  });

  return NextResponse.json({ ok: true });
}
