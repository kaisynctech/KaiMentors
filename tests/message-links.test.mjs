import assert from "node:assert/strict";
import test from "node:test";
import { extractLinks, splitByLinks } from "../lib/message-links.ts";

test("finds http, https and www links and drops trailing punctuation", () => {
  const links = extractLinks(
    "Read https://example.com/plan. Also www.tradingview.com/chart, ok?",
  );
  assert.deepEqual(
    links.map((link) => link.url),
    ["https://example.com/plan", "https://www.tradingview.com/chart"],
  );
  assert.equal(links[1].host, "tradingview.com");
});

test("never turns unsafe schemes or plain words into links", () => {
  assert.deepEqual(extractLinks("javascript:alert(1) data:text/html,x hello"), []);
  assert.deepEqual(extractLinks("https://localhost"), []);
});

test("splits message text around links and keeps all the text", () => {
  const text = "See https://a.co/x now";
  const parts = splitByLinks(text);
  assert.equal(parts.map((part) => part.text).join(""), text);
  assert.deepEqual(parts[1], { text: "https://a.co/x", url: "https://a.co/x" });
});
