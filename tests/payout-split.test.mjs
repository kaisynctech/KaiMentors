import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAccountNumber, platformFeeCents, routeCharge } from "../lib/payout-split.ts";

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
    routeCharge({ mode: "subaccount", subaccount_code: "ACCT_abc", platform_fee_percent: "7.00" }, 10000),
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
