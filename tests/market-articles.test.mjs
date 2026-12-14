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

test("article files must sit directly in this academy's folder", async () => {
  const { isArticleMediaPath } = await import("../lib/market-articles.ts");
  const ksi = "f5184d50-5d96-42b6-91ca-4ccfa0c91afa";
  const other = "c2818620-067e-4d4a-9296-41e616215b4e";
  assert.equal(isArticleMediaPath(ksi, `${ksi}/abc-photo.jpg`), true);
  assert.equal(isArticleMediaPath(ksi, `${other}/abc-photo.jpg`), false);
  assert.equal(isArticleMediaPath(ksi, `${ksi}/../${other}/x.jpg`), false);
  assert.equal(isArticleMediaPath(ksi, `${ksi}/sub/x.jpg`), false);
  assert.equal(isArticleMediaPath(ksi, `${ksi}/`), false);
  assert.equal(isArticleMediaPath(ksi, null), false);
});

test("article links are made from the title", async () => {
  const { slugifyTitle, isArticleSlug } = await import("../lib/market-articles.ts");
  assert.equal(slugifyTitle("5 Things to check before you launch a website!"), "5-things-to-check-before-you-launch-a-website");
  assert.equal(slugifyTitle("Café résumé"), "cafe-resume");
  assert.equal(slugifyTitle("!!!"), "article");
  assert.equal(isArticleSlug("cafe-resume"), true);
  assert.equal(isArticleSlug("../etc"), false);
});

test("scheduled articles are not live until their time", async () => {
  const { articleStatus } = await import("../lib/market-articles.ts");
  const now = new Date("2026-12-14T12:00:00Z");
  assert.equal(articleStatus({ published: false, published_at: null }, now), "draft");
  assert.equal(articleStatus({ published: true, published_at: "2026-12-15T08:00:00Z" }, now), "scheduled");
  assert.equal(articleStatus({ published: true, published_at: "2026-12-14T08:00:00Z" }, now), "published");
});

test("only pictures, videos and PDFs can be uploaded into articles", async () => {
  const { resolveArticleMediaType } = await import("../lib/market-articles.ts");
  assert.equal(resolveArticleMediaType({ name: "a.png", type: "image/png" }), "image/png");
  assert.equal(resolveArticleMediaType({ name: "clip.MOV", type: "" }), "video/quicktime");
  assert.equal(resolveArticleMediaType({ name: "notes.pdf", type: "" }), "application/pdf");
  assert.equal(resolveArticleMediaType({ name: "page.html", type: "text/html" }), null);
  assert.equal(resolveArticleMediaType({ name: "x.svg", type: "image/svg+xml" }), null);
});
