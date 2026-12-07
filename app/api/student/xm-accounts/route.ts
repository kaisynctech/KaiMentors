import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { normalizeXmId } from "@/lib/xm-reports";

export const dynamic = "force-dynamic";

const MAX_EXTRA_ACCOUNTS = 10;

const bodySchema = z.object({
  traderId: z.string().uuid(),
  accountId: z.string().trim().min(1).max(40),
});

async function verifiedStudent(traderId: string) {
  const supabase = await createClient();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: application } = await supabase
    .from("student_applications")
    .select("id,status,broker_verified")
    .eq("trader_id", traderId)
    .eq("student_user_id", user.id)
    .maybeSingle();
  if (!application || (application.status !== "verified" && !application.broker_verified)) {
    return null;
  }
  return { userId: user.id };
}

/** A verified student links another XM trading account they hold under the academy's code. */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter your XM trading account number." }, { status: 400 });
  }
  const accountId = normalizeXmId(parsed.data.accountId);
  if (!accountId || !/^[0-9]{5,12}$/.test(accountId)) {
    return NextResponse.json(
      { error: "An XM trading account number is 5 to 12 digits." },
      { status: 400 },
    );
  }
  const { traderId } = parsed.data;
  const student = await verifiedStudent(traderId);
  if (!student) {
    return NextResponse.json(
      { error: "Verify your first XM account before adding more." },
      { status: 403 },
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "This isn't available right now." }, { status: 503 });
  }

  const { data: xmConnection } = await admin
    .from("trader_broker_accounts")
    .select("id,broker:brokers!inner(adapter_key)")
    .eq("trader_id", traderId)
    .eq("is_active", true)
    .ilike("broker.adapter_key", "xm%")
    .limit(1)
    .maybeSingle();
  if (!xmConnection) {
    return NextResponse.json({ error: "This academy isn't connected to XM." }, { status: 400 });
  }

  const [{ count }, { data: otherApplications }] = await Promise.all([
    admin
      .from("student_xm_accounts")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .eq("student_user_id", student.userId),
    admin
      .from("student_applications")
      .select("student_user_id")
      .eq("trader_id", traderId)
      .neq("student_user_id", student.userId)
      .or(`broker_account_identifier.eq.${accountId},trading_account_number.eq.${accountId}`)
      .limit(1),
  ]);
  if ((count ?? 0) >= MAX_EXTRA_ACCOUNTS) {
    return NextResponse.json(
      { error: `You can link up to ${MAX_EXTRA_ACCOUNTS} extra accounts.` },
      { status: 400 },
    );
  }
  if ((otherApplications ?? []).length > 0) {
    return NextResponse.json(
      { error: "This account is already linked to another student." },
      { status: 409 },
    );
  }

  const { error } = await admin.from("student_xm_accounts").insert({
    trader_id: traderId,
    student_user_id: student.userId,
    account_id: accountId,
  });
  if (error) {
    const duplicate = error.code === "23505";
    return NextResponse.json(
      {
        error: duplicate
          ? "This account is already linked."
          : "The account could not be added. Please try again.",
      },
      { status: duplicate ? 409 : 500 },
    );
  }
  return NextResponse.json({ ok: true, accountId });
}

/** A student removes an extra account they linked. */
export async function DELETE(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const accountId = parsed.success ? normalizeXmId(parsed.data.accountId) : null;
  if (!parsed.success || !accountId) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const student = await verifiedStudent(parsed.data.traderId);
  if (!student) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "This isn't available right now." }, { status: 503 });
  }
  await admin
    .from("student_xm_accounts")
    .delete()
    .eq("trader_id", parsed.data.traderId)
    .eq("student_user_id", student.userId)
    .eq("account_id", accountId);
  return NextResponse.json({ ok: true });
}
