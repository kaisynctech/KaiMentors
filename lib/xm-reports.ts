// Parsing and matching for the two XM partner dashboard reports.
//
// XM's partner API only confirms that an account sits under a partner code.
// Balances, funding and trading activity are only in two CSV exports:
//   - Trader list:        one row per trading account, with balance and status.
//   - Lot rebate report:  one row per trading account, with lots and commission
//                         for the date range the partner picked.
// Neither has names or emails. A row is tied to a student only through the XM
// number the student entered in the portal (a trading account or a client ID).
//
// Pure functions only: no I/O, so they run in node tests as well as in routes.

export type XmReportType = "trader_list" | "lot_rebate";

export interface XmReportRow {
  clientId: string;
  accountId: string;
  partnerCode: string | null;
  campaign: string | null;
  accountType: string | null;
  currency: string | null;
  country: string | null;
  xmVerified: boolean | null;
  signupAt: string | null;
  activatedAt: string | null;
  balance: number | null;
  lots: number | null;
  commission: number | null;
}

export interface ParsedXmReport {
  reportType: XmReportType;
  rows: XmReportRow[];
  skippedRows: number;
}

export const XM_REPORT_MAX_BYTES = 5 * 1024 * 1024;
export const XM_REPORT_MAX_ROWS = 50_000;

const ACCOUNT_ID = /^[0-9]{1,32}$/;

/** RFC 4180 CSV: quoted fields, escaped quotes, commas and newlines in quotes. */
export function parseCsv(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

const TRADER_LIST_HEADERS = ["Client ID", "MT4/MT5 ID", "Trader Balance"];
const LOT_REBATE_HEADERS = ["Client ID", "Trader ID", "Lots", "Total Comm."];

export function detectXmReportType(header: string[]): XmReportType | null {
  const names = new Set(header.map((h) => h.trim()));
  if (TRADER_LIST_HEADERS.every((h) => names.has(h))) return "trader_list";
  if (LOT_REBATE_HEADERS.every((h) => names.has(h))) return "lot_rebate";
  return null;
}

function clean(value: string | undefined): string | null {
  const v = (value ?? "").trim();
  if (v === "" || v === "-" || v.toUpperCase() === "N/A") return null;
  return v;
}

export function parseXmNumber(value: string | undefined): number | null {
  const v = clean(value);
  if (v === null) return null;
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** "Standard - ZAR" → "ZAR". */
export function currencyFromAccountType(accountType: string | null): string | null {
  const match = accountType?.match(/-\s*([A-Z]{3})\s*$/);
  return match ? match[1] : null;
}

function lastSundayUtc(year: number, monthIndex: number): number {
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0));
  return lastDay.getUTCDate() - lastDay.getUTCDay();
}

/**
 * XM labels its report times "EET". Eastern European Time is UTC+2, and
 * UTC+3 during EU summer time (last Sunday of March to last Sunday of October,
 * changing at 01:00 UTC). Input is "dd/mm/yyyy HH:MM:SS"; output is ISO UTC.
 */
export function parseXmEetDate(value: string | undefined): string | null {
  const v = clean(value);
  if (v === null) return null;
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [, dd, mm, yyyy, hh = "00", mi = "00", ss = "00"] = m;
  const year = Number(yyyy);
  const month = Number(mm) - 1;
  const day = Number(dd);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const asUtc = Date.UTC(year, month, day, Number(hh), Number(mi), Number(ss));
  const summerStart = Date.UTC(year, 2, lastSundayUtc(year, 2), 1);
  const summerEnd = Date.UTC(year, 9, lastSundayUtc(year, 9), 1);
  const offsetHours = asUtc - 3 * 3600_000 >= summerStart && asUtc - 3 * 3600_000 < summerEnd ? 3 : 2;
  return new Date(asUtc - offsetHours * 3600_000).toISOString();
}

function yesNo(value: string | undefined): boolean | null {
  const v = clean(value)?.toUpperCase();
  if (v === "Y") return true;
  if (v === "N") return false;
  return null;
}

export function parseXmReport(text: string): ParsedXmReport {
  const table = parseCsv(text);
  if (table.length === 0) throw new Error("The file is empty.");
  const header = table[0].map((h) => h.trim());
  const reportType = detectXmReportType(header);
  if (!reportType) {
    throw new Error(
      "This doesn't look like an XM trader list or lot rebate report. Export the report as CSV from the XM partner dashboard and upload it unchanged.",
    );
  }
  if (table.length - 1 > XM_REPORT_MAX_ROWS) {
    throw new Error(`The file has more than ${XM_REPORT_MAX_ROWS.toLocaleString("en-ZA")} rows.`);
  }
  const col = (name: string) => header.indexOf(name);
  const at = (r: string[], name: string) => {
    const i = col(name);
    return i >= 0 ? r[i] : undefined;
  };

  const rows: XmReportRow[] = [];
  let skippedRows = 0;

  for (const r of table.slice(1)) {
    const clientId = clean(at(r, "Client ID"));
    const accountId = clean(at(r, reportType === "trader_list" ? "MT4/MT5 ID" : "Trader ID"));
    if (!clientId || !accountId || !ACCOUNT_ID.test(clientId) || !ACCOUNT_ID.test(accountId)) {
      // The rebate report ends with a "Total" row; it and any malformed row are skipped.
      skippedRows += 1;
      continue;
    }
    const accountType = clean(at(r, "Account Type"));
    if (reportType === "trader_list") {
      rows.push({
        clientId,
        accountId,
        partnerCode: clean(at(r, "Partner Code")),
        campaign: clean(at(r, "Campaign")),
        accountType,
        currency: currencyFromAccountType(accountType),
        country: clean(at(r, "Country")),
        xmVerified: yesNo(at(r, "Verified")),
        signupAt: parseXmEetDate(at(r, "Signup Time (EET)")),
        activatedAt: parseXmEetDate(at(r, "Activation Time (EET)")),
        balance: parseXmNumber(at(r, "Trader Balance")),
        lots: null,
        commission: null,
      });
    } else {
      rows.push({
        clientId,
        accountId,
        partnerCode: null,
        campaign: clean(at(r, "Campaigns")),
        accountType,
        currency: currencyFromAccountType(accountType),
        country: null,
        xmVerified: null,
        signupAt: null,
        activatedAt: null,
        balance: null,
        lots: parseXmNumber(at(r, "Lots")),
        commission: parseXmNumber(at(r, "Total Comm.")),
      });
    }
  }

  if (rows.length === 0) throw new Error("No account rows were found in the file.");
  return { reportType, rows, skippedRows };
}

