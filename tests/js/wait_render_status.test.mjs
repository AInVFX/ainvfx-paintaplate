// The Render panel's status line while Finish's passes wait for Enter (logic.renderStatus, `waiting`): what is made, then what
// Enter runs, in the sentence the status line gives as a switch turns on (logic.enterRuns), with no time left.
import test from "node:test";
import assert from "node:assert/strict";
import { enterRuns, renderStatus } from "../../web/logic.mjs";

const rows = (...r) => r.map(([cls, done, left = 60]) => ({ cls, done, left }));
const made = rows(["preview", true], ["full", true], ["finish", false, 120]); // a render made, a Finish switch turned on after it

test("Finish's passes that wait: what is made, then what Enter runs, with no time left", () => {
  assert.equal(renderStatus(made, { running: false, waiting: ["SDR to HDR"] }), "full size ready. Press Enter to run SDR to HDR.");
  assert.equal(renderStatus(made, { running: false, waiting: ["SDR to HDR", "Upscale"] }), "full size ready. Press Enter to run SDR to HDR and Upscale.");
  assert.equal(renderStatus(rows(["finish", false, 90]), { running: false, waiting: ["SDR to HDR"] }), "Press Enter to run SDR to HDR.", "the plate alone, nothing made yet");
  assert.equal(renderStatus(rows(["finish", true], ["finish", false, 170]), { running: false, waiting: ["Upscale"] }), "Press Enter to run Upscale.", "the plate alone: SDR to HDR made, Upscale waits");
  assert.equal(enterRuns(["Upscale"]), "Press Enter to run Upscale.", "the status line's sentence, as a switch turns on");
});

test("an export made before the switch gives way to what Enter runs; once Enter starts them, the line counts their time", () => {
  assert.equal(renderStatus(made, { running: false, exported: true, waiting: ["SDR to HDR"] }), "full size ready. Press Enter to run SDR to HDR.");
  assert.equal(renderStatus(made, { running: true }), "finish about 2 min left");
  assert.equal(renderStatus(made, { running: false }), "full size ready", "nothing waits: what is made, as before");
});
