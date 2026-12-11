import assert from "node:assert/strict";
import test from "node:test";
import { safeExternalUrl, sanitizeLessonHtml } from "../lib/safe-html.ts";

test("keeps the formatting the lesson editor produces", () => {
  const html = "<h2>Pips</h2><p>A <strong>pip</strong> is <em>small</em> &amp; <u>useful</u>.</p><ul><li>One</li></ul><br>";
  assert.equal(sanitizeLessonHtml(html), html);
});

test("removes scripts, handlers and unknown tags", () => {
  assert.equal(sanitizeLessonHtml('<p onclick="steal()">Hi</p>'), "<p>Hi</p>");
  assert.equal(sanitizeLessonHtml("<script>steal()</script><p>Hi</p>"), "<p>Hi</p>");
  assert.equal(sanitizeLessonHtml('<img src=x onerror="steal()"><p>Hi</p>'), "<p>Hi</p>");
  assert.equal(sanitizeLessonHtml('<a href="javascript:steal()">Click</a>'), "Click");
  assert.equal(sanitizeLessonHtml("<svg><script>steal()</script></svg>ok"), "ok");
  assert.equal(sanitizeLessonHtml('<p title="a>b" onclick=x>t</p>'), '<p>b&quot; onclick=x&gt;t</p>');
  assert.equal(sanitizeLessonHtml("<img src=x onerror=steal()"), "&lt;img src=x onerror=steal()");
  assert.equal(sanitizeLessonHtml("<!-- x --><p>a</p>"), "&lt;!-- x --&gt;<p>a</p>");
  assert.equal(sanitizeLessonHtml(null), "");
});

test("only allows normal web links", () => {
  assert.equal(safeExternalUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(safeExternalUrl(" http://example.com "), "http://example.com/");
  assert.equal(safeExternalUrl("javascript:alert(1)"), null);
  assert.equal(safeExternalUrl("JaVaScRiPt:alert(1)"), null);
  assert.equal(safeExternalUrl("data:text/html,hi"), null);
  assert.equal(safeExternalUrl("not a url"), null);
  assert.equal(safeExternalUrl(undefined), null);
});
