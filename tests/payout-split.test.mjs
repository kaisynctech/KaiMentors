import assert from "node:assert/strict";
import test from "node:test";
import { bankChecksLeft, isSouthAfricanIdNumber, normalizeAccountNumber, normalizeCompanyRegistration, platformFeeCents, routeCharge } from "../lib/payout-split.ts";

test("7% of R100 is R7, rounded to the cent", () => {
  assert.equal(platformFeeCents(10000, 7), 700);
  assert.equal(platformFeeCents(9900, 7), 693);
  assert.equal(platformFeeCents(14999, 7), 1050);
  assert.equal(platformFeeCents(9900, 0), 0);
  assert.equal(platformFeeCents(0, 7), 0);
});

test("KaiMentors' own academy is not split", () => {
  assert.deepEqual(routeCharge({ mode: "platform", subaccount_code: null, platform_fee_percent: 0 }, 9900), { kind: "platform", feeCents: 0 });
});

test("a mentor academy is split with its subaccount", () => {
  assert.deepEqual(
    routeCharge({ mode: "subaccount", subaccount_code: "ACCT_abc", platform_fee_percent: "7.00", verification_status: "verified" }, 10000),
    { kind: "split", subaccount: "ACCT_abc", feeCents: 700 },
  );
});

test("no payout account means no card payments", () => {
  assert.deepEqual(routeCharge(null, 10000), { kind: "not_set_up" });
  assert.deepEqual(routeCharge({ mode: "subaccount", subaccount_code: null, platform_fee_percent: 7 }, 10000), { kind: "not_set_up" });
});

test("account numbers", () => {
  assert.equal(normalizeAccountNumber("6234 5678 901"), "62345678901");
  assert.equal(normalizeAccountNumber("12-34"), null);
  assert.equal(normalizeAccountNumber("abc12345"), null);
});

test("an unchecked bank account can't take payments", () => {
  for (const status of ["unverified", "pending_review", "rejected", null]) {
    assert.deepEqual(routeCharge({ mode: "subaccount", subaccount_code: "ACCT_abc", platform_fee_percent: 7, verification_status: status }, 10000), { kind: "not_set_up" });
  }
});

test("SA ID numbers use the Luhn check digit", () => {
  assert.equal(isSouthAfricanIdNumber("8001015009087"), true);
  assert.equal(isSouthAfricanIdNumber("8001015009088"), false);
  assert.equal(isSouthAfricanIdNumber("800101500908"), false);
});

test("company registration numbers", () => {
  assert.equal(normalizeCompanyRegistration(" 2015/123456/07 "), "2015/123456/07");
  assert.equal(normalizeCompanyRegistration("2015-123456-07"), null);
});

test("two free bank checks, then one per paid R10", () => {
  assert.equal(bankChecksLeft(0, 0), 2);
  assert.equal(bankChecksLeft(1, 0), 1);
  assert.equal(bankChecksLeft(2, 0), 0);
  assert.equal(bankChecksLeft(2, 1), 1);
  assert.equal(bankChecksLeft(3, 1), 0);
  assert.equal(bankChecksLeft(5, 0), 0);
});
