import assert from "node:assert/strict";
import test from "node:test";
import { addBillingPeriod, nextPeriodStart, paystackReference, formatRand } from "../lib/billing-period.ts";

test("a month later keeps the day, or the last day of a short month", () => {
  assert.equal(addBillingPeriod(new Date("2026-12-16T10:00:00Z"), "month").toISOString(), "2027-01-16T10:00:00.000Z");
  assert.equal(addBillingPeriod(new Date("2027-01-31T10:00:00Z"), "month").toISOString(), "2027-02-28T10:00:00.000Z");
  assert.equal(addBillingPeriod(new Date("2026-12-31T10:00:00Z"), "month").toISOString(), "2027-01-31T10:00:00.000Z");
});

test("a year later, 29 Feb becomes 28 Feb", () => {
  assert.equal(addBillingPeriod(new Date("2028-02-29T08:00:00Z"), "year").toISOString(), "2029-02-28T08:00:00.000Z");
  assert.equal(addBillingPeriod(new Date("2026-12-16T08:00:00Z"), "year").toISOString(), "2027-12-16T08:00:00.000Z");
});

test("a renewal continues from the current end unless it has run out", () => {
  const now = new Date("2026-12-16T00:00:00Z");
  const later = new Date("2026-12-20T00:00:00Z");
  const earlier = new Date("2026-12-10T00:00:00Z");
  assert.equal(nextPeriodStart(later, now), later);
  assert.equal(nextPeriodStart(earlier, now), now);
  assert.equal(nextPeriodStart(null, now), now);
});

test("references are unique, short and Paystack-safe", () => {
  const ref = paystackReference("first", "5bed3cf1-7058-4e4d-a265-537e843016aa", new Date(1797431915089));
  assert.match(ref, /^[A-Za-z0-9.=-]+$/);
  assert.ok(ref.length <= 100);
  assert.notEqual(ref, paystackReference("renewal", "5bed3cf1-7058-4e4d-a265-537e843016aa", new Date(1797431915089)));
});

test("rand amounts", () => {
  assert.equal(formatRand(9900), "R99");
  assert.equal(formatRand(10450), "R104.50");
});
