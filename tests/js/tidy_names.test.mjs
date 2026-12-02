// A typed path's last part, cut at either separator (logic.lastPart): the name on the opening screen and the log's file
// name show the file's name for a path typed on Windows too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastPart } from "../../web/logic.mjs";

test("a typed path's last part, with either separator", () => {
  assert.equal(lastPart("/data/plates/shot010.mov"), "shot010.mov");
  assert.equal(lastPart("D:\\plates\\shot010\\shot010.1001.exr"), "shot010.1001.exr");
  assert.equal(lastPart("D:\\plates/mixed\\desk.mp4"), "desk.mp4");
  assert.equal(lastPart("plates/desk.mp4"), "desk.mp4");
  assert.equal(lastPart("desk.mp4"), "desk.mp4");
});

test("a folder's path ends on its folder's name, with or without a separator at its end", () => {
  assert.equal(lastPart("D:\\plates\\shot010\\"), "shot010");
  assert.equal(lastPart("/data/plates/shot010/"), "shot010");
});

test("no path gives an empty name", () => {
  assert.equal(lastPart(undefined), "");
  assert.equal(lastPart(""), "");
});
