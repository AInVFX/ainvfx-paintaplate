// Finish > Upscale's sizes: the menu's list for a plate, the size a person asks for, Custom…'s width or height, and what a
// saved scene asks for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { UPSCALE, UPSCALE_ASK, upscaleAskOf, upscaleCustom, upscaleDefault, upscaleSizes, upscaleTarget, upscaleWhy } from "../../web/logic.mjs";

test("the largest size is 3840 px on the long side, within 3840 x 2160, the aspect kept; a plate that large keeps its size", () => {
  assert.deepEqual(upscaleTarget(1920, 1080), [3840, 2160]);
  assert.deepEqual(upscaleTarget(1080, 1920), [2160, 3840]);
  assert.deepEqual(upscaleTarget(1440, 1080), [2880, 2160]); // 4:3: the short side holds it at 2160
  assert.deepEqual(upscaleTarget(2048, 858), [3840, 1608]);
  assert.deepEqual(upscaleTarget(3840, 2160), [3840, 2160]);
  assert.deepEqual(upscaleTarget(4096, 2160), [4096, 2160]);
  assert.deepEqual(upscaleTarget(1920, 1080, 2560), [2560, 1440]); // a number is a long side
});

test("a width or a height asked for keeps its px, the other side follows the plate, both even", () => {
  assert.deepEqual(upscaleTarget(1920, 1080, { side: "width", px: 2000 }), [2000, 1124]); // no multiple of 16
  assert.deepEqual(upscaleTarget(1920, 1080, { side: "height", px: 1500 }), [2666, 1500]);
  assert.deepEqual(upscaleTarget(1920, 1080, { side: "width", px: 2001 }), [2000, 1126]);
  assert.deepEqual(upscaleTarget(1920, 1080, { side: "width", px: 1280 }), [1280, 720]); // under the plate's size
  assert.deepEqual(upscaleTarget(1920, 1080, { side: "width", px: 5000 }), [3840, 2160]); // held within 3840 x 2160
});

test("the menu lists the plate's own size, then each larger one, from the smallest", () => {
  const sizes = (w, h) => upscaleSizes(w, h).map((s) => s.size);
  assert.deepEqual(sizes(1920, 1080), [[1920, 1080], [2560, 1440], [3840, 2160]]);
  assert.deepEqual(sizes(2560, 1440), [[2560, 1440], [3840, 2160]]);
  assert.deepEqual(sizes(3840, 2160), [[3840, 2160]]);
  assert.deepEqual(sizes(1440, 1080), [[1440, 1080], [2560, 1920], [2880, 2160]]);
  assert.deepEqual(sizes(384, 256), [[384, 256], [1152, 768], [2560, 1706], [3240, 2160]]); // 3 times the plate first, then 2560 and 3840 on the long side
  assert.deepEqual(sizes(960, 512), [[960, 512], [2560, 1366], [2880, 1536], [3840, 2048]]);
  for (const [w, h] of [[1920, 1080], [384, 256]]) for (const { ask, size } of upscaleSizes(w, h)) assert.deepEqual(upscaleTarget(w, h, ask), size);
});

test("the menu opens on 3 times the plate's long side, within 3840 x 2160, and lists that size", () => {
  assert.equal(UPSCALE.ratio, 3);
  const opens = (w, h) => upscaleTarget(w, h, upscaleDefault(w, h));
  assert.deepEqual(opens(384, 256), [1152, 768]);
  assert.deepEqual(opens(960, 512), [2880, 1536]);
  assert.deepEqual(opens(1280, 704), [3840, 2112]);
  assert.deepEqual(opens(1920, 1080), [3840, 2160]); // 2 times: 3840 x 2160 holds it
  assert.deepEqual(opens(1080, 1920), [2160, 3840]);
  assert.deepEqual(opens(1200, 1000), [2592, 2160]); // the short side holds it at 2160
  assert.deepEqual(opens(4096, 2160), [4096, 2160]); // a plate that large keeps its size
  for (const [w, h] of [[384, 256], [960, 512], [1280, 704], [1920, 1080], [1080, 1920], [1200, 1000], [4096, 2160]]) {
    assert.ok(upscaleSizes(w, h).some(({ size }) => size[0] === opens(w, h)[0] && size[1] === opens(w, h)[1]), `${w} x ${h}`);
  }
});

test("Custom… takes one number, the long side, from the least long side to 3840 px", () => {
  assert.deepEqual(upscaleCustom("3000", 1920, 1080), { side: "width", px: 3000 });
  assert.deepEqual(upscaleCustom(" 3000 ", 1080, 1920), { side: "height", px: 3000 }); // a portrait plate's long side is its height
  assert.deepEqual(upscaleCustom(`${UPSCALE.least}`, 1920, 1080), { side: "width", px: UPSCALE.least });
  for (const no of ["", "abc", "3000 px", "1600p", "3000 x 1700", "5000", `${UPSCALE.least - 2}`]) assert.equal(upscaleCustom(no, 1920, 1080), null, no);
  assert.deepEqual(upscaleTarget(1440, 1080, upscaleCustom("3840", 1440, 1080)), [2880, 2160]); // the short side holds a 4:3 plate at 2160
  assert.deepEqual(upscaleTarget(1920, 1080, upscaleCustom("1280", 1920, 1080)), [1280, 720]); // under the plate's size
});

test("a scene's switch: true asks for the largest size, a size is kept, anything else is off", () => {
  assert.deepEqual(upscaleAskOf(true), UPSCALE_ASK);
  assert.deepEqual(upscaleAskOf({ side: "height", px: 1600 }), { side: "height", px: 1600 });
  for (const no of [false, undefined, null, 3840, { side: "diagonal", px: 3 }, { side: "width", px: -2 }]) assert.equal(upscaleAskOf(no), false);
});

test("the row says what a size no larger than the plate does, and nothing for a larger one", () => {
  assert.equal(upscaleWhy(1920, 1080), "");
  assert.equal(upscaleWhy(3840, 2160), "At the plate's own size, SeedVR2 restores the result's detail without changing its size. Every pixel is new.");
  assert.match(upscaleWhy(1920, 1080, { side: "long", px: 1920 }), /^At the plate's own size/);
  assert.match(upscaleWhy(1920, 1080, { side: "width", px: 1280 }), /^This size is smaller than the plate, so the frames come out smaller/);
});

test("the plate and the layer are upscaled, then composited, for Paint and Clean, on SDR to HDR's set as on the plate-size one; Light and the plate alone are upscaled alone", async () => {
  const { upscaleKeeps } = await import("../../web/logic.mjs");
  assert.equal(upscaleKeeps(["paint"]), true); // Paint
  assert.equal(upscaleKeeps(["erase", "paint"]), true); // Clean and Paint
  assert.equal(upscaleKeeps(["light"]), false); // Light: its export writes no matte
  assert.equal(upscaleKeeps([]), false); // the plate alone
});
