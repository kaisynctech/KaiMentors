import assert from "node:assert/strict";
import test from "node:test";
import {
  currencyFromAccountType,
  matchXmActivity,
  parseCsv,
  parseXmEetDate,
  parseXmReport,
} from "../lib/xm-reports.ts";

// Synthetic rows in XM's export layout. No real client data.
const TRADER_LIST = [
  "Client ID,MT4/MT5 ID,Trading Platform,Schema,Account Type,Signup Time (EET),Verified,Activation Time (EET),Qualification Date,Country,Campaign,Partner Code,Trader Brand,Referral Url,Trader Balance,Traders Rebate Plan,CPA Comm.,Mobile App,TNCR,Traders Club Status,Tag,Click Time (EET),Social Trading Type",
  '1000001,2000001,MT5,Lot Rebate,Standard - ZAR,11/11/2026 03:37:57,Y,11/11/2026 03:41:04,N/A,South Africa,Default Trader Campaign,TESTCODE,XM Global,,"1,617.05",Default,-,N,N,Bronze,,-,',
  "1000001,2000002,MT5,Lot Rebate,Standard - USD,11/11/2026 03:40:00,Y,-,N/A,South Africa,Default Trader Campaign,TESTCODE,XM Global,,20.5,Default,-,N,N,Bronze,,-,",
  "1000002,2000003,MT5,Lot Rebate,Micro - ZAR,04/11/2026 14:18:24,N,-,N/A,Lesotho,Default Trader Campaign,,XM Global,https://l.facebook.com,0,Default,-,N,N,Bronze,,04/11/2026 14:18:24,",
].join("\r\n");

const LOT_REBATE = [
  "Campaigns,Campaign Type,Traders Rebate Plan,Client ID,Trader ID,Account Type,Lots,Lot Rebate,Traders Rebate Comm.,Campaign Rebate Comm.,Affiliate Comm.,Total Comm.",
  "Default Trader Campaign,,Default,1000001,2000001,Standard - ZAR,0.72170,11.33441,0.00000,0.00000,11.33441,11.33441",
  "University tour,CR,Default,1000003,2000009,Standard - USD,0.07000,1.40000,0.00000,0.70000,0.70000,1.40000",
  "Total,,,,,,0.79170,12.73441,0.00000,0.70000,12.03441,12.73441",
].join("\n");

test("parseCsv handles quoted commas and CRLF", () => {
  assert.deepEqual(parseCsv('a,"b,c",d\r\n1,"x ""y""",3\r\n'), [
    ["a", "b,c", "d"],
    ["1", 'x "y"', "3"],
  ]);
});

test("currency comes from the account type", () => {
  assert.equal(currencyFromAccountType("Ultra Low Standard - USD"), "USD");
  assert.equal(currencyFromAccountType("Standard"), null);
});

test("EET dates convert to UTC with EU summer time", () => {
  assert.equal(parseXmEetDate("11/11/2026 03:37:57"), "2026-11-11T01:37:57.000Z");
  assert.equal(parseXmEetDate("15/07/2026 12:00:00"), "2026-07-15T09:00:00.000Z");
  assert.equal(parseXmEetDate("-"), null);
});

test("trader list parses balances, verification and activation", () => {
  const report = parseXmReport(TRADER_LIST);
  assert.equal(report.reportType, "trader_list");
  assert.equal(report.rows.length, 3);
  const first = report.rows[0];
  assert.equal(first.balance, 1617.05);
  assert.equal(first.currency, "ZAR");
  assert.equal(first.xmVerified, true);
  assert.equal(first.partnerCode, "TESTCODE");
  assert.equal(report.rows[1].activatedAt, null);
  assert.equal(report.rows[2].partnerCode, null);
});

test("lot rebate report skips the total row", () => {
  const report = parseXmReport(LOT_REBATE);
  assert.equal(report.reportType, "lot_rebate");
  assert.equal(report.rows.length, 2);
  assert.equal(report.skippedRows, 1);
  assert.equal(report.rows[0].lots, 0.7217);
  assert.equal(report.rows[0].commission, 11.33441);
});

test("an unrelated CSV is rejected", () => {
  assert.throws(() => parseXmReport("Name,Email\nA,b@example.com"), /doesn't look like an XM/);
});

test("matching finds all accounts under the student's XM client ID", () => {
  const traderList = parseXmReport(TRADER_LIST).rows;
  const lotRebate = parseXmReport(LOT_REBATE).rows;
  const { students, unclaimedClientIds } = matchXmActivity(
    [
      // Verified with one account number; has a second account under the same client.
      { studentUserId: "s1", verificationIds: ["2000001"], extraAccountIds: ["2000002", "2000003", "2999999"] },
      // Verified with an ID that appears in no report.
      { studentUserId: "s2", verificationIds: ["5555555"], extraAccountIds: [] },
    ],
    traderList,
    lotRebate,
  );
  const s1 = students[0];
  assert.equal(s1.clientId, "1000001");
  assert.deepEqual(s1.accounts.map((a) => a.accountId), ["2000001", "2000002"]);
  assert.deepEqual(s1.balanceByCurrency, { USD: 20.5, ZAR: 1617.05 });
  assert.equal(s1.totalLots, 0.7217);
  assert.equal(s1.funded, true);
  assert.equal(s1.traded, true);
  assert.deepEqual(s1.extraAccounts, [
    { accountId: "2000002", state: "linked" },
    { accountId: "2000003", state: "other_profile" },
    { accountId: "2999999", state: "not_in_reports" },
  ]);

  const s2 = students[1];
  assert.equal(s2.clientId, null);
  assert.equal(s2.accounts.length, 0);
  assert.equal(s2.funded, null);

  assert.deepEqual(unclaimedClientIds, ["1000002", "1000003"]);
});

test("a client ID given at verification also matches", () => {
  const traderList = parseXmReport(TRADER_LIST).rows;
  const { students } = matchXmActivity(
    [{ studentUserId: "s1", verificationIds: ["1000002"], extraAccountIds: [] }],
    traderList,
    [],
  );
  assert.equal(students[0].clientId, "1000002");
  assert.equal(students[0].funded, false);
  assert.equal(students[0].traded, false);
});
