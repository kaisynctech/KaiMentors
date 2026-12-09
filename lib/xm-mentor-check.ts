import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { XmMypartnersAdapter } from "@/supabase/functions/verify-broker-account/adapters/xm-mypartners";
import { XM_ADAPTER_KEY } from "@/lib/broker-verify-copy";

/**
 * Lets a mentor check an XM ID against their own academy's XM partner
 * account, using the same adapter the automatic student check uses
 * (supabase/functions/verify-broker-account/adapters/xm-mypartners.ts).
 *
 * Every lookup is scoped to one academy (traderId). Nothing here writes.
 */

export type XmCheckOutcome =
  | "under_academy"
  | "not_under_academy"
  | "already_used"
  | "no_id"
  | "unavailable"
  | "no_xm_connection";

export interface XmCheckResult {
  outcome: XmCheckOutcome;
  accountId: string | null;
  code: string | null;
  /** What XM said about the ID: true = under this academy, null = not asked. */
  xmMatched: boolean | null;
  /** Another student in this academy with the same ID. */
  usedBy: { applicationId: string; name: string; email: string | null; status: string } | null;
  connectionId: string | null;
}

export interface XmConnection {
  id: string;
  partnerCode: string;
  credentials: Record<string, string>;
  publicConfig: Record<string, unknown>;
}

type Admin = SupabaseClient;

export function normalizeXmId(value: string | null | undefined) {
  // Students sometimes type the ID as "#391693107" (how XM shows it), so drop
  // the leading "#" and any spaces before checking it.
  const id = String(value ?? "").replace(/\s+/g, "").replace(/^#+/, "");
  return /^[A-Za-z0-9-]{3,40}$/.test(id) ? id : null;
}

/** The academy's active XM API connection with its credentials, or null. */
export async function loadXmConnection(
  admin: Admin,
  traderId: string,
): Promise<XmConnection | null> {
  const { data: connections } = await admin
    .from("trader_broker_accounts")
    .select(
      "id,partner_code,vault_secret_id,public_config,verification_method,broker:brokers!inner(adapter_key,is_active)",
    )
    .eq("trader_id", traderId)
    .eq("is_active", true)
    .eq("verification_method", "api")
    .order("created_at");

  const connection = (connections ?? []).find((row) => {
    const broker = Array.isArray(row.broker) ? row.broker[0] : row.broker;
    return broker?.adapter_key === XM_ADAPTER_KEY && broker?.is_active !== false;
  });
  if (!connection?.vault_secret_id) return null;

  const { data: secret, error } = await admin.rpc("read_broker_vault_secret", {
    target_secret_id: connection.vault_secret_id,
  });
  if (error || typeof secret !== "string" || !secret.trim()) return null;

  try {
    return {
      id: connection.id,
      partnerCode: connection.partner_code ?? "",
      credentials: JSON.parse(secret),
      publicConfig: (connection.public_config as Record<string, unknown>) ?? {},
    };
  } catch {
    return null;
  }
}

/** Another application in this academy that already uses this ID. */
export async function findIdInUse(
  admin: Admin,
  params: { traderId: string; accountId: string; excludeApplicationId: string },
) {
  const { data: rows } = await admin
    .from("student_applications")
    .select("id,status,full_name,student_user_id,trading_account_number,broker_account_identifier")
    .eq("trader_id", params.traderId)
    .neq("id", params.excludeApplicationId)
    .or(
      // Match the ID as saved with or without the "#" XM shows in front of it.
      [params.accountId, `#${params.accountId}`]
        .flatMap((value) => [
          `trading_account_number.eq.${value}`,
          `broker_account_identifier.eq.${value}`,
        ])
        .join(","),
    )
    .order("status", { ascending: false })
    .limit(5);

  const match =
    (rows ?? []).find((row) => row.status === "verified") ?? rows?.[0] ?? null;
  if (!match) return null;

  const { data: profile } = await admin
    .from("profiles")
    .select("full_name,email")
    .eq("id", match.student_user_id)
    .maybeSingle();

  return {
    applicationId: match.id as string,
    name: (match.full_name ?? profile?.full_name ?? "Another student") as string,
    email: (profile?.email ?? null) as string | null,
    status: match.status as string,
  };
}

export async function checkXmIdForAcademy(
  admin: Admin,
  params: {
    traderId: string;
    applicationId: string;
    accountId: string | null;
    connection: XmConnection | null;
  },
): Promise<XmCheckResult> {
  const accountId = normalizeXmId(params.accountId);
  if (!accountId) {
    return {
      outcome: "no_id",
      accountId: null,
      code: null,
      xmMatched: null,
      usedBy: null,
      connectionId: null,
    };
  }

  const usedBy = await findIdInUse(admin, {
    traderId: params.traderId,
    accountId,
    excludeApplicationId: params.applicationId,
  });

  if (!params.connection) {
    return {
      outcome: usedBy ? "already_used" : "no_xm_connection",
      accountId,
      code: null,
      xmMatched: null,
      usedBy,
      connectionId: null,
    };
  }

  const result = await new XmMypartnersAdapter().verifyAffiliateAccount({
    brokerAccountIdentifier: accountId,
    partnerCode: params.connection.partnerCode,
    credentials: params.connection.credentials,
    publicConfig: params.connection.publicConfig,
  });

  // A duplicate wins over a match: two students must not share one account.
  const outcome: XmCheckOutcome = usedBy
    ? "already_used"
    : result.verified
      ? "under_academy"
      : result.code === "AFFILIATE_MISMATCH"
        ? "not_under_academy"
        : "unavailable";

  return {
    outcome,
    accountId,
    code: result.code,
    xmMatched: result.code === "AFFILIATE_MISMATCH" ? false : result.verified ? true : null,
    usedBy,
    connectionId: params.connection.id,
  };
}
