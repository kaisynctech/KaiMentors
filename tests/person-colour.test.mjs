import assert from "node:assert/strict";
import test from "node:test";
import { personColour } from "../lib/person-colour.ts";

test("the same person always gets the same colour", () => {
  const id = "ccf395c2-338a-4d3b-aea4-974d13f992a0";
  assert.equal(personColour(id), personColour(id));
  assert.match(personColour(id), /^#[0-9a-f]{6}$/);
});

test("different people usually get different colours", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `user-${i}`);
  assert.ok(new Set(ids.map(personColour)).size >= 8);
});

test("no id falls back to grey", () => {
  assert.equal(personColour(null), "#6b7280");
});
