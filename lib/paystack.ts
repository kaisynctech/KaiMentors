import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

// Paystack API (https://paystack.com/docs/api/). Amounts are in cents (ZAR subunits).
const API_BASE = "https://api.paystack.co";

export function paystackConfigured(): boolean {
  return Boolean(process.env.PAYSTACK_SECRET_KEY);
}

function secretKey(): string {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("Paystack is not set up.");
  return key;
}

export interface PaystackAuthorization {
  authorization_code?: string;
  reusable?: boolean;
  last4?: string;
  brand?: string;
  card_type?: string;
  bank?: string;
  channel?: string;
  exp_month?: string;
  exp_year?: string;
}

export interface PaystackTransaction {
  id: number;
  status: string; // success | failed | abandoned | ongoing | pending | reversed ...
  reference: string;
  amount: number;
  currency: string;
  paid_at?: string | null;
  gateway_response?: string | null;
  fees?: number | null;
  authorization?: PaystackAuthorization | null;
  customer?: { email?: string; customer_code?: string } | null;
  metadata?: unknown;
}

interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
}

async function call<T>(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
): Promise<{ ok: boolean; httpStatus: number; message: string; data: T | null }> {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  let json: PaystackResponse<T> | null = null;
  try {
    json = (await response.json()) as PaystackResponse<T>;
  } catch {
    json = null;
  }
  return {
    ok: response.ok && Boolean(json?.status),
    httpStatus: response.status,
    message: json?.message ?? `Paystack returned ${response.status}`,
    data: json?.data ?? null,
  };
}

export interface SplitOptions {
  /** The mentor's Paystack subaccount. */
  subaccount: string;
  /** Platform share in cents, kept by the main account. */
  transactionChargeCents: number;
  bearer: "account" | "subaccount";
}

export async function initializeTransaction(input: {
  email: string;
  amountCents: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
  split?: SplitOptions | null;
}) {
  return call<{ authorization_url: string; access_code: string; reference: string }>(
    "POST",
    "/transaction/initialize",
    {
      email: input.email,
      amount: input.amountCents,
      currency: "ZAR",
      reference: input.reference,
      callback_url: input.callbackUrl,
      // Card only: renewals charge the saved card, which EFT can't give us.
      channels: ["card"],
      metadata: input.metadata,
      ...(input.split
        ? {
            subaccount: input.split.subaccount,
            transaction_charge: input.split.transactionChargeCents,
            bearer: input.split.bearer,
          }
        : {}),
    },
  );
}

export async function verifyTransaction(reference: string) {
  return call<PaystackTransaction>("GET", `/transaction/verify/${encodeURIComponent(reference)}`);
}

export async function chargeAuthorization(input: {
  authorizationCode: string;
  email: string;
  amountCents: number;
  reference: string;
  metadata: Record<string, unknown>;
  split?: SplitOptions | null;
}) {
  return call<PaystackTransaction>("POST", "/transaction/charge_authorization", {
    authorization_code: input.authorizationCode,
    email: input.email,
    amount: input.amountCents,
    currency: "ZAR",
    reference: input.reference,
    metadata: input.metadata,
    ...(input.split
      ? {
          subaccount: input.split.subaccount,
          transaction_charge: input.split.transactionChargeCents,
          bearer: input.split.bearer,
        }
      : {}),
  });
}

/** Paystack signs each webhook body with HMAC-SHA512 of the secret key. */
export function isValidWebhookSignature(rawBody: string, signature: string | null): boolean {
  if (!signature || !process.env.PAYSTACK_SECRET_KEY) return false;
  const expected = createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function cardLabel(auth: PaystackAuthorization | null | undefined): string | null {
  if (!auth?.last4) return null;
  const brand = (auth.brand || auth.card_type || "Card").trim();
  return `${brand.charAt(0).toUpperCase()}${brand.slice(1)} •••• ${auth.last4}`;
}
