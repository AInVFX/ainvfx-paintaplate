// A file's folder enters the page written with "/" (web/comfy.mjs, slashed), from the history and from the job index, where
// ComfyUI on Windows writes it with "\".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadWorkflows, run, setBuild, setSalt, slashed } from "../../web/comfy.mjs";

const windows = () => ({ // a job's outputs as ComfyUI on Windows lists them
  9: { images: [{ filename: "f_00001_.exr", subfolder: "paintaplate\\ab12\\v2\\hdr\\upscale\\2560x1366\\result\\w000", type: "output" }] },
  12: { images: [{ filename: "preview_00001_.mp4", subfolder: "paintaplate\\ab12\\v2", type: "output" }], animated: [true] },
  14: { text: ["Save Plate: 1 file written to C:\\ComfyUI\\output\\paintaplate\\ab12\\v2\\export."],
    files: [{ filename: "plate_00001_.mov", subfolder: "paintaplate\\ab12\\v2\\export", type: "output" }] },
  20: { images: [{ filename: "ComfyUI_temp_00001_.png", subfolder: "", type: "temp" }] },
});

test("every folder of a job's outputs is written with /, and nothing else changes", () => {
  const out = slashed(windows());
  assert.equal(out[9].images[0].subfolder, "paintaplate/ab12/v2/hdr/upscale/2560x1366/result/w000");
  assert.equal(out[12].images[0].subfolder, "paintaplate/ab12/v2");
  assert.equal(out[14].files[0].subfolder, "paintaplate/ab12/v2/export");
  assert.equal(out[14].text[0], windows()[14].text[0]); // a line of text, not a folder
  assert.equal(out[20].images[0].subfolder, "");
  assert.equal(slashed(null), null); // the job index's answer when no job matches
});

test("a job index record written on Windows comes back with its folders written with /", async () => {
  const shot = readFileSync(new URL("../../web/workflows/shot.json", import.meta.url), "utf8");
  globalThis.fetch = async (url) => (String(url).startsWith("workflows/") ? { text: async () => shot } : { ok: true, json: async () => ({ outputs: windows() }) });
  await loadWorkflows(["shot"]);
  setBuild("b1"); setSalt("[\"plates/desk.mp4\",[],1,2]");
  const out = await run("shot", { path: "plates/desk.mp4" }).done;
  assert.equal(out[9].images[0].subfolder, "paintaplate/ab12/v2/hdr/upscale/2560x1366/result/w000");
  assert.equal(out[14].files[0].subfolder, "paintaplate/ab12/v2/export");
});
