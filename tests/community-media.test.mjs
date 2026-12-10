import assert from "node:assert/strict";
import test from "node:test";
import { isAcademyMediaPath, videoEmbedUrl } from "../lib/community-media.ts";

test("YouTube and Vimeo links become embed links", () => {
  assert.equal(videoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbedUrl("https://youtu.be/dQw4w9WgXcQ"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbedUrl("https://youtube.com/shorts/dQw4w9WgXcQ"), "https://www.youtube.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbedUrl("https://vimeo.com/123456789"), "https://player.vimeo.com/video/123456789");
});

test("other or unsafe links are refused", () => {
  assert.equal(videoEmbedUrl("javascript:alert(1)//youtube.com/watch?v=abcdefg"), null);
  assert.equal(videoEmbedUrl("https://evil.example/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(videoEmbedUrl("not a url"), null);
});

test("media paths must be in the academy's own folder", () => {
  const t = "cf6c1fc0-fe69-41cd-bb38-ad06fa098dfc";
  assert.equal(isAcademyMediaPath(`${t}/gallery/a.png`, t, "gallery"), true);
  assert.equal(isAcademyMediaPath(`${t}/trades/a.png`, t, "gallery"), false);
  assert.equal(isAcademyMediaPath(`other/gallery/a.png`, t, "gallery"), false);
  assert.equal(isAcademyMediaPath(`${t}/gallery/../../x`, t, "gallery"), false);
  assert.equal(isAcademyMediaPath(null, t), false);
});