// ---------------------------------------------------------------------------
// Matching

export interface XmStudentInput {
  studentUserId: string;
  /** IDs the student gave at verification: account number and/or client ID. */
  verificationIds: string[];
  /** Extra account numbers the student linked in the portal. */
  extraAccountIds: string[];
}

export type ExtraAccountState = "linked" | "other_profile" | "not_in_reports";

export interface XmAccountActivity {
  accountId: string;
  accountType: string | null;
  currency: string | null;
  balance: number | null;
  xmVerified: boolean | null;
  activatedAt: string | null;
  lots: number | null;
  commission: number | null;
  inTraderList: boolean;
  inLotRebate: boolean;
}

export interface XmStudentActivity {
  studentUserId: string;
  clientId: string | null;
  accounts: XmAccountActivity[];
  balanceByCurrency: Record<string, number>;
  totalLots: number;
  /** null when no trader list row places this student (funding unknown). */
  funded: boolean | null;
  traded: boolean;
  extraAccounts: Array<{ accountId: string; state: ExtraAccountState }>;
}

export function normalizeXmId(value: string | null | undefined): string | null {
  const v = (value ?? "").replace(/\s+/g, "");
  return ACCOUNT_ID.test(v) ? v : null;
}

export function matchXmActivity(
  students: XmStudentInput[],
  traderList: XmReportRow[],
  lotRebate: XmReportRow[],
): { students: XmStudentActivity[]; unclaimedClientIds: string[] } {
  const clientByAccount = new Map<string, string>();
  const clientIds = new Set<string>();
  for (const row of [...traderList, ...lotRebate]) {
    clientByAccount.set(row.accountId, row.clientId);
    clientIds.add(row.clientId);
  }

  const claimed = new Set<string>();
  const result: XmStudentActivity[] = students.map((student) => {
    let clientId: string | null = null;
    for (const raw of student.verificationIds) {
      const id = normalizeXmId(raw);
      if (!id) continue;
      clientId = clientByAccount.get(id) ?? (clientIds.has(id) ? id : null);
      if (clientId) break;
    }
    // A student whose verification ID isn't in either report can't be placed.
    if (clientId) claimed.add(clientId);

    const accountsById = new Map<string, XmAccountActivity>();
    const blank = (accountId: string): XmAccountActivity => ({
      accountId,
      accountType: null,
      currency: null,
      balance: null,
      xmVerified: null,
      activatedAt: null,
      lots: null,
      commission: null,
      inTraderList: false,
      inLotRebate: false,
    });
    if (clientId) {
      for (const row of traderList) {
        if (row.clientId !== clientId) continue;
        const a = accountsById.get(row.accountId) ?? blank(row.accountId);
        a.accountType = row.accountType;
        a.currency = row.currency;
        a.balance = row.balance;
        a.xmVerified = row.xmVerified;
        a.activatedAt = row.activatedAt;
        a.inTraderList = true;
        accountsById.set(row.accountId, a);
      }
      for (const row of lotRebate) {
        if (row.clientId !== clientId) continue;
        const a = accountsById.get(row.accountId) ?? blank(row.accountId);
        a.accountType ??= row.accountType;
        a.currency ??= row.currency;
        a.lots = (a.lots ?? 0) + (row.lots ?? 0);
        a.commission = (a.commission ?? 0) + (row.commission ?? 0);
        a.inLotRebate = true;
        accountsById.set(row.accountId, a);
      }
    }

    const extraAccounts = student.extraAccountIds.flatMap((raw) => {
      const accountId = normalizeXmId(raw);
      if (!accountId) return [];
      const owner = clientByAccount.get(accountId);
      const state: ExtraAccountState = !owner
        ? "not_in_reports"
        : owner === clientId
          ? "linked"
          : "other_profile";
      return [{ accountId, state }];
    });

    const accounts = [...accountsById.values()].sort((a, b) => a.accountId.localeCompare(b.accountId));
    const balanceByCurrency: Record<string, number> = {};
    let totalLots = 0;
    for (const a of accounts) {
      if (a.balance !== null && a.currency) {
        balanceByCurrency[a.currency] = round2((balanceByCurrency[a.currency] ?? 0) + a.balance);
      }
      totalLots += a.lots ?? 0;
    }

    return {
      studentUserId: student.studentUserId,
      clientId,
      accounts,
      balanceByCurrency,
      totalLots: Math.round(totalLots * 100_000) / 100_000,
      // Trading proves funding. Otherwise only the trader list can say.
      funded:
        totalLots > 0 || accounts.some((a) => a.activatedAt !== null || (a.balance ?? 0) > 0)
          ? true
          : accounts.some((a) => a.inTraderList)
            ? false
            : null,
      traded: totalLots > 0,
      extraAccounts,
    };
  });

  const unclaimedClientIds = [...clientIds].filter((id) => !claimed.has(id)).sort();
  return { students: result, unclaimedClientIds };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
