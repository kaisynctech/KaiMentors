import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";
import {
  normalizeXmId,
  parseXmReport,
  XM_REPORT_MAX_BYTES,
  type XmReportRow,
} from "@/lib/xm-reports";

export const dynamic = "force-dynamic";

const INSERT_CHUNK = 1000;

function toDbRow(importId: string, traderId: string, reportType: string, row: XmReportRow) {
  return {
    import_id: importId,
    trader_id: traderId,
    report_type: reportType,
    client_id: row.clientId,
    account_id: row.accountId,
    partner_code: row.partnerCode,
    campaign: row.campaign,
    account_type: row.accountType,
    currency: row.currency,
    country: row.country,
    xm_verified: row.xmVerified,
    signup_at: row.signupAt,
    activated_at: row.activatedAt,
    balance: row.balance,
    lots: row.lots,
    commission: row.commission,
  };
}

/**
 * Upload one XM partner report (trader list or lot rebate report) as CSV.
 * Stores the rows for the mentor's own academy only. Changes no access.
 */
export async function POST(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  // getMentorWorkspace reads the session locally; confirm the user with Auth before writing.
  const {
    data: { user },
  } = await workspace.supabase.auth.getUser();
  if (!user || user.id !== workspace.user.id) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  // Only academies connected to XM use these reports.
  const { data: xmConnection } = await workspace.supabase
    .from("trader_broker_accounts")
    .select("id,broker:brokers!inner(adapter_key)")
    .eq("trader_id", workspace.traderId)
    .ilike("broker.adapter_key", "xm%")
    .limit(1)
    .maybeSingle();
  if (!xmConnection) {
    return NextResponse.json({ error: "This academy isn't connected to XM." }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a CSV file to upload." }, { status: 400 });
  }
  if (file.size === 0 || file.size > XM_REPORT_MAX_BYTES) {
    return NextResponse.json({ error: "The file must be a CSV under 5 MB." }, { status: 400 });
  }

  let parsed;
  try {
    parsed = parseXmReport(await file.text());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "The file could not be read." },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Storage is not configured." }, { status: 503 });
  }
  const traderId = workspace.traderId;

  // Count how many of the academy's verified students this file places.
  const { data: applications } = await admin
    .from("student_applications")
    .select("broker_account_identifier,trading_account_number")
    .eq("trader_id", traderId)
    .or("status.eq.verified,broker_verified.eq.true");
  const reportIds = new Set<string>();
  for (const row of parsed.rows) {
    reportIds.add(row.accountId);
    reportIds.add(row.clientId);
  }
  const matchedStudentCount = (applications ?? []).filter((a) =>
    [a.broker_account_identifier, a.trading_account_number].some((id) => {
      const n = normalizeXmId(id);
      return n !== null && reportIds.has(n);
    }),
  ).length;

  const { data: created, error: importError } = await admin
    .from("xm_report_imports")
    .insert({
      trader_id: traderId,
      report_type: parsed.reportType,
      file_name: (file.name || "report.csv").slice(0, 200),
      source: "manual",
      row_count: parsed.rows.length,
      matched_student_count: matchedStudentCount,
      uploaded_by: user.id,
    })
    .select("id")
    .single();
  if (importError || !created) {
    return NextResponse.json({ error: "The upload could not be saved." }, { status: 500 });
  }

  for (let i = 0; i < parsed.rows.length; i += INSERT_CHUNK) {
    const chunk = parsed.rows
      .slice(i, i + INSERT_CHUNK)
      .map((row) => toDbRow(created.id, traderId, parsed.reportType, row));
    const { error } = await admin.from("xm_report_rows").insert(chunk);
    if (error) {
      await admin.from("xm_report_imports").delete().eq("id", created.id).eq("trader_id", traderId);
      return NextResponse.json({ error: "The upload could not be saved." }, { status: 500 });
    }
  }

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: user.id,
    action: "mentor.xm_report.imported",
    entity_type: "xm_report_imports",
    entity_id: created.id,
    metadata: {
      reportType: parsed.reportType,
      rows: parsed.rows.length,
      skippedRows: parsed.skippedRows,
      matchedStudents: matchedStudentCount,
    },
  });

  return NextResponse.json({
    reportType: parsed.reportType,
    rows: parsed.rows.length,
    skippedRows: parsed.skippedRows,
    matchedStudents: matchedStudentCount,
  });
}
