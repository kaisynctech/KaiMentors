import { NextResponse } from "next/server";
import { z } from "zod";
import {
  affiliateMismatchMessage,
  duplicateBrokerIdMessage,
  duplicateBrokerIdTitle,
  isXmAdapterKey,
  isXmBrokerName,
} from "@/lib/broker-verify-copy";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type BrokerRow = {
  name?: string | null;
  is_active?: boolean | null;
  adapter_key?: string | null;
};

function connectionBroker(connection: { broker: unknown }): BrokerRow | null {
  const broker = Array.isArray(connection.broker)
    ? connection.broker[0]
    : connection.broker;
  return (broker as BrokerRow | null) ?? null;
}

function mismatchResponse(broker: BrokerRow | null) {
  const isXm =
    isXmAdapterKey(broker?.adapter_key) || isXmBrokerName(broker?.name);
  return NextResponse.json({
    status: "mismatch",
    code: "AFFILIATE_MISMATCH",
    error: affiliateMismatchMessage(isXm),
  });
}

const DUPLICATE_BROKER_ID_CODE = "BROKER_ID_ALREADY_VERIFIED";

function duplicateBrokerIdResponse(isXm: boolean) {
  return NextResponse.json(
    {
      status: "duplicate",
      code: DUPLICATE_BROKER_ID_CODE,
      // Same words as the dashboard card: the ID is taken, give us another one.
      error: `${duplicateBrokerIdTitle(isXm)} ${duplicateBrokerIdMessage(isXm)}`,
    },
    { status: 409 },
  );
}

function isXmConnection(connection: unknown) {
  const broker = connectionBroker(connection as Parameters<typeof connectionBroker>[0]);
  return isXmAdapterKey(broker?.adapter_key) || isXmBrokerName(broker?.name);
}

function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

