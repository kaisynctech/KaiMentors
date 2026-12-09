import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActiveTraderId } from "@/lib/active-workspace";
import { createClient } from "@/lib/supabase/server";

const paramsSchema = z.object({
  applicationId: z.string().uuid(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ applicationId: string }> },
) {
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid application." }, { status: 400 });
  }

  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Proof access is not configured." },
      { status: 503 },
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  // Only open proof for a student of the academy being worked in.
  const traderId = await resolveActiveTraderId(supabase, user.id);
  if (!traderId) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 403 });
  }

  // ?kind=payment opens a subscription student's proof of payment instead.
  if (new URL(request.url).searchParams.get("kind") === "payment") {
    const { data: paid } = await supabase
      .from("student_applications")
      .select("payment_proof_path")
      .eq("id", parsed.data.applicationId)
      .eq("trader_id", traderId)
      .maybeSingle();
    const paymentPath = paid?.payment_proof_path;
    // The path must sit in this academy's own folder.
    if (!paymentPath || !paymentPath.startsWith(`${traderId}/`)) {
      return NextResponse.json({ error: "No proof of payment was sent." }, { status: 404 });
    }
    const { data: signed } = await supabase.storage
      .from("verification-proofs")
      .createSignedUrl(paymentPath, 300);
    if (!signed?.signedUrl) {
      return NextResponse.json({ error: "The proof could not be opened." }, { status: 400 });
    }
    return NextResponse.json({
      url: signed.signedUrl,
      isPdf: paymentPath.toLowerCase().endsWith(".pdf"),
    });
  }

  const { data: application } = await supabase
    .from("student_applications")
    .select("screenshot_path,verification_screenshot_path")
    .eq("id", parsed.data.applicationId)
    .eq("trader_id", traderId)
    .maybeSingle();

  // A resubmission from the student portal is the newest proof, so prefer it.
  const proofPath =
    application?.verification_screenshot_path ?? application?.screenshot_path;
  if (!proofPath) {
    return NextResponse.json(
      { error: "No screenshot proof was supplied." },
      { status: 404 },
    );
  }

  const { data, error } = await supabase.storage
    .from("verification-proofs")
    .createSignedUrl(proofPath, 300);

  if (error || !data?.signedUrl) {
    return NextResponse.json(
      { error: "The proof could not be opened." },
      { status: 400 },
    );
  }

  return NextResponse.json({ url: data.signedUrl });
}
