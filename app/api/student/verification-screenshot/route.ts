import { NextResponse } from "next/server";
import { z } from "zod";
import {
  proofMediaTypeFromPath,
  readBrokerIdFromImage,
} from "@/lib/proof-id-reader";
import { PROOF_RESUBMITTED_REASON } from "@/lib/students";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Reading the ID from the picture can take several seconds.
export const maxDuration = 60;

const patchSchema = z.object({
  storagePath: z
    .string()
    .max(500)
    .regex(
      /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/resubmission\/verification\.\w+$/i,
      "Invalid storage path format",
    ),
  portalId: z.string().uuid(),
});

export async function PATCH(request: Request) {
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { storagePath, portalId } = parsed.data;

  // Validate that the path's student segment matches the authenticated user.
  const pathSegments = storagePath.split("/");
  // Format: {traderId}/{studentUserId}/resubmission/verification.ext
  const pathStudentId = pathSegments[1];
  if (pathStudentId !== user.id) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const pathTraderId = pathSegments[0];

  // Find the application scoped to this portal + student.
  const { data: application } = await supabase
    .from("student_applications")
    .select("id, trader_id, status, status_reason, review_version, trader_broker_account_id")
    .eq("student_user_id", user.id)
    .eq("portal_id", portalId)
    // needs_more_information: the mentor asked for this picture.
    .in("status", ["pending", "manual_review", "needs_more_information"])
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!application) {
    return NextResponse.json(
      { error: "No eligible application found for this portal." },
      { status: 404 },
    );
  }

  // Ensure the trader_id in the path matches the application's trader.
  if (application.trader_id !== pathTraderId) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "Service not available." },
      { status: 503 },
    );
  }

  // A picture sent after the mentor asked for more information puts the
  // student back in the mentor's Pending queue. review_version moves on so a
  // mentor holding the old state gets "refresh and try again".
  const answeringRequest = application.status === "needs_more_information";
  const { error: updateError } = await admin
    .from("student_applications")
    .update(
      answeringRequest
        ? {
            verification_screenshot_path: storagePath,
            status: "pending",
            status_reason: PROOF_RESUBMITTED_REASON,
            // Keep the mentor's question next to the student's answer.
            info_request: application.status_reason ?? null,
            review_version: (application.review_version ?? 0) + 1,
          }
        : { verification_screenshot_path: storagePath },
    )
    .eq("id", application.id)
    .eq("trader_id", application.trader_id);

  if (updateError) {
    return NextResponse.json(
      { error: "Could not record screenshot path." },
      { status: 500 },
    );
  }

  await admin.from("audit_logs").insert({
    trader_id: application.trader_id,
    actor_user_id: user.id,
    action: "student.verification_screenshot.submitted",
    entity_type: "student_applications",
    entity_id: application.id,
    metadata: { portal_id: portalId, answering_request: answeringRequest },
  });

  const detectedAccountId = await detectAccountId(admin, {
    storagePath,
    traderId: application.trader_id,
    brokerAccountId: application.trader_broker_account_id ?? null,
  });

  if (detectedAccountId) {
    await admin.from("audit_logs").insert({
      trader_id: application.trader_id,
      actor_user_id: user.id,
      action: "student.verification_screenshot.id_detected",
      entity_type: "student_applications",
      entity_id: application.id,
      metadata: { portal_id: portalId },
    });
  }

  // The client sends detectedAccountId through /api/student/verify, the same
  // automatic broker check a typed ID goes through.
  return NextResponse.json({ success: true, detectedAccountId });
}

async function detectAccountId(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  params: { storagePath: string; traderId: string; brokerAccountId: string | null },
): Promise<string | null> {
  const mediaType = proofMediaTypeFromPath(params.storagePath);
  if (!mediaType || !process.env.ANTHROPIC_API_KEY) return null;

  const { data: file } = await admin.storage
    .from("verification-proofs")
    .download(params.storagePath);
  if (!file) return null;

  let brokerName: string | null = null;
  const connectionQuery = admin
    .from("trader_broker_accounts")
    .select("broker:brokers(name)")
    .eq("trader_id", params.traderId)
    .eq("is_active", true)
    .order("created_at")
    .limit(1);
  const { data: connections } = params.brokerAccountId
    ? await connectionQuery.eq("id", params.brokerAccountId)
    : await connectionQuery;
  const broker = connections?.[0]?.broker as
    | { name?: string | null }
    | Array<{ name?: string | null }>
    | null
    | undefined;
  brokerName = (Array.isArray(broker) ? broker[0]?.name : broker?.name) ?? null;

  return readBrokerIdFromImage({
    image: await file.arrayBuffer(),
    mediaType,
    brokerName,
  });
}
