import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { brokerAccountNoun, brokerAccountShortLabel } from "../lib/broker-label.ts";

test("account wording names the academy's own broker", () => {
  assert.equal(brokerAccountNoun(["XM Global"]), "XM client ID");
  assert.equal(brokerAccountNoun(["Apex Markets"]), "Apex Markets account number");
  assert.equal(brokerAccountNoun([]), "trading account number");
  assert.equal(brokerAccountNoun(["XM Global", "Exness"]), "trading account number");
  assert.equal(brokerAccountShortLabel(["XM Global"]), "XM ID");
  assert.equal(brokerAccountShortLabel(["Apex Markets"]), "Apex Markets account");
  assert.equal(brokerAccountShortLabel([]), "Trading account");
});

test("no screen claims an XM partnership without an XM broker", () => {
  for (const file of [
    "components/academy-join-page.tsx",
    "components/academy-login-page.tsx",
    "app/login/page.tsx",
    "components/student-registration-form.tsx",
  ]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /Partnered with XM Global/, file);
    assert.doesNotMatch(source, /your XM client ID/, file);
  }
});
