import assert from "node:assert/strict";
import test from "node:test";
import {
  articleKindFor,
  parseArticleInput,
  readingMinutes,
} from "../lib/market-articles.ts";

test("trading desks keep the morning note, other academies write articles", () => {
  assert.equal(articleKindFor("bandi-shares"), "note");
  assert.equal(articleKindFor("kaisync-institution"), "article");
  assert.equal(articleKindFor("traders-confidence"), "article");
});

test("an article needs a title and a body, the summary is optional", () => {
  const input = parseArticleInput("article", {
    title: "  How to plan a website  ",
    body: "First paragraph.\n\nSecond paragraph.",
    published: "on",
  });
  assert.equal(input.title, "How to plan a website");
  assert.equal(input.summary, null);
  assert.equal(input.yesterday, null);
  assert.equal(input.published, true);
  assert.throws(() => parseArticleInput("article", { title: "Hi", body: "x" }), /title/);
  assert.throws(() => parseArticleInput("article", { title: "A good title", body: "   " }), /Write the article/);
  assert.throws(
    () => parseArticleInput("article", { title: "A good title", body: "x", summary: "s".repeat(401) }),
    /summary/,
  );
});

test("a morning note needs both yesterday and today", () => {
  const input = parseArticleInput("note", { title: "Gold update", yesterday: "Up", today: "Watching 2600" });
  assert.equal(input.body, null);
  assert.equal(input.published, false);
  assert.throws(() => parseArticleInput("note", { title: "Gold update", yesterday: "Up" }), /yesterday/);
});

test("reading time rounds to at least one minute", () => {
  assert.equal(readingMinutes(""), 1);
  assert.equal(readingMinutes("word ".repeat(600)), 3);
});
