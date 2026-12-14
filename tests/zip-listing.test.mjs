import assert from "node:assert/strict";
import test from "node:test";
import { findDirectory, parseCentralDirectory } from "../lib/zip-listing.ts";

// A small zip made with Python's zipfile: a folder, a file in it, and a README.
const ZIP = Buffer.from("UEsDBBQAAAAAAGiCjl0AAAAAAAAAAAAAAAAEAAAAc3JjL1BLAwQUAAAAAABogo5dVEYzuSADAAAgAwAACwAAAHNyYy9tYWluLnB5cHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlwcmludCgxKXByaW50KDEpcHJpbnQoMSlQSwMEFAAAAAAAaIKOXawqk9gCAAAAAgAAAAkAAABSRUFETUUubWRoaVBLAQIUAxQAAAAAAGiCjl0AAAAAAAAAAAAAAAAEAAAAAAAAAAAAEAD9QQAAAABzcmMvUEsBAhQDFAAAAAAAaIKOXVRGM7kgAwAAIAMAAAsAAAAAAAAAAAAAAIABIgAAAHNyYy9tYWluLnB5UEsBAhQDFAAAAAAAaIKOXawqk9gCAAAAAgAAAAkAAAAAAAAAAAAAAIABawMAAFJFQURNRS5tZFBLBQYAAAAAAwADAKIAAACUAwAAAAA=", "base64");

test("lists the files inside a zip from its table of contents", () => {
  const view = new DataView(ZIP.buffer, ZIP.byteOffset, ZIP.byteLength);
  const dir = findDirectory(view, 0);
  assert.ok(dir);
  const directory = new DataView(ZIP.buffer, ZIP.byteOffset + dir.offset, dir.size);
  const entries = parseCentralDirectory(directory, 500);
  assert.deepEqual(entries.map((entry) => entry.name), ["src/", "src/main.py", "README.md"]);
  assert.equal(entries[0].isFolder, true);
  assert.equal(entries[1].size, 800);
  assert.equal(parseCentralDirectory(directory, 2).length, 2);
});
