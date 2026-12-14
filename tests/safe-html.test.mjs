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

test("article text keeps safe links and drops everything dangerous", async () => {
  const { sanitizeArticleHtml, htmlToPlainText } = await import("../lib/safe-html.ts");
  assert.equal(
    sanitizeArticleHtml('<p>See <a href="https://example.com/a?b=1&c=2" onclick="x()">this</a></p>'),
    '<p>See <a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow">this</a></p>',
  );
  assert.equal(sanitizeArticleHtml('<a href="javascript:alert(1)">x</a>'), "x");
  assert.equal(sanitizeArticleHtml('<a href="data:text/html,hi">x</a>'), "x");
  assert.equal(sanitizeArticleHtml('<a href="mailto:me@example.com">mail</a>'), '<a href="mailto:me@example.com" target="_blank" rel="noopener noreferrer nofollow">mail</a>');
  assert.equal(sanitizeArticleHtml('<img src=x onerror=alert(1)><script>alert(1)</script><p>ok</p>'), "<p>ok</p>");
  assert.equal(sanitizeArticleHtml('<a href="https://x.com">open'), '<a href="https://x.com/" target="_blank" rel="noopener noreferrer nofollow">open</a>');
  assert.equal(sanitizeArticleHtml('<p style="color:red" class="x">hi</p>'), "<p>hi</p>");
  assert.equal(htmlToPlainText("<h2>Title</h2><p>One &amp; two</p><ul><li>a</li></ul>"), "Title\nOne & two\na");
});