// Matches student_applications_verified_broker_id_key
// (20261130120000_block_broker_id_reuse.sql): trimmed, case-insensitive.
async function brokerIdVerifiedForAnotherStudent(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  params: {
    traderId: string;
    connectionId: string;
    studentUserId: string;
    accountNumber: string;
  },
) {
  const { data, error } = await admin
    .from("student_applications")
    .select("id")
    .eq("trader_id", params.traderId)
    .eq("trader_broker_account_id", params.connectionId)
    .neq("student_user_id", params.studentUserId)
    .neq("status", "rejected")
    .or("status.eq.verified,broker_verified.is.true")
    .ilike("broker_account_identifier", escapeLikePattern(params.accountNumber.trim()))
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

const verifySchema = z.object({
  portalId: z.string().uuid(),
  accountNumber: z.string().trim().min(3).max(120),
  brokerConnectionId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  // Step 1 — Authentication
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  // Get access token to forward to Edge Function
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  // Role check
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  // Mentors of one academy can still verify as students of another.
  if (!profile || (profile.role !== "student" && profile.role !== "trader")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  // Step 2 — Input validation
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const { portalId, accountNumber, brokerConnectionId } = parsed.data;

  // Use admin client for all DB writes from here
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Service not available." }, { status: 503 });
  }

  // Step 3 — Load application
  const { data: application } = await admin
    .from("student_applications")
    .select("id, trader_id, portal_id, status, student_user_id")
    .eq("student_user_id", user.id)
    .eq("portal_id", portalId)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!application) {
    return NextResponse.json({ error: "No application found." }, { status: 404 });
  }
  if (application.status === "verified") {
    return NextResponse.json({ error: "Application is already verified." }, { status: 400 });
  }
  if (application.status === "rejected") {
    return NextResponse.json({ error: "Application has been rejected." }, { status: 400 });
  }

  // Step 4 — Rate limit: max 5 attempts per hour
  const { count: attemptCount } = await admin
    .from("verification_attempts")
    .select("id", { count: "exact", head: true })
    .eq("application_id", application.id)
    .gt(
      "created_at",
      new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    );

  if ((attemptCount ?? 0) >= 5) {
    return NextResponse.json(
      { error: "Too many verification attempts. Please wait before trying again." },
      { status: 429 },
    );
  }

  // Step 5 — Load broker connections for this trader
  const connectionsQuery = admin
    .from("trader_broker_accounts")
    .select(
      "id, broker_id, verification_method, broker:brokers(name, is_active, adapter_key)",
    )
    .eq("trader_id", application.trader_id)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  const { data: connectionsRaw } = brokerConnectionId
    ? await connectionsQuery.eq("id", brokerConnectionId)
    : await connectionsQuery;

  // Enforce tenant isolation: if a specific connection was requested, verify it belongs to this trader
  if (brokerConnectionId && (!connectionsRaw || connectionsRaw.length === 0)) {
    return NextResponse.json({ error: "Broker connection not found." }, { status: 400 });
  }

  const connections = (connectionsRaw ?? []).filter((c) => {
    const broker = connectionBroker(c);
    return broker?.is_active === true;
  });

  const apiConnections = connections.filter((c) => c.verification_method === "api");
  const apiConnectionsExisted = apiConnections.length > 0;

  // Step 6 — Try API connections via Edge Function
  let mismatchBroker: BrokerRow | null = null;
  for (const connection of apiConnections) {
    let alreadyVerified: boolean;
    try {
      alreadyVerified = await brokerIdVerifiedForAnotherStudent(admin, {
        traderId: application.trader_id,
        connectionId: connection.id,
        studentUserId: user.id,
        accountNumber,
      });
    } catch {
      return NextResponse.json(
        { error: "Automatic verification is temporarily unavailable. Please try again in a moment." },
        { status: 503 },
      );
    }
    if (alreadyVerified) {
      await admin.from("audit_logs").insert({
        trader_id: application.trader_id,
        actor_user_id: user.id,
        action: "student.verification.duplicate_broker_id",
        entity_type: "student_applications",
        entity_id: application.id,
        metadata: {
          triggeredFrom: "student_dashboard",
          brokerConnectionId: connection.id,
          code: DUPLICATE_BROKER_ID_CODE,
        },
      });
      return duplicateBrokerIdResponse(isXmConnection(connection));
    }

    // Pre-set the broker connection on the application — EF reads trader_broker_account_id
    await admin
      .from("student_applications")
      .update({
        trader_broker_account_id: connection.id,
        broker_account_identifier: accountNumber ?? null,
        trading_account_number: accountNumber ?? null,
      })
      .eq("id", application.id);

    // Invoke Edge Function with the student's JWT (EF validates student_user_id ownership)
    const { data: efResult, error: efError } = await admin.functions.invoke(
      "verify-broker-account",
      {
        body: { applicationId: application.id },
        headers: { Authorization: `Bearer ${session.access_token}` },
      },
    );

    if (efError) continue;

    const result = (efResult ?? {}) as { status?: string; code?: string };
    if (result.code === DUPLICATE_BROKER_ID_CODE) {
      // Another student was verified with this ID between our check and the EF update.
      return duplicateBrokerIdResponse(isXmConnection(connection));
    }
    if (result.status === "verified") {
      await admin
        .from("student_applications")
        .update({
          broker_verified: true,
          broker_verified_at: new Date().toISOString(),
        })
        .eq("id", application.id);

      // EF has already updated application status and created verification_attempts internally.
      await admin.from("audit_logs").insert({
        trader_id: application.trader_id,
        actor_user_id: user.id,
        action: "student.verification.verified",
        entity_type: "student_applications",
        entity_id: application.id,
        metadata: {
          triggeredFrom: "student_dashboard",
          brokerConnectionId: connection.id,
          accountNumberProvided: Boolean(accountNumber),
        },
      });
      return NextResponse.json({ status: "verified" });
    }

    if (result.status === "mismatch" || result.code === "AFFILIATE_MISMATCH") {
      mismatchBroker = connectionBroker(connection);
      if (brokerConnectionId || apiConnections.length === 1) {
        await admin.from("audit_logs").insert({
          trader_id: application.trader_id,
          actor_user_id: user.id,
          action: "student.verification.mismatch",
          entity_type: "student_applications",
          entity_id: application.id,
          metadata: {
            triggeredFrom: "student_dashboard",
            brokerConnectionId: connection.id,
            code: "AFFILIATE_MISMATCH",
          },
        });
        return mismatchResponse(mismatchBroker);
      }
    }
    // XM with an ID never goes to mentor review. Try the next connection, then stop.
  }

  if (mismatchBroker) {
    await admin.from("audit_logs").insert({
      trader_id: application.trader_id,
      actor_user_id: user.id,
      action: "student.verification.mismatch",
      entity_type: "student_applications",
      entity_id: application.id,
      metadata: {
        triggeredFrom: "student_dashboard",
        code: "AFFILIATE_MISMATCH",
      },
    });
    return mismatchResponse(mismatchBroker);
  }

  if (apiConnectionsExisted) {
    await admin
      .from("student_applications")
      .update({ status: "pending" })
      .eq("id", application.id);
    return NextResponse.json(
      { error: "Automatic verification is temporarily unavailable. Please try again in a moment." },
      { status: 503 },
    );
  }

  // Step 7 — No API connection verified: transition to manual_review
  const selectedConnection =
    brokerConnectionId
      ? connections.find((c) => c.id === brokerConnectionId) ?? connections[0] ?? null
      : (connections.find((c) => c.verification_method !== "api") ?? connections[0] ?? null);

  await admin
    .from("student_applications")
    .update({
      status: "manual_review",
      trader_broker_account_id: selectedConnection?.id ?? null,
      broker_account_identifier: accountNumber ?? null,
      trading_account_number: accountNumber ?? null,
    })
    .eq("id", application.id);

  if (selectedConnection) {
    await admin.from("verification_attempts").insert({
      trader_id: application.trader_id,
      application_id: application.id,
      broker_id: selectedConnection.broker_id,
      request_id: crypto.randomUUID(),
      status: "manual_review",
      verification_method: selectedConnection.verification_method,
      adapter_key: "dashboard-manual",
      response_summary: {
        triggeredFrom: "student_dashboard",
        accountNumberProvided: Boolean(accountNumber),
        reason: apiConnectionsExisted ? "api_verification_failed" : "no_api_broker",
      },
    });
  }

  await admin.from("audit_logs").insert({
    trader_id: application.trader_id,
    actor_user_id: user.id,
    action: "student.verification.manual_review",
    entity_type: "student_applications",
    entity_id: application.id,
    metadata: {
      triggeredFrom: "student_dashboard",
      brokerConnectionId: selectedConnection?.id ?? null,
      accountNumberProvided: Boolean(accountNumber),
    },
  });

  return NextResponse.json({ status: "manual_review" });
}
