import assert from "node:assert/strict";
import test from "node:test";
import { applyReaction, mentionsStillInText } from "../lib/community-types.ts";

test("reacting adds, swaps and removes one reaction per person", () => {
  const empty = { total: 0, counts: {}, mine: null };
  const liked = applyReaction(empty, "👍");
  assert.deepEqual(liked, { total: 1, counts: { "👍": 1 }, mine: "👍" });
  const swapped = applyReaction({ total: 3, counts: { "👍": 2, "🔥": 1 }, mine: "👍" }, "🔥");
  assert.deepEqual(swapped, { total: 3, counts: { "👍": 1, "🔥": 2 }, mine: "🔥" });
  const removed = applyReaction(liked, null);
  assert.deepEqual(removed, { total: 0, counts: {}, mine: null });
});

test("only mentions still in the text are sent", () => {
  const picked = [
    { id: "a", name: "Thandi M" },
    { id: "b", name: "Sam" },
  ];
  assert.deepEqual(mentionsStillInText("Nice one @Thandi M!", picked), ["a"]);
  assert.deepEqual(mentionsStillInText("no mentions", picked), []);
});
