import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  acceptList,
  attachmentKind,
  isKindAllowed,
  messageErrorText,
  normalizeMimeType,
} from "../lib/message-attachments.ts";

const open = { allowPhotosVideos: true, allowDocuments: true, allowVoiceNotes: true };
const closed = { allowPhotosVideos: false, allowDocuments: false, allowVoiceNotes: false };

test("recorded voice notes and common files map to the right kind", () => {
  assert.equal(normalizeMimeType("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(attachmentKind("audio/webm;codecs=opus"), "audio");
  assert.equal(attachmentKind("video/quicktime"), "video");
  assert.equal(attachmentKind("image/jpeg"), "image");
  assert.equal(
    attachmentKind(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ),
    "document",
  );
  assert.equal(normalizeMimeType("", "notes.docx"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(attachmentKind("text/html"), null);
  assert.equal(attachmentKind("image/svg+xml"), null);
});

test("group permissions apply to students, never to mentors", () => {
  assert.equal(isKindAllowed("video", closed, false), false);
  assert.equal(isKindAllowed("document", closed, false), false);
  assert.equal(isKindAllowed("audio", closed, false), false);
  assert.equal(isKindAllowed("video", closed, true), true);
  assert.equal(isKindAllowed("audio", open, false), true);
  assert.equal(acceptList(closed, false), "");
  assert.match(acceptList({ ...closed, allowDocuments: true }, false), /application\/pdf/);
  assert.doesNotMatch(acceptList({ ...closed, allowDocuments: true }, false), /image\//);
});

test("database refusals become plain sentences", () => {
  assert.match(messageErrorText("slow_mode"), /Slow mode/);
  assert.match(messageErrorText("voice_notes_off"), /Voice notes are switched off/);
});

test("the database and the app accept the same file types", () => {
  const sql = readFileSync(
    new URL("../supabase/migrations/20261209200000_group_chat_settings.sql", import.meta.url),
    "utf8",
  );
  const kindFn = sql.slice(sql.indexOf("message_attachment_kind"), sql.indexOf("update storage.buckets"));
  for (const mime of [
    "image/heic",
    "video/quicktime",
    "audio/webm",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ]) {
    assert.ok(attachmentKind(mime));
    assert.ok(kindFn.includes(`'${mime}'`), mime);
  }
});

test("the app and the database allow the same reaction emojis", async () => {
  const { MESSAGE_REACTIONS } = await import("../lib/message-attachments.ts");
  const sql = readFileSync(
    new URL("../supabase/migrations/20261209220000_chat_reactions_seen_by.sql", import.meta.url),
    "utf8",
  );
  for (const emoji of MESSAGE_REACTIONS) assert.ok(sql.includes(`'${emoji}'`), emoji);
});
