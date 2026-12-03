// AInVFX Paint a plate: one viewer to play a plate, paint edits on its first frame and watch the edited shot.
// The page runs on the ComfyUI server that serves it. Every step is a workflow from ./workflows, run by comfy.mjs;
// pure rules live in logic.mjs (tested in Node), canvas helpers in canvas.mjs, the frame cache in frames.mjs.

import { bounds, blob, canvas, loadImage, snap, whiteOf } from "./canvas.mjs";
import { cancel, cancelQuietly, connect, forgetOutputs, getSalt, hashHex, hashing, onPost, jobsNotRun, lastJob, loadWorkflows, objectInfo, onBack, onFree, onLog, onNotice, onStop, outputFile, outputFiles, outputText, post, run, setBuild, setSalt, upload, viewUrl, WF } from "./comfy.mjs";
import { Display } from "./display.mjs";
import { DeepFrames, FrameCache, outgrows } from "./frames.mjs";
import { XRAY_SIDE, XRAY_TEXT, alphaFromHalfs, tintPixels, xrayPlan } from "./xray.mjs";
import * as colour from "./display.mjs"; // the colour tools as OpenRV's RVColor
import { modelsBehind } from "./models.mjs";
import { INSPECT_SIZE, addSampled, boxPlace, inspectorRows, pointsQuery, sourcePixel, sourcePath, wipeSide } from "./inspector.mjs";
import { editorGraph, finishGraph, fluidGraph, sceneGraph } from "./graph.mjs";
import { askedText, asksName, autoChose, autoplays, beyondDetail, blankChanges, blankDepth, blankLimits, blankSpec, browseItems, CACHE_LEAST, CACHE_MOST, caption, changedMask, colorShares, coreBox, countText, crumbs, DAB_PROFILE, dabFlow, dabsAlong, dabsBox, dark, deepLine, deepLoading, deepMovie, dependsOnChange, dimOutside, donorFor, downloadLines, drawsDeep, eraseCheck, erasePrompt, erasesPaint, escapeAction, exportFormat, exportWords, FAMILY, fileStem, FINISH, finishFolder, finishLabel, fitSize, FLUID, fluidPrompt, framePattern, freeAsk, freeName, freeNeedsRoom, fullPath, gb, graphRows, HDR_DEPTH, hdrCompSeconds, hdrFps, hidesNote, inHues, keepReason, keySlots, lastPart, leftHint, leftLines, lengthWarning, lightColor, liveEvery, logFileName, logLevel, logReport, MATTE_TIPS, matteChoices, matteKey, matteOf, matteWindow, memoryBytes, missingFileHint, missingLine, moveKey, nameRequest, nativeCause, nearestKey, nearKeys, ocioTree, outputPath, paintBoxes, paintColors, panelSize, passMovie, pickedColor, pickObjects, pictureName, plainError, plateAlone, plateKeep, PREVIEW_DEFAULT, previewCap, previewDivOf, previewSize, previewSizes, readPreview, reconcile, removedNames, renderKey, resultLine, rubDabs, sceneName, sceneV7, secs, setFolder, shadowBox, shadowOf, sharedMatte, sharedMatteLine, shotPrompt, snapKey, splitTable, stageOne, startsLoaded, statusOf, stepFamily, stepLabel, stepOrder, stopsForPreview, strokesLabel, strokeTarget, timelineClass, toolEndsEdit, upsampleRequest, UPSCALE, upscaleAskOf, upscaleChunk, upscaleChunks, upscaleCustom, upscaleDefault, upscaleKeeps, upscaleNote, upscalePass, upscaleResize, upscaleSeconds, upscaleSizes, upscaleTarget, upscaleWhy, upscaleWindow, upscaleWindows, viewerSpace, wantsHdr, workflowClasses, writerBoxes, writerSaw, X_ELEMENTS, X_LABELS, X_STAGES, xDefaults, xRows, xShown, zipFileName } from "./logic.mjs";
import { foldersIn, framesNeed, memoryProfile, remember, stageTwoGuess, startsFromPreview, stepGuess, timeId, stepLeft, stepSizeOf, timeKey } from "./logic.mjs"; // the pipeline: the memory profile, each step's estimate and its time
import { dataSpace, plateDepth, exportDone, holdsHdr, bigPlateWarning, STEP_FLOWS, resultFlows, wantsHdrFor, warmEnd, plateStem, span, doneIn, PLATE_ALONE, PLATE_UP } from "./logic.mjs";
import { awaitingPass, editList, eraserAfterKey, hiddenAbove, keyframeSlotLine, graphImageName, plateFamily, plateSpaceLine, remakeQuestion, stopHint } from "./logic.mjs";
import { replayOrder } from "./logic.mjs"; // the viewer: the order an edit's strokes replay in
import { dropRefusal, plateFile } from "./logic.mjs"; // a drop: what it may open, and why it opens nothing
import { matteShort } from "./logic.mjs"; // a paint's matte that follows its object on few of the shot's frames
import { askedSeed, editSeed, gridGrow } from "./logic.mjs"; // the tests: a seed asked for in the address, and each edit's seed from it
import { plateIdentity } from "./logic.mjs"; // the job index: the plate's identity in a key
import { CACHE_CHOICES, PlayStats, autoBudget, cacheLine, cachePlan, nearSize, sameMachine, statsLine } from "./frames.mjs"; // the viewer: one cache budget, playback statistics
import { readBack } from "./canvas.mjs"; // the viewer: a few pixels of the view, read without moving it off the GPU
import { deepStopped } from "./logic.mjs"; // the viewer: the full-precision frames' failure, in red
import { hdrAfterComposite } from "./logic.mjs"; // the render: SDR to HDR on the composite's elements, after it
import { enterRuns, renderStatus, stepClasses } from "./logic.mjs"; // the Render panel's status line, what Enter runs, and its planned steps

const $ = (q) => document.querySelector(q);
const $$ = (q) => [...document.querySelectorAll(q)];
const Q = new URLSearchParams(location.search);

// ---------- Tuning: every number that sets a size, a delay or a budget ----------
// FLUX 3 Image Klein: a quick pass at EDIT_SIDE, then a full-size pass that refines it with a light denoise
const QUICK = { steps: 16, denoise: 1, feather: 6, sigma: 3 }; // 16: the official distilled setting, 1.8 s at 768 on an RTX PRO 6000
const FULL = { steps: +Q.get("refine") || 8, denoise: 0.35, feather: 12, sigma: 6 };
const CACHE_MB = +Q.get("cache") || 0; // ?cache=<MB>, for the tests: the memory budget of the frame caches. Without it, Edit > Cache memory decides (Auto by default)
const DEEP_MB = +Q.get("deep") || 0; // ?deep=<MB>, for the tests: each full-precision cache's own budget (an image sequence in its own values, 3 MB a frame at 960 x 540). Without it, a share of the cache budget
const NATIVE_SIDE = 4096; // the long side the viewer draws a plate at, at most: the frames route's limit and the pipeline's movies'
const INSPECT_MS = 60; // the colour inspector reads at most one pixel per this many ms from /paintaplate/pixel
const DEEP_SIDE = 960; // their long side, the playback video's
const WORK_SIDE = 1920, EDIT_SIDE = 768, TRACK_SIDE = 960; // long sides: full-size edits, quick edits, SAM tracking
// the erase matte only places the erase pass's box, grown by 1/24 of the width: 640 is enough, at half the time of 960
const ERASE_TRACK_SIDE = 640;
const HDR_ON = Q.get("hdr") !== "0"; // SDR to HDR runs whenever its files and nodes are present; ?hdr=0 in the address turns it off
const HDR_FRAMES = "ACES2065-1"; // the colour space of the SDR-to-HDR frames (HDR_SPACE in tools/build_workflows.py)
const BLANK_AT_START = Q.get("blank") !== "0"; // with no plate open, a blank plate opens at start, ready for a fluid shot; ?blank=0 starts empty
const SEED_ASKED = askedSeed(Q.get("seed")); // ?seed=<whole number>, for the tests: the first new edit and every new fluid shot start from it, each next edit from the next number (logic.editSeed), so a run makes the same pictures again. Without it the page draws each seed
let editsSeeded = 0; // the new edits that took a seed from ?seed= so far
const AUTOPLAY_ON = Q.get("autoplay") !== "0"; // ?autoplay=0, for the tests: a step's result waits, paused, as it is made, so a headless browser spends no time playing while the mock renders
const INDEX_ON = Q.get("index") !== "0"; // ?index=0, for the tests: no job is taken from the job index and none is written to it, so every job runs and is timed
// The memory profile (logic.memoryProfile): the GPU decides, unless ?memory=small, medium or large in the address, or the
// name kept under paintaplate.memory, asks for one
const MEMORY_ASKED = Q.get("memory") || (() => { try { return localStorage.getItem("paintaplate.memory"); } catch { return null; } })();
const PREVIEW_DIV = 2; // the shot preview's size when no preview pass runs, which no step uses: half the working size (logic.previewSizes)
const PREVIEW_PREF = "paintaplate.preview-menu"; // the Preview menu's choice (logic.readPreview), kept for this session: a new one opens on Latent preview
let previewMode = (() => { try { return readPreview(sessionStorage.getItem(PREVIEW_PREF)) ?? PREVIEW_DEFAULT; } catch { return PREVIEW_DEFAULT; } })();
const PREFETCH_MS = 500; // quiet time after a keystroke before the prompt writer starts on the new words
const UNDO_MAX = 60; // steps kept for undo
const PAINT_GRID = 96; // cells across the frame for an erase's locked boxes and the check of its caption (logic.paintBoxes, erasesPaint)
// An edit mask grows by the frame width over this: 27 px at 1280, enough for the object's edge. At 24 an erase reaches
// what stands next to the object, and Klein sometimes takes it too (a head under an umbrella, one seed in five).
const EDIT_GROW = 48;
const PAINT_ZONE = 10; // paint may change the frame within the width over this of its strokes: room for an explosion and its glow
const ZONE_SOFT = { feather: 31, sigma: 10 }; // the zone's edge: Blur Image's largest radius and sigma
const WIPE_GRAB = 14; // CSS px on each side of the wipe line where a press moves the wipe instead of painting
const COMPOSITE_GROW = { erase: 24, other: 160 }, COMPOSITE_FEATHER = 96; // the composite's matte edge, same rule
// The paint matte also takes what the shot changed by 0.1 or more within 1/16 of the width of SAM's matte (Follow Matte):
// a flame or a car that SAM drops mid-shot stays in the composite. The matte starts from the first-frame pixels the edit
// changed by more than `seed` (0 to 255), not from the whole paint zone
const FOLLOW = { zone: 1 / 16, threshold: 0.1, seed: 24 };
const IDLE_MS = 300; // after Generate, a bypass, a removal or an undo, the render starts this soon
const RESULTS_KEPT = 8; // results kept per edit, by the strokes, words, seed and switch that made them: undo gets them back at once
const SIDE_W = 288, LOG_H = 180; // CSS px: the side panel's width and the open log's height until a divider moves them
const PANEL_LEAST = { side: 220, log: 60 }, STAGE_LEAST = { side: 320, log: 320 }; // a drag never makes them smaller
const PANEL_STEP = 16; // CSS px per arrow key on a focused divider
const LAYOUT_PREF = "paintaplate.layout"; // the dragged sizes, kept for the next session
// The light brush: soft dabs every LIGHT.spacing of their radius, which is LIGHT.spread times the brush's. One stroke adds
// at most LIGHT.flow of its colour (LIGHT.shade of darkness for a dark colour), so light builds up stroke by stroke and
// mixed colours add up to white only after a few passes, never in one stroke.
const LIGHT = { flow: 0.3, shade: 0.35, spread: 1.6, spacing: 0.25 };
const WORKFLOWS = ["ingest", "prompt", "edit", "snap", "clean", "cleanup", "shot", "matte", "comp", "review", "export", "warm", "fluid", "hdr", "hdr_comp", "upscale", "upscale_export"];
const BACKGROUND = ["clean", "shot", "matte", "comp", "hdr", "review", "export"]; // the render's job kinds: Generate and a new plate stop them
const STOPPED = ["edit", "fluid", "snap", "prefetch", ...BACKGROUND]; // the job kinds a stop ends: none of them is posted until Enter (design rule 13)
const RENDER_KINDS = [...BACKGROUND, "fluid"]; // a render step's job kinds, the fluid shot's included: a step stopped for the preview at a new size posts none
const UPSAMPLER = {}; // Black Forest Labs' system prompts for the prompt writer (upsampler.json)
const SCENE = { format: "paintaplate-scene", version: 7 }; // 3: the OCIO config, the plate's colour space by its OCIO name, the display and view; 4: the SDR-to-HDR switch, the blank plate's bit depth; 5: the switch as set, null for the plate's default; 6: the Finish menu's passes (key « deliver »), the switch gone
const OCIO_PREF = "paintaplate.ocio"; // the config, display, view and look, kept for the next session as RV keeps them
const saved = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };

const TOOLS = { p: "paint", c: "erase", l: "light" }; // the keys P, C and L; "erase" is the code's name for Clean
// The viewer's colour keys, after OpenRV's rvui.mu: exposure e, gamma y, contrast k, saturation S, hue h; channels c r g b l.
// Here P, C and L pick tools, so the channels take Shift, and exposure with them.
const COLOR_KEYS = { "Shift+e": "exposure", y: "gamma", k: "contrast", "Shift+s": "saturation", h: "hue" };
const CHANNEL_KEYS = { "Shift+c": "rgb", "Shift+r": "r", "Shift+g": "g", "Shift+b": "b", "Shift+l": "l" };
const NAME = { paint: "Paint", erase: "Clean", light: "Light", fluid: "Fluid" }; // the names a person reads: Clean removes an object, the Eraser rubs out strokes
const HINT = {
  paint: "Describe what to paint, then paint it on the frame. A fire, a wooden desk, a red umbrella",
  erase: "Optional: name what to remove, then paint over it. A red umbrella, a man in a coat",
  light: "Optional: describe the light, then paint where it comes from, in the light's colour. Sunset, neon sign",
};
const HDR_MISSING = "16-bit needs Lightricks' SDR-to-HDR IC-LoRA: ltx-2.5-22b-ic-lora-sdr-to-hdr-1.0.safetensors in models/loras and its scene embeddings in models/embeddings. Accept its licence on Hugging Face, then python get_models.py downloads both.";
const FLUID_MISSING = "Fluid shots need ainvfx-fluid.safetensors in models/loras: download it from huggingface.co/AInVFX/ainvfx-fluid (folder ltx-2.5).";
const FLUID_HINT = "Describe the fluid: smoke plume, wildfire, splashing water (the page adds ainvfxfluid)";

const S = {
  plate: null, original: null, hero: null,
  edits: [], draft: null, running: null, ids: 0, vers: 0, past: [], future: [], chain: Promise.resolve(), queued: 0,
  tool: "paint", size: 48, colors: { paint: "#000000", light: "#ffd890" }, rub: false,
  get color() { return this.colors[this.tool] ?? "#000000"; },
  frame: 0, playing: false, inPt: 0, outPt: 0, wipe: null, compare: false,
  fit: { w: 0, h: 0, x: 0, y: 0 }, zoom: { k: 1, x: 0, y: 0 },
  display: { ...colour.DISPLAY }, mode: null, scrub: null, inspect: { on: false, pt: null, page3Samples: [], busy: false, last: 0, key: null, got: null, final: null, sampling: false }, // the viewer's colour (display only), and its interactive edit as in RV
  fluidBlank: null, clip: null, fluidReady: true, // a blank plate ({ sceneName }), a copied keyframe
  upscaleReady: false, // Finish > Upscale: SeedVR2's files and core's SeedVR2 nodes are here (boot)
  upscaleAsk: null, // Finish > Upscale: the size asked for on this plate ({ side, px }, logic.upscaleTarget), from its opening 3 times its long side (logic.upscaleDefault); S.deliver.upscale holds it while the row is on
  shot: null, stage: null, run: 0, exported: null, wantDownload: null,
  ocio: { config: "", display: "", view: "", look: "", ...saved(OCIO_PREF), info: null }, // the OCIO config and the viewer's view, as in RV
  previewCap: 0, // the shot preview's long side for the plate open (logic.previewCap); 0: Off
  deliver: { hdr: false, upscale: false }, // the Finish menu's passes for this plate, under the scene's key « deliver »; hdr: the deliberate SDR to HDR of a plate that holds nothing above 1.0; upscale: false, or the size asked for (S.upscaleAsk) while Upscale is on
  heroKey: "", renders: new Map(), // set of edits -> what has been rendered for it
  erases: new Map(), // set of erases -> their matte and clean plates, for every render that has the same erases
  peek: null, // the History row picked: frame 0 shows its strokes over the edited first frame
  uploads: new Map(), live: null, vram: 0, // the live preview displayed, the GPU's memory in bytes
  uploaded: new Map(), ups: 0, wants: 0, // images uploaded by content (hash -> name), for every plate; the order renders were shown in
};

const view = $("#view"), ctx = view.getContext("2d");
const plateVid = $("#plate-video"), shotVid = $("#shot-video");
const followers = []; // videos that follow the playhead beside the plate's and the shot's: the pass compared in the wipe
const cmpVid = follower("cmp-video");
const xray = { el: $("#xray"), got: new Map() }; // the X-ray (X): its overlay, and each matte's frames in memory (xrayLoad)
let fullFrom = null; // full screen (fullScreen): the zoom it came from and the frame displayed, while the plate fills the screen alone
S.xray = false;
const fx = document.createElement("canvas"); // scratch layer for masked overlays
const HISTORY_HELP = $("#history-empty").textContent;
const FINISH_TIP = $("#finish-btn").title; // the Finish button's tooltip, written once in the page
$("#help-preview").textContent = $(".preview-note").textContent; // the Help's Preview entry is the Render panel's note
const BACK_TO_LATEST = "Click it again, or press Esc, to display the latest result"; // after a click on a finished step
$(".render-hint").textContent = `Click a finished step to display it. ${BACK_TO_LATEST}.`;
const FLUID_HELP = "A fluid shot: paint your fluid (smoke, fire, water and more) in flat colours on the first and last frames, " +
  "and every 8 frames between if you want. Ctrl+C and Ctrl+V copy a keyframe; drag its diamond to move it. Describe the fluid in " +
  "the text prompt, then press Enter.";

const quiet = (e) => { // work stopped: the status line says so, and the log too unless explained() wrote its fact
  if (e?.message === "cancelled") return;
  console.error(e);
  const text = e?.message ?? String(e);
  status(text.startsWith("Error: ") ? text : `Error: ${text}`, e?.logged ? "hint" : "");
};
const num = (e) => { const i = S.edits.indexOf(e); return (i < 0 ? S.edits.length : i) + 1; }; // an edit's number: its place in History, 1 at the bottom (a blank plate's fluid shot is 1); a draft's, the place it will take
const editName = (e) => (e.tool === "fluid" ? `Fluid shot v${e.version}` : `Edit ${num(e)}`); // as History and the log name it
const snapKeyOf = (e) => `${painted(e)}|${e.whole ? e.prompt : ""}`; // what SAM's answer depends on: the strokes, and the name when it searches by name
// An image is uploaded under the hash of its content: once per session, and under the same name in every session, so a job
// that reads it keeps its job index key when a scene opens again. Without WebCrypto (plain http) each upload has its own name.
const uploadGraphImage = async (c, edit, kind) => { // an image of the scene's ComfyUI graph: at the top of the input folder (logic.graphImageName)
  const b = await blob(c), h = (await hashHex(b)) || Date.now().toString(16);
  return upload(b, graphImageName(exportStem(), edit, kind, h), "");
};
const upName = (h) => `${h.slice(0, 32)}.png`; // an upload's name in paintaplate/up, from the hash of its content
const uploadCanvas = async (c, name) => {
  const b = await blob(c), h = await hashHex(b);
  if (!h) return upload(b, `${S.plate.id}_${++S.ups}_${name}`, `paintaplate/${S.plate.id}`);
  if (!S.uploaded.has(h)) S.uploaded.set(h, upload(b, upName(h), "paintaplate/up").catch((err) => { S.uploaded.delete(h); throw err; }));
  return S.uploaded.get(h);
};

const modelSpace = () => S.ocio.info?.model ?? "@model"; // the sRGB-encoded Rec.709 the models see, by its name in the config
const knownSpace = (name) => (name && S.ocio.info?.spaces.some((s) => s.name === name) ? name : null);
const logSpace = () => viewerSpace(S.ocio.info?.spaces.map((s) => s.name) ?? [], modelSpace()); // an image sequence's 8-bit movies: the look of its EXR frames

const folderOf = (name, out, key) => { // the folder a workflow saved its frames in, wherever an earlier session put it
  const f = outputFile(name, out, key);
  if (!f) throw new Error(`${name} saved no ${key}`);
  return `output:${f.subfolder}`;
};

// ---------- What Klein sees ----------

function editImage(e, before, size) { // what Klein sees: the strokes over the frame; an erase, the frame itself; a light, the frame with its light
  const c = snap(before, size);
  if (e.tool === "erase") return c; // told to remove the object, Klein cleans it; shown a filled hole, it draws a new object there
  if (e.tool === "light") return c; // a relight: the frame as it is; its strokes reach Klein in words (logic.lightIntent)
  c.getContext("2d").drawImage(e.paint, 0, 0, size[0], size[1]);
  return c;
}

// The prompt writer's second look at an erase with no words (prepare): the frame with every pixel outside the edit's mask,
// the strokes and the whole object, at 30% of its light (logic.dimOutside). Klein still gets the frame itself (editImage).
function dimFrame(e, before, size) {
  const c = snap(before, size), x = c.getContext("2d"), img = x.getImageData(0, 0, size[0], size[1]);
  img.data.set(dimOutside(img.data, canvasBits(maskAt(e, size), size)));
  x.putImageData(img, 0, 0);
  return c;
}

const maskAt = (e, size) => (e.tool === "light" ? snap(null, size, "#fff") : snap(e.mask, size, "#000"));

const colorsOf = (e) => e.strokes.filter((s) => s.tool !== "rub").map((s) => s.color); // eraser strokes have no colour
function paintHues(e) { // a paint's colours by name, as its strokes show them (logic.paintColors); none for another tool
  if (e.tool !== "paint" || !e.paint) return [];
  const w = 256, h = Math.max(1, Math.round((w * e.paint.height) / e.paint.width));
  return paintColors({ words: e.prompt, shares: colorShares(snap(e.paint, [w, h]).getContext("2d").getImageData(0, 0, w, h).data, [...new Set(colorsOf(e))]) });
}
const hueOf = (e) => (e.tool === "light" ? lightColor(colorsOf(e), e.color) : null); // a light's colour, by name, for the shot's prompt

// A relight's strokes as logic.lightIntent reads them: the points as fractions of the frame, the size as a fraction of its width
const lightStrokes = (e) => e.strokes.filter((s) => s.tool !== "rub")
  .map((s) => ({ color: s.color, size: s.size / S.plate.work[0], points: s.points.map(([x, y]) => [x / S.plate.work[0], y / S.plate.work[1]]) }));

function templateCaption(e) { // the page's own caption: a relight's always, another edit's when the prompt writer gives nothing back
  return caption({ tool: e.tool, words: e.prompt, bbox: bounds(e.mask), hues: paintHues(e),
    ...(e.tool === "light" ? { strokes: lightStrokes(e), aspect: S.plate.work[0] / S.plate.work[1] } : {}) });
}

function paintGrid(e) { // the painted area on a coarse grid: an erase's locked boxes, and the check of its caption
  const w = PAINT_GRID, h = Math.max(1, Math.round((w * e.mask.height) / e.mask.width));
  const d = snap(e.mask, [w, h], "#000").getContext("2d").getImageData(0, 0, w, h).data, bits = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bits[i] = d[i * 4] > 32 ? 1 : 0;
  return { bits, w, h };
}

async function captionFor(e, reference, key, kind = "edit", dimmed = false) { // the prompt writer writes the caption in the format Klein was trained on; the page keeps its boxes
  if (e.caption?.key === key) return e.caption.text;
  if (e.caption?.key === "scene") { e.caption.key = key; log(`Edit ${num(e)}: caption from the scene, used unchanged.`); return e.caption.text; }
  if (e.captioning?.key === key) { // the same request is on its way (the strokes rested, then Generate): wait for it rather than ask twice
    try { return await e.captioning.promise; } catch (err) { if (err?.message !== "cancelled" || kind !== "edit") throw err; }
  }
  const promise = writeCaption(e, reference, key, kind, dimmed);
  e.captioning = { key, promise };
  try { return await promise; } finally { if (e.captioning?.promise === promise) e.captioning = null; }
}

async function writeCaption(e, reference, key, kind, dimmed = false) {
  if (e.tool === "light") { // a relight's request is the page's own: its strokes read as intentions (logic.lightIntent), no prompt writer
    e.caption = { key, text: templateCaption(e) };
    log(`Edit ${num(e)}: relight request: ${e.caption.text}`);
    return e.caption.text;
  }
  const paint = e.tool === "erase" ? paintGrid(e) : null; // an erase locks one box per painted part, or with no words its core box
  const hues = paintHues(e), ask = upsampleRequest({ tool: e.tool, words: e.prompt, hues,
    ...writerBoxes({ tool: e.tool, words: e.prompt, parts: paint && paintBoxes(paint), core: e.editCore, bbox: bounds(e.mask) }) });
  const where = ask.locked?.length > 1 ? `boxes ${JSON.stringify(ask.locked.map((r) => r.src_bbox))}` : `box ${JSON.stringify(ask.locked?.[0]?.src_bbox ?? bounds(e.mask))}`;
  const asked = `Edit ${num(e)}: asking Klein's prompt writer${e.prompt ? ` for "${e.prompt}"` : ", with no text prompt,"}${inHues(hues)}${hues.length ? "," : ""} in ${where}${dimmed ? ", on the frame with all but the object dimmed" : ""}.`;
  if (kind !== "prefetch") log(asked); // a prefetch's request is written once its caption arrives: one the next stroke replaces writes nothing
  if (kind === "edit") status(`Edit ${num(e)}: ${NAME[e.tool]}, prompt writer running.`); // the status line names the writer while Generate waits for it; a prefetch asks it behind the strokes' own lines
  let text = "";
  try {
    const out = await run("prompt", { image: reference, request: ask.request, system: UPSAMPLER[ask.mode] }, { kind, front: true }).done;
    if (kind === "prefetch") log(asked);
    text = (outputText("prompt", out, "text") ?? "").trim();
  } catch (err) { if (err?.message === "cancelled") throw err; quiet(err); }
  let made = text ? (ask.locked ? reconcile(text, ask.locked) : text) : "";
  if (made && paint && !erasesPaint(made, ask.locked, paint)) { // it removed something the paint does not cover (such as a person beside it)
    log(`Edit ${num(e)}: prompt writer's answer refused: it removes an object outside the paint.\n  ${splitTable(made)[0]}`);
    if (asksName(e.tool, e.prompt)) { // no words, and an answer about another object: the writer looks once more, at the dimmed frame (prepare), else the object's name comes first (generate)
      e.caption = { key, text: "", others: removedNames(made, ask.locked) };
      return "";
    }
    made = "";
  }
  e.caption = { key, text: made || templateCaption(e) };
  log(`Edit ${num(e)}: ${made ? "caption from the prompt writer" : "the page's own caption"}${dimmed ? ", on the frame with all but the object dimmed" : ""}.\n  ${e.caption.text.split("\n").join("\n  ")}`); // the caption as Klein gets it, as detail lines
  return e.caption.text;
}

// ---------- Plate ----------

const machine = () => ({ ram: S.ram, profile: S.memoryProfile?.name }); // what the limit per machine reads (logic.framesFit)
const keepOf = (st) => plateKeep(st, machine()); // the frames a plate opens with: LTX 2.5's 20 s at its rate, or what this machine holds

// opts.cs: the plate's colour space (else read from the file); opts.fluid: a blank plate, opened as a fluid shot; opts.under:
// the same edits on another plate, or on the same plate in another colour space
async function openPlate(list, typed, opts = {}) {
  let fileSpace = null; // the colour space the file says it holds: the OCIO menu tells it from one the person chose
  if (!list.length && !typed) return status("Open plate: choose files, or type a path in ComfyUI's input folder.", "hint");
  const began = performance.now();
  const before = S.plate ? { state: { plate: S.plate, hero: S.hero, original: S.original, deliver: S.deliver, upscaleAsk: S.upscaleAsk }, salt: getSalt() } : null; // the plate open now comes back if this one cannot open (comeBack)
  stopEverything();
  if (!opts.under) { S.halted = false; S.viewStopped = false; S.viewEpoch++; } // another plate, or a scene: what generates stops, a stop in force ends, and what waited for it is void
  if (!opts.under) resetFinish(); // a new plate: the Finish menu's passes off; the fluid shot under the edits keeps them
  if (openCtl) { openCtl.abort(); cancel("ingest"); } // a plate still opening gives way to this one
  const ctl = (openCtl = Object.assign(new AbortController(), { before })); // Cancel on the opening screen, or Esc, aborts it (cancelOpen)
  Object.assign(S, { plate: null, hero: null, original: null }); // nothing to draw while the new plate loads
  const id = Date.now().toString(36), sub = `paintaplate/${id}`;
  let path = typed, out, cs, headroom = 1, total = null, keep = null; // total: the frames the file holds, when it holds more than open
  const name = list.length ? plateStem(list[0].name, list.length > 1) : lastPart(typed); // several files: a sequence
  opening(name, list.length > 0);
  try {
    if (list.length) {
      const total = list.reduce((a, f) => a + f.size, 0), t0 = performance.now();
      let sent = 0;
      for (const [i, f] of list.entries()) {
        await upload(f, f.name, sub, (n) => {
          const done = sent + n, rate = done / Math.max(0.1, (performance.now() - t0) / 1000);
          openStep("upload", done / total, `${list.length > 1 ? `File ${i + 1} of ${list.length}, ` : ""}${gb(done)} of ${gb(total)}`,
            rate > 0 ? (total - done) / rate : null);
        }, ctl.signal);
        sent += f.size;
      }
      path = list.length === 1 ? `${sub}/${list[0].name}` : sub;
    }
    if (ctl.signal.aborted) throw new Error("cancelled");
    openStep("read", 0, "Decoding the frames");
    const st = opts.st ?? await plateStat(path, knownSpace(opts.cs) ?? "");
    if (st.error) throw new Error(st.error); // no open without the plate's size, rate and frames: the server's own line says why
    headroom = st?.headroom ?? 1; // above 1.0 for a log encoding: an integer plate then holds SDR to HDR's values (logic.holdsHdr)
    setSalt(plateIdentity(path, st, INDEX_ON)); // the plate's identity: job index keys change when it does
    fileSpace = st?.color_space ?? null;
    cs = knownSpace(opts.cs) ?? st?.color_space ?? modelSpace(); // one colour space per plate: the viewer, the models and the export use it
    // a video plate's proxy keeps its own values at the working size, so the viewer converts it with OCIO as it does the plate
    const video = st?.kind === "video", work = st?.width ? fitSize(st.width, st.height, WORK_SIDE, 32) : null;
    keep = keepOf(st); // Load Plate reads no more: the frames after them are left out, and the log says so below
    if ((st?.frames ?? 0) > keep.frames) total = st.frames;
    const t0 = performance.now();
    const native = st?.width ? colour.nativeSize(st.width, st.height, NATIVE_SIDE) : null; // the playback proxy at the viewer's canvas size
    out = await run("ingest", { path, config: S.ocio.config, color_space: cs, max_frames: keep.frames, proxy_space: video ? cs : logSpace(),
      proxy_size: native ? Math.max(...native) : video && work ? Math.max(...work) : DEEP_SIDE, ...(native ? movieDims(...native) : {}), prefix: `${sub}/hero`, video_prefix: `${sub}/proxy` }, {
      progress: (f) => openStep(OPENING.at, f, null, f > 0.02 ? ((performance.now() - t0) / 1000) * (1 - f) / f : null),
      step: (cls) => { const k = INGEST[cls]; if (k && OPENING.order.indexOf(k) >= OPENING.order.indexOf(OPENING.at)) openStep(k, 0); } }).done;
  } catch (err) {
    if (openCtl === ctl) { // cancelOpen has emptied the page already when it stopped this opening
      openCtl = null;
      if (before) comeBack(before);
      else { $("#opening").hidden = true; $("#empty").hidden = false; for (const b of ["#play-btn", "#wipe-btn"]) $(b).disabled = true; }
    }
    throw err;
  }
  if (openCtl !== ctl) throw new Error("cancelled"); // cancelled as the ingest finished
  openCtl = null;
  openStep("load", 0);
  $("#opening").hidden = true; // the first frame shows from here; the playback video keeps arriving behind it
  const spec = JSON.parse(outputText("ingest", out, "spec"));
  const [w, h] = [spec.width, spec.height];
  const stem = plateStem(spec.kind === "video" ? spec.source : spec.first_file ?? spec.source, spec.kind === "sequence");
  S.plate = { id, path, cs, pageSpaceChosen: opts.chosen ?? (!!fileSpace && cs !== fileSpace), headroom, spec, frames: spec.frames, total: total ?? spec.frames, fps: spec.fps || 24, name: stem, deep: spec.kind !== "video", // an image sequence: read at full precision
    proxySpace: spec.kind === "video" ? cs : logSpace(), // an image sequence's proxy holds log values
    first: spec.kind === "video" ? 1 : spec.first_frame ?? 1,
    work: fitSize(w, h, WORK_SIDE, 32), prev: fitSize(w, h, EDIT_SIDE, 16),
    track: fitSize(w, h, TRACK_SIDE, 32), trackErase: fitSize(w, h, ERASE_TRACK_SIDE, 32) }; // SAM tracks at one size whatever the preview size
  if (!opts.under) S.upscaleAsk = upscaleDefault(w, h); // a new plate: Upscale's size, 3 times its long side within 3840 x 2160
  S.previewCap = Q.get("shot") === "full" ? Math.max(w, h) : previewCap(S.plate.work, previewDivOf(previewMode));
  S.plate.shot = previewSize([w, h], S.plate.work, S.previewCap || previewCap(S.plate.work, PREVIEW_DIV)); // with no preview pass, a size that no step uses
  S.original = snap(await loadImage(viewUrl(outputFile("ingest", out, "hero"))), S.plate.work);
  $("#prompt").value = "";
  Object.assign(S, { hero: S.original, running: null, live: null, halted: false, frame: 0, inPt: 0, outPt: S.plate.frames - 1, shot: null, exported: null,
    wantDownload: null, stage: null, wipe: null, heroKey: "", pass: null }); // stage: the step running ({ key, id, progress, t0 }) or null
  if (!opts.under) Object.assign(S, { edits: [], draft: null, past: [], future: [], selected: null, hover: null, peek: null, zoom: { k: 1, x: 0, y: 0 } });
  S.uploads.clear(); S.renders.clear(); S.erases.clear();
  if (!opts.under) S.fluidBlank = opts.fluid ? { sceneName: opts.fluid.sceneName ?? null } : null; // a blank plate: its fluid shot is History's first row
  if (!opts.under && opts.fluid) S.edits.push(newFluid({ ...opts.fluid, editing: true }));
  [view.width, view.height] = colour.nativeSize(S.plate.spec.width, S.plate.spec.height, NATIVE_SIDE); // the plate at its own size
  Object.assign(sharp, { plate: null, shot: null });
  view.classList.add("painting");
  plateVid.src = viewUrl(outputFile("ingest", out, "proxy"));
  S.plate.ingested = plateVid.src; // the ingest's own files: a saved scene keeps their folder (logic.foldersIn)
  shotVid.removeAttribute("src"); shotVid.load();
  for (const b of ["#play-btn", "#wipe-btn"]) $(b).disabled = false;
  const kind = spec.kind === "video" ? spec.codec : `${spec.ext.slice(1).toUpperCase()} ${spec.kind}`;
  $("#spec").textContent = `${S.plate.name}: ${kind}, ${w} x ${h}, ${Math.round(S.plate.fps * 1000) / 1000} fps, ${S.plate.total > spec.frames ? `${countText(spec.frames)} of ${countText(S.plate.total)}` : countText(spec.frames)} frames, ${cs}`;
  document.activeElement?.blur();
  S.took = {};
  $("#close-btn").hidden = false;
  if (opts.under) recompose(); // the edits' patches on the new first frame, until they are made again on it
  previewUI(); fitView(); historyUI(); timelineUI(); stagesUI(); exportUI(); render();
  // The plate's two lines in the log (design rule 12): what it is, then the sizes the page works at. What to do next is a hint, below
  const depth = opts.fluid?.depth ? { bits: opts.fluid.depth, float: false } : plateDepth(spec); // a blank plate: the depth asked for its fluid shot
  log(`Plate ${S.plate.name}: opened in ${((performance.now() - began) / 1000).toFixed(1)} s.\n  ${w} x ${h}, ${spec.frames} frame${spec.frames === 1 ? "" : "s"}, ${depth.float ? "float" : `${depth.bits}-bit`}, ${cs}${opts.cs ? "" : ", from file"}.${opts.fluid?.depth === HDR_DEPTH && S.hdrReady ? "\n  Finish: SDR to HDR on." : ""}`);
  log(`Working sizes: edits and shots at ${S.plate.work.join(" x ")}${S.previewCap ? `, shot preview at ${S.plate.shot.join(" x ")}` : ""}, tracking at ${S.plate.track.join(" x ")}.`); // an edit's quick first look gives its size in the edit's own line
  const long = opts.under || opts.fluid || !keep ? null : lengthWarning({ name: S.plate.name, total: S.plate.total, keep: { ...keep, frames: spec.frames },
    first: S.plate.first, fps: S.plate.fps, width: w, height: h, ram: S.ram });
  if (long) log(long); // frames left out: the status line shows its first line below, with the open's next step

  const gaps = spec.missing?.length ? ` ${spec.missing.length} frame${spec.missing.length > 1 ? "s are" : " is"} missing (${spec.missing.slice(0, 4).join(", ")}${spec.missing.length > 4 ? "…" : ""}): the viewer repeats the frame before.` : "";
  if (gaps) setTimeout(() => status(gaps.trim()), 50);
  const big = bigPlateWarning(spec, S.vram); // above 2K on a GPU under BIG_PLATE.vram: renders may not finish (README, GPU). status() logs it once
  if (big) setTimeout(() => status(big), 80);
  const next = "Describe the edit in the text prompt, paint it on the frame, then press Enter.", plate = S.plate;
  const opened = `${plate.name} in ${cs}${opts.cs ? "" : ", from file"} (use right-click > OCIO > Plate to change it). ${next}`;
  status(opened, "hint");
  if (long) setTimeout(() => status(`${long.split("\n")[0]} ${next}`, "hint"), 90); // after the open's own sentence, as the lines above
  if (keying()) enterFluid(); else fluidUI();
  plateVid.addEventListener("canplaythrough", () => { // the playback video is loaded. It says so only while the open's own sentence is displayed: a blank plate keeps its fluid hint
    if (S.plate !== plate || OPENING.at !== "load") return; // another plate has opened since
    OPENING.at = "done";
    if ($("#status").textContent === opened) status(`Plate ready. ${next}`, "hint");
  }, { once: true });
}

function stopEverything() {
  pause();
  clearTimeout(S.prefetchTimer); clearTimeout(idleTimer);
  for (const e of S.edits) e.token = (e.token ?? 0) + 1;
  cancel("edit", "snap", "warm", "fluid", "prefetch", ...BACKGROUND); // a plate that opens or closes stops the prefetch too
  S.running = null; // every pass stops: none runs until its next turn
}

let openCtl = null; // the plate opening now: its AbortController, until its first frame shows

// A plate that cannot open, or an opening cancelled: the plate open before it shows again as it was. openPlate clears its edits,
// renders and caches only once the new plate has opened, so its jobs go on from where they stopped, with its own job index keys.
function comeBack(before) {
  $("#opening").hidden = true;
  Object.assign(S, before.state);
  setSalt(before.salt);
  render(); finishUI(); stagesUI(); exportUI(); generateUI(); touch();
}

function cancelOpen() { // Cancel on the opening screen, or Esc: the upload and the reading stop, and the plate open before comes back
  if (!openCtl) return;
  const ctl = openCtl;
  openCtl = null;
  ctl.abort(); cancel("ingest");
  log("Opening cancelled.");
  if (!ctl.before) return closePlate("Opening cancelled. Open a plate to start."); // no plate before it: the page is empty again
  comeBack(ctl.before);
  status("Opening cancelled.", "hint");
}

// File > Close plate, the × after the plate's name, or an opening cancelled with no plate before it. Every job of the page stops, the plate's frames
// and movies leave the browser's memory, and the page is empty as at start. ComfyUI keeps its models loaded, so the next
// plate opens and edits at once, and the files made stay in its output folder for the job index.
function closePlate(message = "Plate closed: its frames left the browser's memory. Open a plate to start.") {
  if (openCtl) { openCtl.abort(); cancel("ingest"); openCtl = null; }
  const had = S.plate?.name;
  stopEverything();
  cancel(...RENDER_KINDS); S.viewEpoch++; // the render's jobs stop, and what was queued for the plate (a scene's edits) is void
  if (S.picking) pickFrame(false);
  if (S.mode) leaveMode();
  closeMenu(); dropLive(); leaveFull();
  for (const v of [plateVid, shotVid]) { v.removeAttribute("src"); v.load(); }
  for (const c of [...caches.values(), deep, deepShot]) c.reset();
  setSalt(null);
  Object.assign(S, { plate: null, hero: null, original: null, shot: null, exported: null, wantDownload: null, stage: null, running: null, live: null,
    halted: false, frame: 0, inPt: 0, outPt: 0, wipe: null, heroKey: "", edits: [], draft: null, past: [], future: [], selected: null,
    hover: null, peek: null, fluid: null, took: {}, zoom: { k: 1, x: 0, y: 0 } });
  S.uploads.clear(); S.renders.clear(); S.erases.clear();
  stroke = null;
  view.getContext("2d").clearRect(0, 0, view.width, view.height);
  view.classList.remove("painting");
  $("#opening").hidden = true; $("#empty").hidden = false; $("#close-btn").hidden = true; $("#wipe").hidden = true; $("#render").hidden = true;
  $("#spec").textContent = ""; $("#prompt").value = "";
  for (const b of ["#play-btn", "#wipe-btn"]) $(b).disabled = true;
  resetFinish(); historyUI(); exportUI(); fluidUI(); undoUI(); generateUI(); cacheUI();
  if (had) log(`Plate ${had} closed: renders stopped, frames freed.`);
  status(message);
}

S.memoryProfile = memoryProfile({ force: MEMORY_ASKED }); // until /system_stats answers: nothing loads early, and LTX works in small tiles
const ramRoom = async (name) => { // ComfyUI's free RAM and what this job's frames need, in bytes, where ComfyUI gives them; else null
  const p = S.plate, sys = p && (await fetch("/system_stats").then((r) => r.json()).catch(() => null))?.system;
  return sys?.ram_free ? { free: sys.ram_free, need: framesNeed(p.spec.width ?? p.work[0], p.spec.height ?? p.work[1], p.frames, name) } : null;
};
onFree(async (last, name) => // why ComfyUI's memory is freed before this job, or null, or { why, keep } (logic.freeAsk): speed first where there is room
  freeAsk(S.memoryProfile, last, name, S.plate && freeNeedsRoom(S.memoryProfile, last, name) ? await ramRoom(name) : null, !!S.plate));
onPost(() => { const st = S.stage; if (st && !st.posted) { st.posted = true; st.announce(); } }); // a render step says its time once it posts a job: a step the job index answers says none
onStop((kind) => (S.halted && STOPPED.includes(kind)) || (!!S.stage?.stopped && RENDER_KINDS.includes(kind))); // a stop stops everything, and a step stopped for the preview stops: a render step that was uploading its images when the stop came posts no job after it

async function warmAll() { // every model loads while the person looks at the page: the first edit and the first shot start at once
  const t0 = performance.now(), start = $("#status").textContent; // what the page said at start: the warm-up's line replaces only that
  const stats = await (await fetch("/system_stats")).json();
  S.vram = stats.devices?.[0]?.vram_total ?? 0; S.ram = stats.system?.ram_total ?? 0; // the RAM that ComfyUI may use: a cap where one is set
  S.memoryProfile = memoryProfile({ vram: S.vram, ram: S.ram, force: MEMORY_ASKED });
  log(`Memory profile: ${S.memoryProfile.name} (${S.memoryProfile.why}).\n  ${S.memoryProfile.does}.`); // the profile and the GPU, then what the page does on it
  if (!S.memoryProfile.warm.length) return; // a small GPU: no model loads before an action needs it
  // ComfyUI keeps its history in memory until it restarts: a model that a prompt in it used is still loaded
  const history = Object.values(await (await fetch("/history?max_items=200")).json());
  const used = new Set(history.flatMap((h) => Object.values(h.prompt?.[2] ?? {}).map((n) => n.class_type)));
  const tiny = await upload(await blob(snap(null, [256, 144], "#808080")), "warm.png", "paintaplate/warm");
  const mask = await upload(await blob(snap(null, [256, 144], "#000")), "warm_mask.png", "paintaplate/warm");
  const jobs = [["edit", "ReferenceMultiLatent", { base: tiny, reference: tiny, start: tiny, mask, caption: "warm up", seed: 0, steps: 1, denoise: 1,
    grow: 0, feather: 1, sigma: 1 }], ["prompt", "TextGenerate", { image: tiny, request: "Say yes.", system: "Answer with one word.", max_length: 4 }]];
  if (S.memoryProfile.warm.includes("warm")) jobs.push(["warm", "LTXVConditioning", {}]); // a large GPU only: on a smaller one LTX would push the edit models out
  let missed = 0; // jobs an opening, an edit or a close cancelled (stopEverything), or that failed: their models are not loaded
  for (const [name, cls, values] of jobs) if (!used.has(cls)) await run(name, values, { kind: "warm" }).done.catch(() => { missed += 1; }); // SAM loads in a second
  const end = warmEnd((performance.now() - t0) / 1000, missed, !S.plate && $("#status").textContent === start);
  if (end.status) told(end.text, end.next); else log(end.text);
}

// What opening a plate does, in order. Ingest's nodes tell the page which step runs.
const OPENING = { order: ["upload", "read", "convert", "first", "proxy", "load", "done"], at: "upload",
  label: { upload: "Upload the files", read: "Read the frames", convert: "Convert the colours", first: "Save the first frame",
    proxy: "Encode the playback video", load: "Load it in the browser" } };
const INGEST = { PaintAPlate_LoadPlate: "read", PaintAPlate_ColorSpace: "convert", ImageScaleToMaxDimension: "first", SaveImage: "first", PaintAPlate_SaveMovie: "proxy" };
function opening(name, uploading) {
  $("#empty").hidden = true;
  $("#opening").hidden = false;
  $("#op-title").textContent = `Opening ${name || "the plate"}`;
  OPENING.at = uploading ? "upload" : "read";
  OPENING.skip = uploading ? [] : ["upload"];
  openStep(OPENING.at, 0);
}

function openStep(id, f = 0, text = null, left = null) { // one step of opening, with a bar for it and the list of all steps
  OPENING.at = id;
  const order = OPENING.order.filter((k) => !OPENING.skip?.includes(k) && k !== "done"), i = order.indexOf(id);
  $("#op-bar").style.width = `${Math.round(((Math.max(0, i) + Math.min(1, f)) / order.length) * 100)}%`;
  $("#op-step").textContent = [text ?? OPENING.label[id] ?? "", f > 0 && f < 1 ? `${Math.round(f * 100)}%` : "", secs(left)].filter(Boolean).join(", ");
  $("#op-steps").replaceChildren(...order.map((k, j) => Object.assign(document.createElement("li"), {
    className: j < i || id === "done" ? "done" : j === i ? "now" : "", textContent: OPENING.label[k] })));
}

// ---------- Decoded frames (frames.mjs), and RV's green stripe of cached frames ----------

const playhead = () => (S.plate ? { fps: S.plate.fps, frame: S.frame, inPt: S.inPt, outPt: S.outPt } : null);
const caches = new Map([plateVid, shotVid].map((v) => [v, new FrameCache(v, { view: playhead, changed: () => cacheUI(), budget: (CACHE_MB || 512) * 1e6 })])); // until planCaches gives each its share
const deepOf = (v) => new DeepFrames(v, { view: playhead, changed: () => cacheUI(), budget: (DEEP_MB || 512) * 1e6 });
const deep = deepOf(plateVid), deepShot = deepOf(shotVid); // full precision: an image-sequence plate, and its full-size composite (the review)
const look = new Display({ onready: () => render(), onerror: (m) => log(`Error: ${m}`) }); // the viewer's OCIO, as in RV

// One memory budget for every cache of decoded frames, as RV's look-ahead cache has one (frames.mjs: autoBudget, cachePlan).
// Edit > Cache memory sets it and the next session keeps it; Auto by default. The caches of the sources displayed share it
// first, each at the size the frame is shown, so the frames between the in and out points fit and the shot plays from memory.
const CACHE_PREF = "paintaplate.cache";
S.cache = (() => { try { const v = +localStorage.getItem(CACHE_PREF); return v >= CACHE_LEAST && v <= CACHE_MOST ? v : 0; } catch { return 0; } })(); // bytes, from the list or Custom…; 0: Auto
const memoryText = (b) => (b >= 1e9 ? `${Math.round(b / 1e8) / 10} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const cacheBudget = () => (CACHE_MB ? CACHE_MB * 1e6 : S.cache || autoBudget({ host: location.hostname, profile: S.memoryProfile.name, deviceMemory: navigator.deviceMemory }));
const planned = { key: "", rest: "", budget: 0, said: "", timer: 0, fit: null, shares: null };
function planCaches() { // each cache's share and frame size, when the budget, the sources displayed or the in and out points change, or the view outgrows the frames
  const p = S.plate, fit = [S.fit.w, S.fit.h].map((v) => Math.round(v * devicePixelRatio));
  if (!p || !fit[0] || !fit[1]) return;
  if (planned.path !== p.path) Object.assign(planned, { path: p.path, key: "", rest: "", shares: null }); // another plate's file plans afresh: no frame of the last one to keep
  const budget = cacheBudget(), frames = S.outPt - S.inPt + 1, shot = !!S.shot?.url, plateOn = !shot || S.wipe !== null;
  const exact = colour.nativeSize(p.spec.width, p.spec.height, DEEP_SIDE), size = (v) => [v.videoWidth, v.videoHeight];
  const sources = [
    plateVid.videoWidth && { id: "plate", name: "Plate", cache: caches.get(plateVid), movie: size(plateVid), show: plateOn && !p.deep },
    shot && shotVid.videoWidth && { id: "shot", name: shotLabel(), cache: caches.get(shotVid), movie: size(shotVid), show: !S.shot.frames },
    p.deep && !DEEP_MB && { id: "deep", name: "Plate", kind: "EXR", cache: deep, movie: exact, show: plateOn, bytes: 6 },
    S.shot?.frames && !DEEP_MB && { id: "deepShot", name: shotLabel(), kind: "EXR", cache: deepShot, movie: exact, show: true, bytes: 6 },
  ].filter(Boolean);
  if (!sources.length) return; // no movie has loaded yet
  const rest = JSON.stringify([frames, sources.map((s) => [s.id, s.movie, s.show])]), key = JSON.stringify([budget, rest]);
  // The line names each source and its frames in memory, once per plate: a change of the step displayed alone keeps the
  // plan, and its line names that step (shotLabel); a source displayed comes first, as the plan reads them
  const say = (shares) => {
    const why = CACHE_MB ? "set in the address" : S.cache ? "Edit > Cache memory" : "Auto"; // the memory profile's line names the GPU
    const said = cacheLine(memoryText(budget), why, [...sources].sort((x, y) => Number(!!y.show) - Number(!!x.show)).map((s) => ({ name: s.name, kind: s.kind, frames, show: s.show, movie: s.movie, ...shares[s.id] })));
    if (planned.plate !== S.plate) Object.assign(planned, { plate: S.plate, saidAll: new Set() }); // each plan is said once per plate opened
    planned.named = JSON.stringify(sources.map((s) => s.name));
    if (!planned.saidAll.has(said)) { planned.saidAll.add(said); log(said); }
  };
  if (key === planned.key && !outgrows(planned.fit, fit)) { // a resize keeps the frames (frames.mjs: outgrows)
    if (planned.shares && JSON.stringify(sources.map((s) => s.name)) !== planned.named) say(planned.shares);
    return;
  }
  const fresh = key !== planned.key; // the log says what fits when the budget, the sources or the in and out points change
  // A new budget alone keeps every cache's frame size: a larger budget drops no decoded frame, a smaller one drops only
  // the frames that no longer fit. Anything else (a source, its size displayed, the in and out points) plans the sizes again.
  const keep = rest === planned.rest && budget !== planned.budget && !outgrows(planned.fit, fit) && !!planned.shares;
  const own = (s) => planned.shares?.[s.id] && [planned.shares[s.id].width, planned.shares[s.id].height]; // a cache's size in the last plan
  let shares = cachePlan({ budget, frames, fit, sources: keep ? sources.map((s) => (own(s) ? { ...s, size: own(s) } : s)) : sources });
  if (!keep) { // a size within CACHE_NEAR of a cache's own keeps its own, and its frames (frames.nearSize)
    const near = sources.map((s) => (own(s) && nearSize(own(s), [shares[s.id].width, shares[s.id].height]) ? { ...s, size: own(s) } : s));
    if (near.some((s, i) => s !== sources[i])) shares = cachePlan({ budget, frames, fit, sources: near });
  }
  Object.assign(planned, { key, rest, budget, shares, fit: keep ? planned.fit : fit });
  for (const s of sources) if (!s.show) s.cache.stopReader(); // the sources displayed read first
  for (const s of sources.sort((a, b) => Number(!!b.show) - Number(!!a.show))) s.cache.plan(shares[s.id].budget, s.bytes ? null : [shares[s.id].width, shares[s.id].height]);
  if (fresh) say(shares);
  cacheUI();
}
function planSoon() { if (!planned.timer) planned.timer = setTimeout(() => { planned.timer = 0; planCaches(); }, 300); }
// Clear unused cache waits for a plate that opens, whose folder is named once it has opened, and for a generation, whose
// files are named as it makes them: its menu item is greyed meanwhile, and a scene deleted then offers no clear
const cacheWaits = () => !!openCtl || generating();
async function clearCache() { // Edit > Clear unused cache…: what no saved scene and no plate on screen uses (cache.py), cleared on Yes
  if (cacheWaits()) return;
  const p = S.plate, keep = p ? [...foldersIn([p, [...S.renders.values()], S.edits, `paintaplate/${p.id}`]), p.path, // its folders, its plate
    ...[...S.uploaded.keys()].map((h) => `paintaplate/up/${upName(h)}`)] : []; // and this session's uploads, which its jobs may still read
  const ask1 = async (clear) => { const r = await post("/paintaplate/cache", { keep, clear }); if (!r.ok) throw new Error(await r.text()); return r.json(); };
  try {
    const found = await ask1(false);
    if (!found.files) return confirmed("No unused cache to clear.");
    if (!(await ask(`Clear ${memoryText(found.bytes)} of unused cache?`, "Yes, clear it", { enter: true, no: "No, cancel" }))) return;
    const done = await ask1(true);
    // What remembers a job's outputs forgets the files that went: the page's outputs and, with no plate, its uploads; and
    // ComfyUI's cache, which /free empties with the models, as its own Unload Models and Execution Cache does
    forgetOutputs(); if (!p) S.uploaded.clear();
    await post("/free", { unload_models: true, free_memory: true }).catch(() => {});
    confirmed(`Unused cache cleared: ${memoryText(done.bytes)}. Models unloaded.`);
  } catch (err) { told(`Error: clearing the unused cache failed (${err.message})`, "Restart ComfyUI after an update of Paint a plate."); }
}

function customCache() { // Edit > Cache memory > Custom…: a size in MB or GB; the next session keeps it
  ask("Memory for the frames the viewer keeps, in MB or GB.", "Set this size", { no: "Keep the current size", field: { value: S.cache ? memoryText(S.cache) : "", placeholder: "2 GB" } }).then((typed) => {
    if (typed === false) return;
    const bytes = memoryBytes(typed);
    if (bytes) setCache(bytes);
    else stopped(`Cache memory not changed: "${typed.trim()}" is not a size from ${memoryText(CACHE_LEAST)} to ${memoryText(CACHE_MOST)}.`, "Type a size such as 2 GB.");
  });
}
function setCache(bytes) { // Edit > Cache memory; 0 is Auto
  S.cache = bytes;
  try { localStorage.setItem(CACHE_PREF, String(bytes)); } catch { /* private browsing: the setting lasts for this session */ }
  planCaches();
  confirmed(`Cache memory: ${bytes ? memoryText(bytes) : `Auto, ${memoryText(cacheBudget())}`}.`);
}

function cacheUI() { // the green stripe along the top of the timeline: frames that draw at once
  if (cacheUI.queued) return;
  cacheUI.queued = requestAnimationFrame(() => {
    cacheUI.queued = 0;
    const c = $("#tl-cache"), p = S.plate;
    if (!p) return;
    planSoon();
    const w = (c.width = Math.max(1, Math.round(c.clientWidth * devicePixelRatio))), x = c.getContext("2d");
    c.height = 4;
    x.clearRect(0, 0, w, 4);
    const cache = caches.get(S.shot?.url ? shotVid : plateVid);
    x.fillStyle = "#4caf6a";
    let inRange = 0;
    for (const f of cache.frames.keys()) { x.fillRect(Math.floor((f / p.frames) * w), 0, Math.ceil(w / p.frames), 4); if (f >= S.inPt && f <= S.outPt) inRange++; }
    Object.assign(c.dataset, { cached: inRange, frames: S.outPt - S.inPt + 1, size: cache.size?.join("x") ?? "" }); // the frames in memory between the in and out points, and their size
  });
}

// ---------- Playback, as in RV ----------

const time = (f) => (f + 0.5) / S.plate.fps;
const clampFrame = (f) => Math.max(0, Math.min(S.plate.frames - 1, Math.round(f)));
const shotReady = () => !!S.shot?.url && shotVid.readyState >= 2;
const stale = () => !!S.shot && S.shot.key !== S.heroKey;
const master = () => (shotReady() ? shotVid : plateVid);
const players = () => [plateVid, shotVid, ...followers];
function follower(id) { // a video beside the shot's, at the playhead once loaded; a frame it reaches is drawn
  const v = shotVid.cloneNode(false);
  v.id = id; v.removeAttribute("src"); shotVid.after(v);
  v.addEventListener("seeked", () => { if (!S.playing) render(); });
  v.addEventListener("loadeddata", () => { v.currentTime = S.playing ? master().currentTime : time(S.frame); if (S.playing) v.play().catch(() => {}); });
  followers.push(v);
  return v;
}

// Playing from memory, as RV plays from its cache. When every frame between the in and out points is in memory for the
// sources the picture draws, a clock at the plate's frame rate picks the frame and the videos stay paused. Otherwise the
// videos play, and each frame they present is drawn once. A second video that follows the playhead (the pass compared
// in the wipe) keeps the videos playing; the X-ray's mattes play from memory (xrayLoad). #view names the path in data-play.
S.memory = null; // while playing: true from memory, false from the videos
S.stats = Q.get("stats") === "1"; // playback statistics: one log line for each stretch played (View > Playback statistics)
const RVFC = "requestVideoFrameCallback" in HTMLVideoElement.prototype;
const clock = { t0: 0, f0: 0 }, presented = { fresh: true, at: 0 }, watched = new Set();
let drew = false, playStats = null; // render() drew a picture; the stretch of playback being measured

function watch(v) { // each frame a playing video presents asks for one draw
  if (!RVFC || watched.has(v)) return;
  watched.add(v);
  const on = () => { presented.fresh = true; if (S.playing && !S.memory) v.requestVideoFrameCallback(on); else watched.delete(v); };
  v.requestVideoFrameCallback(on);
}

const inMemory = (v, exact) => (!!exact && holds(exact)) || (!!v.getAttribute("src") && caches.get(v).src === v.getAttribute("src") && holds(caches.get(v)));
function memoryReady() { // every frame between the in and out points is in memory for each source the picture draws
  if (followers.some((v) => v.getAttribute("src"))) return false;
  if (keying()) return inMemory(S.shot?.url ? shotVid : plateVid);
  const shot = !!S.shot?.url && !S.compare, plate = !shot || S.wipe !== null;
  return (!plate || inMemory(plateVid, S.plate.deep && deep)) && (!shot || inMemory(shotVid, S.shot.frames && deepShot));
}

function setPath(memory, now) { // onto the frames in memory, or back onto the videos, from the frame displayed
  endStats();
  S.memory = memory;
  if (memory) { for (const v of players()) v.pause(); Object.assign(clock, { t0: now, f0: S.frame }); }
  else {
    for (const v of players()) if (v.getAttribute("src")) { v.currentTime = time(S.frame); v.play().catch(() => {}); }
    watch(plateVid); watch(shotVid);
    presented.fresh = true;
  }
  view.dataset.play = memory ? "memory" : "video";
  if (S.stats) playStats = new PlayStats(S.plate.fps, memory ? "memory" : "video");
}

const timed = (part, fn) => { // what a part of a playing frame costs on the main thread, for the statistics
  if (!playStats || !S.playing) return fn();
  const t = performance.now();
  fn();
  playStats.time(part, performance.now() - t);
};
function endStats() { // one line in the log for the stretch just played along one path
  const st = playStats;
  playStats = null;
  if (!st || st.drawn < 2) return;
  const cache = caches.get(S.shot?.url ? shotVid : plateVid), line = statsLine(st.report(), st.path === "memory" && cache.size ? cache.size.join(" x ") : "");
  view.dataset.stats = line;
  log(line); hud(line, 8000);
}
function toggleStats() {
  S.stats = !S.stats;
  hud(S.stats ? "Playback statistics on: play, then pause. The log then writes one line of figures." : "Playback statistics off.", 3500);
}

function play() {
  if (!S.plate || S.playing) return;
  if (S.frame >= S.outPt) S.frame = S.inPt;
  S.playing = true;
  S.peek = null;
  S.memory = null; // tick picks the path at its first frame: the frames in memory, or the videos
  $("#play-btn").classList.add("playing");
  const left = renderLeft(), done = left ? `, the edited shot is ${secs(left)}` : "";
  if (S.edits.some((e) => e.on && e.patch)) {
    if (!S.shot) hud(`Playing the plate${done}.`, 2500);
    else if (stale()) hud(`Playing the previous render${done}.`, 2500);
  }
  requestAnimationFrame(tick);
}

function pause() {
  if (!S.playing) return;
  S.playing = false;
  for (const v of players()) v.pause();
  $("#play-btn").classList.remove("playing");
  if (!S.memory && S.shot?.url && shotVid.readyState >= 2) keepFrame(shotVid); // shown while the video seeks to the exact frame
  endStats();
  S.memory = null;
  view.dataset.play = "";
  seek(S.frame);
}

function tick(now) {
  if (!S.playing) return;
  const fps = S.plate.fps, span = S.outPt - S.inPt + 1, memory = memoryReady();
  if (memory !== S.memory) setPath(memory, now);
  playStats?.tick(now);
  let f;
  if (memory) f = S.inPt + ((((clock.f0 - S.inPt + Math.floor(((now - clock.t0) * fps) / 1000 + 1e-3)) % span) + span) % span); // loops between the in and out points
  else {
    const m = master();
    f = Math.floor(m.currentTime * fps + 1e-3);
    if (f > S.outPt || f < S.inPt || m.ended) { // loop between the in and out points
      f = S.inPt;
      for (const v of players()) if (v.getAttribute("src")) { v.currentTime = time(S.inPt); v.play().catch(() => {}); }
    } else {
      f = Math.min(f, S.plate.frames - 1);
      if (m === shotVid && Math.abs(plateVid.currentTime - m.currentTime) > 0.5 / fps) plateVid.currentTime = m.currentTime;
      for (const v of followers) if (v.getAttribute("src") && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - m.currentTime) > 1.5 / fps) v.currentTime = m.currentTime;
    }
  }
  const moved = f !== S.frame;
  S.frame = f;
  // From memory, a new frame number is a new picture. From the videos, each frame they present is one; where the browser
  // cannot say when (no requestVideoFrameCallback), or says nothing for 100 ms, the frame number decides
  if (memory ? moved : presented.fresh || !RVFC || (moved && now - presented.at > 100)) {
    const t = performance.now();
    drew = false;
    render();
    if (drew) {
      Object.assign(presented, { fresh: false, at: now });
      if (playStats) { playStats.time("draw", performance.now() - t); playStats.shown(f, now, span); }
    }
  }
  if (moved) timed("timeline", timelineUI);
  requestAnimationFrame(tick);
}

function seek(f) {
  if (!S.plate) return;
  S.frame = clampFrame(f);
  if (!S.playing) for (const v of players()) {
    if (v.getAttribute("src") && v.readyState && !caches.get(v)?.get(S.frame)) v.currentTime = time(S.frame);
  } else if (S.memory) Object.assign(clock, { t0: performance.now(), f0: S.frame }); // the clock goes on from the new frame
  render(); timelineUI();
}

for (const v of [plateVid, shotVid]) {
  v.addEventListener("seeked", () => { if (!S.playing) { render(); caches.get(v).grab(v, S.frame); } });
  v.addEventListener("loadeddata", () => { // a plate that opens plans its caches again, and logs the plan
    caches.get(v).reset();
    if (v === plateVid) Object.assign(planned, { key: "", said: "" });
    planCaches(); caches.get(v).fill(); wantDeep();
  });
  v.addEventListener("error", () => v.getAttribute("src") &&
    status(`Warning: this browser cannot play the ${v === plateVid ? "plate" : "shot"} preview (H.264 MP4). Open the page in Chrome, Edge, Safari or Firefox.`));
}
plateVid.addEventListener("loadeddata", () => seek(S.frame));
plateVid.addEventListener("progress", () => { // the playback video arriving in the browser
  if (OPENING.at !== "load" || !plateVid.duration) return;
  const end = plateVid.buffered.length ? plateVid.buffered.end(plateVid.buffered.length - 1) : 0;
  if (end < plateVid.duration - 0.05) $("#status").textContent = `Loading the playback video: ${Math.round((end / plateVid.duration) * 100)}%`;
});
shotVid.addEventListener("loadeddata", () => {
  if (S.playing) { shotVid.currentTime = plateVid.currentTime; shotVid.play().catch(() => {}); }
  else seek(S.frame);
});
shotVid.addEventListener("canplay", () => { if (!S.playing) render(); }); // a frame that arrives after "seeked" is drawn too

function setIn(f) { S.inPt = Math.min(f, S.outPt); hud(`In point: frame ${S.plate.first + S.inPt}.`); timelineUI(); }
function setOut(f) { S.outPt = Math.max(f, S.inPt); hud(`Out point: frame ${S.plate.first + S.outPt}.`); timelineUI(); }

// ---------- The picture ----------

function fitView() { // the frame fills the viewport with the plate's own aspect; zoom and pan sit on top
  if (!S.plate) return;
  const box = $("#viewport").getBoundingClientRect(), aspect = S.plate.spec.width / S.plate.spec.height;
  const pad = Math.min(box.width, box.height) < 420 ? 8 : 24; // a phone keeps most of its screen for the frame
  let w = box.width - pad, h = w / aspect;
  if (h > box.height - pad) { h = box.height - pad; w = h * aspect; }
  S.fit = { w, h, x: (box.width - w) / 2, y: (box.height - h) / 2 };
  applyView();
}

function applyView() {
  const { w, h, x, y } = S.fit, z = S.zoom, px = (v) => Math.round(v * devicePixelRatio) / devicePixelRatio; // whole device pixels
  Object.assign(view.style, { width: `${w}px`, height: `${h}px`, transform: `translate(${px(x + z.x)}px, ${px(y + z.y)}px) scale(${z.k})` });
  Object.assign(xray.el.style, { width: view.style.width, height: view.style.height, transform: view.style.transform }); // the X-ray on the picture
  view.classList.toggle("native", w * z.k * devicePixelRatio >= view.width - 0.5); // from 1:1, plate pixels show as squares
  placeWipe(); refreshInspector();
}
addEventListener("resize", () => { layoutUI(); fitView(); });

function frameAt(e) { // pointer position in frame pixels (working size); stays right under zoom and pan
  return colour.pointIn(view.getBoundingClientRect(), e.clientX, e.clientY, ...S.plate.work);
}

// The canvas holds the plate at its own size (up to NATIVE_SIDE), as OpenRV shows a plate; strokes, edits and the brush
// live at the working size, so they draw through this scale.
const toView = () => [view.width / S.plate.work[0], view.height / S.plate.work[1]];
function inWork(draw) {
  const [kx, ky] = toView();
  ctx.save(); ctx.setTransform(kx, 0, 0, ky, 0, 0); draw(...S.plate.work); ctx.restore();
}

// Paused, the frame displayed is read at native size and full precision from the frames route (an EXR's half floats, a
// video's frame decoded with its own YUV matrix and range), one frame per source, the latest asked for: a 4K half-float
// frame is about 50 MB. While a source plays, the movies and the 960 px cache stay.
const sharp = { plate: null, shot: null, cmp: null }; // cmp: the pass compared in the wipe
const nativeFailed = new Set(); // the native frames' failures said for the plate displayed, one per cause
function sharpFrame(slot, path) {
  const want = `${path}#${S.frame}`, s = sharp[slot];
  if (s?.key === want) return s.img;
  if (s?.loading === want || s?.failed === path) return null;
  sharp[slot] = { loading: want };
  fetch(`/paintaplate/frames?${new URLSearchParams({ path, first: S.frame, count: 1, side: NATIVE_SIDE })}`).then(async (r) => {
    if (!r.ok) throw new Error(await r.text());
    const [width, height] = r.headers.get("X-Frame-Size").split("x").map(Number), data = new Uint16Array(await r.arrayBuffer());
    if (sharp[slot]?.loading !== want) return;
    sharp[slot] = { key: want, img: { width, height, data } };
    if (!S.playing) render();
  }).catch((err) => {
    if (sharp[slot]?.loading !== want) return;
    sharp[slot] = { failed: path };
    const cause = nativeCause(err.message, path); // one log line per cause, not one per file
    if (nativeFailed.plate !== S.plate?.id) { nativeFailed.clear(); nativeFailed.plate = S.plate?.id; }
    if (nativeFailed.has(cause)) return;
    nativeFailed.add(cause);
    log(`Native frames: stopped (${cause}).\n  First file: ${path}.\n  Viewer: cached frames.`);
  });
  return null;
}

function layered(upto = S.edits.length, keep = () => true) { // the first frame with the active edits before index `upto`
  const c = snap(S.original, S.plate.work), x = c.getContext("2d");
  for (const e of S.edits.slice(0, upto)) if (e.on && e.patch && e.state !== "generating" && keep(e)) x.drawImage(e.patch, 0, 0, c.width, c.height);
  return c;
}

// SDR to HDR runs on its own for new content on a plate that holds values above 1.0 (logic.holdsHdr). On any other plate it
// runs only when the Finish menu asks for it, confirmed first, and its result is an EXR sequence.
const hdrWanted = () => wantsHdrFor(S.plate?.spec, S.plate?.headroom, S.deliver.hdr);
const resultOf = (r) => ({ review: r.review ?? null, reviewSpace: r.reviewSpace ?? null, reviewFrames: r.reviewFrames ?? null, reviewFramesSpace: r.reviewFramesSpace ?? null, play: r.play ?? null, playSpace: r.playSpace ?? null });
function upscaleFigures() { // Upscale on this plate: the export's upscaled size, and about how long one pass and Paint or Clean's two take on this GPU
  const p = S.plate, target = upscaleTarget(p.spec.width ?? p.work[0], p.spec.height ?? p.work[1], S.upscaleAsk), profile = S.memoryProfile.name;
  return { target, frames: p.frames, alone: upscaleSeconds(target, p.frames, { profile }), edit: upscaleSeconds(target, p.frames, { passes: 2, parts: 3, profile }), hdr: !!S.deliver.hdr };
}
function finishState(opt) { // a Finish option on this plate: on, disabled, and why: the line that says why it cannot change here
  const p = S.plate;
  if (opt.id === "upscale") { // optional, as fluid shots and SDR to HDR are; a plate already that large keeps it, with what to expect
    if (!S.upscaleReady) return { on: false, disabled: true, why: "Its model files or nodes are missing on this ComfyUI. Run python get_models.py for the files." };
    return { on: !!S.deliver.upscale, disabled: false, why: p ? upscaleWhy(p.spec.width ?? p.work[0], p.spec.height ?? p.work[1], S.upscaleAsk) : "" };
  }
  if (opt.id !== "hdr") return { on: false, disabled: true, why: "" };
  if (!HDR_ON) return { on: false, disabled: true, why: "Off in this page's address (hdr=0)." };
  if (!S.hdrReady) return { on: false, disabled: true, why: "Its model files or nodes are missing on this ComfyUI. Run python get_models.py for the files." };
  if (p && holdsHdr(p.spec, p.headroom)) return { on: true, disabled: true, why: "This plate holds values above 1.0: its new content goes through SDR to HDR on its own." };
  return { on: !!S.deliver.hdr, disabled: false, why: "" };
}
function finishRow(opt) { // one row of the Finish menu: its switch and name, its line, why it cannot change here, and its question
  const li = document.createElement("li");
  li.className = "finish-row";
  li.innerHTML = `<label><input type="checkbox" id="finish-${opt.id}"><span class="name"></span></label>${opt.id === "upscale" ? `<select id="finish-${opt.id}-size" hidden></select><small id="finish-${opt.id}-time" hidden></small>` : ""}<small class="line"></small><small id="finish-${opt.id}-why" class="why" hidden></small>`
    + (opt.ask ? `<div id="finish-${opt.id}-ask" class="finish-ask" hidden><p></p><button id="finish-${opt.id}-yes" type="button">Yes, turn it on</button> <button id="finish-${opt.id}-no" type="button" class="quiet">No, keep it off</button></div>` : "");
  li.querySelector(".name").textContent = opt.name;
  li.querySelector(".line").textContent = opt.line;
  li.querySelector("input").addEventListener("change", (e) => askFinish(opt, e.target.checked));
  li.querySelector(`#finish-${opt.id}-size`)?.addEventListener("change", (e) => pickUpscaleSize(e.target.value));
  if (opt.ask) {
    li.querySelector(".finish-ask p").textContent = opt.ask;
    li.querySelector(`#finish-${opt.id}-yes`).addEventListener("click", () => { $(`#finish-${opt.id}-ask`).hidden = true; setFinish(opt, true); });
    li.querySelector(`#finish-${opt.id}-no`).addEventListener("click", () => { $(`#finish-${opt.id}-ask`).hidden = true; finishUI(); });
  }
  return li;
}
function resetFinish() { // a plate that opens or closes: the Finish menu as at the page's start, every pass off; a plate that opens then sets Upscale's size (openPlate)
  S.deliver = { hdr: false, upscale: false };
  finishUI();
}
function finishUI() { // the Finish button and its menu: each row as this plate allows it, and the button's count
  const list = $("#finish-list"), btn = $("#finish-btn");
  if (!list.children.length) list.replaceChildren(...FINISH.map(finishRow));
  btn.disabled = !S.plate; // with a fluid shot's keyframes open too: Finish applies to its render
  if (btn.disabled) closeFinish();
  const on = [];
  for (const opt of FINISH) {
    const st = finishState(opt), box = $(`#finish-${opt.id}`), why = $(`#finish-${opt.id}-why`);
    box.checked = st.on; box.disabled = st.disabled;
    why.textContent = st.why; why.hidden = !st.why;
    if (st.on && !st.disabled) on.push(opt.name);
    if (opt.id === "upscale") upscaleSizeUI(opt, st.on && !st.disabled);
  }
  btn.textContent = finishLabel(on.length);
  btn.title = `${FINISH_TIP}${on.length ? ` On: ${on.join(", ")}.` : ""}`;
}
function askFinish(opt, on) { // a pass that changes what Export writes asks first, under its row
  const ask = $(`#finish-${opt.id}-ask`);
  if (ask) ask.hidden = true;
  if (!on || !ask) return setFinish(opt, on);
  $(`#finish-${opt.id}`).checked = false;
  ask.hidden = false;
}
function setFinish(opt, on) { // Finish's passes run on the render displayed, planned again: their steps join the Render panel or leave it; Upscale's keep their results per size
  if (opt.id === "hdr") S.deliver.hdr = on;
  if (opt.id === "upscale") S.deliver.upscale = on ? S.upscaleAsk : false;
  const shown = S.renders.get(S.heroKey);
  if ((opt.id === "upscale" || opt.id === "hdr") && shown) plan(shown, shown.active); // its steps join the Render panel, or leave it, at once; SDR to HDR's result replaces the composite's while it is on
  confirmed(on ? `Finish: ${opt.name} on.${opt.id === "hdr" ? "\n  Result: the plate and the new content regenerated in scene-linear values, fitted to the plate, then composited again.\n  Format: half-float EXR frames in ACES2065-1, in the viewer and in Export."
    : opt.id === "upscale" ? `\n  ${upscaleWhen()}` : ""}` : `Finish: ${opt.name} off.`, 1500);
  finishUI(); recompose(); stagesUI(); exportUI(); generateUI(); touch();
  if (!on && shown && shown.key !== S.heroKey) shown.go = false; // a render that only the switch displayed, the plate alone's: its generation ends, so on again its steps wait for Generate (waits)
  const now = S.renders.get(S.heroKey); // a displayed step that the displayed render does not have: the latest result instead
  if (S.pass && S.pass !== "first" && !(now && passMovie(S.pass, now, previewOf(now), passSpaces(), upOf(now)))) { S.pass = null; showLatest(); stagesUI(); }
  else if (opt.id === "hdr" && now && !S.pass) finishLatest(on); // the same render, its result as the switch stands
  if (opt.id === "upscale") latestUpscale(on);
  if (opt.id === "hdr") { upscaleStale(); hdrStale(); } // a running step of either pass that no longer stands stops
  if (on) waitLine(`Finish: ${opt.name} on.`);
}
// A Finish switch turned on, or another size, while nothing generates: Finish's steps wait in the Render panel (waitingSteps),
// whose line says what Enter runs for as long as they wait; the status line says it once, with the switch, in the same words.
// The plate alone has no render before Generate (want).
function waitLine(what) {
  const r = S.renders.get(S.heroKey), alone = !r && plateAlone(S.heroKey) && !fluidOnly();
  const skip = r ? plan(r, r.active).skip : alone ? plan({ key: S.heroKey }, []).skip : null;
  const steps = skip ? waitingSteps(r, skip) : [];
  if (steps.length) status(`${what} ${enterRuns(finishNames(steps))}`, "hint");
}
// Upscale turned on or off, or another size: the player shows the latest result, unless a step of the plate's size is pinned
// One of Upscale's steps stands while its render is displayed, with Upscale on, on the stage and at the size the step works at
const upStands = (key) => !!S.deliver.upscale && S.piping?.key === S.heroKey && upKey(S.renders.get(S.heroKey)) === key;
// Upscale turned off, another size, SDR to HDR turned on or off under it, or other edits displayed, while one of its steps runs:
// the step stops at once, as for a new edit (preempt). Its finished jobs stay in the job index, so it continues from them
// when it is asked for again.
function upscaleStale() {
  const st = S.stage;
  if (st && UP_IDS.has(st.id) && !upStands(st.sized)) cancel("export"); // Upscale's jobs are of the export's kind (upscalePart)
}
// SDR to HDR turned off, or other edits displayed, while one of its Finish steps runs: the step stops at once, as Upscale's do,
// whichever job it runs. Its finished jobs stay in the job index (the plate's « Plate, HDR » among them), so it continues from
// them when asked again.
function hdrStale() {
  const st = S.stage, def = st && STAGES.find((x) => x.id === st.id);
  if (def?.hdr && !(hdrWanted() && S.piping?.key === S.heroKey)) cancel("hdr", "export"); // SDR to HDR's own jobs (hdrSteps, plateHdr), and the export's parts that « Layer, HDR » fetches first
}
function latestUpscale(on = false) {
  const r = S.renders.get(S.heroKey);
  if (r) plan(r, r.active ?? []); // the render now displayed, as the switch stands: the plate alone's comes back with its step
  upscaleStale();
  if (S.pass && !UP_IDS.has(S.pass)) return stagesUI();
  S.pass = null; finishLatest(on); stagesUI();
}
// Export waits for a pass: its line
const runsFirst = (label) => `Export: ${label} runs first. The zip downloads when it is done.`;
// The last of Upscale's steps, once made: the player shows it, and the status line says so
function upscaledShown(r, key) {
  const st = upLast(r), m = upOf(r)?.[st?.id];
  if (key !== S.heroKey || !m?.url || S.wantDownload) return; // Export goes on to the zip
  showStep(m.url, key, m.space, null, {}, labelOf(st, r));
  stagesUI();
  status(ready(labelOf(st, r), "", "Use Export to write it out for compositing."), "hint");
}
// A Finish step's result as it is made, before its pass's last: it plays as every step's does (showStep), and the HUD names
// it (« Plate, HDR: playing. »); the pass's last step then shows the result itself.
function finishShown(r, key, id, url, space, frames = null, opts = {}) {
  if (key !== S.heroKey || !url || S.wantDownload) return;
  showStep(url, key, space, frames, opts, labelOf(STAGES.find((st) => st.id === id), r));
  stagesUI();
}
// A Finish switch turned on over results the render already has: the latest result (latestOf) through showStep, so it plays
// and the HUD names the step that made it, Upscale's last or SDR to HDR's; any other, or the switch off, as before (showLatest).
function finishLatest(on) {
  const key = S.heroKey, r = S.renders.get(key), l = on ? latestOf(r) : null, up = r && upLast(r);
  const label = !l ? null : up && upscaled(r) && upOf(r)?.[up.id]?.url === l.url ? labelOf(up, r)
    : !r.skip.has("hdr") && r.done?.hdr !== undefined && l.url === (r.play ?? r.review) ? labelOf(STAGES.find((st) => st.id === "hdr"), r) : null;
  if (!label) return showLatest();
  showStep(l.url, key, l.space, l.frames, { framesSpace: l.framesSpace }, label);
}
// Finish > Upscale on the plate alone, or a fluid shot alone: the plate itself (« Plate, upscaled »), or its SDR to HDR
// frames (« Plate, HDR, upscaled »). Each size keeps its own result, as the edits' steps do (upscaleSteps).
async function upscaleResult(r) {
  const st = UPS.find((x) => x.id === "upplate" && !r.skip.has(x.id));
  if (!st || r.active?.some((e) => e.tool !== "fluid")) return; // an edit's upscaled steps read its sets (upscaleSteps)
  const p = plateUnder(r), hdr = !r.skip.has("hdr"), sized = upSize(), store = ((r.ups ??= {})[upKey(r)] ??= {});
  r.run ??= r.base; // a fluid shot's files sit in its render's folder, beside the upscaled set, which its zip takes (exportAlone)
  await step(r, st.id, async (progress) => {
    store[st.id] = await upscalePart("comp", { dir: setFolder(r.run, { hdr }), plate: p, name: "plate", result: hdr ? r.hdrFrames : p.path, space: hdr ? HDR_FRAMES : p.cs,
      float: hdr || (r.fluid ? false : /^\.exr$/i.test(p.spec.ext ?? "")), layer: null, matte: null }, false, progress, sized, {}, finishJobs(store, st.id));
    if (!hdr) Object.assign(r, { review: store[st.id]?.url ?? null, reviewSpace: store[st.id]?.space ?? p.cs }); // the plate alone's result
  }, store);
}
// A result made, as the status line says it
const ready = (label, more = "", next = "Use Export to write it out for compositing.") => `${label}: ready, in the viewer${more}. ${next}`;
// The confirmation's detail line when Upscale turns on
const upscaleWhen = () => `Each render ends with Upscale at ${upscaleFigures().target.join(" x ")}: about ${span(upscaleGuess())} on this GPU.`;
function upscaleSizeUI(opt, show) { // Finish > Upscale's size: the plate's sizes, then Custom…, with the size asked for chosen; shown while the row is on
  const sel = $(`#finish-${opt.id}-size`), p = S.plate;
  if (!sel) return;
  sel.hidden = !show || !p;
  if (sel.hidden) return void ($(`#finish-${opt.id}-time`).hidden = true);
  const [w, h] = [p.spec.width ?? p.work[0], p.spec.height ?? p.work[1]], now = upscaleTarget(w, h, S.upscaleAsk), sizes = upscaleSizes(w, h);
  const at = sizes.findIndex((s) => s.size[0] === now[0] && s.size[1] === now[1]);
  sel.replaceChildren(...sizes.map((s, i) => new Option(`${s.size.join(" x ")}${i ? "" : " (the plate's size)"}`, String(i))),
    ...(at < 0 ? [new Option(`Custom: ${now.join(" x ")}`, "now")] : []), new Option("Custom…", "custom")); // Custom… opens its dialog each time
  sel.value = at < 0 ? "now" : String(at);
  const f = upscaleFigures(), seconds = !f.hdr && S.edits.some((e) => e.on && e.patch && ["paint", "erase"].includes(e.tool)) ? f.edit : f.alone; // Paint or Clean: the plate and the layer too
  const time = $(`#finish-${opt.id}-time`);
  time.textContent = seconds > 0 ? upscaleNote(seconds) : "";
  time.hidden = !(seconds > 0);
}
function pickUpscaleSize(value) { // a size of the list, or Custom…
  const p = S.plate;
  if (value === "custom") return customUpscale();
  if (value === "now") return; // the custom size in use
  setUpscaleAsk(upscaleSizes(p.spec.width ?? p.work[0], p.spec.height ?? p.work[1])[+value].ask);
}
function customUpscale() { // Finish > Upscale > Custom…: the long side in px; the other side follows the plate
  const p = S.plate, [w, h] = [p.spec.width ?? p.work[0], p.spec.height ?? p.work[1]], now = upscaleTarget(w, h, S.upscaleAsk);
  const custom = !upscaleSizes(w, h).some((s) => s.size[0] === now[0] && s.size[1] === now[1]); // the dialog opens on the custom size in use
  ask("The long side in px, such as 3000. The other side follows the plate.", "Set this size",
    { no: "Keep the current size", field: { value: custom ? String(Math.max(...now)) : "", placeholder: "3000" } }).then((typed) => {
    const asked = typed === false ? null : upscaleCustom(typed, w, h);
    if (asked) return setUpscaleAsk(asked);
    if (typed !== false) stopped(`Upscale size not changed: "${typed.trim()}" is not a long side from ${UPSCALE.least} to ${UPSCALE.most[0]} px.`, "Type a number such as 3000.");
    finishUI();
  });
}
function setUpscaleAsk(asked) { // the size asked for: kept for this plate, and in the scene while the row is on
  S.upscaleAsk = asked;
  if (S.deliver.upscale) S.deliver.upscale = asked;
  const what = `Finish: Upscale at ${upscaleFigures().target.join(" x ")}.`;
  confirmed(what, 1500);
  finishUI(); stagesUI(); exportUI(); generateUI(); touch(); // another size: its own steps (upOf)
  latestUpscale();
  if (S.deliver.upscale) waitLine(what);
}
function openFinish(open = $("#finish").hidden) { // the menu opens under its button; Esc, a click outside or the button closes it
  if (!open) return closeFinish();
  finishUI();
  const r = $("#finish-btn").getBoundingClientRect(), menu = $("#finish");
  Object.assign(menu.style, { top: `${Math.round(r.bottom + 6)}px`, right: `${Math.max(8, Math.round(innerWidth - r.right))}px` });
  menu.hidden = false;
  $("#finish-btn").setAttribute("aria-expanded", "true");
}
function closeFinish() { // an open question closes as « Cancel » does
  $("#finish").hidden = true;
  $("#finish-btn").setAttribute("aria-expanded", "false");
  for (const ask of document.querySelectorAll(".finish-ask")) ask.hidden = true;
}
$("#finish-btn").addEventListener("click", () => openFinish());
addEventListener("pointerdown", (e) => { if (!$("#finish").hidden && !e.target.closest("#finish, #finish-btn")) closeFinish(); }, true);
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#finish").hidden) { closeFinish(); e.preventDefault(); e.stopImmediatePropagation(); } }, true);

function recompose() {
  if (!S.plate) return; // a plate that opens: nothing to compose yet
  S.hero = layered(S.edits.length, upToDate); // the first frame of the edits displayed: a result made on another picture under it is left out
  const shown = S.edits.filter((e) => e.on && (e.patch || (e.tool === "fluid" && e.state === "done")) && e.state !== "generating" && upToDate(e)); // a fluid shot from its Generate on, as its steps make it
  const dflt = holdsHdr(S.plate?.spec, S.plate?.headroom);
  const keyOf = (auto) => { // a strategy: another render, its shot taken from the render of the same edits
    const edits = shown.map((e) => `${e.id}.${e.version}${auto === e ? "" : matteKey(e)}`).join(",");
    const on = hdrWanted() && (!!edits || !(fluidEdit() || keying())); // with no edit, the plate alone; a blank plate alone makes nothing
    const up = !!S.deliver.upscale && S.upscaleReady && !edits && !keying() && !fluidEdit(); // Finish > Upscale on a plate with no edit, or on a fluid shot alone: the plate alone's render
    return renderKey(edits, dflt, on, up); // Finish's passes run on the edits' own render
  };
  const paints = shown.filter((e) => matteChoices(e.tool).length), one = paints.length === 1 ? paints[0] : null;
  const asAuto = one && matteOf(one) !== "Auto" && matteChoseIn(S.renders.get(keyOf(one))) === matteOf(one); // « Auto » chose this very strategy: its render stands for it
  const key = keyOf(asAuto ? one : null);
  if (key === S.heroKey) return;
  S.heroKey = key;
  upscaleStale(); hdrStale(); // a Finish step that runs for the edits no longer displayed stops
  const r = S.renders.get(key); // a set of edits seen before plays at once (a bypass turned back on, for example)
  S.exported = r?.exported ?? null;
  S.pass = null; // other edits: the viewer follows their latest result
  showLatest();
  stagesUI(); exportUI();
}

function latestOf(r) { // a render's latest result: Upscale's last step at the size asked for, else the full-size composite, else the full-size shot, else the preview
  const up = r && upscaled(r) ? upOf(r)?.[upLast(r).id] : null;
  if (up?.url) return { url: up.url, space: up.space, frames: null, framesSpace: null };
  const pv = previewOf(r), review = r?.play ?? r?.review, best = review ?? r?.raw ?? pv?.comp ?? pv?.raw;
  if (!best) return null;
  return best === review ? { url: best, space: r.playSpace ?? r.reviewSpace, frames: r.reviewFrames ?? null, framesSpace: r.reviewFramesSpace ?? null }
    : { url: best, space: "@model", frames: null, framesSpace: null };
}
function showLatest() { // the latest result of the edits displayed
  const key = S.heroKey, l = latestOf(S.renders.get(key));
  if (l) setShot(l.url, key, l.space, l.frames, { framesSpace: l.framesSpace });
  else if (!key || stale()) setShot(null, key); // no result yet: no result of other edits stays on screen, the plate and the first frame show until one comes
}

// Every movie the page plays comes at the plate's native size, up to NATIVE_SIDE on the long side, the size of the viewer's
// canvas, with even sides for H.264: Save Movie scales it with Lanczos while it encodes.
const movieDims = (w, h) => ({ movie_width: w - (w % 2), movie_height: h - (h % 2) });
const plateMovie = (p) => movieDims(...colour.nativeSize(p.spec.width, p.spec.height, NATIVE_SIDE));
// A matte row shows the matte through the config's data colour space: its own values, with no view's tone mapping.
const matteSpace = () => dataSpace(S.ocio.info?.spaces) ?? modelSpace();
// The Render panel's finished rows: a click shows that pass on every frame (the First frame row, the edit as Klein made it),
// so a fault can be traced to the step that made it; the wipe compares it with the plate. A second click, or Esc, goes back
// to the latest result, which the viewer follows again as steps finish.
function choosePass(id) {
  const r = S.renders.get(S.heroKey);
  const label = id === "first" ? "Edited first frame" : labelOf(STAGES.find((x) => x.id === id));
  S.pass = S.pass === id ? null : id;
  if (!S.pass) { showLatest(); hud("The latest result.", 1500); return stagesUI(); }
  if (id === "first") { pause(); seek(0); render(); }
  else {
    const m = passMovie(id, r, previewOf(r), passSpaces(), upOf(r));
    if (!m) { S.pass = null; return stagesUI(); }
    setShot(m.url, S.heroKey, m.space, m.frames ?? null, { framesSpace: m.framesSpace }); // a pass's EXR frames and their space (passMovie)
  }
  hud(`${label}: displayed. ${BACK_TO_LATEST}.`, 3000);
  log(`Viewer: ${label}.`);
  stagesUI();
}

// ---------- Two passes in the wipe (Ctrl+click on a finished Render step or a History row) ----------
// The wipe's left side shows a second pass of the edits displayed, against the pass displayed on its right, both named, so a
// fault can be traced to the step it comes from: the shot against its composite, a matte against the picture, a preview
// against the full size. Ctrl+click (Cmd+click on a Mac) puts a row there; the same again, Esc or F6 ends it. The left
// side draws as the right does: paused, the frame at native size from the frames route; playing, its movie. A History
// row puts its strokes there instead, over the plate, on the frame that holds them (rowStrokes).
S.cmp = null; // { id, label, url, space, frames, framesSpace, key, wiped, edit }: the pass on the left, the edits it belongs to, whether the wipe was on before, and a History row's edit for its strokes
function compareRow(li, id) { // in the Render panel's pick helper: Ctrl+click compares, a plain click shows the pass
  const show = li.onclick;
  li.onclick = (e) => (e.ctrlKey || e.metaKey ? comparePass(id) : show(e));
  li.dataset.compare = id;
  li.title += " Ctrl+click to add it to the wipe.";
  li.classList.toggle("compared", S.cmp?.id === id);
  if (S.xray) xrayLater(); // the rows changed: a matte the X-ray reads may have come
}
const passSpaces = () => ({ log: logSpace(), data: matteSpace(), hdr: HDR_FRAMES });
const rowOf = (id) => S.edits.find((e) => `strokes:${e.id}` === id) ?? null; // a History row's strokes in the wipe: « strokes:<edit id> »
const markCompared = () => { for (const li of $$("#history li[data-strokes]")) li.classList.toggle("compared", String(S.cmp?.edit?.id) === li.dataset.strokes); };
function passLabel(id) {
  if (id === "first") return "Edited first frame";
  const row = rowOf(id);
  if (row) return strokesLabel(NAME[row.tool], num(row), row.tool === "fluid");
  return labelOf(STAGES.find((x) => x.id === id)) ?? id;
}
function shownLabel() { // the pass displayed, by its row's name: the one clicked, else the latest result
  return S.pass ? passLabel(S.pass) : shotLabel();
}
function shotLabel() { // the step whose movie the viewer holds (S.shot), by its row's name
  const r = S.renders.get(S.heroKey), pv = previewOf(r);
  return labelOf(STAGES.find((x) => !r?.skip?.has(x.id) && S.shot?.url && passMovie(x.id, r, pv, passSpaces(), upOf(r))?.url === S.shot.url), r) // among the render's own steps
    ?? pictureName({ shot: !!S.shot, edits: S.edits.length > 0, upscaled: otherSizeShown(r) });
}
function otherSizeShown(r) { // the Upscale result displayed, made at another size than the one asked for: its step's name and size
  for (const [key, store] of Object.entries(r?.ups ?? {})) {
    const st = key !== upKey(r) && S.shot?.url ? UPS.find((x) => store[x.id]?.url === S.shot.url) : null;
    if (st) return { label: labelOf(st, r), size: key.replace(/^hdr\//, "").split("x") };
  }
  return null;
}

function comparePass(id) {
  if (S.cmp?.id === id) return endCompare();
  if (passLabel(id) === shownLabel()) return plateWipe(); // the pass displayed against itself shows nothing: the plate takes the left side
  const r = S.renders.get(S.heroKey), row = rowOf(id);
  const m = row ? { url: null, space: modelSpace(), frames: null, edit: row } : id === "first" ? { url: null, space: modelSpace(), frames: null } : passMovie(id, r, previewOf(r), passSpaces(), upOf(r));
  if (!m) return;
  S.cmp = { ...m, id, key: S.heroKey, label: passLabel(id), wiped: S.cmp ? S.cmp.wiped : S.wipe !== null };
  sharp.cmp = null;
  if (!m.url) { cmpVid.removeAttribute("src"); cmpVid.load(); }
  else if (cmpVid.getAttribute("src") !== m.url) cmpVid.src = m.url;
  S.wipe ??= 0.5;
  $("#wipe-btn").setAttribute("aria-pressed", "true");
  placeWipe(); render(); stagesUI(); markCompared();
  hud(`Wipe: ${S.cmp.label} on the left, ${shownLabel()} on the right. Press Esc or F6 to end it.`, 3500);
  log(`Viewer: wipe, ${S.cmp.label} against ${shownLabel()}.`);
}
// With the wipe on, comma steps its left side and period its right side through the passes on offer: on the left the
// plate, the first frame, the Render panel's finished steps and each History row's strokes; on the right the latest
// result and the same steps. A pass already on the other side is passed over: a pass against itself shows nothing.
function stepWipe(side) {
  if (S.wipe === null || !S.plate) return;
  const left = side === "left", rows = [...$$(left ? "#stages li[data-compare]" : "#stages li[data-pass]")].map((li) => (left ? li.dataset.compare : li.dataset.pass));
  if (left) rows.push(...[...$$("#history li[data-strokes]")].reverse().map((li) => `strokes:${li.dataset.strokes}`)); // History's order: edit 1 first
  const offers = [left ? "plate" : null, ...rows], at = Math.max(0, offers.indexOf(left ? S.cmp?.id ?? "plate" : S.pass));
  for (let i = 1; i < offers.length; i++) {
    const id = offers[(at + i) % offers.length];
    if (left && id === "plate") { endCompare(); break; }
    if (!left && id === null) { // the latest result, unless it is the picture of the step displayed now: then the next step
      const r = S.renders.get(S.heroKey);
      if (S.pass && passMovie(S.pass, r, previewOf(r), passSpaces(), upOf(r))?.url === latestOf(r)?.url) continue;
      if (S.pass) choosePass(S.pass);
      break;
    }
    if (left ? passLabel(id) === shownLabel() : id === S.cmp?.id) continue;
    if (left) comparePass(id); else choosePass(id);
    break;
  }
  hud(`Wipe: ${S.cmp?.label ?? "Plate"} on the left, ${shownLabel()} on the right.`, 2500);
}

function plateWipe() { // the plain wipe: the plate on the left, the pass displayed on the right
  if (S.cmp) endCompare(false);
  S.wipe ??= 0.5;
  $("#wipe-btn").setAttribute("aria-pressed", "true");
  placeWipe(); render(); stagesUI();
  hud(`Wipe: Plate on the left, ${shownLabel()} on the right.`, 3500);
  log(`Viewer: wipe, Plate against ${shownLabel()}.`);
}
// ---------- The X-ray (X): where the edits displayed change the plate, tinted over the picture (xray.mjs) ----------
// The overlay sits on the canvas with its zoom and pan, so the inspector and the picker read the picture without the tint.
// Each matte's frames come from the frames route at XRAY_SIDE, in any browser, and stay in memory: one byte a pixel, about
// 18 MB for 121 frames at 512 x 288. Playing or paused, the tint is the mattes' frame displayed, as RV plays from its cache.
// Until every matte has the frame, the last tint stays; data-frame names the frame it shows.
function xrayNow() { // the mattes of the edits displayed, at the size displayed
  const r = S.renders.get(S.heroKey), st = STAGES.find((x) => x.id === S.pass);
  const full = st ? !!st.final : !!S.shot?.url && ([r?.play, r?.review, r?.raw, r?.cleanRaw, r?.hdrMovie].includes(S.shot.url)
    || Object.values(upOf(r) ?? {}).some((m) => m?.url === S.shot.url)); // an upscaled step displayed, the latest result, is full size too
  return xrayPlan({ tools: S.edits.filter((e) => e.on && e.patch && e.state === "done").map((e) => e.tool), r, pv: previewOf(r), full });
}
function setXray(on) {
  S.xray = on && !!S.plate;
  render();
  hud(S.xray ? XRAY_TEXT[xrayNow().from] : "X-ray off.", 3000);
}
function xrayLater() { // the Render panel changed (a step finished, Export made its matte): the X-ray follows
  if (xrayLater.queued) return;
  xrayLater.queued = true;
  queueMicrotask(() => { xrayLater.queued = false; if (S.xray && !S.playing) drawXray(); });
}
const XRAY_NONE = { failed: true }; // a frame its matte does not hold
const XRAY_CHUNK = 16; // frames a request: the most the frames route sends (routes.DEEP_FRAMES_MAX)
function xrayFrame(url) { // a matte's frame displayed, as its opacity, from memory; null while it loads
  const path = sourcePath({ url }, null), got = xray.got.get(path);
  if (!got) xrayLoad(path);
  return got?.frames[S.frame] ?? null;
}
async function xrayLoad(path) { // every frame of a matte at XRAY_SIDE, XRAY_CHUNK a request, the chunk of the frame displayed first
  const n = S.plate.frames, got = { frames: new Array(n).fill(null), told: false }, first = S.frame - (S.frame % XRAY_CHUNK);
  xray.got.set(path, got);
  const starts = Array.from({ length: Math.ceil(n / XRAY_CHUNK) }, (_, k) => k * XRAY_CHUNK).sort((a, b) => (b === first) - (a === first) || a - b);
  for (const at of starts) {
    if (xray.got.get(path) !== got) return; // the mattes displayed changed
    const count = Math.min(XRAY_CHUNK, n - at);
    try {
      const r = await fetch(`/paintaplate/frames?${new URLSearchParams({ path, first: at, count, side: XRAY_SIDE })}`);
      if (!r.ok) throw new Error(await r.text());
      const [width, height] = r.headers.get("X-Frame-Size").split("x").map(Number), halfs = new Uint16Array(await r.arrayBuffer()), size = width * height * 3;
      for (let i = 0; i < count; i++) got.frames[at + i] = { width, height, alpha: alphaFromHalfs(halfs.subarray(i * size, (i + 1) * size)) };
    } catch (err) { // these frames have no matte: they show no tint from it, and the log says so once
      got.frames.fill(XRAY_NONE, at, at + count);
      if (!got.told) { got.told = true; log(`Warning: X-ray matte ${path}: frames ${S.plate.first + at} to ${S.plate.first + at + count - 1} unreadable (${err.message}).`); }
    }
    if (!S.playing) drawXray();
  }
}
function drawXray() {
  const el = xray.el, plan = S.xray && S.plate && !keying() ? xrayNow() : null, urls = plan?.urls ?? [];
  const paths = new Set(urls.map((url) => sourcePath({ url }, null)));
  for (const k of xray.got.keys()) if (!paths.has(k)) xray.got.delete(k); // the mattes of the edits no longer displayed go
  el.hidden = !plan || plan.from === "none";
  el.dataset.from = plan?.from ?? "";
  if (el.hidden) return void (el.dataset.frame = "");
  const x = el.getContext("2d");
  if (plan.from === "light") { // a relight changes every pixel
    [el.width, el.height] = [1, 1];
    x.putImageData(new ImageData(tintPixels([new Uint8ClampedArray([255])], 1), 1, 1), 0, 0);
    return void (el.dataset.frame = String(S.frame));
  }
  const all = urls.map((url) => xrayFrame(url));
  if (all.some((l) => !l)) return; // the last tint stays until every matte has this frame
  const layers = all.filter((l) => !l.failed);
  if (!layers.length) { x.clearRect(0, 0, el.width, el.height); return void (el.dataset.frame = String(S.frame)); } // no matte holds this frame: no tint
  const { width, height } = layers[0];
  if (el.width !== width || el.height !== height) [el.width, el.height] = [width, height];
  x.putImageData(new ImageData(tintPixels(layers.filter((l) => l.width === width && l.height === height).map((l) => l.alpha), width * height), width, height), 0, 0);
  el.dataset.frame = String(S.frame);
}

function endCompare(draw = true) { // the wipe goes back to the plate on its left, or off if it was off before
  if (!S.cmp) return;
  const { wiped, label } = S.cmp;
  S.cmp = null; sharp.cmp = null;
  markCompared();
  cmpVid.removeAttribute("src"); cmpVid.load();
  if (!wiped) { S.wipe = null; $("#wipe-btn").setAttribute("aria-pressed", "false"); }
  placeWipe(); stagesUI();
  if (draw) { render(); hud(`${label}: removed from the wipe.`, 1500); }
}

// A live preview belongs to the render that sent it (S.stage.key, "fluid" for a fluid shot). While those edits are
// displayed, it takes the player, over the frame, until the pass ends and its result replaces it. A pinned Render step, the
// wipe, the plate held with O, a stroke, a stop or other edits hide it. It is a looping picture of the whole shot, new at
// each step, so it shows as an image over the frame: a canvas would draw its first frame alone, the edited first frame.
S.liveKey = null;
S.held = null; // the render the person paused by hand (Space, the play button): its later steps wait, paused (logic.autoplays)
const onShow = () => (keying() ? "fluid" : S.heroKey); // what the viewer shows: a fluid shot's keyframes, or a set of edits
// A step's name in the Render panel and the log. SDR to HDR's last step is « Plate, HDR » on the plate alone or a fluid shot
// alone, « Composite, HDR » after a composite; Upscale's steps on SDR to HDR's set say so (« Composite, HDR, upscaled »)
const HDR_UPS = { upplate: "Plate, HDR, upscaled", uplayer: "Layer, HDR, upscaled", upcomp: "Composite, HDR, upscaled" };
const hdrSet = (r) => !!r?.skip && !r.skip.has("hdr"); // SDR to HDR's set is the render's last stage, which Upscale reads
const labelOf = (st, r = S.renders.get(S.heroKey)) => st && (st.id === "hdr" && r?.skip?.has("review") ? "Plate, HDR" // no composite: the plate or a fluid shot alone
  : st.up && hdrSet(r) ? HDR_UPS[st.id] : stepLabel(st, !!r?.lightOnly));
function liveShown() { return !!S.live && S.liveKey === onShow() && !S.halted && !S.pass && S.wipe === null && !S.compare && !S.draft && !stroke; }
function placeLive() { // the live preview covers the frame, where zoom and pan place it
  const el = $("#live");
  el.hidden = !liveShown();
  if (el.hidden) return;
  const r = view.getBoundingClientRect(), box = $("#viewport").getBoundingClientRect();
  Object.assign(el.style, { left: `${r.left - box.left}px`, top: `${r.top - box.top}px`, width: `${r.width}px`, height: `${r.height}px` });
}
function showLive(d) {
  const key = S.stage ? S.stage.key : null;
  if (key === null || S.halted) return; // no pass runs, or a stop: nothing of it shows
  const st = STAGES.find((x) => x.id === S.stage?.id), label = st ? labelOf(st, S.renders.get(key)) : keying() ? "Fluid shot" : "Generating";
  const at = d.steps ? `step ${d.step} of ${d.steps}` : `step ${d.step}`, part = S.stage?.part ? `${S.stage.part}, ` : ""; // a pass in two stages names its stage
  const img = new Image();
  img.onload = () => {
    if (S.halted || key !== onShow()) return;
    $("#live img").src = img.src;
    $("#live figcaption").textContent = `${label}: ${part}${at}`;
    Object.assign(S, { live: img.src, liveKey: key });
    placeLive();
  };
  img.src = viewUrl(d.image);
}

function dropLive() { // the pass that sent it ended, stopped or failed: nothing of it stays on screen
  S.live = null;
  placeLive();
}

function generating() { return !!(S.queued || S.piping); }
function runsNow(r, steps) { // the render displayed runs, or will at its next step, or an edit of it runs: the Render panel's line counts its time; not after Esc. Read only: no plan()
  return !S.halted && (S.piping?.key === S.heroKey || !!S.running || !!S.queued || (!!r && !r.failed && steps.some((st) => doneOf(r, st) === undefined && !waits(r, st))));
}
function escape() { // Esc: logic.escapeAction. On the edit being generated it stops everything, and that edit keeps its strokes; a selection goes before what else generates
  const busy = generating(), what = escapeAction({ opening: !!openCtl, editing: !!S.draft, running: !!S.running, selected: !!S.selected, pinned: !!S.pass, generating: busy });
  if (what === "cancelOpen") return cancelOpen();
  if (what === "discard") return discard();
  if (what === "reopen") return stopGenerating();
  if (what === "deselect") { const was = S.selected; select(null); wake(); if (busy) hud(`Edit ${num(was)} deselected. Press Esc again to stop generating.`, 2500); return; }
  if (S.cmp) return endCompare(); // a comparison in the wipe ends before the pass displayed
  if (what === "latest") { choosePass(S.pass); return wake(); } // a pass displayed: back to the latest, which plays
  if (what === "stop") stopGenerating();
  else if (!what) wake(); // nothing selected, pinned or running: the latest result plays
}
function stopGenerating() { // Esc on the edit being generated, or Stop: everything that generates stops where it is, and no job is posted until Enter. What finished is kept, the edit being generated keeps its strokes, and an edit that waited for its turn stays queued
  if (!generating()) return;
  S.halted = true;
  S.viewStopped = true; S.viewEpoch++; // what was queued is void: Enter runs it again, in order (queueWaiting)
  const edit = S.running;
  if (edit) stopPass(edit);
  cancel(...STOPPED);
  dropLive();
  const waits = S.edits.filter((e) => e.state === "queued").map(num);
  log(`Stopped: ${edit ? `edit ${num(edit)} keeps its strokes, text prompt and seed` : "what finished is kept"}${waits.length ? `, ${editList(waits)} ${waits.length > 1 ? "wait" : "waits"}` : ""}. Everything waits for Enter.`);
  hud(edit ? `Stopped. Enter generates edit ${num(edit)} again.` : stopHint(), 4000);
  historyUI(); // before the status line: a waiting row says so, and the stop's sentence comes last
  stoppedUI(edit);
  stagesUI(); generateUI();
}

function stoppedUI(edit = null) { // the status line under a stop (logic.stopHint): what keeps its strokes, what waits and what Enter does
  const waits = S.edits.filter((e) => e.state === "queued").map(num);
  status(stopHint({ edit: edit && num(edit), waits }), "hint");
}

// The shot displayed: its movie and the colour space of the movie's values, its EXR frames, and, as its fifth
// argument, options: framesSpace, the colour space the EXR frames are stored in, when it is not the plate's (the SDR-to-HDR
// pass writes ACES2065-1). The viewer draws and inspects the frames in that space.
function setShot(src, key, space = "@model", frames = null, { framesSpace = null } = {}) {
  dropLive(); // the shot itself, rough or composited, replaces the live preview
  S.shot = src ? { url: src, key, space, frames, framesSpace } : null;
  planSoon(); // the frame cache's line names the step displayed (planCaches)
  if (src) { if (shotVid.getAttribute("src") !== src) shotVid.src = src; }
  else { shotVid.removeAttribute("src"); shotVid.load(); }
  fitCanvas(src, key);
  render(); timelineUI();
}
// The canvas holds the picture displayed at its own size: the plate's, up to NATIVE_SIDE, or an upscaled step's, so that zoom
// reaches its pixels. Zoom counts the plate's pixels either way, and the wipe draws both sides in the same frame.
function fitCanvas(src, key) {
  if (!S.plate) return;
  const up = src ? Object.values(upOf(S.renders.get(key)) ?? {}).find((m) => m?.url === src) : null;
  const [w, h] = up?.size ?? colour.nativeSize(S.plate.spec.width, S.plate.spec.height, NATIVE_SIDE);
  if (view.width !== w || view.height !== h) { [view.width, view.height] = [w, h]; applyView(); }
}

// Once the shot of the current edits exists, it shows on every frame, playing or paused; the plate shows only in the wipe and
// while O is held. Frame 0 shows the edited first frame with the strokes while edits are made.
const held = { canvas: canvas([1, 1]), url: "" }; // the last shot frame drawn while paused: shown while the shot video seeks
const editingFirst = () => !!(S.draft || stroke || S.running || S.queued || S.hover || S.peek);

// Edits are layers (logic.hiddenAbove). While an edit of History is changed, the first frame shows the edits under it and
// its strokes. Its own old result is hidden, so a rubbed stroke leaves no generated paint behind, and so is every edit above
// it, which is likely to be generated again. The shot displayed keeps them on the other frames until Generate.
const under = { key: "", canvas: null };
S.viewEpoch = 0; // moves at a stop and at the Enter that lifts it: what was queued before is void (queue)
S.viewStopped = false; // a stop waits for Enter to run what waited (queueWaiting)
const changing = () => (S.draft?.on ? S.edits.indexOf(S.draft) : -1); // the place in History of the edit being changed: -1 for a new edit, or none
const hiddenEdits = () => hiddenAbove(S.edits.map((e) => ({ on: e.on, made: !!e.patch })), changing()).map((i) => S.edits[i]);
// After Generate (logic.awaitingPass): an edit above the edit made again waits for its own pass when it depends on it, and
// stays hidden until that pass ends. Only while a pass is on its way or a stop holds it: else nothing would bring it back.
const pendingPass = (e) => e.on && (e.state === "queued" || e.state === "generating");
function awaiting() {
  if (changing() >= 0 || !(S.queued || S.running || S.halted || S.edits.some(pendingPass))) return [];
  return awaitingPass(S.edits.map((e) => ({ ...record(e), basis: e.basis, on: e.on, made: !!e.patch, pending: pendingPass(e) }))).map((i) => S.edits[i]);
}
function firstFrame() { // the first frame of the edits displayed; for an edit changed, or selected with its pencil, the picture it paints on: the edits below it
  const changed = changing(), at = changed >= 0 ? changed : S.selected && !S.draft ? S.edits.indexOf(S.selected) : -1, wait = awaiting();
  if (at < 0 && !wait.length) return S.hero;
  const key = `${S.plate.id}|${S.draft?.id ?? ""}|${at}|${S.heroKey}|${wait.map((e) => e.id)}`;
  if (under.key !== key) Object.assign(under, { key, canvas: layered(at < 0 ? S.edits.length : at, (e) => !wait.includes(e) && upToDate(e)) });
  return under.canvas;
}

function keepFrame(src) {
  const [W, H] = [view.width, view.height], c = held.canvas;
  if (c.width !== W || c.height !== H) [c.width, c.height] = [W, H];
  c.getContext("2d").drawImage(src, 0, 0, W, H);
  held.url = S.shot.url;
}

function shotFrame() { // the shot at the playhead: a cached frame, the video when it shows that frame, or the frame held
  const cached = (!S.playing || S.memory) && caches.get(shotVid).get(S.frame);
  if (cached) return cached;
  if (shotVid.readyState >= 2 && (S.playing || !shotVid.seeking)) return shotVid;
  return !S.playing && held.url === S.shot.url ? held.canvas : null;
}

function render() {
  if (!S.plate || !S.hero) { xray.el.hidden = true; return; }
  if (keying()) return renderFluid();
  if (S.cmp && (S.cmp.edit ? !S.edits.includes(S.cmp.edit) : S.cmp.key !== S.heroKey)) endCompare(false); // other edits displayed: the pass compared was the old edits'; a row's strokes stay while the row does
  $("#wipe .label.left").textContent = S.cmp?.label ?? "Plate";
  $("#wipe .label.right").textContent = shownLabel();
  wantDeep(); // an image sequence's own values load around the playhead, as OpenRV's cache does
  const W = view.width, H = view.height, still = !S.playing;
  const first = still && S.frame === 0 && (!S.shot?.url || stale() || editingFirst());
  const pic = first || !S.shot?.url ? null : shotFrame();
  if (S.playing && S.shot?.url && !pic) return; // the shot video catches up in a frame: the last frame stays on screen
  const p = S.plate, model = modelSpace(), exact = [];
  let native = false; // the frame displayed came at native size from the frames route
  const exactOnly = colour.displayActive(S.display); // the colour tools moved: a source with EXR frames shows only those
  const draw = (src, space) => { // through OCIO from the colour space its values are in; false when it cannot draw yet
    const t0 = playStats ? performance.now() : 0, img = src ? look.image(src, S.display, space) : null, t1 = playStats ? performance.now() : 0;
    if (img) { ctx.drawImage(img, 0, 0, W, H); if (src.data) exact.push(true); }
    if (playStats && img && S.playing) { playStats.time("look", t1 - t0); playStats.time("copy", performance.now() - t1); } // main-thread time: the GPU's own shows as late frames
    return !!img;
  };
  // the plate in its own values, so a new plate colour space shows at once: an image sequence's frames once they arrive,
  // else the playback video (a video plate's own values at the working size), else the first frame as ingested
  const drawPlate = () => {
    if (still && draw(sharpFrame("plate", p.path), p.cs)) return void (native = true); // paused: the frame displayed at native size
    if (p.deep && drawsDeep(S.playing, holds(deep)) && draw(deep.get(S.frame), p.cs)) return; // playing: its EXR frames only once all are in
    if (p.deep && exactOnly && draw(deep.get(colour.exactFrame(deep.frames, S.frame)), p.cs)) return; // the colour tools moved: never the 8-bit movie
    const cached = (still || S.memory) && caches.get(plateVid).get(S.frame); // paused, or playing from memory
    if (cached) return void draw(cached, p.proxySpace);
    if (plateVid.readyState >= 2 && (!still || !plateVid.seeking)) return void draw(plateVid, p.proxySpace);
    if (S.frame === 0) draw(S.original, model);
  };
  const drawEdited = () => {
    if (S.pass === "first") { draw(S.hero, model); return "hero"; } // the First frame row: the edit as Klein made it, on every frame
    if (pic) {
      if (still && draw(sharpFrame("shot", sourcePath(S.shot, p.path)), S.shot.frames ? S.shot.framesSpace ?? p.cs : S.shot.space)) native = true; // paused: native size
      else if (!(S.shot.frames && (drawsDeep(S.playing, holds(deepShot)) || exactOnly) &&
                 draw(deepShot.get(exactOnly ? colour.exactFrame(deepShot.frames, S.frame) : S.frame), S.shot.framesSpace ?? p.cs))) draw(pic, S.shot.space); // the review's EXR frames: paused, all in, or the colour tools moved
      if (pic === held.canvas) return "held";
      if (still) keepFrame(pic);
      return "shot";
    }
    const blank = S.edits.find((e) => e.tool === "fluid" && e.on && e.state === "done" && !e.patch); // a fluid shot with no picture yet: its keyframes, on the black plate, until its live preview comes
    if (still && S.frame === 0) { // the first frame with its edits, in the model space; with none, the plate itself
      if (S.heroKey) draw(firstFrame(), model); else drawPlate();
      inWork(overlays);
      if (blank) inWork((w, h) => rowStrokes(blank, 1, w, h));
      return "hero";
    }
    drawPlate();
    if (blank) inWork((w, h) => rowStrokes(blank, 1, w, h));
    return "plate";
  };
  const edited = () => { // the edited side, then the keyframe of the fluid row hovered or clicked, on this frame
    const side = drawEdited(), fl = still && [S.hover, S.peek].find((x) => x?.tool === "fluid");
    if (fl) inWork((w, h) => rowStrokes(fl, 0.55, w, h));
    return side;
  };
  let compared = "waiting";
  const drawCompared = () => { // the wipe's left side: the pass Ctrl+clicked in the Render panel, at this frame, the plate until it has one; or a History row's strokes over the plate
    const c = S.cmp, at = Math.abs(cmpVid.currentTime - time(S.frame)) < 0.5 / p.fps;
    if (c.edit) { drawPlate(); inWork((w, h) => rowStrokes(c.edit, 1, w, h)); compared = "drawn"; return; }
    const ok = c.id === "first" ? draw(S.hero, model) // the First frame row: the edit as Klein made it
      : (still && draw(sharpFrame("cmp", sourcePath(c, p.path)), c.frames ? c.framesSpace ?? p.cs : c.space)) // paused: native size
        || (cmpVid.readyState >= 2 && !cmpVid.seeking && (S.playing || at) && draw(cmpVid, c.space));
    if (ok) compared = "drawn"; else drawPlate();
  };
  ctx.globalAlpha = 1;
  let shown = "plate";
  if (S.compare) drawPlate();
  else if (S.wipe !== null) {
    if (S.cmp) drawCompared(); else drawPlate();
    ctx.save(); ctx.beginPath(); ctx.rect(S.wipe * W, 0, W - S.wipe * W, H); ctx.clip();
    shown = edited();
    ctx.restore();
  } else shown = edited();
  view.dataset.picture = shown; // what the edited side shows: hero, shot, held or plate (tests/ui_mock.py reads it)
  placeLive();
  view.dataset.precision = exact.length ? "float" : "8-bit"; // an image sequence's own values, or 8-bit frames
  view.dataset.native = String(native); // paused, the frame displayed at the plate's own size
  view.dataset.compared = S.cmp ? compared : ""; // the wipe's left side: drawn once the pass compared has this frame
  inWork(drawCursor);
  if (S.inspect.on) timed("inspector", refreshInspector); // RV redraws its inspector with the view: the frame, the source, the pass, zoom and pan
  if (S.xray || !xray.el.hidden) timed("X-ray", drawXray); // on, or still to hide
  drew = true;
}

function renderFluid() { // a fluid shot: the keyframes on black, the shot LTX predicts, or the generated shot (the wipe shows both)
  const W = view.width, H = view.height, f = fluidEdit();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const cached = caches.get(shotVid).get(S.frame), made = f.state === "done" && f.made === fluidSig();
  const shot = () => ctx.drawImage(look.image(cached || shotVid, S.display, S.shot?.space ?? modelSpace()), 0, 0, W, H); // a decoded frame first: no seek shows
  if (f.version && S.wipe !== null && !S.compare && (cached || shotReady())) { // the wipe: this frame's painted keyframe, or black, against the shot
    const key = keyHere();
    if (S.cmp?.edit) inWork((w, h) => rowStrokes(S.cmp.edit, 1, w, h)); // a History row's strokes, over the blank plate
    else if (S.cmp) { if (cmpVid.readyState >= 2) ctx.drawImage(look.image(cmpVid, S.display, S.cmp.space), 0, 0, W, H); } // a Render step
    else if (key) ctx.drawImage(key.canvas, 0, 0, W, H); // no onion skins: the left side shows what this frame was given
    ctx.save(); ctx.beginPath(); ctx.rect(S.wipe * W, 0, W - S.wipe * W, H); ctx.clip(); shot(); ctx.restore();
  } else if (f.version && (S.playing ? made : f.view === "result") && !S.compare && (cached || shotReady())) shot(); // playing a made shot: never the keyframes
  else keysLayer(W, H);
  $("#wipe .label.left").textContent = S.cmp?.label ?? strokesLabel(NAME.fluid, num(f), true); $("#wipe .label.right").textContent = shownLabel();
  inWork(drawCursor);
  if (S.inspect.on) refreshInspector();
  if (!xray.el.hidden) drawXray(); // it hides: a fluid shot's keyframes have no matte
  drew = true;
}

function keysLayer(W, H) { // the keyframe on this frame; between keyframes, the two around it faintly, as onion skins
  const key = keyHere();
  if (key) return void ctx.drawImage(key.canvas, 0, 0, W, H);
  if (S.playing) return;
  const { prev, next } = nearKeys(fluidEdit().keys, S.frame);
  ctx.globalAlpha = 0.25;
  for (const k of [prev, next]) if (k) ctx.drawImage(k.canvas, 0, 0, W, H);
  ctx.globalAlpha = 1;
}

// A History row's strokes on the frame displayed: a fluid shot's keyframe on its own frame, an edit's strokes on the first
// frame, where edits are painted. A hovered or clicked fluid row shows its keyframe over the picture; the wipe's left side
// shows a row's strokes over the plate. A frame that holds none shows nothing more.
function rowStrokes(e, alpha, W, H) {
  if (e.tool !== "fluid") { if (S.frame === 0) strokes(e, alpha); return; }
  const key = e.keys.find((k) => k.frame === S.frame);
  if (!key) return;
  ctx.globalAlpha = alpha; ctx.drawImage(key.canvas, 0, 0, W, H); ctx.globalAlpha = 1;
}

function overlays(W, H) { // on the first frame: the strokes, then the edit taking shape inside them
  const e = S.running;
  if (e?.preview) ctx.drawImage(e.preview, 0, 0, W, H);
  else if (e?.latent) {
    [fx.width, fx.height] = [W, H];
    const f = fx.getContext("2d");
    f.globalCompositeOperation = "copy"; f.drawImage(e.latent, 0, 0, W, H);
    if (e.tool !== "light") { f.globalCompositeOperation = "destination-in"; f.drawImage(softMask(e), 0, 0); }
    ctx.drawImage(fx, 0, 0);
  }
  if (S.draft) strokes(S.draft, 1);
  const shown = S.hover ?? S.selected; // History: which edit is which, and the one selected
  // A selected Light edit shows its result alone: its strokes add light, so drawn over its result they would count it twice.
  // Hovered, its strokes show while the pointer stays, as every edit's do.
  if (shown && shown !== e && shown.strokes.length) strokes(shown, S.hover ? 0.55 : 1); // hovered, over the picture; selected, at full strength over the picture it paints on, a Light's too: its result is left out
  if (e && e.launched && !e.preview) { // the strokes stay until the first preview replaces them, then fade into it
    const t = e.shown ? (performance.now() - e.shown) / 350 : 0;
    if (t < 1) { strokes(e, 1 - t); if (e.shown) requestAnimationFrame(render); }
  }
}

function strokes(e, alpha) {
  if (e.tool === "erase") { // the area to clean: a red tint inside a light outline
    const W = e.mask.width, H = e.mask.height, r = Math.max(1.5, W / 640);
    [fx.width, fx.height] = [W, H];
    const t = fx.getContext("2d");
    t.globalCompositeOperation = "copy"; t.drawImage(e.mask, 0, 0);
    t.globalCompositeOperation = "source-in"; t.fillStyle = "#ff5040"; t.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.45 * alpha; ctx.drawImage(fx, 0, 0);
    t.globalCompositeOperation = "copy"; t.clearRect(0, 0, W, H);
    t.globalCompositeOperation = "source-over";
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) t.drawImage(e.mask, dx, dy);
    t.globalCompositeOperation = "destination-out"; t.drawImage(e.mask, 0, 0);
    t.globalCompositeOperation = "source-in"; t.fillStyle = "#fff4f0"; t.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.9 * alpha; ctx.drawImage(fx, 0, 0);
  } else if (e.tool === "light") { // light adds to the frame, as light does; shade darkens it
    if (e.shade) { ctx.globalAlpha = alpha; ctx.drawImage(e.shade, 0, 0); }
    ctx.globalAlpha = alpha; ctx.globalCompositeOperation = "lighter"; ctx.drawImage(e.paint, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  } else { // paint, at its own colour: through OCIO and the colour tools as the picture is, then cut by the strokes' own alpha
    const W = e.paint.width, H = e.paint.height, t = fx.getContext("2d");
    [fx.width, fx.height] = [W, H];
    t.globalCompositeOperation = "copy"; t.drawImage(look.image(e.paint, S.display, modelSpace()) ?? e.paint, 0, 0, W, H);
    t.globalCompositeOperation = "destination-in"; t.drawImage(e.paint, 0, 0);
    t.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha; ctx.drawImage(fx, 0, 0);
  }
  ctx.globalAlpha = 1;
}

function softMask(e) { // the edit mask with a soft edge, close to what the workflow composites with
  const key = `${e.strokes.length}:${e.snapped ?? 0}:${!!e.sam}`;
  if (e.soft?.key !== key) {
    const c = canvas([e.mask.width, e.mask.height]), x = c.getContext("2d");
    x.filter = `blur(${Math.max(2, Math.round(e.mask.width / 160))}px)`;
    x.drawImage(e.mask, 0, 0);
    e.soft = { key, canvas: c };
  }
  return e.soft.canvas;
}

function drawCursor() { // the brush outline, at its real size on the frame
  if (S.picking) return; // the in-frame picker shows its own cursor, and reads the frame without the outline
  if (!S.cursor || stroke || S.playing || S.mode || view.classList.contains("near-wipe")) return;
  ctx.lineWidth = Math.max(1.5, S.plate.work[0] / 900);
  ctx.strokeStyle = S.rub ? "#ffffff" : S.tool === "erase" ? "#ff8070" : S.color === "#000000" ? "#d8d8d8" : S.color;
  if (S.rub) ctx.setLineDash([6, 5]);
  ctx.beginPath(); ctx.arc(S.cursor[0], S.cursor[1], S.size / 2, 0, 2 * Math.PI); ctx.stroke();
  ctx.setLineDash([]);
}

function placeWipe() {
  const el = $("#wipe");
  el.hidden = S.wipe === null || !S.plate;
  if (el.hidden) return;
  const r = view.getBoundingClientRect(), box = $("#viewport").getBoundingClientRect();
  const top = Math.max(0, r.top - box.top), bottom = Math.min(box.height, r.bottom - box.top);
  Object.assign(el.style, { left: `${r.left - box.left + S.wipe * r.width}px`, top: `${top}px`, height: `${bottom - top}px` });
}

function setWipe(on) {
  if (!on && S.cmp) { S.cmp.wiped = false; endCompare(false); } // F6 ends a comparison with the wipe
  S.wipe = on ? S.wipe ?? 0.5 : null;
  $("#wipe-btn").setAttribute("aria-pressed", String(on));
  placeWipe(); render();
  hud(!on ? "Wipe off." : `Wipe: ${S.cmp?.label ?? "Plate"} on the left, ${shownLabel()} on the right.`);
}

function nearWipe(e) { // a press this close to the wipe line moves the wipe: it never paints
  if (S.wipe === null || !S.plate) return false;
  const r = view.getBoundingClientRect();
  return Math.abs(e.clientX - (r.left + S.wipe * r.width)) <= WIPE_GRAB;
}

function dragWipe(e, el) {
  e.preventDefault();
  el.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const r = view.getBoundingClientRect();
    S.wipe = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    placeWipe(); render();
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", () => el.removeEventListener("pointermove", move), { once: true });
}
$("#wipe .grip").addEventListener("pointerdown", (e) => dragWipe(e, e.currentTarget));

let hudTimer;
function hud(text, ms = 1600, corner = false) { // corner: full screen's frame number, in the bottom-right corner (app.css)
  const el = $("#hud");
  el.textContent = text;
  el.classList.toggle("corner", corner);
  el.classList.add("on");
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => el.classList.remove("on"), ms);
}

// ---------- Painting: the strokes wait for Generate (Enter), which makes the edit, then its shot ----------

let stroke = null, nav = null, pinch = null, inspectDrag = false;
const touches = new Map(); // fingers on the frame: two pan and zoom it, as Alt and Ctrl drags do with a mouse

view.addEventListener("pointerdown", (e) => {
  if (!S.plate) return;
  if (S.picking && e.button === 0) { e.preventDefault(); return pickAt(e); } // the in-frame picker takes the click, on any frame
  if (e.button === 0 && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && e.pointerType !== "touch") { // RV: Shift+click samples, the brush keeps the plain click
    e.preventDefault(); view.setPointerCapture(e.pointerId); inspectDrag = true; return inspectSample(e, true);
  }
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) return pinchStart();
    if (touches.size > 2 || pinch) return;
  }
  if (S.mode && e.button === 0 && !e.altKey && !e.ctrlKey && !e.metaKey) { // a colour edit: dragging changes the value, as in RV
    e.preventDefault();
    view.setPointerCapture(e.pointerId);
    S.scrub = { x: e.clientX, start: S.display[S.mode] };
    return;
  }
  if (e.button === 1 || (e.button === 0 && (e.altKey || e.ctrlKey || e.metaKey))) return navigate(e);
  if (e.button === 0 && nearWipe(e)) return dragWipe(e, view);
  const rub = S.rub || (e.pointerType === "pen" && (e.buttons & 32)); // the eraser tool, or a pen's eraser end
  if (e.button !== 0 && !rub) return;
  if (rub && eraserKey) eraserKey.dragged = true; // a stroke while E is held: at the release the eraser goes back as it was
  if (S.playing) pause();
  if (keying()) return paintKey(e, rub);
  const jumped = S.frame !== 0; // a stroke on another frame: the viewer goes back to the first frame, where edits are painted
  if (jumped) { seek(0); hud("Edits are painted on the first frame.", 3000); }
  if (rub) return rubOut(e);
  cancelQuietly("prefetch"); // a caption written for fewer strokes is outdated: this stroke's request replaces it, no fact for the log
  clearTimeout(S.prefetchTimer);
  mark(); // one undo step per stroke
  let d = S.draft;
  const to = strokeTarget({ draft: S.draft, current: S.selected, tool: S.tool }); // the current edit takes the strokes of its own tool
  if (to === "current") d = busy(S.selected) ? reopen(S.selected) : reopenDone(S.selected); // the edit changes: its passes and its render stop
  if (to === "new") { S.selected = null; S.peek = null; d = S.draft = newEdit(); } // a new edit: what renders goes on until Generate
  if (jumped) S.jumped = d; // the status line's note says it until this edit is generated or cancelled
  editingUI();
  view.setPointerCapture(e.pointerId);
  stroke = { tool: d.tool, color: S.color, size: S.size, points: [] };
  d.strokes.push(stroke);
  addPoint(d, e);
});

view.addEventListener("pointermove", (e) => {
  if (inspectDrag) return inspectSample(e, false); // Shift+drag: RV's sampleAtPoint, averaging
  if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch) return pinchMove();
  if (S.scrub) return setDisplay({ [S.mode]: colour.clampParam(S.mode, S.scrub.start + (e.clientX - S.scrub.x) * colour.PARAMS[S.mode].drag) });
  if (nav) return navigateMove(e);
  if (stroke && S.keyDraft) return addKeyPoint(S.keyDraft, e);
  if (stroke && S.draft) return addPoint(S.draft, e);
  if (!S.plate) return; // no plate open: the pointer over the frame reads no pixel
  S.cursor = frameAt(e);
  view.classList.toggle("near-wipe", nearWipe(e));
  if (!S.playing) requestAnimationFrame(render);
});
view.addEventListener("pointerleave", () => { S.cursor = null; if (!S.playing) requestAnimationFrame(render); });
view.addEventListener("pointercancel", (e) => view.dispatchEvent(new PointerEvent("pointerup", e))); // the browser took the touch: end as a lift
view.addEventListener("pointerup", (e) => {
  if (inspectDrag) { inspectDrag = false; S.inspect.sampling = false; return; }
  touches.delete(e.pointerId);
  if (pinch) { if (touches.size < 2) pinch = null; return; }
  if (S.scrub) { S.scrub = null; return leaveMode(); } // RV leaves the edit when the drag ends
  if (nav) { nav = null; view.classList.remove("panning"); return; }
  if (!stroke) return;
  stroke = null;
  if (S.keyDraft) { S.keyDraft = null; fluidUI(); return render(); }
  if (S.draft && !painted(S.draft)) return discard(); // everything was rubbed out
  prepareSoon();
});

function rubOut(e) { // the eraser works on the strokes in progress, or on the current edit
  let d = S.draft;
  const target = S.selected;
  if (!d && target?.strokes.length) d = busy(target) ? reopen(target) : reopenDone(target);
  if (!d) return hud("Nothing to erase: select an edit in History, or paint first.");
  cancelQuietly("prefetch"); // the request for the strokes before this erase is outdated: the next one replaces it
  clearTimeout(S.prefetchTimer);
  mark();
  view.setPointerCapture(e.pointerId);
  stroke = { tool: "rub", size: S.size, points: [] };
  d.strokes.push(stroke);
  addPoint(d, e);
}

const busy = (e) => e === S.running || e.state === "queued"; // an edit being generated, or waiting for its turn

function reopenDone(edit) { // a finished edit changes (strokes, words, the switch): strokes again until Generate; renders go on
  edit.kept = edit.strokes.length;
  edit.state = "drawing";
  S.draft = edit; // before History is drawn: its rows and the status line say what this edit hides
  historyUI();
  return edit;
}

function takeInputs(edit) { // the words and the Whole object switch belong to the edit being drawn, as they change
  edit.prompt = $("#prompt").value.trim();
  if (edit.tool === "erase") edit.whole = $("#whole").checked;
}

function prepareSoon(typing = false) { // the draft waits for Generate; SAM and the prompt writer start now, so Generate starts at once
  clearTimeout(S.prefetchTimer);
  if (!S.draft) return generateUI();
  takeInputs(S.draft); // the prefetch sees them: SAM finds the whole object first, then the prompt writer writes for its box
  if (typing) S.prefetchTimer = setTimeout(() => prefetch(S.draft), PREFETCH_MS); // not on every keystroke
  else { prefetch(S.draft); hud("Press Enter to make the edit, then the shot. Press Esc to cancel.", 2500); }
  generateUI();
}

function newEdit() {
  return { id: ++S.ids, tool: S.tool, color: S.color, prompt: "", seed: editSeed(SEED_ASKED, editsSeeded++) ?? ((Math.random() * 2 ** 31) | 0),
    strokes: [], on: true, state: "drawing", version: 0, basis: [], results: new Map(),
    paint: canvas(S.plate.work), mask: canvas(S.plate.work), patch: null, foot: null };
}

function addPoint(d, e) {
  const [x, y] = (S.cursor = frameAt(e));
  stroke.points.push([x, y, e.pressure || 0.5]);
  drawStroke(d, stroke, stroke.points.length - 1);
  render();
}

function rubStroke(layers, s, from = 0) { // an eraser stroke, taken out of every layer given
  for (const c of layers) c.globalCompositeOperation = "destination-out";
  for (let i = from; i < s.points.length; i++) {
    const [x, y, p] = s.points[i], [px, py] = s.points[Math.max(i - 1, 0)], r = (s.size * (0.5 + p)) / 2;
    for (const c of layers) line(c, px, py, x, y, r, "#fff");
  }
  for (const c of layers) c.globalCompositeOperation = "source-over";
}

function drawStroke(d, s, from = 0) {
  const pc = d.paint.getContext("2d"), mc = d.mask.getContext("2d");
  if (s.tool === "rub" && d.tool === "light") { rubStroke([mc], s, from); return rubLight(d, s, from); } // the mask, laid hard, goes hard; light and shade go soft
  if (s.tool === "rub") return rubStroke([pc, mc, d.shade?.getContext("2d")].filter(Boolean), s, from); // the eraser takes strokes away, whatever drew them
  for (let i = from; i < s.points.length; i++) {
    const [x, y, p] = s.points[i], [px, py] = s.points[Math.max(i - 1, 0)], r = (s.size * (0.5 + p)) / 2;
    line(mc, px, py, x, y, r, "#fff");
    if (s.tool === "paint") line(pc, px, py, x, y, r, s.color);
  }
  if (s.tool === "light") lightDabs(d, s, from);
}

// The light brush: soft dabs at a fixed spacing along the stroke (logic.dabsAlong), so the light never depends on how fast
// the hand moved. Light adds up ("lighter") at a flow that gives one stroke at most LIGHT.flow of its colour; a dark colour
// lays shade on its own layer (d.shade) the same way. The eraser takes both away in soft dabs (rubLight).
const carried = new WeakMap(); // stroke -> the distance walked since its last dab, between two pointer moves
function lightDabs(d, s, from) {
  const shade = dark(s.color), layer = shade ? (d.shade ??= canvas([d.paint.width, d.paint.height])) : d.paint;
  const pts = s.points.map(([x, y, p]) => [x, y, ((s.size * (0.5 + p)) / 2) * LIGHT.spread]);
  const { dabs, carry } = dabsAlong(pts, from, (r) => r * LIGHT.spacing, from ? carried.get(s) ?? 0 : 0);
  carried.set(s, carry);
  const c = layer.getContext("2d"), flow = dabFlow(shade ? LIGHT.shade : LIGHT.flow, LIGHT.spacing), rgb = shade ? "0, 0, 0" : rgbOf(s.color);
  c.globalCompositeOperation = shade ? "source-over" : "lighter";
  for (const [x, y, r] of dabs) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, k] of DAB_PROFILE) g.addColorStop(at, `rgba(${rgb}, ${(flow * k).toFixed(4)})`);
    c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  c.globalCompositeOperation = "source-over";
}

// The eraser on a Light edit: soft dabs with the brush's spacing, reach and profile take light and shade away (logic.rubDabs).
// A straight pass takes away all the light on its centre line, and less towards its edge: more than one pass of the brush
// lays anywhere, so new light fills an erased place with no edge. redrawStrokes replays it the same way.
function rubLight(d, s, from) {
  const pts = s.points.map(([x, y, p]) => [x, y, ((s.size * (0.5 + p)) / 2) * LIGHT.spread]);
  const { dabs, carry } = dabsAlong(pts, from, (r) => r * LIGHT.spacing, from ? carried.get(s) ?? 0 : 0);
  carried.set(s, carry);
  for (const layer of [d.paint, d.shade]) {
    const box = layer && dabsBox(dabs, layer.width, layer.height);
    if (!box) continue;
    const c = layer.getContext("2d"), img = c.getImageData(box.x, box.y, box.w, box.h);
    rubDabs(img.data, box, dabs, dabFlow(1, LIGHT.spacing));
    c.putImageData(img, box.x, box.y);
  }
}

const rgbOf = (hex) => { // "#rgb" or "#rrggbb" as "r, g, b"
  const h = hex.replace("#", ""), f = h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) || 0).join(", ");
};

function line(c, x0, y0, x1, y1, r, color) { // a stroke's segment; a press with no move is one dab of the brush, since a canvas draws no zero-length line
  if (x0 === x1 && y0 === y1) { c.fillStyle = color; c.beginPath(); c.arc(x0, y0, r, 0, 2 * Math.PI); c.fill(); return; }
  Object.assign(c, { strokeStyle: color, lineWidth: 2 * r, lineCap: "round", lineJoin: "round" });
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
}

function redrawStrokes(d) { // the strokes in the order they were made (logic.replayOrder), then SAM's object, cut by every rub
  for (const c of [d.paint, d.mask, d.shade]) c?.getContext("2d").clearRect(0, 0, c.width, c.height);
  for (const step of replayOrder(d.strokes, !!d.sam)) {
    if (step.stroke) { drawStroke(d, step.stroke); continue; }
    const object = snap(d.sam, [d.mask.width, d.mask.height]);
    for (const s of step.cuts) rubStroke([object.getContext("2d")], s);
    d.mask.getContext("2d").drawImage(object, 0, 0);
  }
  d.soft = null;
}

const painted = (d) => d.strokes.filter((s) => s.tool !== "rub").length; // SAM grows from these

function pinchStart() { // a second finger: the first one's stroke is taken back, then the two fingers pan and zoom
  if (stroke) dropStroke();
  const [a, b] = [...touches.values()];
  pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], start: { ...S.zoom } };
}

function pinchMove() {
  if (touches.size < 2) return;
  const [a, b] = [...touches.values()], s = pinch.start, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const k = Math.max(0.25, Math.min(16, s.k * (Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d)));
  const box = $("#viewport").getBoundingClientRect(), ox = pinch.m[0] - box.left - S.fit.x, oy = pinch.m[1] - box.top - S.fit.y;
  S.zoom = { k, x: ox - ((ox - s.x) * k) / s.k + m[0] - pinch.m[0], y: oy - ((oy - s.y) * k) / s.k + m[1] - pinch.m[1] }; // about where the fingers met
  applyView(); render();
}

function dropStroke() { // the stroke a finger began before the pinch goes, with its undo step
  const owner = S.keyDraft ?? S.draft, s = stroke;
  stroke = null; S.keyDraft = null;
  if (owner) {
    owner.strokes.splice(owner.strokes.lastIndexOf(s), 1);
    if (owner.canvas) { redrawKey(owner); if (!owner.strokes.length) fluidEdit().keys.splice(fluidEdit().keys.indexOf(owner), 1); } else redrawStrokes(owner);
  }
  S.past.pop(); undoUI();
  const d = S.draft;
  if (d && !painted(d) && !S.edits.includes(d)) S.draft = null; // nothing left of a new edit
  else if (d && S.edits.includes(d) && reuse(d)) { S.draft = null; historyUI(); touch(); } // a made edit back as it was
  render(); generateUI();
}

function navigate(e) { // RV: Alt or middle button drag pans (Shift locks the axis); Ctrl drag, or Alt with both buttons, zooms
  e.preventDefault();
  view.setPointerCapture(e.pointerId);
  const zoom = e.ctrlKey || e.metaKey || (e.altKey && (e.buttons & 5) === 5);
  nav = { zoom, lock: e.shiftKey && !zoom, x: e.clientX, y: e.clientY, start: { ...S.zoom }, at: [e.clientX, e.clientY] };
  view.classList.add("panning");
}

function navigateMove(e) {
  const s = nav.start;
  let dx = e.clientX - nav.x, dy = e.clientY - nav.y;
  if (!nav.zoom) {
    if (nav.lock) [dx, dy] = colour.lockAxis(dx, dy);
    S.zoom = { ...s, x: s.x + dx, y: s.y + dy };
  } else {
    const box = $("#viewport").getBoundingClientRect(), k = colour.dragZoomScale(s.k, dx, box.width); // RV's dragZoom
    S.zoom = colour.zoomAbout(s, k, nav.at[0] - box.left - S.fit.x, nav.at[1] - box.top - S.fit.y); // about the press point
  }
  applyView(); render();
}

function zoomTo(k, label = "Fit") { // about the viewport's centre, as RV's pixelRelativeScale
  const z = S.fit, box = $("#viewport").getBoundingClientRect();
  S.zoom = k === 1 ? { k: 1, x: 0, y: 0 } : colour.zoomAbout(S.zoom, colour.clampZoom(k), box.width / 2 - z.x, box.height / 2 - z.y);
  applyView(); render();
  hud(label);
}

const pixelZoom = (n) => zoomTo(colour.pixelScale(n, view.width, S.fit.w, devicePixelRatio), n >= 1 ? `${n}:1` : `1:${Math.round(1 / n)}`);
const widthZoom = () => { const box = $("#viewport").getBoundingClientRect(); zoomTo(box.width / S.fit.w, "Frame width"); }; // RV's Frame Width

// ---------- A fluid shot on a blank plate: keyframes painted in flat colours, then ainvfx-fluid ----------

const keying = () => !!fluidEdit()?.editing; // the fluid's keyframes are being painted: the first edit of a blank plate
const keyHere = () => fluidEdit()?.keys.find((k) => k.frame === S.frame);
const newKey = (frame) => ({ id: ++S.ids, frame, strokes: [], canvas: canvas(S.plate.work) });
const fluidEdit = () => S.edits.find((e) => e.tool === "fluid") ?? null; // a blank plate's fluid shot: History's first row
const newFluid = (o = {}) => ({ id: ++S.ids, tool: "fluid", prompt: o.prompt ?? "", seed: o.seed ?? SEED_ASKED ?? ((Math.random() * 2 ** 31) | 0), keys: [], strokes: [],
  on: o.on !== false, state: "drawing", version: 0, basis: [], results: new Map(), patch: null, foot: null, view: "keys", editing: !!o.editing });
const keysSig = (keys) => [...keys].sort((a, b) => a.frame - b.frame).map((k) => [k.frame, strokesSig(k.strokes)]); // a fluid shot's keyframes, as its record holds them
const sameKeys = (a, b) => JSON.stringify(JSON.parse(a || "{}").keys) === JSON.stringify(JSON.parse(b || "{}").keys);
// The fluid shot a render's full-size step made for this version of the fluid row, or null
const fluidMade = (e) => [...S.renders.values()].find((r) => r.fluid && r.active.some((a) => a.src === e && a.version === e.version))?.fluid ?? null;
// The plate under a render's edits: the plate itself, or on a blank plate the fluid shot its full-size step made, in the model space
// ainvfx-fluid's IC-LoRA guide halves the latent, a 32nd of the frame: a fluid pass's sides are multiples of 64. The shot
// preview's size, held to that, as close to its shape as it goes (fluidSteps)
const fluidSize = ([w, h]) => { const h64 = Math.max(64, Math.round(h / 64) * 64); return [Math.max(64, Math.round((h64 * w) / h / 64) * 64), h64]; };
// The render that made this fluid version's full size, other than r: its shot is taken back, and no preview pass runs for it
const fluidDonor = (r, version) => [...S.renders.values()].find((d) => d !== r && d.fluid && d.active?.some((e) => e.tool === "fluid" && e.version === version)) ?? null;
const plateUnder = (r) => (r?.fluid ? { ...S.plate, path: r.fluid.path, cs: modelSpace() } : S.plate);
// The edits are painted on the picture under them: over a fluid shot whose first frame is not made yet, an edit waits for it (fluidFirst)
const pictureReady = (e) => { const i = S.edits.indexOf(e); return !(i < 0 ? S.edits : S.edits.slice(0, i)).some((b) => b.tool === "fluid" && b.on && b.state === "done" && !b.patch); };

function enterFluid(view = "result") { // a blank plate opens as a fluid shot: the paint tool in a fluid colour, the keyframes, the panel. `view`: « keys » when its pencil selects it, so its keyframes show on the black plate
  const f = fluidEdit();
  setTool("paint");
  if (dark(S.colors.paint)) S.colors.paint = "#c8c8c8"; // black paint on a black plate shows nothing
  colorUI();
  $("#prompt").value = f.prompt ?? "";
  const made = fluidMade(f);
  if (made?.movie) { f.view = view; setShot(made.movie, "fluid"); }
  fluidUI(); timelineUI(); editingUI(); render();
  status(made ? "Fluid shot selected: change its keyframes or its text prompt, then press Enter." : "Blank plate: paint your fluid on a keyframe, describe it in the text prompt, then press Enter.", "hint");
}

function paintKey(e, rub) { // strokes go to the keyframe on the playhead's slot of the 8-frame grid
  const f = fluidEdit(), slot = snapKey(S.frame, S.plate.frames);
  if (slot !== S.frame) { seek(slot); hud(keyframeSlotLine(S.plate.first + slot), 2500); }
  let key = f.keys.find((k) => k.frame === slot);
  if (!key && rub) return hud("No keyframe on this frame to erase.");
  mark();
  if (!key) f.keys.push((key = newKey(slot)));
  f.view = "keys";
  view.setPointerCapture(e.pointerId);
  stroke = { tool: rub ? "rub" : "paint", color: S.color, size: S.size, points: [] };
  key.strokes.push(stroke);
  S.keyDraft = key;
  staleFluid();
  addKeyPoint(key, e);
}

function addKeyPoint(key, e) {
  const [x, y] = (S.cursor = frameAt(e));
  stroke.points.push([x, y, e.pressure || 0.5]);
  drawKeyStroke(key, stroke, stroke.points.length - 1);
  render();
}

function drawKeyStroke(key, s, from = 0) { // flat colour on the keyframe; the eraser takes it away
  const c = key.canvas.getContext("2d");
  c.globalCompositeOperation = s.tool === "rub" ? "destination-out" : "source-over";
  for (let i = from; i < s.points.length; i++) {
    const [x, y, p] = s.points[i], [px, py] = s.points[Math.max(i - 1, 0)];
    line(c, px, py, x, y, (s.size * (0.5 + p)) / 2, s.tool === "rub" ? "#fff" : s.color);
  }
  c.globalCompositeOperation = "source-over";
}

function redrawKey(key) {
  key.canvas.getContext("2d").clearRect(0, 0, key.canvas.width, key.canvas.height);
  for (const s of key.strokes) drawKeyStroke(key, s);
}

// what a fluid shot is made from: its keyframes, its words and its seed. Shots already made are kept by it, so Enter never makes one twice
const fluidSig = () => { const f = fluidEdit(); return f ? recordOf({ ...f, prompt: keying() ? $("#prompt").value.trim() : f.prompt ?? "" }) : ""; }; // its keyframes, words and seed

function staleFluid() { // the keyframes or the words changed: the shot displayed comes from the old ones, and a run of the old ones stops
  historyUI(); // the fluid row says what changed
  fluidUI(); timelineUI();
}

function copyKey() {
  const k = keyHere();
  if (!k) return hud("No keyframe on this frame to copy.");
  S.clip = k.strokes.map((s) => ({ ...s, points: s.points.slice() }));
  hud(`Keyframe ${S.plate.first + k.frame} copied: Ctrl+V pastes it on another frame.`);
}

function pasteKey() {
  if (!S.clip) return hud("Copy a keyframe first: Ctrl+C on its frame.");
  const f = fluidEdit(), slot = snapKey(S.frame, S.plate.frames);
  mark();
  let k = f.keys.find((x) => x.frame === slot);
  if (!k) f.keys.push((k = newKey(slot)));
  k.strokes = S.clip.map((s) => ({ ...s, points: s.points.slice() }));
  redrawKey(k);
  f.view = "keys";
  pause(); seek(slot); staleFluid(); render();
  hud(`Keyframe pasted on frame ${S.plate.first + slot}.`);
}

function deleteKey(k = keyHere()) {
  if (!k) return hud("No keyframe on this frame.");
  mark();
  fluidEdit().keys.splice(fluidEdit().keys.indexOf(k), 1);
  staleFluid(); render();
  hud(`Keyframe ${S.plate.first + k.frame} deleted: Ctrl+Z undoes it.`);
}

function jumpKey(dir) {
  const { prev, next } = nearKeys(fluidEdit().keys, S.frame), k = dir < 0 ? prev : next;
  if (k) { pause(); seek(k.frame); } else hud(dir < 0 ? "No keyframe before this frame." : "No keyframe after this frame.");
}

function dragKey(e, key, el) { // a keyframe dragged along the timeline lands on the nearest free slot of the grid; a click goes to it
  e.preventDefault();
  e.stopPropagation();
  el.setPointerCapture(e.pointerId);
  const box = $("#timeline").getBoundingClientRect(), n = S.plate.frames;
  let moved = false;
  S.draggingKey = true;
  const move = (ev) => {
    const to = moveKey(fluidEdit().keys, key, Math.round(((ev.clientX - box.left) / box.width) * n - 0.5), n);
    if (to === key.frame) return;
    if (!moved) { mark(); moved = true; }
    key.frame = to;
    el.dataset.frame = to;
    el.style.left = `${((to + 0.5) / n) * 100}%`;
    pause(); seek(to); staleFluid();
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", () => {
    el.removeEventListener("pointermove", move);
    S.draggingKey = false;
    if (moved) hud(`Keyframe moved to frame ${S.plate.first + key.frame}.`); else { pause(); seek(key.frame); }
    if (moved && !keying()) editFluid(); // a moved keyframe changes the fluid shot: it is selected, as its pencil selects it, so Enter makes it again on its seed
    keysUI(true);
  }, { once: true });
}

function keysUI(force = false) { // the keyframe diamonds on the timeline, over the slots of the 8-frame grid they snap to
  const box = $("#tl-keys"), p = S.plate, f = fluidEdit();
  const sig = f ? `${p.frames}|${f.keys.map((k) => k.frame).join(",")}` : "";
  if ((force || sig !== box.dataset.sig) && !S.draggingKey) {
    box.dataset.sig = sig;
    const pos = (fr) => `${((fr + 0.5) / p.frames) * 100}%`;
    box.replaceChildren(...(f ? [...keySlots(p.frames).map((fr) => {
      const tick = document.createElement("i");
      tick.className = "tl-slot";
      tick.style.left = pos(fr);
      return tick;
    }), ...f.keys.map((k) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tl-kf";
      b.dataset.frame = k.frame;
      b.style.left = pos(k.frame);
      b.title = `Keyframe at frame ${p.first + k.frame}: drag it to move it, click to go to it.`;
      b.addEventListener("pointerdown", (e) => dragKey(e, k, b));
      return b;
    })] : []));
  }
  for (const b of box.querySelectorAll(".tl-kf")) b.classList.toggle("on", +b.dataset.frame === S.frame);
}

// Generate on a fluid shot's keyframes, from generate: a new version, which the render queue makes as its first steps
// (fluidSteps). The same keyframes, text prompt and seed make nothing twice: launch finds it made, or made before (reuse).
function makeFluid(edit) {
  const p = S.plate;
  edit.keysMade = [...edit.keys].sort((a, b) => a.frame - b.frame).map((k) => (redrawKey(k), { frame: k.frame, canvas: snap(k.canvas, p.work) }));
  Object.assign(edit, { version: edit.version + 1, made: recordOf(edit), patch: null, basis: [], base: p.path, state: "done", force: false, waits: false });
  if (edit.keysMade[0]) edit.thumb = snap(edit.keysMade[0].canvas, [120, 80], "#000").toDataURL("image/jpeg", 0.8);
  const n = edit.keysMade.length;
  log(`Fluid shot v${edit.version}: started.\n  ${n === 1 ? "1 keyframe, at frame" : `${n} keyframes, at frames`} ${edit.keysMade.map((k) => p.first + k.frame).join(", ")}.\n  ${p.spec.width} x ${p.spec.height}, ${p.frames} frames at ${p.fps} fps.\n  Seed ${edit.seed}, prompt "${fluidPrompt(edit.prompt)}".`);
  if (keying()) leaveKeys(); else { recompose(); historyUI(); render(); }
  touch(0);
}

function editFluid() { // the fluid's keyframes and words again; the edits on its shot stay until a new shot is made
  const f = fluidEdit();
  if (!f || keying()) return;
  if (S.draft) launch(S.draft);
  Object.assign(S, { selected: null, peek: null, pass: null });
  f.editing = true;
  pause(); seek(nearestKey(f.keys.map((k) => k.frame), S.frame) ?? 0); // its keyframe nearest the frame displayed
  enterFluid("keys"); historyUI();
}

function leaveKeys() { // the keyframes close: the viewer shows the plate the fluid shot made, with the edits on it
  fluidEdit().editing = false;
  if (!S.draft) $("#prompt").value = ""; // the field holds the selected edit's words: the fluid shot is no longer selected
  S.pass = null;
  S.heroKey = null; recompose(); // the shot of the edits displayed, or none
  fluidUI(); historyUI(); render();
}

$("#b-depth").addEventListener("change", () => blankNote());
function depthUI() { // a blank plate opens in 8-bit; 16-bit needs SDR to HDR, offered once its files and nodes are found
  $("#b-depth").closest("label").style.display = S.hdrReady ? "" : "none";
  $("#b-depth").value = "8";
}
const blankTyped = () => ({ width: $("#b-width").value, height: $("#b-height").value, fps: $("#b-fps").value, frames: $("#b-frames").value });
const blankForm = () => blankSpec(blankTyped(), machine());

// What the blank plate will be, snapped to what LTX and ainvfx-fluid take, with a sentence for each value it does not take
// as typed (logic.blankChanges): while the person types, and after blankFit has put the values used in the fields
function blankNote(changed = blankChanges(blankTyped(), blankForm(), machine())) {
  const s = blankForm();
  $("#b-frames").max = String(Math.max(FLUID.minFrames, plateKeep(s, machine()).frames)); // the most frames: 20 s at the rate chosen, as this machine holds
  $("#b-limits").textContent = blankLimits(s, machine()); // the hint's limits, from FLUID
  $("#b-note").textContent = `${s.width} x ${s.height}, ${countText(s.frames)} frames at ${s.fps} fps: ${(s.frames / s.fps).toFixed(2)} s.` + changed.map((c) => ` ${c}`).join("") +
    (s.frames === FLUID.tested ? "" : ` ainvfx-fluid is tested at ${FLUID.tested} frames.`) + (S.fluidReady ? "" : ` ${FLUID_MISSING}`) +
    (blankDepth($("#b-depth").value) === HDR_DEPTH ? (S.hdrReady ? " 16-bit: Finish > SDR to HDR is on, and Export writes half-float EXR frames." : ` ${HDR_MISSING}`) : "");
  openGoUI();
}

function blankFit() { // a field left, or Open: every field shows the value the blank plate uses, and the note says which changed
  const typed = blankTyped(), s = blankSpec(typed, machine()), changed = blankChanges(typed, s, machine());
  for (const k of ["width", "height", "frames"]) $(`#b-${k}`).value = String(s[k]);
  $("#b-fps").value = String(s.fps);
  blankNote(changed);
}

async function openBlank(atStart = false) { // a black canvas LTX and ainvfx-fluid take, then a fluid shot on it
  if (!S.fluidReady) return status(FLUID_MISSING);
  blankFit(); // the fields show what is posted
  const spec = blankForm(), depth = blankDepth($("#b-depth").value);
  if (depth === HDR_DEPTH && !S.hdrReady) return status(HDR_MISSING);
  const r = await post("/paintaplate/blank", spec);
  if (!r.ok) throw new Error(await r.text());
  const { path } = await r.json();
  if (atStart && (S.plate || openCtl || $("#open").open)) return; // the page's start: the invitation's Open dialog, or a plate opened while the canvas was made, stays
  $("#open").close();
  await openPlate([], path, { fluid: { depth }, cs: modelSpace(), chosen: false });
  if (depth === HDR_DEPTH) { S.deliver.hdr = true; finishUI(); } // 16-bit: Finish > SDR to HDR, as on any SDR plate
}

function fluidUI() { // the panel, the tools and the help of a fluid shot; none of it outside one
  const f = fluidEdit(), on = keying();
  promptHint(); // a plate that opens, or keyframes that open or close
  $("#fluid").hidden = !on;
  if (S.plate) { previewUI(); stagesUI(); } // with the keyframes open: no half or quarter size, and the fluid shot's rows alone
  $("#history-empty").textContent = on ? FLUID_HELP : HISTORY_HELP;
  for (const t of ["erase", "light"]) $(`.tools [data-tool="${t}"]`).disabled = on && !f.patch; // they work on the fluid shot
  if (!on) return generateUI();
  const n = f.keys.length;
  $("#spec").textContent = `Fluid shot on a blank plate: ${S.plate.spec.width} x ${S.plate.spec.height}, ${S.plate.fps} fps, ${S.plate.frames} frames`;
  $("#fluid-state").textContent = `${n} keyframe${n === 1 ? "" : "s"}`; // the steps' progress shows in the Render panel
  generateUI();
}

// ---------- Edits: generate, keep, bypass, remove ----------

function queue(fn) { // one edit at a time, in order. A stop, and the Enter that lifts it, void what was queued before (S.viewEpoch): queueWaiting runs it again, by its state
  const epoch = S.viewEpoch;
  S.queued++;
  S.chain = S.chain.then(() => (epoch === S.viewEpoch ? fn() : undefined)).catch(quiet).finally(() => { S.queued--; touch(); });
}

const UP_TO_DATE = "The result is up to date. Press Ctrl+Enter to try another seed."; // Enter on a selected edit, or keyframes, that nothing changed, with nothing waiting
function heldFor(edit) { // an edit that stops for the person's words (an object's name, other words) stays selected: they go to it, then Enter
  if (S.draft) return; // strokes in progress keep the field and their words
  S.selected = edit;
  $("#prompt").value = edit.prompt ?? "";
}
const PAINT_FIRST = "Paint on the first frame, then press Enter."; // Enter with nothing painted and no edit selected

function launch(edit, another = false) { // Generate: the edit on the first frame, then its shot. A result it already has is used again, and launch returns the line that says so (enter). `another`: an edit already in History starts again with another seed
  if (S.draft === edit) S.draft = null;
  clearTimeout(S.prefetchTimer);
  if (!edit.strokes.length && !edit.keys?.length) return generateUI();
  takeInputs(edit);
  if (another && S.edits.includes(edit)) edit.seed = (Math.random() * 2 ** 31) | 0;
  if (edit.tool === "fluid" && edit.state === "done" && edit.made === recordOf(edit)) { leaveKeys(); return UP_TO_DATE; } // made, or being made
  if (!S.edits.includes(edit)) S.edits.push(edit);
  edit.launched = performance.now();
  S.selected = null; // made: no edit stays selected, so the next strokes and words start a new edit; the pencil selects one again
  $("#prompt").value = "";
  S.peek = null;
  if (reuse(edit)) {
    if (edit.tool === "fluid") { log(`Fluid shot v${edit.version}: reused, already made from the same keyframes, text prompt and seed.`); leaveKeys(); }
    else log(`Edit ${num(edit)}: unchanged, result reused.`);
    recompose(); historyUI(); render(); timelineUI();
    queueWaiting(() => queue(regenerateDependents));
    return edit.tool === "fluid" ? UP_TO_DATE : `Edit ${num(edit)}: unchanged, result reused. Press Ctrl+Enter to try another seed.`;
  }
  if (edit.refused?.record === recordOf(edit)) { // refused at the check's question and unchanged since: it stays as « No » left it
    Object.assign(edit, { state: "failed", left: true });
    heldFor(edit);
    recompose(); historyUI(); render(); timelineUI();
    return status(edit.refused.said, "hint");
  }
  preempt(); // Generate: the render step at work stops for this edit, and runs again later
  edit.state = "queued";
  if (edit.tool !== "fluid") edit.thumb ??= strokesThumb(edit); // a fluid shot's thumbnail is its first keyframe
  historyUI(); render();
  queueWaiting(() => { queue(() => generate(edit)); queue(regenerateDependents); }); // the edit, then the edits above it that depend on it; after a stop, what waited follows
  if (S.halted) stoppedUI(); // under a stop it waits for Enter
}

function reuse(edit) { // a result made on this plate from the same strokes, words, seed and switch, over the same edits, comes back without a pass
  const rec = recordOf(edit), under = activeBefore(edit).map(record), holds = (r) => !dependsOnChange(edit, under, r.basis ?? []);
  const same = edit.made === rec && !!edit.patch && holds(edit), hit = same ? null : [...(edit.results?.values() ?? [])].reverse().find((r) => r.made === rec && holds(r));
  if (!same && !hit) return false;
  if (hit) Object.assign(edit, hit);
  Object.assign(edit, { state: "done", force: false, kept: undefined, preview: null, latent: null });
  return true;
}

function keep(edit) { // the result just made, kept by what made it: the plate, strokes, words, seed and switch, and the edits under it
  const m = (edit.results ??= new Map()), key = `${edit.made}|${edit.basis.map((e) => `${e.id}.${e.version}`).join(",")}`;
  m.delete(key);
  m.set(key, { made: edit.made, patch: edit.patch, version: edit.version, foot: edit.foot, basis: edit.basis, base: edit.base, thumb: edit.thumb });
  while (m.size > RESULTS_KEPT) m.delete(m.keys().next().value);
}

async function regenerateDependents() { // after an edit ran: the edits above it that depend on it run again (needsRegen, as rebuild does)
  for (const e of [...S.edits]) {
    if (e.on && e.state === "done" && needsRegen(e)) await turn(e);
  }
  recompose(); historyUI(); render(); timelineUI();
}

// Enter after a stop lifts it. What was queued before Enter is void (queue), so the order never depends on how long a
// stopped pass takes to end: `first` is what Enter itself starts, then every edit that waited for its turn runs, in
// History's order, found by its state. With no stop to lift, only `first` runs.
function queueWaiting(first = null) {
  const lifted = !S.halted && S.viewStopped;
  if (lifted) { S.viewStopped = false; S.viewEpoch++; }
  first?.();
  if (!lifted) return;
  queue(async () => {
    for (const e of [...S.edits]) {
      if (!e.on || e.state === "drawing" || e === S.running) continue;
      if (e.state === "queued") await generate(e); else await turn(e); // what Enter started is made by now: nothing runs twice
    }
    recompose(); historyUI(); render(); timelineUI();
  });
}

function select(edit) { // a History row becomes the current edit: its words in the prompt field, its strokes on the frame
  if (edit && S.draft && S.draft !== edit) launch(S.draft); // the strokes in progress start before another edit is picked
  if (edit && S.selected !== edit) log(`Edit ${num(edit)} selected.`); // the log names the edit that the next strokes and words change
  S.selected = edit;
  S.peek = edit; // frame 0 shows its strokes until playback starts or an edit is launched
  if (edit) { setTool(edit.tool); $("#prompt").value = edit.prompt; if (edit.tool === "erase") $("#whole").checked = !!edit.whole; }
  else if (!S.draft) $("#prompt").value = "";
  if (edit) hud(`Edit ${num(edit)} selected: change its text prompt or its strokes, then press Enter. Press N to start a new edit.`, 3500);
  historyUI(); render();
}

function show(edit) { // a click on a History row: its strokes show on their frame and nothing is selected, so the next strokes start a new edit on top. Its pencil selects it
  if (S.selected && !S.draft) $("#prompt").value = "";
  S.selected = null;
  S.peek = edit; // its strokes show until playback starts or an edit is launched
  if (edit) hud(`${edit.tool === "fluid" ? `Fluid shot: keyframe ${S.plate.first + S.frame}` : `Edit ${num(edit)}: strokes`} displayed. Paint to start a new edit on top. Use the pencil to edit it.`, 3500);
  historyUI(); render();
}

function editingUI() { // the Editing tag and the New edit button: which edit new strokes and words change
  const e = S.selected ?? (S.edits.includes(S.draft) ? S.draft : null) ?? (keying() ? fluidEdit() : null), tag = $("#editing");
  tag.hidden = !e;
  if (e) tag.textContent = `Editing ${num(e)} · ${NAME[e.tool]}`;
  $("#new-edit").disabled = !S.plate || keying() || (!S.draft && !S.selected);
  generateUI(); noteUI();
}

function noteUI() { // the status line's held note, beside its latest fact: what the first frame hides while an edit changes, or where strokes land
  const changed = S.edits.includes(S.draft) ? S.draft : null;
  const above = changed ? hiddenEdits().map(num).sort((a, b) => a - b) : [];
  const text = above.length ? hidesNote(num(changed), above) : S.draft && S.draft === S.jumped ? "Edits are painted on the first frame." : "";
  const note = $("#status-note");
  if (note.textContent !== text) note.textContent = text;
  note.hidden = !text;
}

function nextEdit() { // New edit (N): the strokes in progress start now, and the next strokes make a separate edit
  if (!S.plate || keying()) return;
  if (S.draft) launch(S.draft);
  S.selected = null;
  $("#prompt").value = "";
  historyUI(); render();
  hud(`New edit: describe it in the text prompt, then paint. The tool stays ${NAME[S.tool]}.`, 2500);
}

function pickTool(t) { // the person picks a tool: another tool than the edit being worked on starts a new edit
  if (!keying() && toolEndsEdit({ draft: S.draft, current: S.selected }, t)) {
    if (S.draft) launch(S.draft);
    S.selected = null;
    $("#prompt").value = "";
    historyUI();
  }
  setTool(t);
}

function reopen(edit) { // the edit being generated, or waiting for its turn, changes: it stops and waits for Generate
  edit.token = (edit.token ?? 0) + 1;
  if (S.running === edit) { cancel("edit", "snap", "prefetch"); S.running = null; }
  edit.state = "drawing"; edit.preview = edit.latent = null;
  edit.kept ??= edit.strokes.length; // the strokes its last result was made from: a second Esc goes back to them
  S.draft = edit; // before History is drawn, as in reopenDone
  historyUI();
  return edit;
}

function stopPass(edit) { // the edit being generated stops, and it stays the current edit with its strokes, words and seed
  clearTimeout(S.prefetchTimer);
  select(edit); // its words, its tool and its switch come back to the prompt bar; strokes in progress on another edit join History first
  reopen(edit);
  recompose(); editingUI(); render();
}

function activeBefore(edit) {
  return S.edits.slice(0, S.edits.indexOf(edit)).filter((e) => e.on && e.patch);
}

async function baseUpload(below, before, size) { // the frame under an edit, uploaded once per set of edits below it
  const key = `${below.map((e) => `${e.id}.${e.version}`).join(",") || "plate"}@${size}`;
  if (!S.uploads.has(key)) S.uploads.set(key, uploadCanvas(snap(before, size), `base_${S.uploads.size}.png`));
  return S.uploads.get(key);
}

async function generate(edit) {
  if (!S.edits.includes(edit) || !edit.on || edit.state === "drawing") return; // changed since it was queued: it waits for Generate
  if (S.halted) return; // a stop: no job is posted until Enter, which runs what waits, by its state (queueWaiting)
  if (edit.refused?.record === recordOf(edit)) return; // « No » at the check's question: nothing of it runs until it changes (heldBack)
  if (edit.tool === "fluid") return makeFluid(edit); // no first-frame pass: its shot is its render's first steps
  if (!pictureReady(edit)) { edit.waits = true; historyUI(); return; } // the picture under it is not made yet: fluidFirst runs it once it is
  const token = (edit.token = (edit.token ?? 0) + 1);
  const alive = () => edit.token === token && S.edits.includes(edit) && edit.on;
  const p = S.plate, light = edit.tool === "light", tag = `e${edit.id}_${token}`;
  try {
    cancel("warm"); // an edit never waits for the warm-up: what it needs loads now
    S.running = edit;
    edit.saw = activeBefore(edit).map(record); // the edits under it as it starts: a change to them restarts it (rebuild)
    Object.assign(edit, { state: "generating", preview: null, latent: null, shown: null, left: false, leftWhy: null, editAsked: false, refused: null, page3Began: performance.now() }); // its time counts from here, a run of its own whatever started it
    recompose(); historyUI(); render();
    log(`Edit ${num(edit)}: ${NAME[edit.tool]} ${edit.prompt ? `"${edit.prompt}"` : "with no text prompt"}, seed ${edit.seed}${edit.tool === "erase" ? `, whole object ${edit.whole ? "on" : "off"}` : ""}, ${painted(edit)} stroke${painted(edit) === 1 ? "" : "s"}, over ${edit.saw.length} edit${edit.saw.length === 1 ? "" : "s"}.`);
    await edit.preparing; // the snap and the caption started when the strokes stopped: reused when nothing changed since
    if (!alive()) return;
    redrawStrokes(edit); // in one pass from its strokes, as a scene opened again draws them: the same images, the same job
    const { before, below, base, reference, cap } = await prepare(edit, S.edits.indexOf(edit), "edit");
    if (!alive()) return;
    if (!cap) { // an erase with no words that the prompt writer took for another object (logic.asksName): no Klein pass, its name first
      Object.assign(edit, { patch: null, preview: null, latent: null, state: "failed", left: true, editAsked: writerSaw(edit.caption?.others), force: false }); // History marks its row (data-asked) with what the writer saw
      heldFor(edit); // its name goes to it
      S.running = null;
      recompose(); historyUI(); render(); timelineUI();
      const fact = `Error: edit ${num(edit)}, the prompt writer took the stroke for another object. The edit stopped.`; // tests/ui_live.py reads « took the stroke for another object »
      log(fact);
      return status(`${fact} ${leftHint(edit.prompt)}`, "hint");
    }
    const show = (b) => alive() && createImageBitmap(b).then((bm) => {
      if (!alive() || edit.preview) return;
      edit.latent = bm;
      edit.shown ??= performance.now();
      render();
    });
    // 1. The edit preview, 768 px on the long side: its steps appear live inside the strokes. Paint may change a zone around them.
    status(`Edit ${num(edit)}: ${NAME[edit.tool]}, edit preview.`);
    const size = p.prev, values = { base, reference, start: light ? base : reference, caption: cap, seed: edit.seed,
      mask: await uploadCanvas(maskAt(edit, size), `${tag}_mask.png`), ...editSettings(edit, size, QUICK), prefix: `paintaplate/${p.id}/edits/e${edit.id}` };
    if (!alive()) return; // stopped while the mask was on its way to ComfyUI: no job is posted
    log(`Edit ${num(edit)}: Klein edit preview, ${size.join(" x ")}, ${QUICK.steps} steps.`);
    const quick = await run("edit", values, { kind: "edit", front: true, preview: show, progress: (f) => editProgress(edit, f / 2) }).done;
    if (!alive()) return;
    edit.preview = await loadImage(viewUrl(outputFile("edit", quick, "patch")));
    edit.shown ??= performance.now();
    edit.latent = null; render();
    // 2. The same seed at full size, starting from the edit preview: it resolves in place.
    status(`Edit ${num(edit)}: ${NAME[edit.tool]}, full size.`);
    log(`Edit ${num(edit)}: Klein full size, ${p.work.join(" x ")}, ${FULL.steps} steps, denoise ${FULL.denoise} from the edit preview.${edit.tool === "erase" ? "\n  Fill levelled with the background (Level Fill)." : ""}`);
    const work = p.work, start = snap(before, work);
    start.getContext("2d").drawImage(edit.preview, 0, 0, work[0], work[1]);
    const startName = await uploadCanvas(start, `${tag}_start.png`);
    const sized = { ...values, base: await baseUpload(below, before, work), start: startName,
      // an erase refines the edit preview, which has no object left: shown the original, Klein draws part of it back
      // a relight refines its edit preview at full size
      reference: edit.tool === "erase" || light ? startName : await uploadCanvas(editImage(edit, before, work), `${tag}_ref_full.png`),
      mask: await uploadCanvas(maskAt(edit, work), `${tag}_mask_full.png`), ...editSettings(edit, work, FULL),
      relight: light ? 1 : 0,
      // a shade stroke reaches Klein in words only (logic.lightIntent): darkened where painted, it reads as a streak
      level: edit.tool === "erase" };
    if (!alive()) return; // stopped while these were on their way: no job is posted
    const full = await run("edit", sized, { kind: "edit", front: true, progress: (f) => editProgress(edit, 0.5 + f / 2) }).done;
    if (!alive()) return;
    // a relight shows the frame as the export will make it: Klein's light on the plate's own detail
    edit.patch = await loadImage(viewUrl(outputFile("edit", full, light ? "relit" : "patch")));
    if (edit.tool === "erase") { // the check after an erase (logic.eraseCheck): an object it finds still there, or an area around it that changed too much, asks first (heldBack)
      const at = p.prev, after = snap(before, at), px = (c) => c.getContext("2d").getImageData(0, 0, at[0], at[1]).data;
      after.getContext("2d").drawImage(edit.patch, 0, 0, at[0], at[1]);
      const reach = Math.round(at[0] / EDIT_GROW) + QUICK.feather; // the band the edit reaches beyond the object, as editSettings grows its mask at this size
      const check = eraseCheck(px(after), px(snap(before, at)), px(maskAt(edit, at)), at[0], at[1], reach);
      if (check.why && !(await heldBack(edit, check, alive))) return;
      if (!alive()) return;
      const said = [check.changed === null ? "" : `${Math.round(check.changed * 100)}% of it changed`, check.edges === null ? "" : `edges held at ${check.edges.toFixed(2)}`];
      if (said[0] && !check.left) log(`Edit ${num(edit)}: the object is gone from the first frame (${said.filter(Boolean).join(", ")}).${beyondDetail(check)}`); // tests/gpu_matrix.py reads « (N% of it changed »
    }
    Object.assign(edit, { preview: null, latent: null, state: "done", version: ++S.vers, force: false, kept: undefined }); // versions are unique: a kept result never meets a new one
    edit.foot = footprint(edit);
    edit.basis = activeBefore(edit).map(record);
    edit.base = S.plate.path; // the plate it was made on
    edit.made = recordOf(edit); // the strokes, words, seed and switches this result came from: undo compares against it
    S.running = null;
    recompose();
    edit.thumb = thumbOf(edit);
    keep(edit);
    historyUI(); render(); timelineUI();
    status(`Edit ${num(edit)}: on the first frame. The shot renders next.`);
    log(`Edit ${num(edit)}: done in ${((performance.now() - edit.page3Began) / 1000).toFixed(1)} s.`);
  } catch (err) {
    if (edit.token === token) {
      Object.assign(edit, { state: edit.patch ? "done" : "failed", preview: null, latent: null });
      S.running = null; recompose(); historyUI(); render();
    }
    if (err?.message !== "cancelled") throw explained(err, `Edit ${num(edit)}`);
  }
}

// An erase that the check holds back (logic.eraseCheck, leftLines). History's row is marked as the question opens: tests/ui_live.py
// ends a GPU case on #history li[data-left], so a case that nobody watches never waits on the dialog. The first frame shows
// Klein's result under the question, under a version of its own, so no earlier render shows there. « Yes, render anyway »
// (Enter) keeps that first frame: true, and generate goes on to its shot, which takes the mark away. « No, cancel » (Esc)
// drops the result, and nothing of this edit runs again until its words, its strokes, its seed or its switch change
// (`refused`): neither what Enter runs after a stop (queueWaiting) nor a rebuild. Generate on the unchanged edit says again
// what to do. A question that is open (the OCIO one) is answered first; another pass of this edit, or its removal, drops
// this question (`current`).
async function heldBack(edit, check, alive) {
  const lines = leftLines(num(edit), check), patch = edit.patch, current = () => alive() && edit.patch === patch;
  Object.assign(edit, { preview: null, latent: null, state: "failed", left: true, leftWhy: check.why, force: false, version: ++S.vers });
  S.running = null;
  recompose(); historyUI(); render(); timelineUI();
  log(lines.fact);
  const anyway = await ask(lines.question, "Yes, render anyway", { enter: true, still: current, no: "No, cancel" });
  if (!current()) return false;
  if (!anyway) {
    const said = `${lines.fact} ${leftHint(edit.prompt)}`;
    Object.assign(edit, { patch: null, refused: { record: recordOf(edit), said } });
    heldFor(edit); // its new words go to it
    recompose(); historyUI(); render(); timelineUI();
    status(said, "hint");
    return false;
  }
  edit.left = false;
  log(lines.rendered);
  return true;
}

function editSettings(edit, size, pass) { // steps, denoise, and the growth and edge of the mask, for one Klein pass at `size`
  const zone = edit.tool === "paint"; // paint may change a zone around its strokes: room for an explosion and its glow
  return { steps: pass.steps, denoise: pass.denoise, grow: Math.round(size[0] / (zone ? PAINT_ZONE : EDIT_GROW)),
    ...(zone ? ZONE_SOFT : { feather: pass.feather, sigma: pass.sigma }) };
}

// What Klein's first pass needs: the whole object for an erase, the frame under the edit, and the caption. It runs when the
// strokes stop ("prefetch", cancelled by the next stroke) and again when the edit starts, which reuses what is still current.
// A pass's uploads and reads can outlast a stop (stopEdit, stopEverything) or a newer pass of the same edit: each moves the
// edit's token on. The check this gives then throws « cancelled », so what was waiting posts no further job.
const standing = (edit, token = edit.token) => () => { if (edit.token !== token) throw new Error("cancelled"); };

async function prepare(edit, index, kind) {
  const current = standing(edit);
  const below = (index < 0 ? S.edits : S.edits.slice(0, index)).filter((e) => e.on && e.patch), size = S.plate.prev;
  const before = layered(index < 0 ? S.edits.length : index);
  if (edit.tool === "erase" && !edit.whole && edit.sam) { edit.sam = null; edit.editCore = null; edit.snapped = ""; redrawStrokes(edit); } // Whole object turned off: the strokes alone
  if (edit.tool === "erase" && edit.whole && edit.snapped !== snapKeyOf(edit)) {
    edit.sam = null; edit.editCore = null; redrawStrokes(edit);
    await snapErase(edit, before, kind === "edit" ? "snap" : kind);
    edit.snapped = snapKeyOf(edit); // only once SAM has answered: a snap stopped half way, or new words, runs it again
  }
  const base = await baseUpload(below, before, size);
  const reference = await uploadCanvas(editImage(edit, before, size), `e${edit.id}_${painted(edit)}_ref.png`);
  current(); // the frame and the drawing are up: the prompt writer is asked only for a pass that still stands
  const key = () => [edit.tool, edit.prompt, bounds(edit.mask), painted(edit), edit.sam ? 1 : 0, edit.editCore ?? "", paintHues(edit).join(" "), below.map((e) => `${e.id}.${e.version}`)].join("|"); // a paint's colours too: a caption written before a stroke of another colour is not reused
  // no words, and an answer about another object: the writer looks once more, at the frame with all but the object dimmed
  // (dimFrame); a second answer about another object asks for the object's name (generate). Each look keeps its own key.
  const plain = key(), dimmed = `${plain}|dimmed`;
  let cap = edit.caption?.key === dimmed ? edit.caption.text : await captionFor(edit, reference, plain, kind);
  if (!cap && asksName(edit.tool, edit.prompt) && edit.caption?.key === plain) {
    const dim = await uploadCanvas(dimFrame(edit, before, size), `e${edit.id}_${painted(edit)}_dim.png`);
    current();
    cap = await captionFor(edit, dim, dimmed, kind, true);
  }
  current();
  if (cap && edit.tool === "erase" && edit.whole && edit.sam && await joinShadow(edit, before, kind)) // its cast shadow, when the caption cites one
    edit.caption.key = edit.caption.key === dimmed ? `${key()}|dimmed` : key(); // the caption that cites the shadow stays, under the key of the mask that now holds it
  return { before, below, base, reference, cap };
}

// what a set of strokes is: tool, colour, size, and the points themselves (a sum, so two strokes of the same length differ)
const strokesSig = (strokes) => strokes.map((s) => `${s.tool}:${s.color ?? ""}:${Math.round(s.size)}:${s.points.length}:${Math.round(s.points.reduce((a, q) => a + q[0] * 3 + q[1], 0))}`).join(";");
const recordOf = (e) => JSON.stringify({ base: S.plate?.path, keys: e.keys && keysSig(e.keys), strokes: strokesSig(e.strokes), tool: e.tool, prompt: e.prompt, seed: e.seed, whole: !!e.whole });

function prefetch(edit) { // the snap and the prompt writer start as the strokes stop: by the time the edit starts, they are often done
  if (!edit || !painted(edit) || !S.plate || S.halted) return; // under a stop no job is posted: Generate prepares the edit
  cancel("warm"); cancelQuietly("prefetch"); // this stroke's request replaces the last one: its stop is no fact for the log
  edit.preparing = prepare(edit, S.edits.indexOf(edit), "prefetch").catch(() => {});
}

async function snapErase(edit, before, kind = "snap") { // one SAM request per strokes and words at a time: a second caller waits for it
  const key = snapKeyOf(edit);
  if (edit.snapping?.key === key) {
    try { return await edit.snapping.promise; } catch (err) { if (err?.message !== "cancelled" || kind === "prefetch") throw err; }
  }
  const promise = findWhole(edit, before, kind);
  edit.snapping = { key, promise };
  try { return await promise; } finally { if (edit.snapping?.promise === promise) edit.snapping = null; }
}

function canvasBits(c, size) { // a mask canvas at `size`, as 0 and 1 per pixel
  const area = size[0] * size[1], d = c.getContext("2d").getImageData(0, 0, size[0], size[1]).data, m = new Uint8Array(area);
  for (let i = 0; i < area; i++) m[i] = d[i * 4] > 127 ? 1 : 0;
  return m;
}
const maskBits = async (file, size) => canvasBits(snap(await loadImage(viewUrl(file)), size), size); // a mask file of ComfyUI's, the same way

async function findWhole(edit, before, kind) { // SAM 3.1 finds the whole object under the erase strokes: by name, else point by point
  const size = S.plate.prev, k = size[0] / S.plate.work[0], area = size[0] * size[1];
  const pts = edit.strokes.filter((s) => s.tool !== "rub").flatMap((s) => s.points);
  const picks = [...new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (pts.length - 1))))]; // up to five points, one prompt each
  const points = Object.fromEntries(picks.map((i, j) => [`point_${j}`, JSON.stringify([{ x: Math.round(pts[i][0] * k), y: Math.round(pts[i][1] * k) }])]));
  status(`Edit ${num(edit)}: SAM 3.1 looking for the ${edit.prompt || "object"} under the stroke.`);
  const current = standing(edit), frame = await uploadCanvas(snap(before, size), `e${edit.id}_snap.png`);
  current();
  const out = await run("snap", { image: frame, words: edit.prompt, ...points, prefix: snapPrefix() }, { kind, front: true }).done;
  const painted = canvasBits(maskAt(edit, size), size), fileBits = (f) => maskBits(f, size);
  const objects = pickObjects({ painted, area,
    named: await Promise.all(outputFiles("snap", out, "named").map(fileBits)),
    points: await Promise.all(picks.map((_, j) => outputFile("snap", out, `point_${j}`)).filter(Boolean).map(fileBits)) });
  // no words: the prompt writer's box, cut to the stroke and to what most of these masks hold (logic.coreBox, writerBoxes);
  edit.editCore = objects.length && !String(edit.prompt ?? "").trim() ? coreBox({ painted, masks: objects, w: size[0], h: size[1] }) : null;
  const found = Math.max(0, outputFiles("snap", out, "named").length - 1), many = (k, one) => `${k} ${one}${k === 1 ? "" : "s"}`; // the blank frame comes first
  log(`Edit ${num(edit)}: SAM masks, ${objects.length} kept.\n  ${edit.prompt ? `${many(found, "object")} named "${edit.prompt}", ` : ""}${many(picks.length, "stroke point")}.`);
  if (!objects.length) return status(`Edit ${num(edit)}: no single object under the stroke. Clean removes the painted pixels only.`);
  const bits = new Uint8Array(area);
  for (let i = 0; i < area; i++) if (objects.some((m) => m[i])) bits[i] = 1;
  edit.found = { key: snapKeyOf(edit), bits, size }; // the object alone: its shadow joins it once the caption cites one (joinShadow)
  edit.sam = samMask(bits, size, edit);
  redrawStrokes(edit);
  render();
  status(`Edit ${num(edit)}: ${edit.prompt && found ? edit.prompt : "object"} found under the stroke. Clean removes the whole object.`, "hint"); // its name only when SAM 3.1 found it by that name
}

function samMask(bits, size, edit) { // a SAM mask (0 or 1 per pixel at `size`) as a canvas at the edit's mask size
  const c = canvas(size), d = c.getContext("2d"), img = d.createImageData(size[0], size[1]);
  for (let i = 0; i < bits.length; i++) if (bits[i]) img.data.fill(255, i * 4, i * 4 + 4);
  d.putImageData(img, 0, 0);
  return snap(c, [edit.mask.width, edit.mask.height]);
}

async function joinShadow(edit, before, kind) { // the object's cast shadow joins its SAM mask when the caption cites one (logic.shadowOf): true when it joins
  const box = shadowBox(edit.caption?.text), found = edit.found;
  if (!box || !found || found.key !== snapKeyOf(edit) || found.shadow === JSON.stringify(box)) return;
  const [w, h] = found.size, name = edit.prompt || "object";
  status(`Edit ${num(edit)}: SAM 3.1 looking for the shadow of the ${name}.`);
  const current = standing(edit), frame = await uploadCanvas(snap(before, found.size), `e${edit.id}_shadow.png`);
  current();
  const out = await run("snap", { image: frame, words: "shadow", prefix: snapPrefix() }, { kind: kind === "edit" ? "snap" : kind, front: true }).done;
  const shadow = shadowOf({ object: found.bits, box, w, h, shadows: await Promise.all(outputFiles("snap", out, "named").slice(1).map((f) => maskBits(f, found.size))) });
  found.shadow = JSON.stringify(box); // looked for: Generate after a prefetch does not ask again
  if (!shadow) { log(`Edit ${num(edit)}: no shadow of the ${name} next to it or under it.\n  Its SAM mask covers the ${name} only.`); return false; }
  edit.sam = samMask(found.bits.map((v, i) => v | shadow.bits[i]), found.size, edit);
  redrawStrokes(edit);
  render();
  log(`Edit ${num(edit)}: the ${name}'s shadow joins its SAM mask (${Math.round(100 * shadow.share)}% of the ${name}'s area).`);
  return true;
}

function footprint(edit) { // where the edit changed the frame, on a coarse grid, one cell wider
  const w = 96, h = Math.max(1, Math.round((w * S.plate.work[1]) / S.plate.work[0])), bits = new Uint8Array(w * h);
  if (edit.tool === "light") return { w, h, bits: bits.fill(1) };
  const d = snap(edit.patch, [w, h]).getContext("2d").getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] <= 8) continue;
    for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++)
      for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) bits[j * w + i] = 1;
  }
  return { w, h, bits };
}

const record = (e) => ({ id: e.id, version: e.version, tool: e.tool, foot: e.foot });
const needsRegen = (edit) => edit.base !== S.plate?.path || dependsOnChange(edit, activeBefore(edit).map(record), edit.basis);
// An edit's result holds while the picture under it is the one it was made on. One that waits for a fluid shot's first
// frame, or depends on an edit made again under it, stays out of every render until it is made again, as the first frame
// hides it: a fluid shot made again renders alone first. The render's key, its edits and the Render panel all read this.
const upToDate = (e) => !e.waits && !needsRegen(e);

// An edit's turn in a pass over History, once the plate under the edits is open. A result that holds for this plate and the
// edits under it comes back with no pass: its own, or one made before (reuse), with « reused » in the log when it was not
// displayed. Otherwise the edit runs again. A failed edit keeps its own rule: an erase that the check held back waits for its answer.
async function turn(e) {
  if (e.state === "failed") { if (!e.patch || e.force || needsRegen(e)) await generate(e); return; }
  if (e.state === "done" && (e.patch || e.tool === "fluid") && !e.force && !needsRegen(e)) return; // nothing it depends on changed; a fluid shot's first frame comes from its render
  const shown = e.state === "done" ? e.patch : null;
  if (!e.force && reuse(e)) { if (e.patch !== shown) log(`Edit ${num(e)}: reused, already made on the same plate with the same edits under it.`); return; }
  await generate(e);
}

async function remakeAll() { // after a bypass, a removal, another try or another plate under the edits: each active edit in turn
  for (const e of [...S.edits]) if (e.on && e.state !== "drawing" && e.state !== "queued") await turn(e);
  recompose(); historyUI(); render(); timelineUI();
}

function rebuild() { // after a bypass, a removal or another try: make again only what depends on the change; renders go on
  const r = S.running; // an edit being generated whose base changed, or which is to run again, stops now: its pass would be thrown away
  if (r && (r.force || !S.edits.includes(r) || !r.on || dependsOnChange(r, activeBefore(r).map(record), r.saw ?? []))) { log(`Edit ${num(r)}: pass stopped, queued again.`); stopEdit(r); }
  recompose(); historyUI(); render();
  queue(remakeAll);
}

const switched = (what, on) => `${what} ${on ? "is back on" : "is bypassed"}.`; // an eye in History: an edit, or the fluid shot

function toggle(edit) {
  mark();
  edit.on = !edit.on;
  if (!edit.on && S.running === edit) stopEdit(edit);
  status(switched(editName(edit), edit.on));
  rebuild();
  const r = S.renders.get(S.heroKey); // the set displayed now: made, it plays at once (showLatest); never made, it renders
  if (S.heroKey && !plateAlone(S.heroKey) && !(r && latestOf(r))) {
    pause(); seek(0); // its first frame, as the edits on make it, shows while it renders
    status(`${switched(editName(edit), edit.on)} This set of edits renders now: its first frame shows until its shot is made.`, "hint");
  }
}

function removeEdit(edit) {
  const i = S.edits.indexOf(edit);
  if (i < 0) return;
  mark();
  const n = editName(edit);
  if (S.running === edit) stopEdit(edit);
  if (S.draft === edit) S.draft = null;
  if (S.hover === edit) S.hover = null; // its row is gone before the pointer leaves it: its strokes must go too
  if (S.selected === edit) select(null);
  S.edits.splice(i, 1);
  if (edit.tool === "fluid") { S.edits.unshift(newFluid({ editing: true })); enterFluid(); } // a blank plate: empty keyframes to paint again
  told(`${n}: removed.`, "Ctrl+Z restores it.");
  rebuild();
}

function again(edit) { // a new seed for one edit; the edits above it follow if they depend on it
  if (!(edit.strokes.length || edit.keys?.length) || edit.state === "drawing") return;
  mark();
  Object.assign(edit, { seed: (Math.random() * 2 ** 31) | 0, on: true, force: true, launched: performance.now() });
  preempt(); // another try is a Generate: the render step at work stops for it
  const said = `${editName(edit)}: another try, seed ${edit.seed}`;
  if (S.halted) told(said, "It waits for Enter."); else status(`${said}.`);
  rebuild();
}

function stopEdit(edit) {
  edit.token = (edit.token ?? 0) + 1;
  cancel("edit", "snap", "prefetch");
  if (S.running === edit) S.running = null;
}

// ---------- Undo and redo: every change to the edits is one step, back and forth ----------
// A step is a snapshot of the edits in order, each with its strokes, words, seed and switches, plus the strokes in
// progress. Undo restores the snapshot; an edit whose result no longer matches its strokes, words or seed is made again.

function snapshot() {
  const rec = (e) => ({ e, strokes: e.strokes.slice(), prompt: e.prompt, seed: e.seed, on: e.on, whole: !!e.whole, matte: e.matte,
    keys: e.keys?.map((k) => ({ k, frame: k.frame, strokes: k.strokes.slice() })) }); // a fluid shot's keyframes, as an edit's strokes
  return { edits: S.edits.map(rec), draft: S.draft ? rec(S.draft) : null };
}

function mark() { // call before a change: the state undo comes back to
  S.past.push(snapshot());
  if (S.past.length > UNDO_MAX) S.past.shift();
  S.future = [];
  undoUI();
}

function restore(snap) {
  clearTimeout(S.prefetchTimer);
  cancel("edit", "snap", "prefetch", "warm"); // the edits change; renders go on, and what they make stays
  for (const e of [...S.edits, S.draft].filter(Boolean)) if (e.state === "generating" || e.state === "queued") e.token = (e.token ?? 0) + 1;
  Object.assign(S, { running: null, draft: null, hover: null, selected: null, peek: null }); // an undo or a redo ends the selection: the next strokes start a new edit
  const apply = ({ e, strokes, prompt, seed, on, whole, keys, matte }) => {
    const same = strokes.length === e.strokes.length && strokes.every((st, i) => st === e.strokes[i]);
    Object.assign(e, { prompt, seed, on, whole, matte });
    if (!same) { e.strokes = strokes.slice(); e.sam = null; e.snapped = ""; e.caption = null; redrawStrokes(e); }
    if (e.tool === "erase" && e.whole && !e.sam) e.snapped = "";
    if (keys) e.keys = keys.map(({ k, frame, strokes: st }) => { const same = st.length === k.strokes.length && st.every((x, j) => x === k.strokes[j]); k.frame = frame; if (!same) { k.strokes = st.slice(); redrawKey(k); } return k; });
    return e;
  };
  S.edits = snap.edits.map(apply);
  for (const e of S.edits) { // a result that matches, or one made before from the same strokes and words, is kept; rebuild() makes the rest
    if (e.tool === "fluid") { e.state = e.version ? "done" : "drawing"; continue; } // its version stays under the edits until the next Generate
    const current = e.patch && (e.made === recordOf(e) || reuse(e));
    e.force = !!e.patch && !current;
    e.state = e.patch ? "done" : "generating";
    if (!e.strokes.length) e.state = "done"; // nothing left to make: rebuild skips it
  }
  if (snap.draft) { S.draft = apply(snap.draft); S.draft.state = "drawing"; $("#prompt").value = S.draft.prompt; if (painted(S.draft)) prepareSoon(); }
  S.edits = S.edits.filter((e) => e.strokes.length || e.tool === "fluid"); // an edit undone to no strokes at all is gone; a blank plate keeps its fluid row
  if (!S.draft && !keying()) $("#prompt").value = ""; // in a fluid shot the words belong to the shot, not to an edit
  if (fluidEdit()) { S.keyDraft = null; staleFluid(); render(); }
  undoUI();
  rebuild();
}

function undo() {
  if (!S.past.length) return status("Nothing to undo.");
  S.future.push(snapshot());
  restore(S.past.pop());
  told(`Undone. ${S.past.length} ${S.past.length === 1 ? "step" : "steps"} left to undo.`, "Ctrl+Shift+Z redoes.");
}

function redo() {
  if (!S.future.length) return status("Nothing to redo.");
  S.past.push(snapshot());
  restore(S.future.pop());
  status(`Redone. ${S.future.length} ${S.future.length === 1 ? "step" : "steps"} left to redo.`);
}

function undoUI() {
  $("#undo-btn").disabled = !S.past.length;
  $("#redo-btn").disabled = !S.future.length;
}

function discard() { // Esc: drop the strokes in progress. An edit with a result goes back to it; an edit without one goes
  clearTimeout(S.prefetchTimer);
  const d = S.draft;
  if (!d) return S.selected && select(null);
  mark();
  stopEdit(d);
  if (S.draft === d) S.draft = null;
  if (d.patch) { // it had a result: go back to it
    if (d.kept !== undefined) { d.strokes.length = d.kept; redrawStrokes(d); d.snapped = snapKeyOf(d); }
    Object.assign(d, { state: "done", preview: null, latent: null, force: false, kept: undefined });
    status(`Edit ${num(d)}: change cancelled, last result kept.`);
  } else {
    const i = S.edits.indexOf(d);
    if (i >= 0) S.edits.splice(i, 1);
    status("Edit cancelled.");
  }
  recompose(); historyUI(); render(); touch();
}

// ---------- History ----------

const ICON = {
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  off: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  again: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/></svg>',
  del: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const STATE = { drawing: "Drawing", queued: "Waiting", generating: "Generating", failed: "Failed: try again" };
const WAITS_FLUID = "Waits for the fluid shot"; // an edit above a fluid shot whose first frame is not made yet (pictureReady)

function thumbOf(edit) { // the frame after this edit, cropped to where it changed
  const c = layered(S.edits.indexOf(edit) + 1), f = edit.foot;
  let [x0, y0, x1, y1] = [f.w, f.h, -1, -1];
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.bits[y * f.w + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const t = canvas([120, 80]), k = c.width / f.w;
  if (x1 < 0 || edit.tool === "light") { t.getContext("2d").drawImage(c, 0, 0, 120, 80); return t.toDataURL("image/jpeg", 0.8); }
  let [cx, cy, cw, ch] = [x0 * k, y0 * k, (x1 - x0 + 1) * k, (y1 - y0 + 1) * k];
  const want = Math.max(cw, (ch * 3) / 2) * 1.4; // 3:2, with a margin
  [cw, ch] = [Math.min(c.width, want), Math.min(c.height, (want * 2) / 3)];
  cx = Math.max(0, Math.min(c.width - cw, cx + (x1 - x0 + 1) * k / 2 - cw / 2));
  cy = Math.max(0, Math.min(c.height - ch, cy + (y1 - y0 + 1) * k / 2 - ch / 2));
  t.getContext("2d").drawImage(c, cx, cy, cw, ch, 0, 0, 120, 80);
  return t.toDataURL("image/jpeg", 0.8);
}

function strokesThumb(edit) { // the frame with the strokes, until the edit has a result
  const t = canvas([120, 80]), x = t.getContext("2d");
  x.drawImage(S.hero, 0, 0, 120, 80);
  if (edit.tool === "erase") { x.globalAlpha = 0.6; x.drawImage(whiteOf(edit.mask, "#ff5040"), 0, 0, 120, 80); }
  else if (edit.tool === "light") {
    if (edit.shade) x.drawImage(edit.shade, 0, 0, 120, 80);
    x.globalCompositeOperation = "lighter"; x.drawImage(edit.paint, 0, 0, 120, 80); x.globalCompositeOperation = "source-over";
  } else x.drawImage(edit.paint, 0, 0, 120, 80);
  return t.toDataURL("image/jpeg", 0.8);
}

function historyUI() {
  editingUI();
  const list = $("#history"), hidden = new Set(hiddenEdits()), awaits = new Set(awaiting());
  const rows = S.edits.filter((e) => e.tool !== "fluid" || e.keys.length || e.version); // a blank plate's empty fluid row shows nothing yet
  $("#history-empty").hidden = rows.length > 0;
  list.replaceChildren(...[...rows].reverse().map((e) => {
    const li = document.createElement("li");
    li.dataset.id = e.tool === "fluid" ? "fluid" : e.id; // the one fluid row: flows and tests find it by name
    li.className = [e.on ? "" : "off", e.state === "generating" || e.state === "queued" || e.state === "drawing" ? "busy" : "",
      e.state === "failed" ? "failed" : "", S.selected === e ? "selected" : S.peek === e ? "shown" : "", hidden.has(e) || awaits.has(e) ? "hidden-above" : ""].join(" ").trim();
    const asked = e.state === "failed" && e.editAsked; // the page asks for the object's name: true, or what the prompt writer saw (generate)
    const left = e.state === "failed" && e.left && !asked; // an erase that left its object (generate)
    if (asked) li.dataset.asked = "1";
    if (left) li.dataset.left = "1";
    li.innerHTML = `<img class="thumb" alt=""><div class="what"><span class="title"></span><small></small></div>
      <div class="acts"><button class="edit" title="${e.tool === "fluid" ? "Edit the keyframes and the text prompt." : "Edit the strokes and the text prompt."}">${ICON.edit}</button><button class="eye" aria-pressed="${e.on}" title="${e.on ? "Bypass this edit" : "Turn this edit back on"}">${e.on ? ICON.eye : ICON.off}</button>
      <button class="again" title="Try another seed">${ICON.again}</button><button class="del" title="Remove this edit">${ICON.del}</button></div>`;
    const img = li.querySelector(".thumb");
    const thumb = e.tool === "fluid" && e.keys.length ? snap([...e.keys].sort((x, y) => x.frame - y.frame)[0].canvas, [120, 80], "#000").toDataURL("image/jpeg", 0.8) : e.thumb;
    if (thumb) img.src = thumb; else img.removeAttribute("src");
    li.title = `Click to show the painted ${e.tool === "fluid" ? "keyframes" : "strokes"}. Ctrl+click to add them to the wipe. Use the pencil to edit.`;
    if (e.strokes.length || e.keys?.length) li.dataset.strokes = e.id; // the wipe's left side can show them (stepWipe)
    li.querySelector(".title").textContent = `${num(e)}. ${NAME[e.tool]}`;
    const what = e.tool === "fluid" ? e.prompt || `${e.keys.length} keyframe${e.keys.length === 1 ? "" : "s"}` : e.tool === "erase" ? (e.whole ? "Whole object" : "Painted area") : e.prompt || (e.tool === "light" ? "From the strokes" : "No text prompt");
    const small = li.querySelector("small");
    const forEnter = S.halted && e.on && e !== S.draft && (e.state === "queued" || e.force || (e.state === "generating" && e !== S.running)); // under a stop its turn comes at Enter: launched, another try, or marked by an undo step
    if (hidden.has(e)) small.textContent = `Hidden until edit ${num(S.draft)} is generated`;
    else if (forEnter || (STATE[e.state] && e.on)) {
      small.innerHTML = '<span class="state"></span>';
      small.firstChild.textContent = forEnter ? "Waits for Enter" : asked ? askedText(asked) : left ? (e.leftWhy === "beyond" ? "The area around the object changed" : "The object may still be there") : pictureReady(e) || e.state === "drawing" ? STATE[e.state] : WAITS_FLUID;
    } else if (e.on && !pictureReady(e)) small.textContent = WAITS_FLUID; // made on the fluid shot before it was made again: its turn comes with the new first frame
    else if (awaits.has(e)) small.textContent = "Waits to be generated again";
    else small.textContent = e.on ? what : `Bypassed: ${what}`;
    small.title = e.caption?.text ? `What Klein received: ${e.caption.text}` : what;
    li.querySelector(".edit").onclick = () => { if (e.tool === "fluid") return editFluid(); if (keying()) leaveKeys(); pause(); seek(0); select(e); };
    li.querySelector(".eye").onclick = () => toggle(e);
    li.querySelector(".again").onclick = () => again(e);
    li.querySelector(".del").onclick = () => removeEdit(e);
    li.querySelector(".again").disabled = e.state === "drawing" || !(e.strokes.length || e.keys?.length) || (e.tool === "fluid" && !S.fluidReady);
    if (matteChoices(e.tool).length) li.append(matteMenu(e));
    li.onmouseenter = () => { S.hover = e; render(); };
    li.onmouseleave = () => { S.hover = null; render(); };
    li.onclick = (ev) => {
      if (ev.target.closest("button")) return;
      if (ev.ctrlKey || ev.metaKey) return comparePass(`strokes:${e.id}`); // its strokes on the wipe's left side, over the plate
      const at = e.tool === "fluid" ? nearestKey(e.keys.map((k) => k.frame), S.frame) ?? 0 : 0; // a fluid shot's keyframe nearest the frame displayed; an edit's first frame
      if (keying()) leaveKeys();
      pause(); seek(at); show(S.peek === e && !S.selected ? null : e);
    };
    return li;
  }));
  if (S.hover && !$("#history").matches(":hover")) { S.hover = null; render(); } // a row rebuilt after the pointer left it: its strokes go
  markCompared();
  undoUI();
  exportUI(); timelineUI();
}

function matteMenu(e) { // under a paint's row, with its label: how much of the regenerated shot the composite keeps (logic.matteChoices)
  const label = document.createElement("label"), menu = document.createElement("select"), chose = matteChosen();
  label.className = "matte";
  label.title = "How much of the regenerated shot to keep in the composite.";
  label.append(Object.assign(document.createElement("span"), { textContent: "Matte strategy" }), menu);
  menu.replaceChildren(...matteChoices(e.tool).map((c) => {
    const o = document.createElement("option");
    o.value = c; o.title = MATTE_TIPS[c];
    o.textContent = c === "Auto" && chose ? `Auto: ${chose}` : c;
    return o;
  }));
  menu.value = matteOf(e);
  label.onclick = (ev) => ev.stopPropagation(); // a click on the menu or its label is not a click on the row
  menu.onchange = () => setMatte(e, menu.value);
  return label;
}

// What « Auto » chose for the paint matte of a render: its full size, else its preview; the render displayed by default
const matteChoseIn = (r) => r?.full?.found?.chose ?? Object.values(r?.previews ?? {}).map((pv) => pv.painted?.found?.chose).find(Boolean) ?? null;
const matteChosen = () => matteChoseIn(S.renders.get(S.heroKey));

function setMatte(e, strategy) { // the menu changed: the matte and the composite run again, then what depends on them, never the shot
  if (matteOf(e) === strategy) return;
  mark();
  e.matte = strategy;
  Object.assign(S, { hover: null, peek: null }); // the row rebuilds under the menu's popup: frame 0 shows the result, not the strokes
  recompose(); historyUI(); stagesUI(); exportUI(); touch(); // as a Finish switch: another render, whose shot the job index answers; « Auto » shows its choice in it
  const made = fullSizeMade(S.renders.get(S.heroKey)); // back to a strategy already rendered: it shows at once, nothing runs
  log(`Edit ${num(e)}: matte ${strategy}.${made ? "" : " The matte and the composite run again."}`);
}

function editProgress(edit, f) { // the state line of one History row, without rebuilding the list
  const el = $(`#history li[data-id="${edit.id}"] .state`);
  if (el && edit.state === "generating") el.textContent = `Generating ${Math.round(f * 100)}%`; // a late message of a stopped pass writes nothing
}

// ---------- In idle time: the shot, its mattes, the composite to play, then the export ----------

let idleTimer;
function touch(ms = IDLE_MS) { clearTimeout(idleTimer); idleTimer = setTimeout(idle, ms); }

// ---------- The render queue ----------
// Every set of edits shown since the plate opened is a render. Its steps fall in three classes: the preview, the full-size
// passes with their composite (the review), and the export, which runs only when Export asks for it. One step runs at a time,
// for the set of edits displayed alone (pickRender): its preview, then its full size, then its export. A set no longer displayed
// waits, and goes on at its next step when it shows again. Finish's steps run with the render's other steps, or wait for
// Generate when they are asked for after the render has made everything (waits). Nothing stops a step but Generate: a bypass, an undo or another
// edit lets it finish and keeps its result. Generate stops the step at work, whatever it is and wherever it is (preempt): nothing waits for a step to end.
// What every job made is also in the job index on disk.
const YIELD = new Error("yield"); // a render step gives way to an edit, or to the render of another set of edits now displayed

function freeze(e) { // what a render needs of an edit, as it is now: a later change to the edit never reaches the render
  if (e.tool === "fluid") return { src: e, id: e.id, version: e.version, tool: "fluid", prompt: e.prompt, seed: e.seed, keys: e.keysMade ?? [], foot: e.foot }; // its keyframes as Generate took them
  return { src: e, id: e.id, version: e.version, tool: e.tool, prompt: e.prompt, seed: e.seed, caption: e.caption?.text ?? "", matte: matteOf(e),
    hue: hueOf(e), patch: e.patch, mask: e.mask && snap(e.mask, S.plate.track), foot: e.foot };
}

function want(key, asked = false) { // the set of edits displayed becomes the most recently shown render, made from what it is now
  let r = S.renders.get(key);
  if (!r) {
    const active = S.edits.filter((e) => e.on && e.state === "done" && (e.patch || e.tool === "fluid") && upToDate(e));
    if (!active.length && !(plateAlone(key) && asked)) return null; // asked: Generate or Export makes the plate alone's render, minutes of work;
    r = { key, v: ++S.run, previews: {}, active: active.map(freeze), heroFrame: S.hero,
      cleanFrame: active.some((e) => e.tool === "erase") ? layered(S.edits.length, (e) => e.tool === "erase") : null };
    r.base = `paintaplate/${S.plate.id}/v${r.v}`;
    S.renders.set(key, r);
  }
  r.wanted = ++S.wants;
  return r;
}

// The render whose frames `r` can take at this size (logic.donorFor): an earlier render of more edits, with its own shot made
function donorOf(r, final) {
  if (r.own) return null; // Render in full asked for its own shot
  const sized = S.plate.shot.join("x"), carry = r.active.some((e) => e.tool !== "erase" && e.tool !== "fluid"), fv = (x) => x.active?.find((e) => e.tool === "fluid")?.version ?? null; // over the same fluid shot only
  const goal = final ? (carry ? "full" : "cleanfull") : carry ? "shot" : "clean";
  const ready = (d) => { const st = final ? d : d.previews[sized]; return !!st?.[carry ? "shot" : "clean"] && st.done?.[goal] !== undefined; };
  const key = donorFor(r.active.filter((e) => e.tool !== "fluid"), [...S.renders.values()].filter((d) => d !== r && !d.failed && !d.donor && ready(d) && fv(d) === fv(r))
    .map((d) => ({ key: d.key, active: d.active.filter((e) => e.tool !== "fluid"), wanted: d.wanted })), r.key); // the same edits under another matte strategy too
  return key ? S.renders.get(key) : null;
}

function renderInFull() { // Render in full: the set displayed made again with its own shot, the same edits and seeds
  const r = S.renders.get(S.heroKey);
  if (!r?.donor) return;
  S.renders.delete(r.key);
  const fresh = want(r.key);
  fresh.own = true;
  log(`Render v${fresh.v}: the edits of v${r.v} again, with their own shot.\n  v${r.v} used the frames of v${r.donor}.`);
  S.halted = false;
  queueWaiting(); // under a stop, Render in full lifts it as Enter does: the edits that waited run too
  stagesUI(); generateUI(); touch(0);
}

function nextClass(r) { // the class of a render's next step: "preview", "full" or "export"; null when it waits or is done
  if (r.failed) return null;
  plan(r, r.active);
  const pv = r.previews[S.plate.shot.join("x")] ?? {}, exporting = !!S.wantDownload && r.key === S.heroKey;
  for (const st of STAGES) {
    if (r.skip.has(st.id) || (st.preview ? pv : storeOf(r, st))?.done?.[st.id] !== undefined) continue;
    if (waits(r, st)) return null; // Finish's steps wait for Generate: every step before them is made
    return !st.final ? "preview" : !st.onDemand ? "full" : exporting ? "export" : null;
  }
  return null;
}

function pickRender() { // the render displayed, while it has a step to make: no other set of edits renders
  const r = S.renders.get(S.heroKey);
  return r && nextClass(r) ? r : null;
}

function preempt() { // Generate: the render step at work stops for the new edit, whatever the step and wherever it is: nothing waits. It runs again later
  const st = S.stage, r = S.piping;
  if (!st || !r) return;
  log(`Render v${r.v}: ${labelOf(STAGES.find((x) => x.id === st.id), r)}: stopped at ${Math.round(st.progress * 100)}% for the new edit. It continues when its edits are turned on again.`);
  st.stopped = true; // a job the step asks for after this, its upload done, is not posted (onStop)
  cancel(...RENDER_KINDS);
}

function idle() { // one render step at a time, from the render queue; the edits on the first frame go first
  if (!S.plate || S.halted) return; // Esc stopped what generates: Enter goes on
  if ((S.draft && S.edits.includes(S.draft)) || S.running || S.queued) return touch(); // an edit of this render changes; a new edit being painted lets it run
  if (S.heroKey) want(S.heroKey);
  if (S.piping) return; // the running step finishes; its render gives way at its next step when another must go first
  const r = pickRender();
  if (!r) { // nothing to render, as after an edit that ended without a result: Stop goes, Generate says what Enter can start
    if (S.renders.has(S.heroKey)) settle(S.renders.get(S.heroKey));
    return generateUI();
  }
  S.piping = r;
  r.go = true; // its steps run, and Finish's join them
  pipeline(r).then(() => { tallied(r); if (r.warning && r.key === S.heroKey) told(...r.warning); }).catch((e) => { // a warning stays the last line
    if (e === YIELD || e?.message === "cancelled") return;
    const st = STAGES.find((x) => x.id === S.stage?.id), mine = r.key === S.heroKey;
    r.failed = st?.id ?? "render"; // it waits for Generate, which tries it again
    const err = explained(e, `${labelOf(st, r) ?? "The render"}${mine ? "" : ` of v${r.v}, in the background,`}`);
    if (mine) { quiet(err); S.wantDownload = null; } // explained() logged the fact; a render in the background says no more
  }).finally(() => { settle(r); S.piping = null; S.stage = null; dropLive(); stagesUI(); exportUI(); generateUI(); touch(); });
}
function settle(r) { if (S.plate && !nextClass(r)) r.go = false; } // a render with nothing left to make, its plate still open: its generation is over, and a Finish step added now waits for Generate (waits)

const grow = (w, erase) => Math.max(4, Math.round(w / (erase ? COMPOSITE_GROW.erase : COMPOSITE_GROW.other))); // pixels at width w
const feather = (w) => Math.max(6, Math.round(w / COMPOSITE_FEATHER));
const gridAt = (w) => gridGrow(w, S.plate.spec.width, grow(S.plate.spec.width, true) + feather(S.plate.spec.width)); // blocks the clean plate pass grows its erased grid by at width w: as far as the composite pastes an erase

// Every step of a render, in order. `preview` steps run at the preview size, once per size, so going back to a size plays what
// it made at once. `final` steps run at full size right after them: the passes, then the full-size composite (the review) the viewer plays.
// Finish's steps follow: SDR to HDR's (`hdr`), then Upscale's (`up`), each of Upscale's results kept per upscaled size, as a
// preview step keeps one per preview size.
// The export (`onDemand`) writes the result for compositing, only when Export asks for it. It has no row in the Render panel
// (stagesUI): the status line says « export … », then « exported », and the log gives its lines.
const STAGES = [
  { id: "fluid", label: "Fluid shot, preview", ref: 25, preview: true }, { id: "fluidfull", label: "Fluid shot, full size", ref: 22, final: true }, // measured on a 96 GB GPU
  { id: "erase", label: "Track the object to clean", ref: 6 }, { id: "clean", label: "Clean plate pass, preview", ref: 10, preview: true },
  { id: "shot", label: "Shot, preview", ref: 20, preview: true }, { id: "track", label: "Track the paint, preview", ref: 16, preview: true },
  { id: "comp", label: "Composite, preview", ref: 14, preview: true },
  { id: "cleanfull", label: "Clean plate pass, full size", ref: 32, final: true }, { id: "full", label: "Shot, full size", ref: 45, final: true },
  { id: "trackfull", label: "Track the paint, full size", ref: 16, final: true },
  { id: "hdrshot", label: "Layer, HDR", ref: 45, final: true }, // a plate that holds values above 1.0: SDR to HDR on the shot, before the composite, which needs it
  { id: "review", label: "Composite, full size", ref: 12, final: true },
  { id: "hdrplate", label: "Plate, HDR", ref: 45, final: true, hdr: true }, { id: "hdrlayer", label: "Layer, HDR", ref: 45, final: true, hdr: true },
  { id: "hdr", label: "Composite, HDR", ref: 45, final: true, hdr: true }, // Finish > SDR to HDR (hdrSteps, plateHdr): the composite made again from the elements, a Light edit's one element, or the plate alone's « Plate, HDR » (labelOf)
  { id: "upplate", label: "Plate, upscaled", ref: 0, final: true, up: true }, { id: "uplayer", label: "Layer, upscaled", ref: 0, final: true, up: true },
  { id: "upcomp", label: "Composite, upscaled", ref: 0, final: true, up: true }, // Finish > Upscale (upscaleSteps, upscaleResult), on SDR to HDR's set when it is on
  { id: "export", label: "Export", ref: 10, final: true, onDemand: true },
];
// The steps a render runs, in their order: those its plan keeps (`skip`), and Export only while Export asks for it. The time
// left, the Render panel's status line, the line under the timeline, a stop and the log's « Steps: » read them.
const stepsOf = (skip, exporting = false) => STAGES.filter((st) => !skip?.has(st.id) && (!st.onDemand || exporting));
const REF = Object.fromEntries(STAGES.map((x) => [x.id, x.ref])); // each step's reference in seconds, by id (logic.stepGuess)
const previewOf = (r) => r?.previews?.[S.plate.shot.join("x")]; // what this preview size made for a set of edits
const upSize = () => upscaleTarget(S.plate.spec.width ?? S.plate.work[0], S.plate.spec.height ?? S.plate.work[1], S.deliver.upscale || S.upscaleAsk).join("x");
const upKey = (r) => `${hdrSet(r) ? "hdr/" : ""}${upSize()}`; // the stage and size Upscale works on, each with its own results, as their sets have their own folders (logic.setFolder)
const upOf = (r) => r?.ups?.[upKey(r)]; // what Upscale's steps made on the last stage, at the size asked for
const UPS = STAGES.filter((st) => st.up), UP_IDS = new Set(UPS.map((st) => st.id));
$("#help-export").textContent = exportWords({ kind: "edits", steps: { comp: labelOf(STAGES.find((st) => st.id === "review"), null) } }).help; // the Help's Export entry: the dialog's own line, then the format the composite keeps
const storeOf = (r, st) => (st.preview ? previewOf(r) : st.up ? upOf(r) : r); // where a step keeps its result: per preview size, per upscaled size, or once
const doneOf = (r, st) => storeOf(r, st)?.done?.[st.id]; // seconds a step took, if it ran
const upLast = (r) => (r?.skip ? UPS.filter((st) => !r.skip.has(st.id)).at(-1) : undefined); // the last of Upscale's steps this render makes: its result is the latest
const upscaled = (r) => !!upLast(r) && doneOf(r, upLast(r)) !== undefined; // Upscale's steps made their set, at the size asked for
// Finish's steps run within a generation: Generate's, a set of edits that renders, or Export's. A render's `go` holds from the
// start of its steps until it has nothing left to make (idle). A Finish switch turned on, or another size, after that adds
// Finish's steps in grey: they wait for Generate (enter). While the render's steps run, they join them.
const ofFinish = (st) => !!(st.hdr || st.up);
const waits = (r, st) => ofFinish(st) && !r.go && doneOf(r, st) === undefined && !(S.wantDownload && r.key === S.heroKey); // a Finish step not made yet
const finishNames = (steps) => FINISH.filter((o) => steps.some((st) => (o.id === "upscale" ? st.up : st.hdr))).map((o) => o.name); // the Finish passes these steps belong to
// The Finish steps that wait for Enter: on the render displayed, when it has not failed (waits), or every one of the plate
// alone's, which has no render before Generate (want). `skip`: the render's plan
const waitingSteps = (r, skip) => stepsOf(skip).filter((st) => ofFinish(st) && (r ? !r.failed && waits(r, st) : plateAlone(S.heroKey)));
const fullSizeMade = (r) => !!r?.review && STAGES.every((st) => !(st.hdr || st.up) || r.skip?.has(st.id) || doneOf(r, st) !== undefined); // the result is made: the composite, then each of Finish's steps the render plans
S.took = {}; // measured seconds per step, for this plate: the next estimates use them
let stepSeq = 0; // the order in which steps finish, kept per render (store.at): the Render panel lists them so (stepsInOrder)

function plan(r, all) { // the steps this set of edits needs: the erase pass for erases, Ripple for paint and light, no second size when the preview is full size
  const p = S.plate, [sw, sh] = p.shot, onePass = sw === p.work[0] && sh === p.work[1];
  const fl = all.some((e) => e.tool === "fluid"), active = all.filter((e) => e.tool !== "fluid"); // a blank plate's fluid shot: its steps first, the edits' read it as their plate
  const erase = active.some((e) => e.tool === "erase"), paint = active.some((e) => e.tool === "paint"), carry = active.some((e) => e.tool !== "erase");
  const tools = active.map((e) => e.tool), hdrOn = r.key === PLATE_ALONE || hdrWanted(), relight = tools.includes("light"); // Finish > SDR to HDR as the switch stands: its steps run on this render; the plate alone's render is SDR to HDR's own (logic.PLATE_ALONE)
  r.hdrAfter = S.hdrReady && hdrAfterComposite(p.spec, tools, hdrOn, p.headroom); // SDR to HDR on the composite's elements, after it (logic.hdrAfterComposite)
  const elements = r.hdrAfter && !relight; // the plate and the layer through SDR to HDR, then the composite made again; a Light edit's one element is its composite
  const up = !!S.deliver.upscale && S.upscaleReady, alone = !active.length, upAlone = r.key === PLATE_UP || (fl && alone && !(S.hdrReady && wantsHdr(p.spec, [], hdrOn))); // Finish > Upscale, as the switch stands: setFinish plans the render displayed again
  const keeps = up && !alone && upscaleKeeps(tools); // the plate and the layer are upscaled, then composited: SDR to HDR's when it is on
  const donor = fl ? fluidDonor(r, all.find((e) => e.tool === "fluid").version) : null, pvMade = !!donor?.previews?.[p.shot.join("x")]?.fluid; // made by another render
  r.skip = new Set([(!fl || (!pvMade && (!alone || !!donor))) && "fluid", !fl && "fluidfull", !erase && "erase", !erase && "clean", !carry && "shot", !paint && "track", (onePass || !erase) && "cleanfull",
    (onePass || !carry) && "full", (onePass || !paint) && "trackfull",
    !(S.hdrReady && !alone && holdsHdr(p.spec, p.headroom) && wantsHdr(p.spec, tools, hdrOn)) && "hdrshot", // a plate that holds values above 1.0: SDR to HDR on the new content, before the composite
    !elements && "hdrplate", !elements && "hdrlayer", !(r.hdrAfter || (alone && S.hdrReady && wantsHdr(p.spec, [], hdrOn))) && "hdr", upAlone && "hdr", // after the composite (hdrSteps), or on the plate alone (plateHdr)
    r.hdrAfter && relight && !fl && "export", // a relit result in HDR: Export zips SDR to HDR's frames (exportAlone)
    ...(active.length ? [] : ["comp", "review", "export"]), // the plate alone: SDR to HDR makes the result; Export zips its frames, and upscales them itself (exportAlone)
    !(keeps || (up && alone)) && "upplate", !keeps && "uplayer", !(up && !alone) && "upcomp",
    ...STAGES.filter((st) => st.preview && (!S.previewCap || (r.review && previewOf(r)?.done?.[st.id] === undefined))).map((st) => st.id)].filter(Boolean)); // no preview pass with the Preview menu at Off or Latent, and none at a new size once the render's full size is made
  r.lightOnly = active.length > 0 && active.every((e) => e.tool === "light");
  if (r.compResult) { const res = r.skip.has("hdr") ? r.compResult : r.done?.hdr !== undefined ? r.hdrResult : null; if (res) Object.assign(r, res); } // the result as the switch stands: SDR to HDR's replaces the composite's while it is on
  return r;
}

// What each step took on this machine, kept between sessions (logic.remember): its total, its lead before the sampler's
// first step and its tail after the last, per size, frame count and memory profile.
const TIMES_KEY = "paintaplate.step-times"; // only the steps whose jobs ran (logic.timeKey)
let TIMES = {};
try { TIMES = JSON.parse(localStorage.getItem(TIMES_KEY) ?? "{}") ?? {}; } catch { TIMES = {}; }
const stepSize = (id) => stepSizeOf(id, S.plate);
const stepKey = (id, hdr = false, loaded = false) => timeKey(timeId(id, hdr, loaded), stepSize(id), S.plate.frames, S.memoryProfile.name);
const familyNow = () => FAMILY[lastJob()] ?? null; // the models on the GPU as the next job starts: the last job's
const loadedFor = (id, before) => (S.memoryProfile.frees ? startsLoaded(id, before) : null); // on a GPU that frees memory: loaded or cold, kept apart (logic.timeId)
const makesHdr = (skip) => !!skip && !skip.has("hdrshot"); // SDR to HDR before the composite (a plate that holds values above 1.0) slows the steps after it
const timeStep = (id, skip) => (id === "cleanfull" && startsFromPreview(S.plate, S.previewCap) ? "cleanup" // the name a step's seconds go under: stage 2 alone apart from both stages,
  : id === "hdr" && skip && !skip.has("hdrlayer") ? "hdrcomp" : id); // and « Composite, HDR » made again from SDR to HDR's elements (no model) apart from SDR to HDR's model pass

function estimate(id, skip, before = familyNow(), left = 1) { // seconds: what this step took last time on this plate, else on this machine at this size, else logic.stepGuess. skip: the render's steps left out; before: the family loaded as it starts (logic.startsLoaded); left: the share of Upscale's windows still to sample (upscaleGuess)
  if (UP_IDS.has(id)) return upscaleGuess(id, left);
  const hdr = makesHdr(skip), t = timeStep(id, skip), loaded = loadedFor(t, before);
  if (S.took[timeId(t, hdr, loaded)]) return S.took[timeId(t, hdr, loaded)];
  const known = TIMES[stepKey(t, hdr, loaded)];
  if (known?.total) return known.total;
  if (t === "hdrcomp") return hdrCompSeconds(S.plate.frames, S.plate.work); // a job with no model, which SDR to HDR's reference would count as one
  return t === "cleanup" ? stageTwoGuess(REF, S.plate, S.memoryProfile.name) : stepGuess(id, REF[id], S.plate, S.memoryProfile.name, hdr, before);
}

async function step(r, id, work, store = r) { // run one step of a render, timed and shown; preview steps keep their result per size
  if (store.done?.[id] !== undefined || r.skip?.has(id)) return;
  if (S.running || S.queued || pickRender() !== r) throw YIELD; // an edit, or a step of a more urgent render, goes first
  const t0 = performance.now(), before = familyNow(), notRun = jobsNotRun(), label = labelOf(STAGES.find((x) => x.id === id), r);
  let guess = Math.round(estimate(id, r.skip, before));
  const stage = S.stage = { key: r.key, id, progress: 0, t0, first: null, last: null, sized: UP_IDS.has(id) ? upKey(r) : null, page3Before: before, // first, last: [seconds since t0, progress] at the sampler's first and latest step; sized: the size one of Upscale's steps works at; page3Before: the family loaded as it started
    posted: false, left: 1, announce: () => { guess = Math.round(estimate(id, r.skip, before, stage.left)); log(`Render v${r.v}: ${label}: about ${span(guess)}.`); } }; // logged as its first job is posted (onPost), for the work left then: left, the share of Upscale's windows that the job index has not answered (upscalePart)
  stagesUI();
  const progress = (f) => {
    if (S.stage !== stage) return;
    if (f > (stage.last?.[1] ?? 0)) { stage.last = [(performance.now() - t0) / 1000, f]; stage.first ??= stage.last; }
    stage.progress = f;
    stagesUI();
  };
  await work(progress);
  dropLive();
  const dt = (performance.now() - t0) / 1000, t = timeStep(id, r.skip);
  if (jobsNotRun() === notRun && !UP_IDS.has(id)) { // a step whose jobs were answered without running (the job index, ComfyUI's cache) keeps no time; Upscale's depends on the plate's windows the index holds (upscaleGuess)
    TIMES = remember(TIMES, stepKey(t, makesHdr(r.skip), loadedFor(t, before)), { total: dt, lead: stage.first?.[0] ?? dt, tail: stage.last?.[1] >= 0.99 ? dt - stage.last[0] : 0, at: Date.now() });
    try { localStorage.setItem(TIMES_KEY, JSON.stringify(TIMES)); } catch { /* a private window: the session's own times still serve */ }
    S.took[timeId(t, makesHdr(r.skip), loadedFor(t, before))] = dt;
  }
  (store.done ??= {})[id] = dt; (store.at ??= {})[id] = ++stepSeq;
  for (const n of STEP_FLOWS[id] ?? []) (r.flows ??= new Set()).add(n); // the render's record of its workflows
  S.stage = null;
  const fromIndex = !stage.posted && jobsNotRun() > notRun; // every job of the step taken from the job index: no time to tell
  (r.tally ??= { index: 0, ran: 0 })[fromIndex ? "index" : "ran"]++;
  log(`Render v${r.v}: ${label}: ${fromIndex ? "from the job index" : doneIn(dt, guess)}.`);
  stagesUI();
}
function tallied(r) { // a render made: how many of its steps came from the job index, and how many ran, once it took any from it
  const t = r.tally;
  r.tally = null;
  if (t?.index) log(`Render v${r.v}: ${t.index} step${t.index === 1 ? "" : "s"} came from the job index, ${t.ran ? `${t.ran} ran` : "none ran"}.`);
}

function reused(r, store, id, take) { // a step that a render with the same erases made already: its result is used again
  if (store.done?.[id] !== undefined) return;
  take();
  (store.done ??= {})[id] = 0; (store.at ??= {})[id] = ++stepSeq;
  for (const n of STEP_FLOWS[id] ?? []) (r.flows ??= new Set()).add(n); // taken again: its workflows made it
  log(`Render v${r.v}: ${labelOf(STAGES.find((x) => x.id === id), r)}: reused from an earlier render (same Clean edits).`);
}

// A Finish step's jobs, kept with its result as the page posts them, or takes them from the job index (comfy.run): Finish's
// ComfyUI graph instantiates them (finishJobsOf, graph.finishGraph), so one source gives each job to the post and to the graph.
// A step made again keeps only its own jobs.
const finishJobs = (store, id) => ((store.export3Jobs ??= {})[id] = []);
function finishRun(jobs, name, values, opts) { jobs.push({ name, values: { ...values } }); return run(name, values, opts); }

// SDR to HDR on a plate with no edit (logic.plateAlone): one step on the plate itself, at the working size, its frames brought
// back to the plate's size and level by HDR Match in the workflow. The viewer plays them, and Export zips them as they are.
async function plateHdr(r) { // the plate alone: SDR to HDR on the plate, Upscale on its result, or both
  const p = plateUnder(r), key = r.key, base = r.base;
  if (r.fluid && r.skip.has("hdr") && !upLast(r)) return S.wantDownload && key === S.heroKey ? exportAlone(r) : undefined; // the fluid shot alone, with no Finish step
  if (!r.told) {
    r.told = true;
    const passes = [!r.skip.has("hdr") && "SDR to HDR", upLast(r) && "Upscale"].filter(Boolean);
    log(`Render v${r.v}: no edit, the plate through ${passes.join(" and ")}.\n  Steps: ${stepsOf(r.skip).map((st) => labelOf(st, r)).join("; ")}.`);
  }
  await step(r, "hdr", async (progress) => {
    const out = await finishRun(finishJobs(r, "hdr"), "hdr", { ...S.memoryProfile.slots, path: p.path, color_space: p.cs, config: S.ocio.config, max_frames: p.frames,
      width: p.work[0], height: p.work[1], plate_width: p.spec.width, plate_height: p.spec.height, fps: Math.round(p.fps), cond_fps: hdrFps(p.fps),
      ...plateMovie(p), prefix: `${setFolder(base, { hdr: true })}/plate/f`, video_prefix: `${setFolder(base, { hdr: true })}/plate_movie`, view_space: logSpace(), movie_fps: p.fps, live: liveEvery(previewMode) },
      { kind: "hdr", progress, live: showLive }).done;
    const hf = outputFile("hdr", out, "hdr"), m = outputFile("hdr", out, "movie"); // a job taken from the index keeps its own folder
    Object.assign(r, { hdr: folderOf("hdr", out, "hdr"), hdrFrames: hf ? `output:${hf.subfolder}/${framePattern(hf.filename)}` : null,
      hdrMovie: m ? viewUrl(m) : null, run: hf ? hf.subfolder.replace(/\/hdr\/plate$/, "") : base });
    r.compResult ??= resultOf(r); // the fluid shot's own result, which SDR to HDR's replaces while the switch is on (plan)
    Object.assign(r, { review: r.hdrMovie, reviewSpace: logSpace(), reviewFrames: r.hdrFrames, reviewFramesSpace: HDR_FRAMES }); // the result displayed
    r.hdrResult = resultOf(r);
  });
  if (r.done?.hdr !== undefined && key === S.heroKey && !upscaled(r)) { // SDR to HDR's result displayed; Upscale's step follows while it is on
    const label = labelOf(STAGES.find((st) => st.id === "hdr"), r); // « Plate, HDR », as the Render panel names the step
    showStep(r.review, key, r.reviewSpace, r.reviewFrames, { framesSpace: r.reviewFramesSpace }, label);
    stagesUI(); exportUI();
    const st = upLast(r);
    if (!S.wantDownload) status(ready(label, " with its EXR frames at full precision",
      st ? `Upscale is next: about ${span(estimate(st.id, r.skip))}.` : "Use Export to write them out for compositing."), "hint");
  }
  await upscaleResult(r);
  if (key !== S.heroKey) return log(`Render v${r.v}: ${labelOf(upLast(r) ?? STAGES.find((st) => st.id === "hdr"), r)}: ready, in the background.`);
  upscaledShown(r, key);
  stagesUI(); exportUI();
  if (S.wantDownload) return exportAlone(r);
}
// A blank plate's fluid shot, the first steps of its render: at the shot preview's size when the Preview menu asks for it,
// then at full size, in the render's folder. A render of the same version takes the full size from the one that made it.
// Its first frame is the picture the edits are painted on (fluidFirst).
async function fluidSteps(r, fl) {
  const p = S.plate, blank = p.path.split(/[\\/]/).pop(), alone = !r.active.some((e) => e.tool !== "fluid");
  if (!r.told && alone) {
    r.told = true;
    log(`Render v${r.v}: 1 edit (Fluid 1), seed ${fl.seed}, ${S.previewCap ? `shot preview at ${fluidSize(p.shot).join(" x ")}` : "shot preview off"}.\n  Steps: ${stepsOf(r.skip).map((st) => labelOf(st, r)).join("; ")}.`);
  }
  const make = (dir, size) => async (progress) => {
    const keys = [];
    for (const k of fl.keys) keys.push({ frame: k.frame, image: await uploadCanvas(snap(k.canvas, [p.spec.width, p.spec.height], "#000"), `fluid_v${fl.version}_key${k.frame}.png`) });
    const out = await run("fluid", { ...S.memoryProfile.slots, path: p.path, config: S.ocio.config, color_space: "@model", max_frames: p.frames, keys: JSON.stringify(keys),
      prompt: fluidPrompt(fl.prompt), seed: fl.seed, width: size ? size[0] : 0, height: size ? size[1] : 0, prefix: `${dir}/plate`, video_prefix: `${dir}/preview`,
      control_prefix: `${dir}/control/c`, first_prefix: `${dir}/first`, ...plateMovie(p), live: liveEvery(previewMode) }, { kind: "fluid", progress, live: showLive }).done;
    const movie = outputFile("fluid", out, "video"), first = outputFile("fluid", out, "first");
    return { path: `${folderOf("fluid", out, "video")}/plate/${blank}`, movie: movie ? viewUrl(movie) : null, first: first ? viewUrl(first) : null };
  };
  const shown = (made, label, follows) => { if (alone && r.key === S.heroKey && made?.movie) status(showStep(made.movie, r.key, "@model", null, {}, label, { follows }), "hint"); }; // as an edit's step says it
  if (!r.skip.has("fluid")) {
    const size = fluidSize(p.shot), pv = (r.previews[p.shot.join("x")] ??= {}), made = fluidDonor(r, fl.version), kept = made?.previews?.[p.shot.join("x")]?.fluid;
    if (kept && pv.done?.fluid === undefined) { // the same version's preview, made by another render
      Object.assign(pv, { fluid: kept }); (pv.done ??= {}).fluid = 0; (pv.at ??= {}).fluid = ++stepSeq;
      log(`Render v${r.v}: Fluid shot, preview: reused from render v${made.v}.`);
    }
    await step(r, "fluid", async (progress) => { pv.fluid = await make(`${r.base}/fluid_${size.join("x")}`, size)(progress); }, pv);
    if (r.done?.fluidfull === undefined && !fluidDonor(r, fl.version)) shown(pv.fluid, "Fluid shot, preview", "The full-size fluid shot follows.");
  }
  const donor = r.fluid ? null : fluidDonor(r, fl.version);
  if (donor && r.done?.fluidfull === undefined) { // the same version, made by another render
    Object.assign(r, { fluid: donor.fluid }); (r.done ??= {}).fluidfull = 0; (r.at ??= {}).fluidfull = ++stepSeq;
    log(`Render v${r.v}: Fluid shot, full size: reused from render v${donor.v}.`);
  }
  const ran = r.done?.fluidfull === undefined; // made in this run: its line says so; made before, the steps that follow keep their own lines
  await step(r, "fluidfull", async (progress) => { r.fluid = await make(r.base, null)(progress); });
  if (alone) Object.assign(r, { review: r.fluid.movie, reviewSpace: "@model", run: r.run ?? r.base }); // the fluid shot alone: its result, and its files' folder
  await fluidFirst(r, fl);
  if (ran) shown(r.fluid, "Fluid shot, full size", "Use Paint, Clean or Light to edit it further.");
  else if (donor && alone && r.key === S.heroKey && !S.pass) showLatest(); // taken from another render: its full size is the latest, not the preview
}
async function fluidFirst(r, fl) { // the full-size shot of a fluid version: its first frame is the picture the edits above are painted on
  const e = fl.src;
  if (!e || !S.edits.includes(e) || e.version !== fl.version || e.patch || !r.fluid?.first) return;
  const first = snap(await loadImage(r.fluid.first), S.plate.work);
  if (e.version !== fl.version || e.patch) return;
  e.patch = first;
  keep(e);
  for (const w of S.edits) w.waits = false;
  rebuild(); // the edits above are made again on it, or taken back when one was made on it before: once each (remakeAll)
  for (const w of S.edits) if (w.on && w.state === "queued") queue(() => generate(w)); // a new edit that waited for it, which remakeAll leaves to its own turn
  historyUI(); exportUI();
}
async function exportAlone(r) { // Export on the plate alone, a fluid shot alone, or a relit composite after SDR to HDR (logic.hdrAfterComposite):
  // no export step, and the zip takes the ticked files of what the render made (download)
  const hdr = r.done?.hdr !== undefined && !r.skip?.has("hdr"); // made, and on as the switch stands
  r.exported ??= { run: r.run ?? r.base, text: hdr ? `${S.plate.frames} half-float EXR frames in ACES2065-1, in ${r.run}/hdr.` : "", matte: null };
  S.exported = r.exported;
  const ticks = S.wantDownload;
  S.wantDownload = null;
  stagesUI(); exportUI();
  confirmed(exportDone(S.exported.text));
  download(ticks);
}
function exportPlate(r = S.renders.get(S.heroKey) ?? want(S.heroKey, true), ticks = S.wantDownload) { // Export of the plate alone or of a relit composite in HDR (exportAlone):
  // the render makes its steps still due first, then the zip downloads
  plan(r, r.active ?? []);
  const due = STAGES.find((st) => (st.id === "fluidfull" || st.id === "hdr" || st.up) && !r.skip.has(st.id) && doneOf(r, st) === undefined);
  S.wantDownload = ticks; // what Export takes once the steps still due are made
  if (!due) return exportAlone(r);
  status(runsFirst(due.up ? "Upscale" : "SDR to HDR"));
  exportUI(); stagesUI(); touch();
}

async function pipeline(r) { // a render's steps in order; a step made already is skipped, so a render resumes where it stopped
  const key = r.key, fl = r.active.find((e) => e.tool === "fluid"), active = r.active.filter((e) => e.tool !== "fluid"), here = () => key === S.heroKey; // here: the render displayed
  cancel("warm");
  plan(r, r.active);
  if (fl) await fluidSteps(r, fl); // a blank plate's fluid shot first: the steps after it read it as their plate
  const p = plateUnder(r);
  S.fluidPlate = r.fluid ? p : null; // the plate track() reads
  if (!active.length) return plateHdr(r); // the plate alone, or the fluid shot alone
  const [sw, sh] = p.shot, sized = `${sw}x${sh}`, pv = (r.previews[sized] ??= {}), base = r.base;
  const relight = active.some((e) => e.tool === "light"), erases = active.filter((e) => e.tool === "erase"), erase = erases.length > 0;
  const carry = active.some((e) => e.tool !== "erase"); // paint and light: Ripple carries them through the shot
  // what the erases make depends on the erases alone: kept by them, so a render with the same erases uses it again, and a
  // paint added over an erase does not track and clean it all a second time
  const ekey = erases.map((e) => `${e.id}.${e.version}`).join(",");
  const E = erase ? S.erases.get(ekey) ?? S.erases.set(ekey, { sizes: {} }).get(ekey) : null;
  r.hero ??= await uploadCanvas(r.heroFrame, `hero_v${r.v}.png`);
  if (erase) r.clean0 ??= E.clean0 ??= await uploadCanvas(r.cleanFrame, `clean_v${r.v}.png`);
  if (S.renders.get(key) !== r) throw YIELD; // its plate closed, or another opened, while its frames uploaded: nothing of it starts
  // frames_format: the shot's and the erase pass's frames at the plate's depth (logic.plateDepth): 8-bit PNG, 16-bit PNG or half-float EXR
  const common = { ...S.memoryProfile.slots, config: S.ocio.config, color_space: p.cs, max_frames: p.frames, seed: active[0].seed, frames_format: plateDepth(p.spec).frames,
    ...plateMovie(p) }; // every pass movie at the plate's native size, the size of the viewer's canvas
  const prompt = shotPrompt(active.map((e) => ({ tool: e.tool, words: e.prompt, hue: e.hue ?? hueOf(e.src ?? e) })));
  const scene = erase ? erasePrompt(erases.map((e) => e.caption)) : ""; // the scene as it stays, never the erased object
  if (!r.told) {
    r.told = true;
    log(`Render v${r.v}: ${r.active.length} edit${r.active.length === 1 ? "" : "s"} (${r.active.map((e) => (e.tool === "fluid" ? "Fluid 1" : `${NAME[e.tool]} ${num(e.src)}`)).join(", ")}), seed ${common.seed}, ${S.previewCap ? `shot preview at ${sw} x ${sh}` : "shot preview off"}.\n  Steps: ${stepsOf(r.skip).map((st) => labelOf(st, r)).join("; ")}.`);
    if (carry) log(`Render v${r.v}: LTX prompt: ${prompt}`);
    if (erase) log(`Render v${r.v}: Clean plate pass prompt: ${scene || "none."}`);
  }
  // the erase is tracked on the plate first: the erase pass regenerates its areas, the composite keeps them
  if (E?.erased) reused(r, r, "erase", () => { r.erased = E.erased; });
  await step(r, "erase", async (progress) => { r.erased = E.erased = await track(active, null, base, "", progress, null, ["erase"]); });
  const cleanAt = async (size, progress) => { // the erase pass at `size`, kept by the erases: a preview, or the full size's first stage
    const at = `${size[0]}x${size[1]}`, kept = (E.sizes[at] ??= {});
    if (kept.clean) return kept;
    const out = await run("clean", { ...common, seed: erases[0].seed, path: p.path, hero: r.clean0, hole: r.erased.found.matte_a, prompt: scene,
      width: size[0], height: size[1], grid_grow: gridAt(size[0]), prefix: `${base}/${at}/clean/f`, video_prefix: `${base}/${at}/clean`, live: liveEvery(previewMode) },
      { kind: "clean", progress, live: showLive }).done;
    return Object.assign(kept, { clean: folderOf("clean", out, "frames"), raw: viewUrl(outputFile("clean", out, "video")) });
  };
  const take = (store, d, final) => { // frames an earlier render of more edits made: the composite takes them inside these edits' mattes only
    const from = final ? d : d.previews[sized], ids = (x) => x.active.map((e) => `${e.id}.${e.version}`).sort().join();
    const same = ids(d) === ids(r); // the same edits, another matte strategy
    for (const id of final ? ["cleanfull", "full"] : ["clean", "shot"]) {
      if (r.skip.has(id) || store.done?.[id] !== undefined) continue;
      (store.done ??= {})[id] = 0; (store.at ??= {})[id] = ++stepSeq;
      (store.taken ??= {})[id] = d.v;
      log(`Render v${r.v}: ${labelOf(STAGES.find((x) => x.id === id), r)}: reused from render v${d.v}${same ? "" : ", whose other edits are far from these"}.`);
    }
    Object.assign(store, { clean: from.clean, shot: from.shot, raw: from.raw, cleanRaw: from.cleanRaw });
    if (!same) r.donor = d.v; // the same edits under another matte strategy made this very shot: no Render in full to offer
    return carry ? from.shot : from.clean;
  };
  const underOf = (st) => (st.clean ? { path: st.clean, cs: "@model" } : { path: p.path, cs: p.cs }); // the plate a shot was made over
  const passes = async (store, size, dir, final) => { // the erase pass makes a clean plate; Ripple carries paint and light over it
    const id = final ? "cleanfull" : "clean", kept = erase && (final ? E.full : E.sizes[`${size[0]}x${size[1]}`]);
    const goal = final ? (carry ? "full" : "cleanfull") : carry ? "shot" : "clean"; // the step whose frames the composite takes
    const donor = store.done?.[goal] === undefined && !(kept?.clean && !carry) ? donorOf(r, final) : null; // an exact erase pass comes first
    if (donor) return take(store, donor, final);
    if (kept?.clean) reused(r, store, id, () => Object.assign(store, { clean: kept.clean, raw: kept.raw }));
    await step(r, id, async (progress) => {
      if (!final) return void Object.assign(store, await cleanAt(size, progress));
      // at full size, Lightricks' two stages: the erase pass at half the working size (the preview's own when it is that size),
      // then 2 steps at full size from it, without the reference video. 8 steps at full size take 181 s on a 1080p plate
      const low = stageOne(p.work);
      if (S.stage) S.stage.part = `stage 1 of 2 at ${low.join(" x ")}`; // the live preview names the stage: each starts at step 1
      const first = await cleanAt(low, (f) => progress(f / 2));
      if (S.stage) S.stage.part = `stage 2 of 2, upscaled to ${size.join(" x ")}`;
      log(`Render v${r.v}: Clean plate pass, full size: stage 2 of 2, 2 steps at ${size.join(" x ")} from stage 1 at ${low.join(" x ")}.`);
      const out = await run("cleanup", { ...common, seed: erases[0].seed, path: p.path, hero: r.clean0, hole: r.erased.found.matte_a, prompt: scene,
        low: first.clean, width: size[0], height: size[1], grid_grow: gridAt(size[0]), prefix: `${base}/${dir}/clean/f`, video_prefix: `${base}/${dir}/clean`, live: liveEvery(previewMode) },
        { kind: "clean", progress: (f) => progress(0.5 + f / 2), live: showLive }).done;
      E.full = { clean: folderOf("cleanup", out, "frames"), raw: viewUrl(outputFile("cleanup", out, "video")) };
      Object.assign(store, E.full);
    }, store);
    if (erase && store.cleanRaw === undefined) store.cleanRaw = store.raw; // the erase pass's own movie: Ripple's shot takes `raw` next
    await step(r, final ? "full" : "shot", async (progress) => {
      const plate = erase ? { path: store.clean, color_space: "@model" } : { path: p.path };
      const values = { ...common, ...plate, hero: r.hero, prompt, prefix: `${base}/${dir}/shot/f`, video_prefix: `${base}/${dir}/raw`, live: liveEvery(previewMode) };
      const out = await run("shot", { ...values, width: size[0], height: size[1] }, { kind: "shot", progress, live: showLive }).done;
      store.shot = folderOf("shot", out, "frames");
      store.raw = viewUrl(outputFile("shot", out, "video"));
    }, store);
    return carry ? store.shot : store.clean;
  };
  const off = !S.previewCap; // no preview pass: the four preview steps are in r.skip (plan)
  const made = off ? null : await passes(pv, p.shot, sized, false);
  if (!off && here() && !pv.taken && !pv.comp && !r.review && S.shot?.url !== pv.raw) { // a rough look at once: the whole frame as the model made it, until the composite
    showStep(pv.raw, key, "@model", null, {}, "Shot, preview", { follows: "The composite follows." });
  }
  if (!off) await step(r, "track", async (progress) => { pv.painted = await track(active, made, base, `_${sized}`, progress, null, ["paint"],
    underOf(pv), r.heroFrame); }, pv);
  pv.mattes = mattesOf({ ...r.erased?.found, ...pv.painted?.found });
  if (!off) await step(r, "comp", async (progress) => {
    const comp = await run("comp", { path: p.path, config: S.ocio.config, color_space: p.cs, max_frames: p.frames, width: sw, height: sh, shot: made, ...plateMovie(p),
      ...pv.mattes.values, relight, grow: grow(sw, erase), feather: feather(sw), grain: 0, video_prefix: `${base}/${sized}/comp`, matte_video_prefix: `${base}/${sized}/comp_matte/m` },
      { kind: "comp", progress }).done;
    pv.comp = viewUrl(outputFile("comp", comp, "video"));
    const matte = outputFile("comp", comp, "matte_movie"); // the matte the composite used: the X-ray shows it
    pv.compMatte = matte ? viewUrl(matte) : null;
  }, pv);
  if (!off && here() && !r.review && S.shot?.url !== pv.comp) {
    showStep(pv.comp, key, "@model", null, {}, "Composite, preview", { follows: "The full-size composite follows." });
    status("Composite, preview: ready. The full-size passes follow; Export can write the result now.", "hint");
  }
  const onePass = !off && sw === p.work[0] && sh === p.work[1];
  const final = onePass ? made : await passes(r, p.work, "full", true);
  if (here() && !onePass && !r.taken && !r.review && r.raw && S.shot?.url !== r.raw) { // the full-size shot as LTX made it, until the full-size composite, in every Preview mode:
    showStep(r.raw, key, "@model", null, {}, "Shot, full size", { asMade: ", as LTX made it", follows: "The full-size composite follows." }); // the preview size can lose an effect that the full size keeps (a fire faded by 85% at 640 px)
    log("Viewer: full-size shot until the full-size composite is ready.");
  }
  await step(r, "trackfull", async (progress) => { r.full = await track(active, final, base, "_full", progress, pv.mattes, ["paint"],
    underOf(onePass ? pv : r), r.heroFrame); });
  r.full ??= pv.mattes;
  await step(r, "hdrshot", async (progress) => { // a plate that holds values above 1.0: SDR to HDR on the full-size shot, which review fits to the plate
    const out = await run("hdr", { ...S.memoryProfile.slots, path: final, config: S.ocio.config, max_frames: p.frames, fps: Math.round(p.fps), cond_fps: hdrFps(p.fps), ...plateMovie(p),
      prefix: `${base}/full/hdr/f`, video_prefix: `${base}/full/hdr_movie`, view_space: logSpace(), movie_fps: p.fps, live: liveEvery(previewMode) },
      { kind: "hdr", progress, live: showLive }).done;
    r.hdr = folderOf("hdr", out, "hdr");
    const hf = outputFile("hdr", out, "hdr"); // its EXR frames, for its row: drawn and inspected in ACES2065-1
    r.hdrFrames = hf ? `output:${hf.subfolder}/${framePattern(hf.filename)}` : null;
    const m = outputFile("hdr", out, "movie");
    r.hdrMovie = m ? viewUrl(m) : null; // the SDR to HDR row of the Render panel shows it
  });
  const hdr = { hdr: r.hdr ?? "", hdr_grow: grow(p.spec.width, erase) + feather(p.spec.width) }; // HDR Match leaves the composite's edge out
  // an image sequence's review is also EXR frames in the plate's colour space, values above 1.0 kept, which the viewer reads at
  // full precision
  const deep = p.deep;

  await step(r, "review", async (progress) => { // the full-size composite at the plate's quality, which the viewer plays once made
    const out = await run("review", { path: p.path, config: S.ocio.config, color_space: p.cs, max_frames: p.frames, shot: final, ...hdr, ...r.full.values, ...plateMovie(p),
      relight, grow: grow(p.spec.width, erase), feather: feather(p.spec.width), movie_space: deep ? "@model" : p.cs, view_space: logSpace(),
      review_prefix: `${base}/review`, frames_prefix: deep ? `${base}/review/frames` : "", view_prefix: deep ? `${base}/review/view` : "", matte_video_prefix: `${base}/review/matte/m` },
      { kind: "review", progress }).done;
    const movie = outputFile("review", out, "review"), frame = deep ? outputFile("review", out, "frames") : null;
    const shown = deep ? outputFile("review", out, "view") : null; // an image sequence plays its log movie: the look of its EXR frames
    const matte = outputFile("review", out, "matte_movie"); // the matte the composite used: the X-ray shows it
    r.compMatte = matte ? viewUrl(matte) : null;
    Object.assign(r, { review: viewUrl(movie), reviewSpace: deep ? "@model" : p.cs, run: movie?.subfolder ?? base, // the render's folder,
      reviewFrames: deep && frame ? `output:${frame.subfolder}/${framePattern(frame.filename)}` : null, // wherever the job index took it from

      play: viewUrl(shown ?? movie), playSpace: shown ? logSpace() : deep ? "@model" : p.cs });
  });
  await hdrSteps(); // Finish > SDR to HDR on the elements (or a Light edit's one element), after the composite
  if (!here()) return log(`Render v${r.v}: Composite, full size: ready, in the background.`);
  const hdrStep = STAGES.find((st) => st.id === "hdr"), hdrShown = r.hdrAfter && r.done?.hdr !== undefined; // SDR to HDR's result, made and on
  showStep(r.play ?? r.review, key, r.playSpace ?? r.reviewSpace, r.reviewFrames, { framesSpace: r.reviewFramesSpace }, hdrShown ? labelOf(hdrStep, r) : "Composite, full size");
  stagesUI(); exportUI();
  const upNext = UPS.some((st) => !r.skip.has(st.id) && doneOf(r, st) === undefined); // Upscale's steps follow the composite
  const upLeft = upNext ? `Upscale is next: about ${span(UPS.reduce((a, st) => a + (r.skip.has(st.id) || doneOf(r, st) !== undefined ? 0 : estimate(st.id, r.skip)), 0))}.` : undefined;
  if (!S.wantDownload || upNext) status(hdrShown ? ready(labelOf(hdrStep, r), " with its EXR frames at full precision", upLeft ?? "Use Export to write them out for compositing.")
    : ready("Composite, full size", deep ? ", its EXR frames at full precision as they load" : "", upLeft), "hint");
  await upscaleSteps(); // on SDR to HDR's set when it is on
  if (r.hdrAfter && relight && !r.fluid) return S.wantDownload ? exportAlone(r) : undefined; // a relit result in HDR: Export zips SDR to HDR's frames
  if (!S.wantDownload) return;
  await step(r, "export", async (progress) => { // only when Export asks: the composite in its export format (logic.exportFormat), its layer and its matte, beside the review
    const x = await exportJob(progress), matte = outputFile("export", x.done, "matte_movie");
    r.exported = { run: x.run, // the zip's name comes at the download, from the stem then (download)
      text: r.hdrAfter && r.hdrFrames ? `${p.frames} half-float EXR frames in ACES2065-1, in ${r.hdrFrames.slice(7).replace(/\/[^/]*$/, "")}.` // SDR to HDR's frames are the result
        : outputText("export", x.done, "export") ?? "",
      plateText: outputText("export", x.done, "export") ?? "", // the switch may turn after
      matte: matte ? viewUrl(matte) : null, layer: x.layer, // the X-ray shows its matte (xray.mjs)
      ...x.parts };
  });
  S.exported = r.exported;
  stagesUI(); exportUI();
  confirmed(exportDone(S.exported.text));
  const ticks = S.wantDownload;
  S.wantDownload = null;
  download(ticks);
  async function exportJob(progress) { // the export's job: Export posts it, and Upscale's steps post it first for the parts they read, so Export takes it from the job index
    const dir = r.run ?? base, done = await run("export", { path: p.path, config: S.ocio.config, color_space: p.cs, max_frames: p.frames, shot: final, ...hdr,
      ...r.full.values, relight, keep_untouched: !relight, prefix: `${dir}/export`, matte_prefix: `${dir}/matte/matte`,
      layer_prefix: relight ? "" : `${dir}/layer`,
      shot_prefix: `${dir}/shot`, ...(erase && carry ? { clean_pass: (onePass ? pv : r).clean, clean_prefix: `${dir}/clean` } : {}), // as every element: the plate's rule
      matte_video_prefix: `${dir}/matte_movie/m`, ...plateMovie(p), grow: grow(p.spec.width, erase), feather: feather(p.spec.width) }, { kind: "export", progress }).done;
    const file = outputFile("export", done, "export"); // a job taken from the index keeps its own folder
    return { done, file, run: file ? file.subfolder.replace(/\/export$/, "") : dir, layer: !!outputFile("export", done, "layer"), parts: exportedParts(p, done) };
  }
  async function upscaleSteps() { // Finish > Upscale's steps, kept with the size asked for (upOf): another size makes its own, a size made before comes back at once
    if (r.skip.has("upcomp")) return;
    const sized = upSize(), stage = upKey(r), store = ((r.ups ??= {})[stage] ??= {}), keeps = !r.skip.has("upplate");
    const parts = async (progress) => { // the last stage's set, which the windows read: SDR to HDR's when it is on (hdrSteps), else the export's parts
      const x = (r.upParts ??= await exportJob(progress));
      if (r.hdrAfter) return { dir: setFolder(x.run, { hdr: true }), plate: { ...plateUnder(r), path: r.hdrPlate, cs: HDR_FRAMES }, result: r.hdrFrames, space: HDR_FRAMES, float: true,
        layer: r.hdrLayer ?? null, matte: x.parts.mattePath };
      return { dir: x.run, plate: plateUnder(r), result: x.parts.path, space: x.parts.space, float: x.parts.float, layer: x.layer ? x.parts.layerPath : null, matte: x.parts.mattePath };
    };
    const made = (part, keep, id) => async (progress) => { store[id] = await upscalePart(part, await parts((f) => progress(f / 10)), keep, (f) => progress(0.1 + f * 0.9), sized,
      { plate: store.upplate?.home, comp: store.uplayer?.comp }, finishJobs(store, id)); };
    for (const [id, part, keep] of [["upplate", "plate", true], ["uplayer", "layer", true], ["upcomp", "comp", keeps]]) {
      if (upKey(r) !== stage) throw YIELD; // another size or stage is asked for between two steps: its own steps, from the first
      const had = store[id]; // a step made before at this size shows nothing: only a new result plays as it is made
      await step(r, id, made(part, keep, id), store);
      if (store[id] !== had && id !== upLast(r)?.id) finishShown(r, key, id, store[id]?.url, store[id]?.space); // « Plate, upscaled », then « Layer, upscaled »
    }
    if (upKey(r) !== stage) throw YIELD;
    upscaledShown(r, key);
  }
  async function hdrSteps() { // Finish > SDR to HDR after the composite (logic.hdrAfterComposite), on the elements as Upscale's steps are: the plate and the layer, then the composite made again from them with the export's matte (hdr_comp); a Light edit's one element, its relit composite
    if (!r.hdrAfter) return;
    const parts = async (progress) => (r.upParts ??= await exportJob(progress)); // the export's parts: the layer, its matte, the result
    const regenerate = (jobs, path, cs, dir, progress) => finishRun(jobs, "hdr", { ...S.memoryProfile.slots, path, color_space: cs, config: S.ocio.config, max_frames: p.frames, // as on a plate with no edit (plateHdr)
      width: p.work[0], height: p.work[1], plate_width: p.spec.width, plate_height: p.spec.height, fps: Math.round(p.fps), cond_fps: hdrFps(p.fps), ...plateMovie(p),
      prefix: `${dir}/f`, video_prefix: `${dir}_movie`, view_space: logSpace(), movie_fps: p.fps, live: liveEvery(previewMode) }, { kind: "hdr", progress, live: showLive }).done;
    const made = (flow, out, name) => { const f = outputFile(flow, out, name), m = outputFile(flow, out, "movie"); return [f ? `output:${f.subfolder}/${framePattern(f.filename)}` : null, m ? viewUrl(m) : null]; };
    const had = [r.hdrPlateMovie, r.hdrLayerMovie]; // a step made before shows nothing: only a new result plays as it is made
    await step(r, "hdrplate", async (progress) => { // the plate under the edits, once per plate: every render on it takes this job from the index (logic.finishFolder)
      const u = plateUnder(r), out = await regenerate(finishJobs(r, "hdrplate"), u.path, u.cs, `${finishFolder(S.plate.id, "hdr", [u.path, u.cs, S.ocio.config, p.work, S.build])}/plate`, progress);
      [r.hdrPlate, r.hdrPlateMovie] = made("hdr", out, "hdr");
    });
    if (r.hdrPlateMovie !== had[0]) finishShown(r, key, "hdrplate", r.hdrPlateMovie, logSpace(), r.hdrPlate, { framesSpace: HDR_FRAMES }); // « Plate, HDR »
    await step(r, "hdrlayer", async (progress) => { // the export's layer: the shot as the composite blends it, at the plate's size and level
      const x = await parts((f) => progress(f / 10)), out = await regenerate(finishJobs(r, "hdrlayer"), x.parts.layerPath, x.parts.space, `${setFolder(x.run, { hdr: true })}/layer`, (f) => progress(0.1 + f * 0.9));
      [r.hdrLayer, r.hdrLayerMovie] = made("hdr", out, "hdr");
    });
    if (r.hdrLayerMovie !== had[1]) finishShown(r, key, "hdrlayer", r.hdrLayerMovie, logSpace(), r.hdrLayer, { framesSpace: HDR_FRAMES }); // « Layer, HDR »
    await step(r, "hdr", async (progress) => { // the composite made again from the set's elements, or a Light edit's relit composite through SDR to HDR whole
      const x = await parts((f) => progress(f / 10)), dir = setFolder(x.run, { hdr: true }), rest = (f) => progress(0.1 + f * 0.9);
      const jobs = finishJobs(r, "hdr"), out = relight ? await regenerate(jobs, x.parts.path, x.parts.space, `${dir}/comp`, rest)
        : await finishRun(jobs, "hdr_comp", { plate: r.hdrPlate, layer: r.hdrLayer, matte: x.parts.mattePath, max_frames: p.frames, ...plateMovie(p), movie_fps: p.fps, view_space: logSpace(),
          comp_prefix: `${dir}/comp/f`, plate_prefix: `${dir}/plate/f`, matte_prefix: `${dir}/matte/matte`, video_prefix: `${dir}/comp_movie` }, { kind: "hdr", progress: rest }).done;
      [r.hdrFrames, r.hdrMovie] = made(relight ? "hdr" : "hdr_comp", out, relight ? "hdr" : "comp");
      r.compResult ??= resultOf(r); // the composite's own result, which SDR to HDR's replaces while the switch is on (plan)
      Object.assign(r, { review: r.hdrMovie, reviewSpace: logSpace(), reviewFrames: r.hdrFrames, reviewFramesSpace: HDR_FRAMES, play: null, playSpace: null });
      r.hdrResult = resultOf(r);
    });
  }
}

// What the export wrote, as Load Plate reads it: a movie by its file, a sequence by its folder. space: the result's colour
// space; float: the result holds floats (an EXR plate, or SDR to HDR's EXR frames), so the upscaled windows are EXR too.
function exportedParts(p, done) {
  const at = (f) => f && (p.spec.kind === "video" && !deepMovie(p.spec) ? `output:${f.subfolder}/${f.filename}` : `output:${f.subfolder}`); // a movie, or frames
  const matte = outputFile("export", done, "matte");
  return { path: at(outputFile("export", done, "export")), layerPath: at(outputFile("export", done, "layer")),
    shotPath: at(outputFile("export", done, "shot")), cleanPath: at(outputFile("export", done, "clean")),
    mattePath: matte ? `output:${matte.subfolder}` : null, space: p.cs, float: /^\.exr$/i.test(p.spec.ext ?? "") };
}

function upscaleGuess(id, left = 1) { // seconds for one of Upscale's steps on the render displayed (logic.upscaleSeconds); no id: all of them; left: the share of the step's windows still to sample, beside the part it writes, which the job index never keeps
  const r = S.renders.get(S.heroKey), f = upscaleFigures(), keeps = r?.skip ? !r.skip.has("uplayer") : upscaleKeeps((r?.active ?? []).map((e) => e.tool)); // as planned (plan)
  const pass = (passes, parts) => upscaleSeconds(f.target, f.frames, { passes: passes * left, parts, profile: S.memoryProfile.name });
  if (!id) return keeps ? f.edit : f.alone;
  return id === "upcomp" && keeps ? pass(0, 1) : pass(1, 1); // each step writes its own part: the plate's pass and part, the layer's, the composite's part; or one result's pass and part
}

// Finish > Upscale: SeedVR2 7B upscales the result to the size asked for, in windows this machine's memory holds
// (logic.upscaleWindow), in the steps that follow the full-size composite (upscaleSteps). With a layer and a matte (Paint and
// Clean keep the plate's untouched pixels), « Plate, upscaled » makes the plate's windows, kept under the plate's folder for the
// next render (the job index), then the upscaled plate; « Layer, upscaled » makes the layer's windows, whose jobs compose the
// upscaled result from them and the matte and write the upscaled matte, then the upscaled layer; « Composite, upscaled » writes
// the upscaled result. Otherwise « Composite, upscaled » makes the result's windows, with the upscaled matte when there is one,
// then the upscaled result. Save Plate writes each part in the format of its plate-size twin, under upscaled/ in the export's
// folder (the zip's part « upscaled »), and Save Movie its viewer movie, at its own size, for its row. `set`: { dir, plate,
// result, space, float, layer, matte }: the plate under the edits as the other steps read it (plateUnder: on a blank plate,
// the fluid shot), then the export's parts as Load Plate takes the paths; `keeps`: the plate and the layer come too;
// `sized`: the size it works at, as upSize names it, which its caller keeps for all its steps. Its jobs are of the export's
// kind: what stops a render's steps stops them, and it posts no further job once it no longer stands (upStands).
// A window's job taken from the job index keeps its own folder, as every job does, and each opening of a plate has its own
// folders: the first window says where the part's windows are, the others are written beside it, and what reads them reads
// them there (the layer's windows under the plate's, the join). `made`: where the plate's windows and the composed frames
// are, as their parts returned them. A join is not kept in the job index: it writes its part into this render's folder.
// `jobs`: the step's list of jobs (finishJobs), which each window's job and the join join as they are posted.
async function upscalePart(part, set, keeps, progress, sized, made = {}, jobs = []) {
  const p = set.plate, [w, h] = [p.spec.width ?? p.work[0], p.spec.height ?? p.work[1]];
  const stats = await fetch("/system_stats").then((res) => res.json()).catch(() => null), gib = 2 ** 30;
  const target = sized.split("x").map(Number), resize = upscaleResize(w, h, target); // each size keeps its own windows
  const size = upscaleWindow((stats?.system?.ram_total ?? 0) / gib, (stats?.devices?.[0]?.vram_total ?? 0) / gib, target, [w, h], p.frames,
    keeps ? UPSCALE.composeCopies : UPSCALE.copies); // the plate's windows and the layer's are the same: sized for the layer's, which composes
  const most = upscalePass(target, (stats?.devices?.[0]?.vram_total ?? 0) / gib); // the latent frames one pass holds on this GPU (logic.upscalePass)
  const float = set.float; // EXR frames: an EXR plate, or SDR to HDR's result
  const windows = upscaleWindows(p.frames, size), format = float ? "exr" : "png16", n = (i) => `w${String(i).padStart(3, "0")}`;
  const plateDir = finishFolder(S.plate.id, "upscale", [p.path, p.cs, S.ocio.config, target, size, most, format, S.build]);
  const whole = Math.max(...windows.map(([, count]) => count)), chunk = upscaleChunk(whole, most), each = windows.length === 1 ? "in" : "each in"; // the longest window's plan
  const how = chunk >= whole ? `${each} one pass` : `${each} ${upscaleChunks(whole, chunk)} chunks of ${chunk} frames, each sharing ${4 * UPSCALE.overlap} frames with the next`;
  if (part === (keeps ? "plate" : "comp")) log(`Upscale: ${target.join(" x ")}, ${windows.length === 1 ? "1 job" : `${windows.length} windows of ${whole} frames`}, ${how}.\n  `
    + (keeps ? "SeedVR2 7B upscales the plate and the layer, then composites the result from them and the matte." : "SeedVR2 7B upscales the result."));
  const values = (shot, space, [first, count], more) => ({ shot, max_frames: p.frames, resize_method: resize, first, count,
    width: target[0], height: target[1], color_space: space, color_fix: "lab", format, seed: 42, config: S.ocio.config, under: "", under_space: space,
    matte: "", comp_prefix: "", matte_prefix: "", share: 0, chunk_frames: upscaleChunk(count, most), chunk_overlap: UPSCALE.overlap, ...more }); // one pass, or even chunks
  const out = setFolder(set.dir, { size: sized }); // the upscaled set of this size, which the zip names upscaled/ (download)
  const matte = (i) => { // one frame per frame of the shot, each numbered by its frame in the shot (logic.matteWindow)
    if (!set.matte) return { matte: "", matte_prefix: "", share: 0 }; // no matte: a window's values (logic.indexValues) match the plate's own windows in the job index
    const { share, first } = matteWindow(windows, i);
    return { matte: set.matte, matte_prefix: `${out}/matte/matte`, share, matte_first: first };
  };
  const [mw, mh] = colour.nativeSize(target[0], target[1], NATIVE_SIDE), view = float ? logSpace() : p.cs; // its viewer movie: the look of its frames
  const save = (shot, frames, name, space) => ["upscale_export", { shot, frames: `output:${frames}`, max_frames: p.frames, prefix: `${out}/${name}`,
    counts: windows.map(([, count]) => count).join(","), share: UPSCALE.share, // each window's frames, and the frames two neighbours share: the join crossfades them
    ...movieDims(mw, mh), config: S.ocio.config, color_space: space, movie_space: view, video_prefix: `${set.dir}/upscale/${sized}/movie/${name}` }, size / 5];
  const parent = (done, key) => outputFile("upscale", done, key)?.subfolder.replace(/\/[^/]+$/, ""); // where a window's job wrote its frames
  let home = part === "plate" ? plateDir : `${set.dir}/upscale/${sized}/${part === "layer" ? "layer" : "result"}`; // this part's windows, as planned
  let comp = (part === "comp" ? made.comp : null) ?? `${set.dir}/upscale/${sized}/comp`; // the frames the layer's windows compose
  const under = made.plate ?? plateDir;
  const window = (win, i) => (part === "plate" ? values(p.path, p.cs, win, { prefix: `${home}/${n(i)}/f` })
    : part === "layer" ? values(set.layer, set.space, win, { prefix: `${home}/${n(i)}/f`, ...matte(i), under: `output:${under}/${n(i)}`, under_space: p.cs, comp_prefix: `${comp}/${n(i)}/f` })
    : values(set.result, set.space, win, { prefix: `${home}/${n(i)}/f`, ...matte(i) }));
  const mine = part === "comp" && keeps ? [] : windows; // after the plate and the layer, « Composite, upscaled » has no window: the layer's jobs composed its frames
  const sampled = mine.reduce((a, win) => a + win[1], 0), total = sampled + size / 5, stage = S.stage; // a window weighs its frames, a part written a fifth of a window
  let before = 0;
  const job = async (name, v, wt) => {
    if (!upStands(S.stage?.sized)) throw YIELD; // turned off, another size or stage, or other edits displayed, between two jobs
    stage.left = sampled ? 1 - before / sampled : 0; // the windows from this one on: if this job is the step's first posted, the windows before it came from the job index (step)
    const done = await finishRun(jobs, name, v, { kind: "export", progress: (f) => progress((before + f * wt) / total) }).done;
    before += wt;
    progress(before / total);
    return done;
  };
  for (const [i, win] of mine.entries()) {
    const done = await job("upscale", window(win, i), win[1]);
    if (i === 0) [home, comp] = [parent(done, "frames") ?? home, part === "layer" ? parent(done, "comp") ?? comp : comp];
  }
  const done = await job(...(part === "plate" ? save(p.path, home, "plate", p.cs) : part === "layer" ? save(set.layer, home, "layer", set.space)
    : save(set.result, keeps ? comp : home, set.name ?? "comp", set.space))); // a set's result is comp, a plate's or a fluid shot's alone plate (the layout)
  const file = outputFile("upscale_export", done, "video");
  return { url: file ? viewUrl(file) : null, space: view, size: [mw, mh], home, comp }; // what its row shows, and where its windows are
}
function elementOf(zones, size, hero = S.hero) { // where the edits changed the first frame, inside the paint zones: the paint matte starts here
  const [w, h] = size, data = (c) => c.getContext("2d").getImageData(0, 0, w, h).data;
  const bits = changedMask(data(snap(hero, size)), data(snap(S.original, size)), data(zones), FOLLOW.seed);
  const c = canvas(size), x = c.getContext("2d"), img = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) img.data.fill(bits[i] ? 255 : 0, i * 4, i * 4 + 3), (img.data[i * 4 + 3] = 255);
  x.putImageData(img, 0, 0);
  return c;
}

async function track(active, shotPath, base, suffix, progress, previous, tools, under = null, hero = S.hero) { // SAM 3.1 follows a kind of edit through the shot; `under`: the plate the shot was made over
  const p = S.plate, found = { ...(previous?.found ?? {}) }, plate = S.fluidPlate ?? p; // plate: on a blank plate, the fluid shot
  for (const [key, tool, path, cs] of [["matte_a", "erase", plate.path, plate.cs], ["matte_b", "paint", shotPath, "@model"]]) {
    const edits = active.filter((e) => e.tool === tool);
    if (!edits.length || !tools.includes(tool)) continue; // the erase follows the plate; the paint follows the shot
    const size = tool === "erase" ? p.trackErase : p.track, [sw, sh] = size;
    const union = canvas(size), u = union.getContext("2d");
    u.fillStyle = "#000"; u.fillRect(0, 0, sw, sh);
    u.globalCompositeOperation = "lighten";
    for (const e of edits) u.drawImage(tool === "paint" ? whiteOf(e.patch) : e.mask, 0, 0, sw, sh);
    const compare = tool === "paint" && under ? { base: under.path, base_color_space: under.cs } // the paint matte follows what the shot changed
      : tool === "erase" ? { base: plate.path, base_color_space: plate.cs } : {}; // a Clean finds what the plate keeps on the plate itself
    if (tool === "paint") compare.seed = await uploadCanvas(elementOf(union, size, hero), `seed${suffix}.png`); // from what the edits changed
    const mask = await uploadCanvas(union, `${key}${suffix}.png`), texts = edits.map((e) => e.prompt);
    const strategy = tool === "paint" ? { strategy: sharedMatte(edits) } : {}; // a Clean's matte is its pass's hole: Follow Matte's own (logic.matteChoices)
    const shared = tool === "paint" ? sharedMatteLine(edits, (e) => num(e.src)) : "";
    if (shared) log(shared);
    const naming = tool === "paint" ? { name_request: nameRequest("paint", texts), prompt: compare.seed } // SAM 3.1 starts from the element
      : { removed_request: nameRequest("erase", texts), prompt: mask }; // and for a Clean from the zone
    const out = await run("matte", { path, config: S.ocio.config, color_space: cs, max_frames: p.frames, width: sw, height: sh, prefix: `${base}/${key}${suffix}/m`,
      mask, zone: FOLLOW.zone, threshold: FOLLOW.threshold, first_frame: p.first, ...compare, ...naming, ...strategy,
      fps: p.fps, video_prefix: `${base}/${key}${suffix}_movie/m`, ...plateMovie(p) }, // its grey movie, for its row in the Render panel
      { kind: "matte", progress }).done;
    const movie = outputFile("matte", out, "movie");
    if (movie) found[key === "matte_a" ? "movie_a" : "movie_b"] = viewUrl(movie);
    const note = outputText("matte", out, "follow");
    if (note) log(`${tool === "erase" ? "Clean" : "Paint"} matte${suffix ? ` (${suffix.slice(1)})` : ""}: ${note}`);
    const short = tool === "paint" && matteShort(note);
    if (short && S.piping) told(...(S.piping.warning = [`Warning: ${short}`, "Choose « Whole shot » in Matte strategy to keep the paint on every frame."])); // the render shows it again once made (idle)
    found[key] = folderOf("matte", out, "frames");
    if (tool === "paint") { found.chose = autoChose(note); setTimeout(historyUI); } // the menu's « Auto » shows its choice, once the render holds this matte
  }
  return mattesOf(found);
}

function mattesOf(found) { // a missing matte is the other one again: the workflows take both
  const a = found.matte_a ?? found.matte_b, b = found.matte_b ?? found.matte_a;
  return { found, any: !!a, values: { matte_a: a ?? "", matte_b: b ?? "", paint_matte: found.matte_b ?? "" } }; // paint_matte: a painted object keeps its colours
}

// Export with ComfyUI graph ticked, on a ComfyUI that does not write the graph (the pack updated, ComfyUI not yet restarted):
// the fact, for the log, and what to do, which the status line adds (told)
const graphUnwritten = (n) => [`Warning: the ComfyUI graph${n > 1 ? "s were" : " was"} not written. The zip holds the other files.`, "Restart ComfyUI after an update of Paint a plate, then export again."];

// The models of the job displayed, as planned from its start (models.modelsBehind): the edits displayed and the one being
// painted, every step their render will run (plan, STEP_FLOWS), Upscale and SDR to HDR when Finish asks for them, a
// fluid shot. Help > Models and licences tints them. An export's zip lists the models behind its result instead, from the
// workflows its render ran (r.flows), in MODELS.md, which the download route writes from web/models.json.
function jobFlows() {
  if (!S.plate) return [];
  const edits = [...S.edits.filter((e) => e.on !== false && (e.patch || busy(e)) && e !== S.draft), ...(S.draft && painted(S.draft) > 0 ? [S.draft] : [])];
  const f = fluidEdit(), fluid = !!f && (f.version ? f.on !== false : keying() && f.keys.length > 0);
  const alone = !edits.length && plateAlone(S.heroKey), skip = edits.length || alone ? plan({ key: S.heroKey }, edits).skip : null;
  const steps = skip ? STAGES.filter((st) => !skip.has(st.id)).flatMap((st) => STEP_FLOWS[st.id] ?? []) : [];
  if (S.deliver.upscale && S.upscaleReady && !edits.length && fluid) steps.push("upscale", "upscale_export"); // a fluid shot planned before it is made: Upscale's step follows it
  return resultFlows({ tools: edits.filter((e) => e.tool !== "fluid").map((e) => e.tool), render: steps, fluid });
}
async function modelsBehindResult() { // the models behind the result displayed: the workflows its render ran, for the export's MODELS.md
  registry ??= await (await fetch(new URL("models.json", location.href), { cache: "no-store" })).json();
  const edits = S.edits.filter((e) => e.on !== false && e.patch), fluid = !!fluidEdit()?.version && fluidEdit().on !== false;
  const r = S.renders.get(S.heroKey);
  const flows = resultFlows({ tools: edits.filter((e) => e.tool !== "fluid").map((e) => e.tool), render: [...(r?.flows ?? [])], fluid });
  return modelsBehind(registry, flows, (n) => WF[n]?.prompt);
}
// The name every exported file starts with: the scene's name once it is saved or opened, for its plate, else the plate's name. A
// fluid shot's plate is its blank plate, whose name its export takes.
const exportStem = () => (S.exportStem && S.exportStem.plate === S.plate?.path ? S.exportStem.name : S.plate?.name) || "";
// Every file the zip may take for the render displayed, cell by cell: an element (logic.X_ELEMENTS) at a stage (X_STAGES),
// with its label, which names it in the zip (logic.zipName) and in the download's lines, and its file once made (file).
// The export step writes the full-size composite, layer, matte and shot, and Export runs it; Finish's steps write their
// sets first, each in its folder (logic.setFolder): SDR to HDR's in <run>/hdr, Upscale's in <run>/upscale/<size>/out, under
// hdr/ when it reads SDR to HDR's set. The matte is the full-size one, at full size and in HDR. A preview counts once the
// render made it. Before the render exists, its plan (exportPlan) says what it will make; the files come from the render
// itself, at download time.
function exportCells(r) {
  if (!r) return [];
  const p = S.plate, pv = () => previewOf(r) ?? {}, skip = r.skip ?? new Set(), hdr = hdrSet(r), up = !!upLast(r);
  const name = (id) => labelOf(STAGES.find((st) => st.id === id), r);
  const set = (stage, part) => () => r.exported && `output:${setFolder(r.exported.run, stage === "up" ? { hdr, size: upSize() } : { hdr: true })}/${part}`; // a set's element, by the layout
  const fluid = fluidOnly(), alone = plateAlone(S.heroKey) && !fluid, edits = !fluid && !alone;
  const relight = (r.active ?? []).some((e) => e.tool === "light"), keeps = up && !skip.has("uplayer");
  const cells = [], add = (element, stage, label, file, source = false) => cells.push({ element, stage, label, file: typeof file === "function" ? file : () => file, source,
    hdr: stage === "hdr" || (stage === "up" && hdr) }); // hdr: the file holds SDR to HDR's values, which the zip's name says
  const overFluid = !!r.fluid || !!fluidEdit()?.on; // a blank plate: the plate under the edits is the fluid shot
  if (overFluid && !skip.has("fluid")) add("plate", "preview", name("fluid"), () => outputPath(pv().fluid?.movie));
  if (!skip.has("shot")) add("shot", "preview", name("shot"), () => outputPath(pv().raw));
  if (!skip.has("clean")) add("shot", "preview", name("clean"), () => outputPath(pv().cleanRaw));
  if (!skip.has("comp")) { add("matte", "preview", X_LABELS.mattePreview, () => outputPath(pv().compMatte)); add("composite", "preview", name("comp"), () => outputPath(pv().comp)); }
  if (overFluid) add("plate", "full", name("fluidfull"), () => r.fluid?.path);
  else add("plate", "full", X_LABELS.source, p.path, true); // the plate's own files, where they are
  if (edits) { // as the export step writes them, by the plate's rule: a Clean alone's pass is the shot it loads
    const carry = !skip.has("full") || !skip.has("shot"), erase = !skip.has("cleanfull") || !skip.has("clean");
    if (carry) add("shot", "full", name("full"), () => r.exported?.shotPath);
    if (erase) add("shot", "full", name("cleanfull"), () => (carry ? r.exported?.cleanPath : r.exported?.shotPath));
    add("composite", "full", name("review"), () => r.exported?.path);
    if (!relight) add("layer", "full", X_LABELS.layer, () => r.exported?.layerPath); // a Light edit's one element is its composite
    if (!(relight && r.hdrAfter)) // a relit composite through SDR to HDR is exported whole (exportAlone), with no matte
      for (const stage of hdr ? ["full", "hdr"] : ["full"]) add("matte", stage, X_LABELS.matte, () => r.exported?.mattePath); // one picture, which the zip takes once
  }
  if (hdr && (alone || fluid)) add("plate", "hdr", name("hdrplate"), set("hdr", "plate"));
  else if (hdr && edits) {
    if (!relight) { add("plate", "hdr", name("hdrplate"), set("hdr", "plate")); add("layer", "hdr", name("hdrlayer"), set("hdr", "layer")); }
    add("composite", "hdr", name("hdr"), set("hdr", "comp"));
  }
  if (up && (alone || fluid)) add("plate", "up", name("upplate"), set("up", "plate"));
  else if (up) {
    add("composite", "up", name("upcomp"), set("up", "comp"));
    if (keeps) { add("plate", "up", name("upplate"), set("up", "plate")); add("layer", "up", name("uplayer"), set("up", "layer")); }
    add("matte", "up", X_LABELS.matteUp, set("up", "matte"));
  }
  return cells;
}
const ticked = (sel) => $(sel).checked && !$(sel).closest("label").hidden; // a hidden tick asks for nothing, even ticked
const exportTicks = () => ({ elements: new Set(X_ELEMENTS.filter((k) => ticked(`#x-${k}`))), stages: new Set(X_STAGES.filter((k) => ticked(`#x-${k}`))), graph: ticked("#x-graph") });
async function download(ticks) { // the zip of the ticked cells (exportCells), each file named as the page knows it from the job that made it
  const r = S.renders.get(S.heroKey), ex = S.exported;
  const graphs = ticks.graph ? (await graphFiles().catch((err) => void quiet(err))) ?? [] : []; // Export's ComfyUI graphs, made once Finish's steps ran, written into the run's folder so that the zip takes them
  const posted = [];
  for (const g of graphs) posted.push(await fetch(`/paintaplate/graph?${new URLSearchParams({ run: ex.run, name: g.kind })}`, { method: "POST", body: JSON.stringify(g.file, null, 1) })
    .then((res) => (res.ok ? res.json() : null), () => null).then((j) => (j?.file === `${g.kind}.comfyui.json` ? [g.row, g.label, `output:${ex.run}/${j.file}`] : null))); // another file: an older pack's route
  const unwritten = posted.some((row) => !row), graphRow = unwritten ? [] : posted; // every graph or none: each reads the one before it
  const cells = exportCells(r).map((c) => ({ ...c, file: c.file() })), rows = xRows(cells, ticks), plate = rows.find((row) => row[3]); // plate: the source plate's own files
  const held = cells.filter((c) => ticks.elements.has(c.element) && ticks.stages.has(c.stage));
  const name = zipFileName(exportStem(), fluidOnly() ? `fluid_v${fluidEdit()?.version}` : `v${r.v}`, { preview: held.some((c) => c.stage === "preview"), hdr: held.some((c) => c.hdr), up: held.some((c) => c.stage === "up") });
  const listed = [...rows.filter((row) => !row[3]), ...graphRow], files = JSON.stringify(listed.filter((row) => row[2]).map(([name, , path]) => [name, path]));
  try {
    const gone = await fetch(`/paintaplate/download/check?${new URLSearchParams({ files })}`).then((res) => (res.ok ? res.json() : res.text().then((text) => { throw new Error(text); })));
    const missing = [...new Set([...listed, ...(plate ? [plate] : [])].filter(([name, , path]) => !path || gone.missing.includes(name)).map(([, label]) => label))];
    if (missing.length) return void status(missingLine(missing)); // a file the ticks ask for is not on disk: no zip, and the line names it
  } catch (err) {
    return void status(explained(err, "Export").message);
  }
  const models = (await modelsBehindResult().catch(() => [])).map((m) => m.id).join(",");
  const a = Object.assign(document.createElement("a"), {
    href: `/paintaplate/download?${new URLSearchParams({ run: ex.run, name, stem: fileStem(exportStem()), files, models, ...(plate ? { plate: plate[2], source: plate[0] } : {}) })}`,
    download: `${name}.zip` });
  document.body.append(a); a.click(); a.remove();
  const said = downloadLines(`${name}.zip`, [...rows, ...graphRow].map((row) => row[1])); // one detail line per row the zip holds, in the dialog's words
  log(said); showStatus(said.split("\n")[0]);
  if (unwritten) told(...graphUnwritten(posted.length)); // after the download's line, so the status line keeps the warning and what to do
}

// ---------- Interface ----------

function explained(err, what) { // a failure writes one fact in the log; the error it returns adds what to do, for the status line
  if (err?.message === "cancelled") return err;
  const { why, todo } = plainError(err?.message ?? String(err)), fact = `Error: ${what} failed: ${why}.`;
  log(fact); // ComfyUI's own message is in the job's line
  return Object.assign(new Error(`${fact} ${todo}`), { logged: true });
}

let statusLevel = ""; // the status line's colour, from its words (logic.logLevel): "error", "warn" or ""
function showStatus(text, level = logLevel(text)) { // an error shows in red and a warning in amber, with their word, as in the log
  const el = $("#status");
  el.textContent = text;
  el.classList.toggle("error", level === "error"); el.classList.toggle("warn", level === "warn");
  statusLevel = level;
}

function status(text, level = "") { // the status line. A fact also goes to the log; a « hint », a sentence that says what to do next, shows here only
  if (level !== "hint") log(text);
  showStatus(text);
}

function confirmed(text, ms = 2500) { // what the person just did, in the same words in the HUD, on the status line and in the log
  const head = String(text).split("\n")[0];
  hud(head, ms);
  log(text);
  showStatus(head);
}

function told(fact, next) { // what happened goes to the log, once; the status line shows it with what to do next
  log(fact);
  status(`${fact}${/[.?!]$/.test(fact) ? "" : "."} ${next}`, "hint");
}

function stopped(fact, next) { // the page cannot go on: the fact is an error in the log, and the status line says how to repair it
  told(`Error: ${fact}`, next);
}

function log(text) { // the log panel only: what happened, one fact per message, with the time; its colour follows its words (logLevel)
  const li = document.createElement("li");
  li.className = logLevel(text);
  li.innerHTML = "<time></time><span></span>";
  li.firstChild.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  li.lastChild.textContent = text;
  const list = $("#log");
  list.append(li);
  while (list.children.length > 400) list.firstChild.remove();
  list.scrollTop = list.scrollHeight;
  if (li.className === "error" && list.hidden) $("#log-btn").classList.add("alert"); // an error while the log is closed: the button says so
  const shown = statusOf(text, statusLevel); // a fault shows on the status line, and the next line that succeeds replaces it
  if (shown) showStatus(shown.text, shown.level);
  const hint = missingFileHint(text); // a line that names a missing model file: the status line adds what to do
  if (hint) status(`${String(text).split("\n")[0]} ${hint}`, "hint");
}

async function exportLog() { // the log's export (logic.logReport): the log with its times, and what ComfyUI reports of its versions and machine
  const [served, stats] = await Promise.all([fetch("/paintaplate/version").then((r) => r.json()).catch(() => ({})), fetch("/system_stats").then((r) => r.json()).catch(() => null)]);
  const now = new Date(), p = S.plate;
  const text = logReport({ version: served.version ?? S.version, build: served.build, folder: served.folder, stats, browser: navigator.userAgent, address: location.search.slice(1),
    memory: S.memoryProfile ? `${S.memoryProfile.name} (${S.memoryProfile.why})` : "", plate: p ? [$("#spec").textContent.trim(), plateSpaceLine(p)] : [],
    lines: [...$("#log").children].map((li) => [li.firstChild.textContent, li.lastChild.textContent]), now });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = logFileName(exportStem(), now); // the scene's name, else the plate's (plateStem), which every open plate has
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  hud(`Log exported: ${a.download}.`, 2500);
}
$("#log-export").addEventListener("click", exportLog);

function stepSecs(st, skip, before) { // seconds a step has left: its estimate, less what the step at work has run; before: as estimate
  const est = estimate(st.id, skip, before);
  return S.stage?.id === st.id && S.stage.key === S.heroKey
    ? stepLeft({ est, run: (performance.now() - S.stage.t0) / 1000, first: S.stage.first, last: S.stage.last, tail: TIMES[stepKey(timeStep(st.id, skip), makesHdr(skip), loadedFor(timeStep(st.id, skip), before))]?.tail ?? null }) : est;
}

// The family loaded as each step of a render starts (logic.startsLoaded), in the order they run: the step at work keeps the
// one it started with, each later step takes the family of the step before it, and the first takes the last job's.
function familiesBefore(r, skip) {
  const out = {};
  let before = familyNow();
  for (const st of STAGES) {
    if (skip?.has(st.id) || doneOf(r, st) !== undefined) continue;
    out[st.id] = S.stage?.id === st.id && S.stage.key === r?.key ? S.stage.page3Before : before;
    before = stepFamily(st.id);
  }
  return out;
}

function renderLeft(finalToo = false) { // seconds until the preview, or the full-size composite (and the export once asked for), is ready
  finalToo ||= !S.previewCap || plateAlone(S.heroKey); // with no preview pass, the next result is the full-size composite; the plate alone has no preview
  const p = S.plate, r = S.renders.get(S.heroKey), exporting = !!S.wantDownload;
  if (!p || !S.heroKey || (finalToo ? (exporting ? r?.exported : fullSizeMade(r)) : previewOf(r)?.comp || r?.review)) return 0;
  const active = S.edits.filter((e) => e.on && e.patch && e.state === "done" && upToDate(e));
  const skip = r?.skip ?? plan({ key: S.heroKey }, active).skip;
  const before = familiesBefore(r, skip);
  let t = 0;
  for (const st of stepsOf(skip, exporting)) {
    if (st.final && !finalToo) break;
    if (doneOf(r, st) !== undefined) continue;
    t += stepSecs(st, skip, before[st.id]);
  }
  return t;
}

// The Render panel's rows in the order things happen: the steps done, in the order they finished (a step reused from an
// earlier render is done first), then the step running, then the steps to come in their planned order
function stepsInOrder(r, skip) {
  const steps = STAGES.filter((st) => !skip.has(st.id)), of = Object.fromEntries(steps.map((st) => [st.id, st]));
  return stepOrder(steps.map((st) => st.id), { done: (id) => doneOf(r, of[id]) !== undefined, at: (id) => storeOf(r, of[id])?.at?.[id],
    now: S.stage?.key === S.heroKey ? S.stage.id : null }).map((id) => of[id]);
}

// The Render panel's rows stay in place while a step runs: a progress message changes their times only, so the row a
// person presses is the row they release, and the click lands. The rows are built again when one comes, goes or changes.
function keepRows(list, rows) {
  const same = (a, b) => a.className === b.className && a.title === b.title && a.dataset.pass === b.dataset.pass && a.children[1]?.textContent === b.children[1]?.textContent;
  const old = [...list.children];
  if (old.length === rows.length && old.every((li, i) => same(li, rows[i]))) old.forEach((li, i) => { li.children[2].textContent = rows[i].children[2].textContent; });
  else list.replaceChildren(...rows);
}

// A result that has just been made takes the viewer: the shot and its composite at the preview size, the full-size shot,
// the full-size composite. A pinned step gives way to it, so the newest result is displayed; the live preview does not.
// A step's result as it is made: displayed, then playing at once unless the person is busy with something else
// (logic.autoplays); a player that already plays goes on with it. Its line says which (logic.resultLine). Returns the line,
// for a status line that says the same.
function showStep(url, key, space, frames, opts, label, words = {}) {
  const pinned = !!S.pass, playing = S.playing; // showMade drops a pinned step for the newest result
  showMade(url, key, space, frames, opts);
  const plays = (AUTOPLAY_ON || playing) && autoplays({ playing, painting: !!S.draft || !!stroke, selected: !!S.selected, keying: keying(), pinned, heldHere: S.held === key, halted: S.halted }); // ?autoplay=0: a player that plays still goes on
  if (plays) play();
  const line = resultLine(label, plays, words);
  hud(line, 2500);
  return line;
}
function handPlay() { // Space, the play button: a pause by hand holds this render's later steps still (logic.autoplays)
  if (S.playing) { pause(); S.held = S.heroKey; } else { S.held = null; play(); }
}
function wake() { // Esc leaves nothing selected or pinned: the pause by hand no longer holds, and the latest result plays
  S.held = null;
  if (AUTOPLAY_ON && S.shot?.url && autoplays({ playing: S.playing, painting: !!S.draft || !!stroke, selected: !!S.selected, keying: keying(), pinned: !!S.pass, heldHere: false, halted: S.halted })) play();
}

function showMade(url, key, space, frames = null, opts = {}) {
  if (S.pass) { S.pass = null; }
  setShot(url, key, space, frames, opts);
  stagesUI();
}

function stagesUI() {
  $("#stop").hidden = !generating();
  if ($("#help").open && !$("#models").hidden) modelsUI().catch(quiet); // Models and licences follows the job's plan while it is open
  finishUI(); // the Render panel: every step, done, running or waiting, and the time left
  const list = $("#stages"), p = S.plate, r = S.renders.get(S.heroKey);
  const active = S.edits.filter((e) => e.on && e.state === "done" && (e.patch || e.tool === "fluid") && upToDate(e));
  const alone = plateAlone(S.heroKey); // the plate alone: its one step, SDR to HDR
  const edits = (active.length || alone) && !keying();
  $("#render-full").hidden = !r?.donor || !edits; // a set that took another render's frames can still be made with its own shot
  $("#render").hidden = !p; // its Preview menu shows from a blank plate on
  list.hidden = !edits;
  if (!p || !edits) { keepRows(list, []); $("#render-left").textContent = ""; return timelineBar(); }
  const planned = r?.skip ? r : plan({ key: S.heroKey }, active), skip = planned.skip;
  const before = familiesBefore(r, skip); // the family loaded as each step starts (logic.startsLoaded)
  const pick = (li, id, label) => { // a finished pass with a picture: a click shows it on every frame, a second click the latest
    li.classList.add("pick");
    li.title = `${label}: click to display it. ${BACK_TO_LATEST}.`;
    li.onclick = () => choosePass(id);
    li.dataset.pass = id;
    compareRow(li, id); // the viewer's: Ctrl+click puts the pass on the wipe's left side
  };
  const first = document.createElement("li"); // the edit on the first frame, as Klein made it
  first.className = "done" + (S.pass === "first" ? " shown" : "");
  first.innerHTML = '<span class="dot"></span><span class="name">Edited first frame</span><span class="time">edit</span>';
  pick(first, "first", "the first frame");
  const rows = [...(active.some((e) => e.tool !== "fluid") ? [first] : []), ...stepsInOrder(r, skip).filter((st) => !st.onDemand).map((st) => { // the first frame an edit's pass made: a fluid shot alone has none
    const li = document.createElement("li"), took = doneOf(r, st), from = storeOf(r, st)?.taken?.[st.id];
    const now = S.stage?.id === st.id && S.stage.key === S.heroKey;
    li.className = took !== undefined ? "done" : now ? "now" : "";
    li.innerHTML = '<span class="dot"></span><span class="name"></span><span class="time"></span>';
    li.children[1].textContent = labelOf(st, planned); // as planned, before the render exists too
    li.children[2].textContent = from ? `from v${from}` : took !== undefined ? span(took) : now ? `${Math.round(S.stage.progress * 100)}%`
      : `~${span(estimate(st.id, skip, before[st.id]))}`;
    const movie = took !== undefined ? passMovie(st.id, r, previewOf(r), { log: logSpace(), data: matteSpace() }, upOf(r)) : null;
    if (movie) {
      pick(li, st.id, labelOf(st, planned).toLowerCase());
      if (S.pass ? S.pass === st.id : movie.url === S.shot?.url) li.classList.add("shown"); // the row displayed
    } else if (now && S.pass) { // the step at work, while another is displayed: a click ends the pin, and its live preview shows again
      li.classList.add("pick");
      li.onclick = () => choosePass(S.pass);
    }
    return li;
  })];
  const fluidRows = stepsInOrder(r, skip).filter((st) => st.id === "fluid" || st.id === "fluidfull").length;
  if (rows[0] === first && fluidRows) rows.splice(fluidRows, 0, rows.shift()); // an edit's first frame is made on the fluid shot's: it follows its steps
  keepRows(list, rows);
  // the status line: the class of steps at work, the preview, the full size or Finish, and the time until it is done (logic.renderStatus)
  const due = stepsOf(skip, !!S.wantDownload), cls = stepClasses(due);
  $("#render-left").textContent = renderStatus(due.map((st) => ({ cls: cls[st.id], done: doneOf(r, st) !== undefined, left: stepSecs(st, skip, before[st.id]) })),
    { exporting: !!S.wantDownload, exported: !!r?.exported, busy: S.stage?.key === S.heroKey, running: runsNow(r, due), waiting: finishNames(waitingSteps(r, skip)) });
  timelineBar();
}

function timelineBar() { // the line under the timeline: the preview in gold, then the full size in grey, green once it plays
  const bar = $("#tl-render"), r = S.renders.get(S.heroKey);
  bar.className = "tl-render";
  if (!S.plate || !S.heroKey || !r) { bar.style.width = "0"; if (S.heroKey && stale()) bar.classList.add("stale"); return; }
  const steps = stepsOf(r.skip, !!S.wantDownload || !!r.exported).filter((st) => !waits(r, st)); // a Finish step that waits for Generate is not under way
  const before = familiesBefore(r, r.skip);
  const total = steps.reduce((a, st) => a + estimate(st.id, r.skip, before[st.id]), 0);
  let done = steps.reduce((a, st) => a + (doneOf(r, st) !== undefined ? estimate(st.id, r.skip, before[st.id]) : 0), 0);
  if (S.stage?.key === S.heroKey) done += estimate(S.stage.id, r.skip, S.stage.page3Before) * S.stage.progress;
  bar.style.width = `${Math.round((done / Math.max(1, total)) * 100)}%`;
  const cls = stepClasses(steps), state = timelineClass(steps.map((st) => ({ cls: cls[st.id], done: doneOf(r, st) !== undefined })), { running: runsNow(r, steps) });
  if (state) bar.classList.add(state); // the status line's classes: grey once the preview is made, green once the full size is
}

function timelineUI() {
  const p = S.plate;
  if (!p) return;
  const n = p.frames, pos = (f) => `${((f + 0.5) / n) * 100}%`;
  $("#tl-head").style.left = pos(S.frame);
  const r = $("#tl-range");
  r.style.left = `${(S.inPt / n) * 100}%`;
  r.style.width = `${((S.outPt - S.inPt + 1) / n) * 100}%`;
  r.classList.toggle("full", S.inPt === 0 && S.outPt === n - 1);
  $("#tl-key").hidden = keying() || !S.edits.some((e) => e.on && e.patch);
  keysUI();
  cacheUI();
  $("#tl-key").style.left = pos(0);
  $("#frame-now").textContent = p.first + S.frame;
  if (fullFrom && fullFrom.frame !== S.frame) { fullFrom.frame = S.frame; hud(String(p.first + S.frame), 1000, true); } // full screen: the plate's own frame number, for a moment
  $("#frame-total").textContent = `/ ${p.first + n - 1}`;
  $("#fps").textContent = `${Math.round(p.fps * 100) / 100} fps`;
  const t = $("#timeline");
  t.setAttribute("aria-valuemin", p.first); t.setAttribute("aria-valuemax", p.first + n - 1); t.setAttribute("aria-valuenow", p.first + S.frame);
  stagesUI();
}

function setPreview(mode) { // the Preview menu (logic.readPreview): Off, Latent preview, or the preview pass at half or a quarter of the working size
  previewMode = mode;
  try { sessionStorage.setItem(PREVIEW_PREF, String(mode)); } catch { /* this page only */ }
  if (!S.plate) return;
  const was = S.previewCap;
  S.previewCap = previewCap(S.plate.work, previewDivOf(mode));
  S.plate.shot = previewSize([S.plate.spec.width, S.plate.spec.height], S.plate.work, S.previewCap || previewCap(S.plate.work, PREVIEW_DIV));
  previewUI();
  if (S.previewCap && S.previewCap !== was) previewFirst(mode === 2 ? "half" : "quarter");
  S.heroKey = ""; recompose(); // what this size made already plays at once; the full size and its export never depend on it
  status(S.previewCap ? `Preview: ${mode === 2 ? "half" : "quarter"} size (${S.plate.shot[0]} x ${S.plate.shot[1]}). The export stays at full size.`
    : mode === "off" ? "Preview: off. No live preview, no preview pass." : "Preview: latent preview. Each pass shows live in the player.");
  stagesUI(); exportUI(); touch();
}

// A new preview size while the render on display makes a step: the step stops, at any progress, when the preview at the
// new size must come first (logic.stopsForPreview). The preview then runs and is displayed, then the full size runs again
// from its start. The same for every render; a render with no preview to make at the new size goes on.
function previewFirst(size) {
  const st = S.stage, r = S.piping;
  if (!st || !r || r.key !== S.heroKey) return;
  plan(r, r.active);
  const def = STAGES.find((x) => x.id === st.id), due = stepsOf(r.skip);
  const ahead = STAGES.some((x) => x.preview && !r.skip.has(x.id) && previewOf(r)?.done?.[x.id] === undefined); // a preview to make at the new size
  if (!ahead || !stopsForPreview(def, stepClasses(due, !!r.hdrAfter || plateAlone(r.key))[def.id])) return;
  log(`Render v${r.v}: ${labelOf(def, r)}: stopped at ${Math.round(st.progress * 100)}% for the ${size}-size preview.${def.preview ? "" : " It runs again after the preview."}`);
  st.stopped = true; // a job the step asks for after this, its upload done, is not posted (onStop)
  cancel(...RENDER_KINDS);
}

function previewUI() { // the Preview menu: Off, Latent preview, then half and a quarter of this plate's working size
  const sel = $("#preview-size"), p = S.plate;
  if (!p) return;
  const sizes = previewSizes([p.spec.width, p.spec.height], p.work); // a blank plate's too: a fluid shot's first pass runs at that size (fluidSteps)
  sel.replaceChildren(new Option("Off", "off"), new Option("Latent preview", "latent"), ...sizes.map((o) => new Option(`${o.label} (${o.size[0]} x ${o.size[1]})`, String(o.div))));
  sel.value = String(previewMode);
}

function exportUI() {
  const b = $("#export-btn"), edits = S.edits.some((e) => e.on && e.patch);
  b.disabled = !S.plate || !(edits || fluidOnly() || plateAlone(S.heroKey));
  b.textContent = S.wantDownload ? `Exporting${renderLeft(true) ? `, ${secs(renderLeft(true))}` : ""}` : "Export";
  $("#save-btn").disabled = !S.plate;
}

// A fluid shot with no edit on it exports as the plate alone does (exportAlone): SDR to HDR's frames when the switch is on
// (half-float EXR in ACES2065-1), and the shot as ProRes 4444 XQ, as every movie the export writes.
const fluidOnly = () => { const f = fluidEdit(); return !!f && f.on && f.state === "done" && !S.edits.some((e) => e !== f && e.on && e.patch); }; // a fluid shot with no edit on it
// The Export dialog's words for the result displayed (logic.exportWords), with the Render panel's step names (labelOf)
function exportWordsNow() {
  const fluid = fluidOnly(), alone = plateAlone(S.heroKey), r = S.renders.get(S.heroKey), relitHdr = !!r?.hdrAfter && !r.fluid && !!r.active?.some((e) => e.tool === "light"); // a relit result alone: a Light edit's
  const kind = fluid ? "fluid" : alone ? (S.heroKey === PLATE_UP ? "upscaled" : "plate") : relitHdr ? "relit" : "edits";
  const ready = fluid || (alone ? !!r?.review : relitHdr ? !!r.hdrFrames : !!(r?.exported || r?.review));
  return exportWords({ kind, ready, left: ready ? "" : secs(renderLeft(true), ""), hdr: fluid && r?.done?.hdr !== undefined && !r.skip?.has("hdr"), // hdr: SDR to HDR made and on
    steps: { comp: labelOf(STAGES.find((st) => st.id === "review"), r) }, bytes: S.exportSource?.plate === S.plate?.path ? S.exportSource.bytes : 0, graphs: graphKinds() });
}
// The render displayed, or, before Export makes it, its plan: the steps it will make (plan), which store nothing
function exportPlan() {
  const active = S.edits.filter((e) => e.on && e.state === "done" && (e.patch || e.tool === "fluid")); // as want() takes them
  return S.renders.get(S.heroKey) ?? Object.assign(plan({ key: S.heroKey }, active), { active });
}
function exportDialog() { // the ticks the render displayed can give (exportCells), in one source's words (exportWordsNow), set to its result at its last stage
  const words = exportWordsNow(), fluid = fluidOnly(), r = exportPlan(), cells = exportCells(r), shown = xShown(cells);
  const on = xDefaults(cells, fluid || plateAlone(S.heroKey) ? "plate" : "composite");
  const tick = (id, w, show, checked) => {
    const input = $(`#x-${id}`), row = input.closest("label"), small = row.querySelector("small");
    row.querySelector("span").textContent = w.label;
    if (small) small.textContent = w.detail ?? "";
    row.hidden = !show; input.checked = checked;
  };
  for (const k of X_ELEMENTS) tick(k, words.elements[k], shown.elements.has(k), on.elements.has(k));
  for (const k of X_STAGES) tick(k, words.stages[k], shown.stages.has(k), on.stages.has(k));
  tick("graph", words.elements.graph, graphKinds().length > 0, false); // the scene's graphs (graphKinds): the fluid shot's, the edits'
  $("#x-hint").textContent = words.hint; $("#x-note").textContent = words.note;
  const go = () => { const ticks = exportTicks(); $("#x-go").disabled = !xRows(cells, ticks).length && !ticks.graph; }; // ticks that give no file give no zip
  $("#export").onchange = go; go();
  $("#export").showModal();
  const path = S.plate?.path;
  if (cells.some((c) => c.source)) fetch(`/paintaplate/download/size?path=${encodeURIComponent(path)}`).then((res) => (res.ok ? res.json() : null)).then((got) => {
    if (!(got?.bytes >= 0) || S.plate?.path !== path) return;
    S.exportSource = { plate: path, bytes: got.bytes }; // the plate's tick shows its own files' size
    $("#x-plate").closest("label").querySelector("small").textContent = exportWordsNow().elements.plate.detail;
  }).catch(() => {});
}

function setTool(t) {
  if (keying() && t !== "paint") { // another tool closes the fluid's keyframes: it works on the plate the fluid shot made
    if (!fluidEdit().patch) return hud(`Generate the fluid shot first (Enter). Then use ${NAME[t]} to edit it.`, 3000);
    leaveKeys();
  }
  S.tool = t;
  S.rub = false;
  $("#rub-btn").setAttribute("aria-pressed", "false");
  $$(".tools [data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t));
  promptHint();
  colorUI();
  render();
}

function promptHint() { $("#prompt").placeholder = keying() ? FLUID_HINT : HINT[S.tool]; } // the fluid's while its keyframes are open, else the tool's

function setSize(v) {
  S.size = Math.max(4, Math.min(320, Math.round(v)));
  $("#size").value = S.size;
  $("#size-out").textContent = S.size;
  render();
}

// ---------- The Open dialog: ComfyUI's files, an upload, a scene, a blank plate ----------
// One tab per source. ComfyUI files browses the input and output folders and their subfolders: videos, animated images and
// image sequences, each sequence named by its frame pattern. Items are drawn BROWSE_PAGE at a time as the list scrolls, and
// each thumbnail is fetched only when it shows, so a folder of thousands of outputs opens at once. A click reads one item.
// At the input or output root, the newest plates of the folders below are listed too, each with its folder.
const BROWSE_PAGE = 120;
const OPEN = { tab: "files", by: "name", ...saved("paintaplate.open"), at: "", items: [], shown: 0, chosen: null, scene: null };
const keepOpen = () => { try { localStorage.setItem("paintaplate.open", JSON.stringify({ tab: OPEN.tab, by: $("#browse-sort").value })); } catch { /* this session only */ } };
const ITEM_ICON = { folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h6l2 2h10v10H3z"/></svg>',
  scene: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 9h16M9 5l-2 4M15 5l-2 4"/></svg>' };

function openDialog() {
  for (const id of ["#files", "#scene", "#path", "#browse-find"]) $(id).value = "";
  $("#path-error").textContent = "";
  Object.assign(OPEN, { chosen: null, scene: null });
  $("#browse-sort").value = OPEN.by;
  for (const id of ["#files-note", "#browse-info"]) $(id).textContent = "";
  blankNote(); showTab(OPEN.tab); $("#open").showModal();
  browse("").catch(quiet); // ComfyUI files opens on Input, whatever was opened last
  listScenes().catch(quiet);
}

function showTab(tab) {
  OPEN.tab = tab; keepOpen();
  for (const b of $$("#open [role=tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  for (const panel of $$("#open .tab")) panel.hidden = panel.dataset.tab !== tab;
  openGoUI();
}

function openGoUI() { // the Open button names what it opens, and waits for something to open
  const t = OPEN.tab, b = $("#open-go");
  b.textContent = { files: "Open", upload: "Upload and open", scenes: "Open the scene", blank: "Open a blank plate" }[t];
  b.disabled = t === "files" ? !(OPEN.chosen || $("#path").value.trim()) : t === "upload" ? !$("#files").files.length
    : t === "scenes" ? !(OPEN.scene || $("#scene").files.length) : !S.fluidReady;
}

async function browse(path) { // a folder of the input or output folder, listed with no file opened
  const r = await fetch(`/paintaplate/browse?${new URLSearchParams({ path })}`), got = await r.json();
  if (!r.ok) throw new Error(got.error ?? "No such folder");
  Object.assign(OPEN, { at: got.path, items: [...got.items, ...(got.found ?? [])], found: got.found?.length ?? 0, singles: got.singles, chosen: null });
  keepOpen();
  $("#crumbs").replaceChildren(...crumbs(got.path).map((c, i, all) => Object.assign(document.createElement("button"),
    { type: "button", textContent: c.label, disabled: i === all.length - 1, onclick: () => browse(c.path).catch(quiet) })));
  const root = fullPath(got.path) ? null : got.path.startsWith("output:") ? "output:" : ""; // a folder of the machine is under neither root
  for (const b of $$("#open [data-root]")) b.classList.toggle("on", b.dataset.root === root);
  $("#browse-info").textContent = "";
  drawBrowse();
  openGoUI();
}

const browseList = () => browseItems(OPEN.items, { query: $("#browse-find").value, by: $("#browse-sort").value });

function drawBrowse(more = false) { // the folder's items, sorted and filtered: BROWSE_PAGE more each time the list nears its end
  const box = $("#browse"), list = browseList();
  if (!more) { box.replaceChildren(); OPEN.shown = 0; box.scrollTop = 0; }
  const next = list.slice(OPEN.shown, OPEN.shown + BROWSE_PAGE);
  OPEN.shown += next.length;
  box.append(...next.map(browseItem));
  const singles = OPEN.singles ? ` ${OPEN.singles} single image${OPEN.singles === 1 ? " is" : "s are"} not listed: a plate is a video or a sequence.` : "";
  const below = OPEN.found ? ` With the ${OPEN.found} newest plate${OPEN.found === 1 ? "" : "s"} of the folders below.` : "";
  $("#browse-note").textContent = OPEN.items.length ? `${list.length} item${list.length === 1 ? "" : "s"}${list.length < OPEN.items.length ? ` of ${OPEN.items.length}` : ""}.${below}${singles}`
    : `Nothing to open here.${singles}`;
}

function browseItem(it) {
  const b = document.createElement("button");
  Object.assign(b, { type: "button", className: `item ${it.kind}`, title: it.path });
  b.dataset.path = it.path;
  b.setAttribute("role", "option");
  b.innerHTML = '<span class="thumb"></span><span class="name"></span><small></small>';
  b.children[1].textContent = it.name;
  const where = it.folder ? `${it.folder.replace(/^output:/, "")} · ` : ""; // a plate found below a root names its folder
  b.children[2].textContent = { folder: "Folder", scene: "Scene" }[it.kind] ?? where + (it.kind === "sequence" ? `${it.frames} frames · ${gb(it.size)}` : gb(it.size));
  if (it.kind === "video" || it.kind === "sequence") {
    const img = Object.assign(new Image(), { alt: "", loading: "lazy", decoding: "async", onerror: () => img.remove(),
      src: `/paintaplate/thumb?${new URLSearchParams({ path: it.path, v: Math.round(it.mtime) })}` });
    b.firstChild.append(img);
  } else b.firstChild.innerHTML = ITEM_ICON[it.kind];
  b.onclick = () => (it.kind === "folder" ? browse(it.path).catch(quiet) : chooseItem(it, b).catch(quiet));
  b.ondblclick = () => { if (it.kind !== "folder") $("#open-go").click(); };
  return b;
}

async function chooseItem(it, b) { // one click: the item's details, read from the file; a double click opens it
  OPEN.chosen = it;
  $("#path").value = "";
  for (const x of $$("#browse .item.on")) x.classList.remove("on");
  b.classList.add("on");
  openGoUI();
  const info = $("#browse-info");
  if (it.kind === "scene") return void (info.textContent = `${it.name}: a scene, opened with its plate and every edit`);
  info.textContent = `${it.name}: reading the file`;
  const r = await fetch(`/paintaplate/stat?${new URLSearchParams({ path: it.path, config: S.ocio.config })}`), st = await r.json();
  if (OPEN.chosen !== it) return;
  const fmt = st.kind === "video" ? `${st.codec} ${st.pix_fmt ?? ""}`.trim() : `${(st.ext ?? "").slice(1).toUpperCase()} frames`;
  const keep = r.ok ? keepOf(st) : null, first = st.first_frame ?? 1;
  info.textContent = r.ok ? `${it.name}: ${st.width} x ${st.height}, ${countText(st.frames)} frames${st.fps ? ` at ${Math.round(st.fps * 1000) / 1000} fps` : ""}, ${fmt}, ${gb(st.size)}. Colour space: ${st.color_space}.` +
    (st.frames > keep.frames ? ` Opens frames ${first} to ${first + keep.frames - 1}: ${keepReason(keep, { ...st, ram: S.ram })}.` : "")
    : `${it.name} cannot be opened: ${st.error ?? r.status}`;
}

async function listScenes() { // scenes saved on this ComfyUI, newest first: a click picks one, a double click opens it
  const items = await (await fetch("/paintaplate/scenes")).json();
  $("#scenes").replaceChildren(...items.map((sc) => {
    const li = document.createElement("li"), b = document.createElement("button"), a = document.createElement("a"), del = document.createElement("button");
    Object.assign(b, { type: "button", className: "scene" });
    b.innerHTML = '<span class="name"></span><small></small>';
    b.children[0].textContent = sc.name;
    b.children[1].textContent = `${sc.plate || "plate"} · ${sc.edits} edit${sc.edits === 1 ? "" : "s"} · ${new Date(sc.mtime * 1000).toLocaleString()}`;
    b.onclick = () => { OPEN.scene = sc.name; $("#scene").value = ""; for (const x of $$("#scenes .scene.on")) x.classList.remove("on"); b.classList.add("on"); openGoUI(); };
    b.ondblclick = () => { b.onclick(); $("#open-go").click(); };
    Object.assign(a, { href: `/paintaplate/scenes/${encodeURIComponent(sc.name)}`, download: `${sc.name}.paintaplate.json`, textContent: "Download" });
    Object.assign(del, { type: "button", className: "delete", textContent: "Delete", onclick: () => deleteScene(sc.name) });
    li.append(b, a, del);
    return li;
  }));
  $("#scenes-empty").hidden = items.length > 0;
}
async function deleteScene(name) { // its file leaves this ComfyUI; Clear unused cache then offers to free the renders no saved scene names
  if (!(await ask(`Delete scene ${name} from this ComfyUI?`, "Yes, delete it", { no: "No, keep it" }))) return;
  const r = await fetch(`/paintaplate/scenes/${encodeURIComponent(name)}`, { method: "DELETE" }).catch(() => null);
  if (!r?.ok) return told(`Error: scene ${name} not deleted (${r ? (await r.text()).trim() || r.status : "ComfyUI does not answer"}).`, "Restart ComfyUI after an update of Paint a plate.");
  if (OPEN.scene === name) { OPEN.scene = null; openGoUI(); }
  confirmed(`Scene ${name} deleted.`);
  await listScenes();
  await clearCache();
}

function filesUI() { // what the Upload tab will send
  const files = [...$("#files").files], total = files.reduce((a, f) => a + f.size, 0);
  $("#files-note").textContent = !files.length ? "" : files.length === 1 ? `${files[0].name}, ${gb(total)}` : `${files.length} files, ${gb(total)}: the frames of one sequence`;
  openGoUI();
}

const sceneFile = (path) => { // a scene found by browsing, read through ComfyUI's own /view
  const out = path.startsWith("output:"), rel = path.slice(out ? 7 : 0), i = rel.lastIndexOf("/");
  return viewUrl({ filename: rel.slice(i + 1), subfolder: i < 0 ? "" : rel.slice(0, i), type: out ? "output" : "input" });
};

// ---------- Scenes: the plate and every edit with its strokes, words and seed, in a file to open again ----------

// Strokes as drawn, in pixels of the working size the scene names (`work`, scene version 2): opened again on the same
// plate they come back exactly, so the images made from them are the same files and the job index knows their jobs.
// A version 1 scene holds fractions of the frame rounded to five places, which move a stroke by a few thousandths of a pixel.
const packStrokes = (strokes) => strokes.map((s) => ({ tool: s.tool, color: s.color, size: s.size, points: s.points.map(([x, y, pr]) => [x, y, pr]) }));
const unpackStrokes = (saved, [W, H], from) => { // `from`: the scene's own working size; none for a version 1 scene
  const [kx, ky] = from ? [W / from[0], H / from[1]] : [W, H];
  return saved.map((s) => ({ tool: s.tool, color: s.color, size: s.size * kx, points: s.points.map(([x, y, pr]) => [x * kx, y * ky, pr]) }));
};

async function saveScene() { // on this ComfyUI: Open plate > Scenes opens it again, or downloads it
  const work = S.plate.work, blank = S.fluidBlank, { config, display, view, look: lk } = S.ocio;
  // a blank plate's scene keeps its fluid shot as History's first row: its keyframes, text prompt and seed (logic.sceneV7)
  const scene = { ...SCENE, saved: new Date().toISOString(), build: S.build, folders: foldersIn([S.plate, S.renders.get(S.heroKey), S.edits.filter((e) => e.on), `paintaplate/${S.plate.id}`]), work, ocio: { config, display, view, look: lk },
    plate: { path: S.plate.path, color_space: blank ? modelSpace() : S.plate.cs, name: S.plate.name },
    deliver: { ...S.deliver }, in: S.inPt, out: S.outPt,
    edits: S.edits.filter((e) => e.tool !== "fluid" || e.keys.length).map((e) => (e.tool === "fluid"
      ? { tool: "fluid", prompt: keying() ? $("#prompt").value.trim() : e.prompt ?? "", seed: e.seed, on: e.on, made: !!e.version, keys: e.keys.map((k) => ({ frame: k.frame, strokes: packStrokes(k.strokes) })) }
      : { tool: e.tool, color: e.color, prompt: e.prompt, seed: e.seed, whole: !!e.whole, on: e.on,
        ...(matteOf(e) === "Auto" ? {} : { matte: matteOf(e) }), caption: e.caption?.text ?? "", strokes: packStrokes(e.strokes) })) };
  const named = blank && !blank.sceneName // a scene of a blank plate is named once, at its first save
    ? await ask("Name this scene.", "Save as fluid_shot", { field: { value: "fluid_shot", label: (v) => `Save as ${sceneName(v) || "fluid_shot"}` } }) : null;
  if (named === false) return; // « No, cancel »: nothing saved
  const name = await sceneTarget(blank ? sceneName(named ?? blank.sceneName) || "fluid_shot" : sceneName(S.plate.name || "scene"));
  if (name === null) return; // Esc: nothing saved
  const r = await post(`/paintaplate/scenes/${encodeURIComponent(name)}`, scene);
  if (!r.ok) throw new Error(`The scene was not saved: ${await r.text()}`);
  const { path } = await r.json().catch(() => ({})); // the scene's file, on the machine that runs ComfyUI
  if (blank) blank.sceneName = name; // its next save keeps the name
  S.exportStem = { plate: S.plate?.path, name }; // the export's files start with the scene's name from now on (exportStem)
  const fact = `Scene ${name} saved${path ? `: ${path}` : ""}.`;
  hud(fact, 3000);
  told(fact, "Open plate > Scenes opens it again, or downloads it.");
}

async function sceneTarget(name) { // a scene of this name saved here: the page asks to replace it or to save under a free name; null for Esc
  const taken = new Set((await (await fetch("/paintaplate/scenes")).json()).map((s) => s.name));
  while (taken.has(name)) { // a name typed over another saved scene asks again
    const free = freeName(name, taken);
    const answer = await ask(`A scene named ${name} exists.`, `Save as ${free}`, { field: { value: free, label: (v) => `Save as ${sceneName(v) || free}` }, no: "Yes, replace it", other: "replace" });
    if (answer === "replace") return name;
    if (answer === false) return null;
    name = sceneName(answer) || free;
  }
  return name;
}

// The scene's ComfyUI graphs, in the order a person runs them (logic.graphRows): the fluid shot's, when its keyframes
// displayed made the fluid shot under the result (graphsFluid), the edits', then Finish's, when the render displayed plans a
// Finish step. Each graph reads what the graph before it writes, under the graphs' own folder (graphFolder): the edits' graph
// reads the fluid shot, and Finish's the plate under the edits, the composite, the layer and the matte.
const graphFolder = () => `paintaplate/${S.plate.id}/graph`;
const snapPrefix = () => `paintaplate/${S.plate.id}/snap/s`; // SAM's masks, saved so that the job index keeps them (comfy.INDEXED)
const graphEdits = () => S.edits.filter((e) => e.tool !== "fluid" && e.on && e.patch && e.state === "done"); // the edits displayed, as the edits' graph makes them
function graphKinds() {
  if (!S.plate) return [];
  const edits = !fluidOnly() && !plateAlone(S.heroKey) && graphEdits().length > 0, r = exportPlan(), finish = !!r?.skip && FINISH_STEPS.some((id) => !r.skip.has(id));
  return [graphsFluid() && (fluidOnly() || (edits && !!fluidEdit()?.on)) && "fluid_shot", edits && "edits", finish && "finish"].filter(Boolean);
}
const FINISH_STEPS = ["hdrplate", "hdrlayer", "hdr", ...UP_IDS]; // Finish's steps: SDR to HDR on the plate alone or after the composite, then Upscale
function finishJobsOf(r) { // the jobs of Finish's steps of the render displayed, in the order they ran (finishJobs), Upscale's at the size displayed
  const up = upOf(r) ?? {};
  return STAGES.filter((st) => FINISH_STEPS.includes(st.id) && !r.skip.has(st.id))
    .flatMap((st) => ((st.up ? up : r).export3Jobs?.[st.id] ?? []).map((job) => ({ ...job, step: st.id, label: labelOf(st, r) })));
}
async function graphFiles() { // Export's zip: [{ kind, row, label, file }], each graph in the editor's format; null when this ComfyUI lacks a class
  const rows = graphRows(graphKinds()), stem = fileStem(exportStem());
  const fluidShot = `output:${graphFolder()}/plate/${S.plate.path.split(/[\\/]/).pop()}`; // Save Plate names the movie after the blank plate
  const relight = graphEdits().some((e) => e.tool === "light"), writes = { fluid_shot: { what: "the fluid shot", path: fluidShot }, // what each graph writes for the graph after it
    edits: { what: relight ? "the composite and its matte" : "the composite, its layer and its matte", path: `output:${graphFolder()}` } };
  const list = rows.map((x) => ({ file: `${stem}_${x.row}.json`, ...writes[x.kind] })), files = [];
  for (const [at, x] of rows.entries()) {
    const chain = { list, at }, graph = x.kind === "fluid_shot" ? await fluidGraphOf(chain) : x.kind === "finish" ? finishGraphOf(chain)
      : await editsGraphOf(chain, rows[0].kind === "fluid_shot" ? fluidShot : null);
    const made = graph && (await editorFile(graph));
    if (!made) return null;
    files.push({ ...x, file: made.file });
  }
  return files;
}
async function editsGraphOf(chain, fluidShot) { // the edits displayed as one workflow; its plate the fluid shot that the graph before it writes, if any
  const under = plateUnder(S.renders.get(S.heroKey)), p = fluidShot ? { ...under, path: fluidShot, cs: modelSpace() } : under, active = graphEdits();
  if (!active.length) return null;
  const edits = [];
  for (const [i, e] of active.entries()) edits.push({ tool: e.tool, words: e.prompt, seed: e.seed, matte: matteOf(e), caption: e.caption?.text || templateCaption(e),
    mask: await uploadGraphImage(maskAt(e, p.work), i + 1, "mask"),
    layer: e.tool === "paint" ? await uploadGraphImage(snap(e.paint, p.work), i + 1, "strokes") : null,
    quick: editSettings(e, p.prev, QUICK), full: editSettings(e, p.work, FULL) });
  const erase = active.some((e) => e.tool === "erase"), r = exportPlan(), hdr = !!r?.skip && !r.skip.has("hdrshot"); // SDR to HDR before the composite, where the plan runs it
  return sceneGraph(WF, { edits, chain, about: { version: S.version, name: p.name },
    plate: { path: p.path, config: S.ocio.config, cs: p.cs, frames: p.frames, fps: p.fps, work: p.work, prev: p.prev, track: p.track, trackErase: p.trackErase },
    render: { prompt: shotPrompt(active.map((e) => ({ tool: e.tool, words: e.prompt, hue: e.hue ?? hueOf(e.src ?? e) }))), seed: active[0].seed,
      erasePrompt: erasePrompt(active.filter((e) => e.tool === "erase").map((e) => e.caption?.text)),
      grow: grow(p.spec.width, erase), feather: feather(p.spec.width), prefix: graphFolder(),
      hdr, format: exportFormat(p.spec) } }); // format: the export's, as Save Plate writes it
}

const graphsFluid = () => { const f = fluidEdit(); return !!f && f.state === "done" && sameKeys(fluidSig(), f.made); }; // the keyframes displayed made the fluid shot: its graph makes it again
async function fluidGraphOf(chain) { // the fluid shot as Generate made it: its keyframes, and the text prompt and seed it was made with
  const p = S.plate, f = fluidEdit(), size = [p.spec.width, p.spec.height], keys = [];
  for (const [i, k] of [...f.keys].sort((a, b) => a.frame - b.frame).entries()) // as the fluid shot was asked for: the paint on black, at the shot's size
    redrawKey(k), keys.push({ frame: k.frame, image: await uploadGraphImage(snap(k.canvas, size, "#000"), i + 1, "keyframe") });
  return fluidGraph(WF, { chain, about: { version: S.version, name: p.name }, plate: { path: p.path, config: S.ocio.config, frames: p.frames, fps: p.fps, size },
    fluid: { keys, prompt: fluidPrompt(f.prompt), seed: f.seed, prefix: graphFolder() } });
}
function finishGraphOf(chain) { // Finish's steps of the render displayed, job for job (finishJobsOf)
  const r = S.renders.get(S.heroKey), jobs = r ? finishJobsOf(r) : [];
  return jobs.length ? finishGraph(WF, { jobs, chain, folder: graphFolder(), about: { version: S.version, name: S.plate.name } }) : null;
}

async function editorFile(graph) { // what this ComfyUI says of each node class, then the editor's own format: { file }, or nothing when a class is missing
  const classes = [...new Set(Object.values(graph).map((n) => n.class_type))], specs = await Promise.all(classes.map(objectInfo)); // what this ComfyUI says of each node class: its widgets, in the editor's order
  const unknown = classes.filter((c, i) => !specs[i]?.input);
  if (unknown.length) return void stopped(`The ComfyUI graph was not written: this ComfyUI does not describe ${unknown.join(", ")}`, "Install the missing nodes, restart ComfyUI, then export again.");
  return { file: editorGraph(graph, Object.fromEntries(classes.map((c, i) => [c, specs[i]]))) }; // the editor's own format: groups, notes, places and links
}

async function openScene(text, name = null) { // the plate opens in its colour space, then every edit runs again with its own seed and words
  const scene = JSON.parse(text), o = scene.ocio;
  if (scene.format !== SCENE.format || !(scene.version <= SCENE.version)) throw new Error("This file is not a Paint a plate scene.");
  Object.assign(scene, sceneV7(scene)); // an older scene: one conversion, then the same route
  S.exportStem = name ? { plate: scene.plate?.path, name } : null; // its export's files start with the scene's name (exportStem)
  if (o) { // its OCIO config and view, where this ComfyUI has them
    if (o.config && o.config !== S.ocio.config) await loadOcio(o.config).catch((err) => log(`Warning: the scene's OCIO config did not load (${err.message}). Check its colours in the config in use.`));
    const info = S.ocio.info;
    if (info.displays.some((d) => d.name === o.display && d.views.includes(o.view))) Object.assign(S.ocio, { display: o.display, view: o.view });
    S.ocio.look = info.looks.includes(o.look) ? o.look : "";
    look.setView(S.ocio); saveOcio();
  }
  const fluidRow = scene.edits.find((e) => e.tool === "fluid"), deliverHdr = !!scene.deliver?.hdr; // 5: the old switch, on; a 16-bit fluid shot: Finish > SDR to HDR
  const from = scene.version >= 2 && Array.isArray(scene.work) ? scene.work : null; // strokes in pixels of this working size
  await openPlate([], scene.plate.path, { chosen: fluidRow ? false : undefined, cs: fluidRow ? modelSpace() // a blank plate, as openBlank opens it
    : scene.version >= 3 ? scene.plate.color_space : undefined, // older scenes: read from the file
    ...(fluidRow ? { fluid: { prompt: fluidRow.prompt ?? "", seed: fluidRow.seed, on: fluidRow.on !== false, sceneName: name || null } } : {}) });
  S.deliver = { hdr: deliverHdr, upscale: upscaleAskOf(scene.deliver?.upscale) }; S.upscaleAsk = S.deliver.upscale || S.upscaleAsk; // openPlate reset the Finish menu's passes and Upscale's size
  const fluid = fluidEdit();
  if (fluid && fluidRow) { // the fluid shot first: its keyframes; made, it runs as an edit does, from the job index on the machine that made it
    fluid.keys = (fluidRow.keys ?? []).map((k) => { const key = newKey(k.frame); key.strokes = unpackStrokes(k.strokes, S.plate.work, from); redrawKey(key); return key; });
    fluidUI(); timelineUI(); historyUI(); render();
    if (fluidRow.made && fluid.keys.length) { fluid.editing = false; fluid.state = "queued"; queue(() => generate(fluid)); }
    else if (scene.edits.length === 1) return told(`Scene opened: a fluid shot with ${fluid.keys.length} keyframe${fluid.keys.length === 1 ? "" : "s"}.`, "Enter generates it.");
  }
  for (const saved of scene.edits.filter((e) => e.tool !== "fluid")) {
    const e = Object.assign(newEdit(), { tool: saved.tool, color: saved.color, prompt: saved.prompt ?? "", seed: saved.seed,
      whole: !!saved.whole, matte: saved.matte, on: saved.on !== false, state: "queued", launched: performance.now(), caption: saved.caption ? { key: "scene", text: saved.caption } : null,
      strokes: unpackStrokes(saved.strokes, S.plate.work, from) });
    redrawStrokes(e);
    e.thumb = strokesThumb(e);
    S.edits.push(e);
    if (e.on) queue(() => generate(e));
  }
  if (Number.isInteger(scene.in) && Number.isInteger(scene.out)) [S.inPt, S.outPt] = [scene.in, scene.out];
  queue(regenerateDependents);
  historyUI(); timelineUI();
  status(`Scene opened: ${scene.edits.length} edit${scene.edits.length === 1 ? "" : "s"} found. ${scene.build && S.build && scene.build !== S.build ? "It was saved with other code or model files, so every edit and render runs again." : "Reusing existing caches when available."}`);
}

function clearRange() { S.inPt = 0; S.outPt = S.plate.frames - 1; hud("In and out points cleared."); timelineUI(); }
// Full screen (View > Full screen, or `): the plate alone fills the screen, fitted, with no panel, menu bar, timeline or
// status line. The right-click menu and every key keep working. Esc or ` comes back to the zoom it came from. Where the
// browser refuses its own full screen, the plate fills the window the same way. When the frame changes, its number shows
// for a moment in the HUD's corner.
function fullScreen() {
  if (fullFrom) return leaveFull();
  fullFrom = { zoom: { ...S.zoom }, frame: S.frame };
  document.body.classList.add("plate-alone");
  document.documentElement.requestFullscreen?.().catch(() => {});
  S.zoom = { k: 1, x: 0, y: 0 };
  fitView(); render();
}
function leaveFull() {
  if (!fullFrom) return;
  S.zoom = fullFrom.zoom; fullFrom = null;
  document.body.classList.remove("plate-alone");
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  fitView(); render();
}
addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) leaveFull(); }); // the browser's own Esc ends its full screen

// ---------- The viewer's colour, as in RV: the colour tools in scene-linear, then the OCIO view, then the channel ----------
// Display only, after OpenRV: each frame goes through one WebGL2 program before it is drawn (display.mjs), the strokes and
// marks after it: OCIO from the colour space its values are in to scene-linear, the colour tools there, then the look and
// the display and view. An image-sequence plate and its full-size composite are read in their own values (DeepFrames),
// so lower exposure brings back what lies above white in an EXR. The export itself never changes.
const holds = (cache) => { for (let f = S.inPt; f <= S.outPt; f++) if (!cache.frames.has(f)) return false; return true; }; // every frame in
function wantDeep() { // an image sequence's own values around the playhead: the plate, and its review once it plays
  const p = S.plate;
  if (!p?.deep || !look.ready) return;
  fetchDeep(deep, p.path, p.name, p.cs);
  if (S.shot?.frames) fetchDeep(deepShot, S.shot.frames, shotLabel(), S.shot.framesSpace ?? p.cs); // the step displayed, in its frames' own colour space
}

function fetchDeep(cache, path, what, space) { // frames as RGB half floats from the frame route, ranked like the 8-bit cache
  const fresh = cache.fillDeep(async (first, count) => {
    try {
      const r = await fetch(`/paintaplate/frames?${new URLSearchParams({ path, first, count, side: DEEP_SIDE })}`);
      if (!r.ok) throw new Error(await r.text());
      const size = r.headers.get("X-Frame-Size");
      if (!size) throw new Error("the answer holds no frame size");
      const [width, height] = size.split("x").map(Number);
      return { width, height, data: new Uint16Array(await r.arrayBuffer()) };
    } catch (err) { // refused, unanswered or malformed: the cache stops (frames.fillDeep); said once, for the source still displayed
      if (cache.path === path) log(deepStopped(what, err.message));
      throw err;
    }
  }, path);
  if (fresh) log(deepLoading(what, DEEP_SIDE, space));
}

function setDisplay(change) {
  Object.assign(S.display, change);
  const d = S.display, on = colour.displayActive(d);
  $("#display-state").hidden = !on;
  $("#display-state").textContent = colour.displayLabel(d);
  hud(S.mode ? `${colour.PARAMS[S.mode].label} ${colour.formatParam(S.mode, d[S.mode])}` : on ? colour.displayLabel(d) : "Colour adjustments off.", 1400);
  render();
}

function colorMode(name) { // RV's interactive edit: drag on the frame, or the wheel, - and =; Backspace resets; Esc or the key again leaves
  if (S.mode === name) return leaveMode();
  S.mode = name;
  view.classList.add("scrub");
  hud(`${colour.PARAMS[name].label} ${colour.formatParam(name, S.display[name])}: drag on the frame, or the wheel, - and =. Backspace resets, Esc closes.`, 4000);
  render();
}

function leaveMode() {
  if (!S.mode) return;
  const name = S.mode;
  S.mode = S.scrub = null;
  view.classList.remove("scrub");
  hud(colour.displayActive(S.display) ? colour.displayLabel(S.display) : `${colour.PARAMS[name].label} reset.`);
}

const stepColor = (name, dir) => setDisplay({ [name]: colour.clampParam(name, S.display[name] + dir * colour.PARAMS[name].step) });

function modeKey(k, combo) { // the keys of an interactive edit, as RV's paramscrub table; any other key leaves it, then acts
  if (k === "-" || k === "_") stepColor(S.mode, -1);
  else if (k === "=" || k === "+") stepColor(S.mode, 1);
  else if (k === "Backspace" || k === "Delete" || combo === "Shift+r") setDisplay({ [S.mode]: colour.DISPLAY[S.mode] });
  else if (k === "Escape" || k === "Enter" || COLOR_KEYS[combo] === S.mode) leaveMode();
  else { leaveMode(); return false; }
  return true;
}

function resetDisplay() { leaveMode(); setDisplay({ ...colour.DISPLAY }); }

// ---------- Colours… (S) and Text prompt… (T): what an edit needs, also in full screen ----------
// Colours… moves the panel's swatches, picker and pipette into a dialog over the frame, and puts them back when it closes.
// It is not modal, so the pipette's click lands on the frame and the page's keys keep working. Text prompt… shows the edit's
// text prompt, or the fluid shot's, in a modal dialog: Enter applies it, as typing in the field does.

const swatchHome = { parent: $(".swatches").parentElement, next: $(".swatches").nextSibling };
function openColours() {
  const d = $("#colours");
  if (d.open) return d.close();
  d.querySelector("menu").before($(".swatches"));
  d.show();
  document.activeElement?.blur(); // show() focuses Close: Space and Enter stay the page's keys
}
$("#colours").onclose = () => swatchHome.parent.insertBefore($(".swatches"), swatchHome.next);
$("#colours-close").onclick = () => $("#colours").close();

function openWords() {
  const d = $("#words"), field = $("#words-field");
  field.value = $("#prompt").value;
  field.placeholder = $("#prompt").placeholder;
  d.showModal();
  field.select();
}
function applyWords() { // the dialog's words become the edit's, at once, as typing them in the prompt field does
  const words = $("#words-field").value;
  $("#words").close();
  if (words === $("#prompt").value) return;
  $("#prompt").value = words;
  $("#prompt").dispatchEvent(new Event("input"));
}
$("#words-field").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); applyWords(); } };
$("#words-apply").onclick = applyWords;

// ---------- Help, in tabs: Getting started, Tools, Keys, Viewer and colour, Render and export, Models and licences ----------

function showHelp(tab = "keys") {
  for (const b of $$("#help [role=tab]")) b.setAttribute("aria-selected", String(b.dataset.help === tab));
  for (const s of $$("#help .help-tab")) s.hidden = s.dataset.help !== tab;
  if (!$("#help").open) $("#help").showModal();
}
for (const b of $$("#help [role=tab]")) b.onclick = () => (b.dataset.help === "models" ? showModels() : showHelp(b.dataset.help));
// A click outside the Help closes it, as Esc does. A modal dialog receives the clicks on its backdrop, outside its box. The
// press starts outside too, so a drag from a line of the Help that ends outside keeps it open.
let helpPress = false;
const outsideBox = (el, e) => { const r = el.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
$("#help").addEventListener("pointerdown", (e) => (helpPress = e.target === $("#help") && outsideBox($("#help"), e)));
$("#help").addEventListener("click", (e) => { if (helpPress && e.target === $("#help") && outsideBox($("#help"), e)) $("#help").close(); helpPress = false; });

// ---------- Models and licences (models.mjs, web/models.json) ----------
// The models behind the result displayed, from the workflows that made it, then every model the pack downloads.

let registry = null;
async function modelsUI(force = false) { // Help > Models and licences: every model the pack downloads, those of the job displayed tinted
  registry ??= await (await fetch(new URL("models.json", location.href), { cache: "no-store" })).json();
  const flows = jobFlows(), key = JSON.stringify([!!S.plate, [...flows].sort()]);
  if (!force && key === modelsUI.key) return; // the plan is the same: the tab stays as it is
  modelsUI.key = key;
  const used = new Map(modelsBehind(registry, flows, (n) => WF[n]?.prompt).map((m) => [m.id, m])); // with the workflows that use each
  const link = (text, href) => Object.assign(document.createElement("a"), { textContent: text, href, target: "_blank", rel: "noopener" });
  const small = (...kids) => { const e = document.createElement("small"); e.append(...kids); return e; };
  const line = (...kids) => { const e = document.createElement("p"); e.append(...kids); return e; };
  const card = (m) => { // one model: its name, what it does (and where, in the job displayed), its licence, its file
    const a = Object.assign(document.createElement("article"), { className: used.has(m.id) ? "behind" : "" });
    a.dataset.id = m.id;
    a.append(line(link(m.name, m.source)), line(used.has(m.id) ? `${m.use} (${used.get(m.id).workflows.join(", ")})` : m.use),
      line(link(m.licence, m.licence_url), ...(m.upstream ? [small(" · original: "), link(m.upstream.licence, m.upstream.source)] : []),
        ...(m.gated ? [small(" · accept on Hugging Face first")] : [])),
      small(`${m.file} at ${m.revision.slice(0, 7)}`));
    return a;
  };
  const n = used.size, what = flows.includes("edit") ? "these edits use" : flows.includes("fluid") ? "this fluid shot uses" : "SDR to HDR uses";
  $("#models-shown").textContent = !S.plate ? "No plate is open." : n ? `In gold: the ${n} model${n === 1 ? "" : "s"} ${what}.` : "No edit turned on: no model works on this plate yet.";
  $("#models-all").replaceChildren(...registry.models.map(card));
  $("#models").dataset.shown = [...used.keys()].join(",");
}
async function showModels() { await modelsUI(true); showHelp("models"); }

// ---------- The colour inspector, as OpenRV's (F5; inspector.mjs) ----------
// As RV's inspector.mu and its annotate mode: the inspector and the brush are both active at once. A click or a drag on
// the frame paints; Shift+click samples a pixel and Shift+drag averages the pixels it passes (RV's pointer-1--shift
// binds, which annotate mode passes on). The box sits beside the sampled point, and dragging the box moves the point
// with it, as RV's widget does. The point stays in the plate's own pixels: every redraw reads it again, so the values
// follow the frame, the source and the pass displayed, and the box follows zoom and pan.

function toggleInspector(on = !S.inspect.on) {
  const i = S.inspect;
  i.on = on; i.page3Samples = [];
  $("#inspector").hidden = $("#inspector-mark").hidden = !on;
  if (on) refreshInspector(true);
  hud(on ? (i.pt ? "Colour Inspector: Shift+click samples a pixel, Shift+drag averages, drag the box to move it. F5 hides it."
    : "Colour Inspector: Shift+click the frame to sample a pixel. F5 hides it.") : "Colour Inspector hidden.");
}

function inspectPoint(e) { // the plate pixel under a pointer event, and whether it falls on the frame
  const { width, height } = S.plate.spec, r = view.getBoundingClientRect();
  return sourcePixel((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, width, height);
}

function inspectSample(e, start) { // Shift+click, Shift+drag: RV's beginSampling and sampleAtPoint
  const i = S.inspect, at = inspectPoint(e);
  if (!at.inside) return;
  if (!i.on) toggleInspector(true);
  if (start) i.page3Samples = [];
  i.sampling = true; i.pt = { x: at.x, y: at.y };
  refreshInspector(true);
}

function refreshInspector(force = false) { // on every redraw: place the box, read the display colour, read the source again
  const i = S.inspect;
  if (!i.on || !S.plate) return;
  const box = $("#inspector"), mark = $("#inspector-mark");
  if (!i.pt) { showInspector(null, S.frame, null); mark.hidden = true; return; }
  const { width, height } = S.plate.spec, vr = view.getBoundingClientRect(), pr = $("#viewport").getBoundingClientRect();
  const sx = vr.left - pr.left + ((i.pt.x + 0.5) / width) * vr.width, sy = vr.top - pr.top + ((i.pt.y + 0.5) / height) * vr.height;
  const [bx, by] = boxPlace(sx, sy, box.offsetWidth, box.offsetHeight, pr.width, pr.height);
  Object.assign(box.style, { left: `${bx}px`, top: `${by}px` });
  mark.hidden = false; Object.assign(mark.style, { left: `${sx}px`, top: `${sy}px` });
  const cx = Math.floor(((i.pt.x + 0.5) / width) * view.width), cy = Math.floor(((i.pt.y + 0.5) / height) * view.height);
  i.final = [...readBack(view, cx, cy).slice(0, 3)].map((v) => v / 255); // the display colour, as drawn
  const key = inspectKey();
  if (force || key !== i.key) { i.key = key; readPixel(); }
  // The last values with the point and frame they were read at: while a read is on its way, a redraw would show the new
  // point with the old point's values, which a page test would read
  else if (i.got) showInspector(i.got.pt, i.got.frame, i.got, i.got.key === key);
}

const inspectKey = () => `${inspectSource().path}#${S.frame}#${S.inspect.pt?.x},${S.inspect.pt?.y}`; // a read's file, frame and point

function inspectSource() { // the file displayed at the point, on its side of the wipe: EXR frames in their own space, or a movie's codes
  const p = S.plate, pt = S.inspect.pt, left = !keying() && pt && wipeSide(pt.x, p.spec.width, S.wipe) === "left";
  if (S.compare || (left && !S.cmp)) return { path: p.path, movie: false, space: p.cs, label: "Plate" }; // O held, or the wipe's plate side
  const sh = left ? S.cmp : S.shot, label = left ? S.cmp.label : sh ? shownLabel() : "Plate";
  if (left && S.cmp.edit) return { path: null, drawn: label, label }; // a History row's strokes over the plate: a drawing, not a file
  if ((left ? S.cmp.id : S.pass) === "first") return { path: null, drawn: "Edited first frame", label }; // Klein's edit: a picture, not a file
  const frames = !!sh?.frames, space = sh ? (frames ? sh.framesSpace ?? p.cs : sh.space) : p.cs;
  return { path: sourcePath(sh, p.path), movie: !!sh && !frames, space: space === "@model" ? modelSpace() : space, label };
}

async function readPixel() {
  const i = S.inspect;
  if (i.busy) { i.again = true; return; }
  i.busy = true;
  const wait = INSPECT_MS - (performance.now() - i.last);
  if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
  const pt = i.pt, frame = S.frame, src = inspectSource(), key = inspectKey();
  i.last = performance.now();
  if (i.sampling) i.page3Samples = addSampled(i.page3Samples, pt);
  try { // the point in the plate's pixels (of): the route reads a pass with fewer pixels, such as a preview, at the same place
    const { width, height } = S.plate.spec, q = { path: src.path, frame, x: pt.x, y: pt.y, size: INSPECT_SIZE, of: `${width}x${height}` };
    if (i.page3Samples.length > 1) q.pts = pointsQuery(i.page3Samples); // their average, from the same file and frame as the point
    const r = src.path ? await fetch(`/paintaplate/pixel?${new URLSearchParams(q)}`) : null; // a picture the page drew has no file
    const got = r ? await r.json() : {};
    if (r && !r.ok) throw new Error(got.error);
    i.got = { ...got, source: src, pt, frame, key };
    showInspector(pt, frame, i.got, key === inspectKey());
  } catch (err) { i.got = null; showInspector(pt, frame, { error: err.message }); }
  finally {
    i.busy = false;
    if (i.again || inspectKey() !== i.key) { i.again = false; i.key = null; refreshInspector(); }
  }
}

function showInspector(pt, frame, got, live = true) { // live: the point and frame displayed now, so the display colour is theirs
  const box = $("#inspector"), i = S.inspect;
  const rows = pt ? inspectorRows({ ...pt, ...(got ?? {}), final: live ? i.final : null, frame: S.plate.first + frame })
    : [["Shift+click", "the frame to sample a pixel"]];
  box.replaceChildren(...rows.map(([k, v]) => {
    const row = document.createElement("div"), dt = document.createElement("span"), dd = document.createElement("span");
    dt.textContent = k; dd.textContent = v; row.append(dt, dd); return row;
  }));
  box.dataset.value = got?.value ? got.value.join(",") : "";
  box.dataset.pixel = pt ? `${pt.x},${pt.y}` : "";
  box.dataset.frame = String(frame);
  box.dataset.movie = String(!!got?.source?.movie);
  box.dataset.source = got?.source?.label ?? ""; // the pass read, on its side of the wipe
}

{ // the box moves the point with it, as RV's widget (storeDownPoint, drag)
  const box = $("#inspector");
  let grab = null;
  box.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !S.inspect.pt) return;
    e.preventDefault(); e.stopPropagation(); box.setPointerCapture(e.pointerId);
    const vr = view.getBoundingClientRect(), { width, height } = S.plate.spec, pt = S.inspect.pt;
    grab = [vr.left + ((pt.x + 0.5) / width) * vr.width - e.clientX, vr.top + ((pt.y + 0.5) / height) * vr.height - e.clientY];
    S.inspect.sampling = false; S.inspect.page3Samples = [];
  });
  box.addEventListener("pointermove", (e) => {
    if (!grab) return;
    const at = inspectPoint({ clientX: e.clientX + grab[0], clientY: e.clientY + grab[1] });
    if (at.inside) { S.inspect.pt = { x: at.x, y: at.y }; refreshInspector(); }
  });
  for (const t of ["pointerup", "pointercancel"]) box.addEventListener(t, () => { grab = null; });
}

// ---------- OCIO: the plate's colour space (RV's File Color Space), the view, the display, the look, the config ----------

function saveOcio() { try { const { config, display, view, look: lk } = S.ocio; localStorage.setItem(OCIO_PREF, JSON.stringify({ config, display, view, look: lk })); } catch { /* this session only */ } }

async function loadOcio(name) { // the config's colour spaces, displays, views and looks; the view kept when the config has it
  const r = await fetch(`/paintaplate/ocio?${new URLSearchParams({ config: name ?? "" })}`), info = await r.json();
  if (!r.ok) throw new Error(info.error ?? `OCIO config ${name}`);
  const o = S.ocio, has = (d, v) => info.displays.some((x) => x.name === d && x.views.includes(v));
  Object.assign(o, { info, config: info.config });
  if (!has(o.display, o.view)) Object.assign(o, { display: info.display, view: info.view });
  if (o.look && !info.looks.includes(o.look)) o.look = "";
  look.setView(o); saveOcio();
  return info;
}

function setOcio(change, said = "") { // the display, the view or the look: the viewer only, at once, also while the shot plays
  Object.assign(S.ocio, change);
  look.setView(S.ocio); saveOcio();
  const v = `${S.ocio.display}: ${S.ocio.view}${S.ocio.look ? `, look ${S.ocio.look}` : ""}`;
  if (said) confirmed(said, 1800); else { hud(v, 1800); log(`OCIO view: ${v}.`); }
  render();
}

function resetOcio() { // right-click > OCIO > Reset OCIO (Shift+End): the config's own display and view, and no look. The config and the
  // plate's colour space stay: they change what the models get and what Export writes
  const info = S.ocio.info;
  if (info) setOcio({ display: info.display, view: info.view, look: "" }, `OCIO reset: display ${info.display}, view ${info.view}.`);
}

async function setPlateSpace(cs, asked = false) { // the plate's colour space (RV's File Color Space): the viewer at once, then the models and the export
  const p = S.plate;
  if (!p || p.cs === cs) return;
  const made = regenerated(); // the edits it regenerates: the page asks first
  if (made && !asked) return askRemake("plate's colour space", made, () => setPlateSpace(cs, true).catch(quiet));
  log(`Plate colour space: ${cs}, was ${p.cs}.`);
  Object.assign(p, { cs, proxySpace: p.deep ? p.proxySpace : cs }); // a video plate's proxy holds its own values
  hud(`Plate colour space: ${cs}.`, 2000); render();
  const edits = made > 0;
  await openPlate([], p.path, { under: true, cs }); // the first frame in the model space again, and the edits made again on it
  if (edits) queue(regenerateDependents);
  status(`Plate colour space: ${cs}. The first frame${edits ? " and the edits regenerate" : " regenerates"} in it; switching back reuses the earlier results.`, "hint");
}

function regenerated() { return S.edits.filter((e) => e.on && e.state === "done").length; } // the edits a new colour space or config regenerates
// The page's one question dialog (#ask): `text`, then two buttons that say what they do, `no` and `yes`. It resolves true
// for `yes`, false for Esc, and false for `no`, or `other` when Esc must answer apart from it. With a `field` ({ value,
// placeholder, label }), `yes` answers the text typed, and `label` names the yes button from it. Enter chooses the button
// that has the focus: `no`, or `yes` when `enter` is true. One question at a time: a held-back erase can ask while the OCIO
// question is open, so a question that comes then waits for that answer, and is dropped (false) when `still()` no longer
// holds by its turn.
let asking = Promise.resolve();
function ask(text, yes, { enter = false, still = () => true, field = null, no = "No, cancel", other = false } = {}) {
  const turn = asking.then(() => still() && new Promise((answer) => {
    const d = $("#ask"), ok = $("#ask-yes"), input = $("#ask-field");
    $("#ask-text").textContent = text;
    ok.textContent = yes;
    $("#ask-no").textContent = no;
    input.hidden = !field;
    if (field) Object.assign(input, { value: field.value ?? "", placeholder: field.placeholder ?? "" });
    input.oninput = field?.label ? () => { ok.textContent = field.label(input.value); } : null; // the yes button names what it does with the field's text
    d.returnValue = "";
    d.onclose = () => answer(d.returnValue === "yes" ? (field ? input.value : true) : d.returnValue === "no" ? other : false);
    d.showModal();
    if (field) input.select(); else if (enter) ok.focus();
  }));
  asking = turn.catch(() => false);
  return turn;
}
$("#ask-field").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#ask").close("yes"); } }; // Enter answers, as the button does
function askRemake(what, made, change) { // an OCIO change that regenerates asks first: « Yes, continue » goes on, « No, keep it » or Esc changes nothing
  ask(remakeQuestion(what, made), "Yes, continue", { no: "No, keep it" }).then((yes) => yes && change());
}

async function setConfig(name, asked = false) { // RV's Change Config: the viewer and the workflows use another OCIO config
  const made = S.plate && name !== S.ocio.info?.config ? regenerated() : 0; // the edits it regenerates: the page asks first
  if (made && !asked) return askRemake("OCIO config", made, () => setConfig(name, true).catch(quiet));
  await loadOcio(name);
  log(`OCIO config: ${S.ocio.info.label}.`);
  const p = S.plate;
  if (!p) return render();
  const st = knownSpace(p.cs) ? null : await fetch(`/paintaplate/stat?${new URLSearchParams({ path: p.path, config: S.ocio.config })}`).then((r) => r.json());
  const cs = st?.color_space ?? p.cs, edits = S.edits.some((e) => e.on && e.state === "done");
  await openPlate([], p.path, { under: true, cs });
  if (edits) queue(regenerateDependents);
}

function ocioItems() { // what affects generation (the plate's colour space), then what is display only (the view); the config holds both
  const o = S.ocio, info = o.info, p = S.plate;
  const spaces = (node) => [...node.children.map((c) => [plateFamily(c.name), "", spaces(c)]),
    ...node.spaces.map((name) => [name, "", () => setPlateSpace(name).catch(quiet), !p, p?.cs === name])];
  const shown = info.displays.find((d) => d.name === o.display) ?? info.displays[0]; // the display in use: its views come first
  return ["Plate (affects generation)", [plateSpaceLine(p), "", spaces(ocioTree(info.spaces)), !p],
    "View (display only)",
    [`View: ${o.view}`, "", shown.views.map((v) => [v, "", () => setOcio({ display: shown.name, view: v }), false, o.view === v])],
    [`Display: ${o.display}`, "", info.displays.map((d) => [d.name, "", () => setOcio({ display: d.name, view: d.views.includes(o.view) ? o.view : d.views[0] }), false, o.display === d.name])],
    ...(info.looks.length ? [[`Look: ${o.look || "None"}`, "", [["None", "", () => setOcio({ look: "" }), false, !o.look], ...info.looks.map((lk) => [lk, "", () => setOcio({ look: lk }), false, o.look === lk])]]] : []),
    "-", [`Config: ${info.label}`, "", info.configs.map((c) => [c.label, "", () => setConfig(c.name).catch(quiet), false, c.name === info.config])],
    ["Reset OCIO", "Shift+End", resetOcio, o.display === info.display && o.view === info.view && !o.look]];
}

// ---------- The right-click menu, as RV's: every action of the page, with its key ----------

function menuItems() { // [group, [[label, key, action, disabled, checked] or "-", ...]]
  const p = !!S.plate, d = S.display, edits = S.edits.some((e) => e.on && e.patch);
  const chan = (c, key) => [colour.CHANNEL_NAMES[c], key, () => setDisplay({ channel: c }), !p, d.channel === c];
  const param = (name, key) => [`${colour.PARAMS[name].label}…`, key, () => colorMode(name), !p, S.mode === name];
  const step = (by) => () => { pause(); seek(S.frame + by); };
  const groups = [
    ["File", [["Open plate…", "Ctrl+O", openDialog], ["Fluid keyframes", "", editFluid, !fluidEdit() || keying()],
      ["Save scene", "Ctrl+S", () => saveScene().catch(quiet), !p], ["Export…", "", exportDialog, !edits], "-", ["Close plate", "", () => closePlate(), !p && !openCtl]]],
    ["Edit", [["Undo", "Ctrl+Z", undo, !S.past.length], ["Redo", "Ctrl+Shift+Z", redo, !S.future.length], "-",
      ["New edit", "N", nextEdit, !p || keying() || (!S.draft && !S.selected)], ["Generate", "Enter", () => enter(false), $("#generate").disabled], ["Try another seed", "Ctrl+Enter", () => enter(true), !S.edits.length],
      ...(HDR_ON ? [["Finish: SDR to HDR", "", () => { openFinish(true); askFinish(FINISH[0], !S.deliver.hdr); }, !p || !S.hdrReady || holdsHdr(p.spec, p.headroom), !!p && !!S.deliver.hdr]] : []),
      ["Finish: Upscale", "", () => { openFinish(true); askFinish(FINISH.find((o) => o.id === "upscale"), !S.deliver.upscale); }, !p || !S.upscaleReady, !!p && !!S.deliver.upscale],
      ["Render in full", "", renderInFull, !S.renders.get(S.heroKey)?.donor], ["Stop generating", "Esc", stopGenerating, !generating()],
      ["Deselect", "Esc", () => select(null), !S.selected], "-",
      ["Cache memory", "", [["Auto", "", () => setCache(0), false, !S.cache], ...CACHE_CHOICES.filter(Boolean).map((b) => [memoryText(b), "", () => setCache(b), false, S.cache === b]),
        ["Custom…", "", customCache, false, !!S.cache && !CACHE_CHOICES.includes(S.cache)]], !!CACHE_MB],
      ["Clear unused cache…", "", clearCache, cacheWaits(), false]]],
    ["Tools", [["Paint", "P", () => pickTool("paint"), !p, S.tool === "paint" && !S.rub], ["Clean", "C", () => pickTool("erase"), !p || (keying() && !fluidEdit().patch), S.tool === "erase" && !S.rub],
      ["Light", "L", () => pickTool("light"), !p || (keying() && !fluidEdit().patch), S.tool === "light" && !S.rub], ["Eraser", "E", () => setRub(!S.rub), !p, S.rub], ["Pick a colour", "I", () => pickColor(), !p, !!S.picking],
      ["Colours…", "S", openColours, !p, $("#colours").open], ["Text prompt…", "T", openWords, !p], "-",
      ["Whole object", "", () => $("#whole").click(), !p, $("#whole").checked], ["Smaller brush", "-", () => setSize(S.size / 1.2), !p],
      ["Larger brush", "=", () => setSize(S.size * 1.2), !p]]],
    ["Control", [["Play or pause", "Space", handPlay, !p, S.playing], ["Next frame", "Right", step(1), !p],
      ["Previous frame", "Left", step(-1), !p], "-", ["Go to the in point", "Home", () => { pause(); seek(S.inPt); }, !p],
      ["Go to the out point", "End", () => { pause(); seek(S.outPt); }, !p], ["Set the in point", "[", () => setIn(S.frame), !p],
      ["Set the out point", "]", () => setOut(S.frame), !p], ["Clear in and out", "\\", clearRange, !p]]],
    ["Colour", [param("exposure", "Shift+E"), param("contrast", "K"), param("gamma", "Y"), param("saturation", "Shift+S"), param("hue", "H"), "-",
      ["Invert", "Shift+I", () => setDisplay({ invert: !d.invert }), !p, d.invert], ["Reset all colour", "Shift+Home", resetDisplay, !colour.displayActive(d)]]],
    ...(S.ocio.info ? [["OCIO", ocioItems()]] : []),
    ["View", [chan("rgb", "Shift+C"), chan("r", "Shift+R"), chan("g", "Shift+G"), chan("b", "Shift+B"), chan("l", "Shift+L"), "-",
      ["Fit", "F", () => zoomTo(1), !p], ["Frame width", "Ctrl+F", widthZoom, !p], ["1:1", "1", () => pixelZoom(1), !p],
      ["2:1", "2", () => pixelZoom(2), !p], ["4:1", "4", () => pixelZoom(4), !p], ["1:2", "Shift+2", () => pixelZoom(1 / 2), !p], ["1:4", "Shift+4", () => pixelZoom(1 / 4), !p],
      ["Colour Inspector", "F5", toggleInspector, !p, S.inspect.on], ["Wipe", "F6", () => setWipe(S.wipe === null), !p, S.wipe !== null],
      ["Wipe: next on the left", ",", () => stepWipe("left"), S.wipe === null], ["Wipe: next on the right", ".", () => stepWipe("right"), S.wipe === null], ["X-ray", "X", () => setXray(!S.xray), !p, S.xray], ["Full screen", "`", fullScreen, !p, !!fullFrom],
      ["Playback statistics", "", toggleStats, false, S.stats],
      ["Log", "", () => $("#log-btn").click(), false, !$("#log").hidden]]],
    ["Help", [["Getting started", "", () => showHelp("start")], ["Keys", "?", () => showHelp("keys")], ["Models and licences", "", showModels]]],
  ];
  const f = fluidEdit();
  if (f && keying()) groups.splice(2, 0, ["Fluid", [["Generate", "Enter", () => enter(false), !f.keys.length],
    ["Try another seed", "Ctrl+Enter", () => enter(true), !f.keys.length], "-",
    ["Copy keyframe", "Ctrl+C", copyKey, !keyHere()], ["Paste keyframe", "Ctrl+V", pasteKey, !S.clip], ["Delete keyframe", "Delete", () => deleteKey(), !keyHere()], "-",
    ["Previous keyframe", "Alt+Left", () => jumpKey(-1)], ["Next keyframe", "Alt+Right", () => jumpKey(1)]]]);
  return groups;
}

const SHEET = matchMedia("(max-width: 900px) and (orientation: portrait), (max-width: 600px), (max-height: 520px)"); // phones: the menu along the bottom

function menuList(items) { // a submenu: actions, separators, and nested submenus for items whose action is a list
  const sub = document.createElement("ul");
  sub.className = "sub";
  sub.setAttribute("role", "menu");
  for (const it of items) {
    const row = document.createElement("li");
    if (it === "-") { row.className = "sep"; sub.append(row); continue; }
    if (typeof it === "string") { row.className = "head"; row.setAttribute("role", "presentation"); row.textContent = it; sub.append(row); continue; } // a heading
    const [label, key, action, disabled = false, checked] = it;
    if (Array.isArray(action)) { sub.append(menuGroup(label, action, disabled)); continue; }
    const b = document.createElement("button");
    b.type = "button";
    b.disabled = !!disabled;
    b.setAttribute("role", checked === undefined ? "menuitem" : "menuitemcheckbox");
    if (checked !== undefined) b.setAttribute("aria-checked", String(!!checked));
    b.innerHTML = '<span class="check"></span><span></span><kbd></kbd>';
    b.children[1].textContent = label;
    b.children[2].textContent = key;
    b.onclick = () => { closeMenu(); action(); };
    row.append(b);
    sub.append(row);
  }
  return sub;
}

function menuGroup(label, items, disabled = false) { // a row that opens its submenu on hover, or on a tap
  const li = document.createElement("li"), sub = menuList(items);
  li.className = disabled ? "group off" : "group";
  li.innerHTML = '<span></span><span class="arrow">▸</span>';
  li.firstChild.textContent = label;
  li.onmouseenter = () => { // a submenu that would leave the window opens on the left, or moves up
    sub.style.top = "";
    sub.classList.remove("left");
    const r = sub.getBoundingClientRect();
    if (r.right > innerWidth - 8) sub.classList.add("left");
    if (r.bottom > innerHeight - 8) sub.style.top = `${Math.round(innerHeight - 8 - r.bottom - 5)}px`;
  };
  li.append(sub);
  return li;
}

function openMenu(x, y) {
  const root = $("#ctx");
  root.replaceChildren(...menuItems().map(([group, items]) => menuGroup(group, items)));
  for (const g of root.querySelectorAll(".group")) g.onclick = (ev) => { // a tap opens a group: phones have no hover
    if (ev.target.closest("button") || ev.target.closest(".group") !== g) return;
    const open = !g.classList.contains("open");
    for (const o of g.parentElement.querySelectorAll(":scope > .group.open")) o.classList.remove("open");
    g.classList.toggle("open", open);
  };
  root.classList.toggle("sheet", SHEET.matches);
  root.hidden = false;
  if (SHEET.matches) { root.style.left = root.style.top = ""; return; }
  root.style.left = `${Math.max(8, Math.min(x, innerWidth - root.offsetWidth - 8))}px`;
  root.style.top = `${Math.max(8, Math.min(y, innerHeight - root.offsetHeight - 8))}px`;
}

function closeMenu() { $("#ctx").hidden = true; }

$("#viewport").addEventListener("contextmenu", (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY); });
document.addEventListener("pointerdown", (e) => { // a press outside the open menu closes it and does nothing else
  if ($("#ctx").hidden || e.target.closest("#ctx, #menu-btn")) return;
  closeMenu();
  e.stopPropagation();
  e.preventDefault();
}, true);
addEventListener("blur", closeMenu);

async function boot() { // the version and the build, the workflows, the WebSocket, then what this ComfyUI lacks: nodes, then model files
  const served = () => fetch("/paintaplate/version").then((r) => r.json()).catch(() => ({})); // routes.version_route
  const { version = "", build = "" } = await served(); // pyproject.toml's version, and the build: a hash of what computes on the server
  setBuild(build); // a part of every job index key: a result made by other code or other model files is not taken back (comfy.mjs)
  S.build = build; // a saved scene keeps it: opened with another build, its jobs run again, and the page says so
  let asked = false;
  onBack(async () => { // ComfyUI answers again after its WebSocket closed: a restart on other code or model files asks for a reload
    const now = (await served()).build || "";
    if (asked || !build || !now || now === build) return;
    asked = true;
    setBuild(""); // this page runs the code it loaded: a key made with either build would not say what made the result
    told("ComfyUI restarted with other code or model files", "Reload this page. Until then, no job is taken from the job index or written to it");
  });
  $("#version").textContent = S.version = version;
  log(version ? `AInVFX Paint a plate ${version}${build ? ` (build ${build.slice(0, 8)})` : ""}.` : "Warning: Paint a plate version unknown. Restart ComfyUI after an update.");
  onNotice(status);
  onLog(log);
  const t0 = performance.now();
  const [, upsampler] = await Promise.all([loadWorkflows(WORKFLOWS), fetch("upsampler.json").then((r) => r.json())]);
  Object.assign(UPSAMPLER, upsampler);
  connect();
  const combo = (spec) => (Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options ?? []); // V1 or V3 schema
  await loadOcio(S.ocio.config).catch((err) => { log(`Warning: the OCIO config did not load (${err.message}). The page uses the default config: right-click > OCIO > Config chooses another.`); return loadOcio(""); });
  const needs = { PaintAPlate_LoadPlate: "this pack", PaintAPlate_ColorSpace: "this pack, restart ComfyUI after an update",
    PaintAPlate_FollowMatte: "this pack, restart ComfyUI after an update", PaintAPlate_LevelFill: "this pack, restart ComfyUI after an update",
    LTXAddVideoICLoRAGuide: "ComfyUI-LTXVideo",
    LTXVInpaintPreprocess: "ComfyUI-LTXVideo", SAM3_VideoTrack: "ComfyUI 0.42 or newer", ReferenceMultiLatent: "ComfyUI 0.41 or newer",
    TextGenerate: "ComfyUI 0.41 or newer" };
  const models = new Map(); // every model file the workflows load, by loader and input
  for (const wf of Object.values(WF)) for (const n of Object.values(wf.prompt))
    for (const [k, v] of Object.entries(n.inputs)) if (typeof v === "string" && v.endsWith(".safetensors")) models.set(v, [n.class_type, k]);
  const HDR_NODES = workflowClasses(WF.hdr.prompt); // SDR to HDR is optional: it turns on when every node class of its workflow is present
  const UPSCALE_NODES = [...new Set([...workflowClasses(WF.upscale.prompt), ...workflowClasses(WF.upscale_export.prompt)])]; // so is Upscale: core's SeedVR2 nodes
  const classes = [...new Set([...Object.keys(needs), ...[...models.values()].map(([cls]) => cls), "PaintAPlate_KeyframeVideo", ...HDR_NODES, ...UPSCALE_NODES])];
  const info = Object.fromEntries(await Promise.all(classes.map(async (cls) => [cls, await objectInfo(cls)]))); // all at once, in parallel
  const missing = Object.entries(needs).filter(([cls]) => !info[cls]).map(([cls, from]) => `${cls} (${from})`);
  if (missing.length) return stopped(`Missing nodes: ${missing.join(", ")}`, "Install them, then reload this page.");
  const absent = []; // only lists count: a file named in a text input is optional (the live preview's decoder)
  for (const [file, [cls, input]] of models) { const options = combo(info[cls]?.input.required[input]); if (options.length && !options.includes(file)) absent.push(file); }
  const fluidFiles = new Set(Object.values(WF.fluid.prompt).flatMap((n) => Object.values(n.inputs)).filter((v) => typeof v === "string" && v.endsWith(".safetensors")));
  const only = (file) => fluidFiles.has(file) && !Object.entries(WF).some(([name, wf]) => name !== "fluid" && JSON.stringify(wf.prompt).includes(file));
  S.fluidReady = !absent.some(only) && !!info.PaintAPlate_KeyframeVideo && !!info.LTXICLoRALoaderModelOnly; // fluid shots are optional
  if (!S.fluidReady) log(`Warning: fluid shots off${absent.filter(only).length ? `, ${absent.filter(only).join(", ")} missing` : ""}. Put ainvfx-fluid in models/loras, or update this pack and ComfyUI-LTXVideo.`);
  const hdrFiles = new Set(Object.values(WF.hdr.prompt).flatMap((n) => Object.values(n.inputs)).filter((v) => typeof v === "string" && v.endsWith(".safetensors")));
  const onlyHdr = (file) => hdrFiles.has(file) && !Object.entries(WF).some(([name, wf]) => name !== "hdr" && JSON.stringify(wf.prompt).includes(file));
  S.hdrReady = HDR_ON && !absent.some(onlyHdr) && HDR_NODES.every((cls) => info[cls]);
  if (!HDR_ON) log("SDR to HDR: off (?hdr=0 in the address).");
  else if (!S.hdrReady) log(`Warning: SDR to HDR off${absent.filter(onlyHdr).length ? `, ${absent.filter(onlyHdr).join(", ")} missing` : ""}. ${HDR_MISSING}`);
  const upscaleFiles = new Set(Object.values(WF.upscale.prompt).flatMap((n) => Object.values(n.inputs)).filter((v) => typeof v === "string" && v.endsWith(".safetensors")));
  const onlyUpscale = (file) => upscaleFiles.has(file) && !Object.entries(WF).some(([name, wf]) => name !== "upscale" && JSON.stringify(wf.prompt).includes(file));
  const noNodes = UPSCALE_NODES.filter((cls) => !info[cls]);
  S.upscaleReady = !absent.some(onlyUpscale) && !noNodes.length;
  if (!S.upscaleReady) log(`Warning: Upscale off, ${[...absent.filter(onlyUpscale), ...noNodes].join(", ")} missing.`);
  depthUI();
  const missingFiles = absent.filter((file) => !only(file) && !onlyHdr(file) && !onlyUpscale(file));
  if (missingFiles.length) return stopped(`Missing model files: ${missingFiles.join(", ")}`, "Run python get_models.py in this pack's folder, then reload this page.");
  log(`Page ready in ${Math.round(performance.now() - t0)} ms: ${WORKFLOWS.length} workflows, ${classes.length} node classes and ${models.size} model files checked.`);
  log(`OCIO: ${S.ocio.info.label}${S.ocio.config === "$OCIO" ? " ($OCIO)" : ""}, display ${S.ocio.display}, view ${S.ocio.view}.`);
  if (SEED_ASKED !== null) log(`Seed ${SEED_ASKED} asked for in the address (?seed=): every new edit and every new fluid shot starts from it.`);
  if (!INDEX_ON) log("Job index off, asked for in the address (?index=0): every job runs, and none is kept for a later session.");
  if (!hashing) log("Warning: job index off on this page: job cache is disabled.\n  The browser supports job caching only through https or on the machine that runs ComfyUI.\n  Open the page on that machine, or through https, to enable caching.");
  if (!AUTOPLAY_ON) log("Autoplay off, asked for in the address (?autoplay=0): a step's result waits, paused, as it is made.");
  status("Ready. Open a plate to start.", "hint");
  if (!S.plate && BLANK_AT_START && S.fluidReady) await openBlank(true).catch(quiet); // a canvas for a fluid shot, at the Blank tab's settings
  warmAll().catch(() => {}); // a ComfyUI that reports no GPU details simply skips it
}

$$(".tools [data-tool]").forEach((b) => (b.onclick = () => pickTool(b.dataset.tool)));
$("#size").oninput = (e) => setSize(+e.target.value);
function setColor(c) { // the colour of the current tool: Paint and Light keep their own. A swatch clicked while the pipette is on ends it
  if (S.tool === "erase") return;
  S.colors[S.tool] = c;
  if (S.picking) pickFrame(false);
  colorUI();
}
function colorUI() { // the brush's colour is lit among the swatches, and none is while the pipette is on: the pipette alone shows what acts
  const c = S.color, off = S.tool === "erase", lit = !off && !S.picking;
  $$(".swatches .sw[data-color]").forEach((b) => b.setAttribute("aria-pressed", String(lit && b.dataset.color === c)));
  $(".swatches").classList.toggle("off", off);
  $("#color").value = c;
  $(".swatches .custom").classList.toggle("on", lit && ![...$$(".swatches .sw[data-color]")].some((b) => b.dataset.color === c));
}
$$(".swatches .sw[data-color]").forEach((b) => (b.onclick = () => setColor(b.dataset.color)));
$("#color").oninput = (e) => setColor(e.target.value);
// The colour picker (I, the pipette by the swatches, or Tools > Pick a colour): the next click on the frame takes its colour,
// averaged over 5 x 5 pixels. One way in every browser: the browser's own eyedropper reads the screen, not the frame, so the page does not use it.
const PICK_SIDE = 5;
const pickCtx = Object.assign(document.createElement("canvas"), { width: PICK_SIDE, height: PICK_SIDE }).getContext("2d", { willReadFrequently: true });
$("#pick").onclick = () => pickColor();
function pickColor() { pickFrame(!S.picking); } // the pipette, or I: on, or off again
const PICK_HINT = "Click the frame to pick a colour. Press Esc to cancel."; // the colour picker, as it starts and after a click outside the frame
function pickFrame(on) {
  S.picking = on && !!S.plate;
  view.classList.toggle("picking", S.picking);
  $("#pick").setAttribute("aria-pressed", String(S.picking));
  colorUI();
  if (S.picking) hud(PICK_HINT, 4000);
  render();
}
// On the first frame a pick reads the frame's own values under the pointer, the ones Klein reads, with the paint in progress
// over them. The brush paints with these values and a paint stroke shows through OCIO and the colour tools as the picture
// does (strokes), so a stroke of a picked colour cannot be told from the picture where it was picked, in any view. On another
// frame, and on every frame while a fluid shot's keyframes are open, the pick reads the pixels displayed, through OCIO and the
// colour tools, and says so: there the picture is the keyframe displayed, which the plate's own first frame does not hold.
function pickAt(e) {
  const [x, y] = frameAt(e), n = PICK_SIDE, half = n >> 1;
  render();
  const own = !S.playing && S.frame === 0 && !!S.original && !keying();
  let color;
  if (own) {
    const sx = Math.round(x) - half, sy = Math.round(y) - half, painted = strokeColour(sx, sy);
    if (painted) { pickFrame(false); return takeColor(painted, ", the stroke's own"); }
    pickCtx.clearRect(0, 0, n, n);
    pickCtx.drawImage(S.heroKey ? firstFrame() : S.original, -sx, -sy);
    if (S.draft?.tool === "paint") pickCtx.drawImage(S.draft.paint, -sx, -sy);
    color = pickedColor(pickCtx.getImageData(0, 0, n, n).data);
  } else {
    const [kx, ky] = toView(); // the canvas holds the plate at its own size
    color = pickedColor(readBack(view, Math.round(x * kx) - half, Math.round(y * ky) - half, n, n));
  }
  if (!color) return void hud(PICK_HINT, 2000); // outside the frame: still picking
  pickFrame(false);
  takeColor(color, own ? "" : ", as the viewer shows it on this frame");
}
// A stroke displayed on the first frame under the pick: the colour it was painted with, from its edit's own canvas (the most
// opaque pixel of the square, so an edge picks it too), or null. The draft's strokes, those of the edit whose History row shows
// them (show), the selected edit's, and those of an edit that runs until its first preview replaces them (overlays). The
// picture under them, Klein's or the plate's, is left out.
function strokeColour(sx, sy) {
  for (const e of [S.draft, S.peek, S.selected, S.running?.launched && !S.running.preview ? S.running : null]) {
    if (!e?.paint || (e.tool !== "paint" && e.tool !== "light")) continue;
    pickCtx.clearRect(0, 0, PICK_SIDE, PICK_SIDE);
    pickCtx.drawImage(e.paint, -sx, -sy);
    const d = pickCtx.getImageData(0, 0, PICK_SIDE, PICK_SIDE).data;
    let at = 3;
    for (let i = 7; i < d.length; i += 4) if (d[i] > d[at]) at = i;
    if (d[at] >= 128) return `#${[d[at - 3], d[at - 2], d[at - 1]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}
function takeColor(hex, how = "") {
  if (S.tool === "erase") pickTool("paint");
  setColor(hex.toLowerCase());
  hud(`${S.tool === "light" ? "Light" : "Paint"} colour ${S.color}${how}.`, 2000);
}
function setRub(on) {
  S.rub = on;
  $("#rub-btn").setAttribute("aria-pressed", String(on));
  hud(on ? "Eraser: erases strokes of the edit in progress." : NAME[S.tool]);
  render();
}
let eraserKey = null; // E held down: when it went down, the eraser before it, and whether a stroke was dragged since
function holdEraser(at = performance.now()) { // E goes down, at the key's own time (event.timeStamp): the eraser is on while it is held
  if (eraserKey) return;
  eraserKey = { at, was: S.rub, dragged: false };
  if (!S.rub) setRub(true);
}
function releaseEraser(at = performance.now()) { // E comes up: a tap switches the eraser, a hold or a stroke puts it back as it was (logic.eraserAfterKey)
  const k = eraserKey;
  if (!k) return;
  eraserKey = null;
  const on = eraserAfterKey(k.was, (at - k.at) / 1000, k.dragged); // the key's own times: a busy page between them still reads a tap
  if (on !== S.rub) setRub(on);
}
$("#rub-btn").onclick = () => setRub(!S.rub);
$("#whole").onchange = () => { // on the current erase, the switch is a change like the words: Generate runs it again
  pickTool("erase");
  const cur = S.selected;
  if (!S.draft && cur?.tool === "erase") { mark(); if (busy(cur)) reopen(cur); else reopenDone(cur); }
  if (S.draft?.tool === "erase") prepareSoon();
};
$("#prompt").oninput = () => { // the words belong to the edit being drawn, or to the current one, which Generate runs again
  if (stroke) return;
  if (keying()) return staleFluid(); // new words for a fluid shot: the one displayed used the old ones
  const cur = S.selected;
  if (!S.draft && cur) { mark(); if (busy(cur)) reopen(cur); else reopenDone(cur); }
  if (S.draft) prepareSoon(true); else generateUI();
};
$("#editing").onclick = () => (keying() ? leaveKeys() : select(null)); // the chip deselects the edit, or the fluid shot's keyframes
$("#new-edit").onclick = () => nextEdit();

for (const id of ["#b-width", "#b-height", "#b-fps", "#b-frames"]) Object.assign($(id), { oninput: () => blankNote(), onchange: blankFit }); // the note while typing; the value used once the field is left
$("#generate").onclick = () => enter(false);
$("#display-state").onclick = () => resetDisplay();
$("#undo-btn").onclick = () => undo();
$("#redo-btn").onclick = () => redo();
$("#save-btn").onclick = () => S.plate && saveScene().catch(quiet);
$("#open-btn").onclick = $("#empty-open").onclick = openDialog;
$("#help-btn").onclick = () => showHelp("start");
$("#stop").onclick = () => stopGenerating();
$("#op-cancel").onclick = () => cancelOpen();
$("#close-btn").onclick = () => closePlate();
$("#render-full").onclick = () => renderInFull();
$("#menu-btn").onclick = (e) => { // the same menu as a right-click, for touch screens
  if (!$("#ctx").hidden) return closeMenu();
  const r = e.currentTarget.getBoundingClientRect();
  openMenu(r.left, r.bottom + 4);
};
$("#play-btn").onclick = handPlay;
$("#wipe-btn").onclick = () => setWipe(S.wipe === null);
$("#export-btn").onclick = exportDialog;
$("#preview-size").onchange = (e) => setPreview(readPreview(e.target.value));

$("#x-go").onclick = () => {
  const ticks = exportTicks(), r = S.renders.get(S.heroKey);
  if (fluidOnly()) return void setTimeout(() => exportPlate(undefined, ticks), 0); // once the dialog has closed: as the plate alone exports
  if (!plateAlone(S.heroKey) && deepLine(S.plate.spec)) log(deepLine(S.plate.spec)); // edits on a movie deeper than 10 bits: 16-bit PNG frames keep it
  if (plateAlone(S.heroKey) || (r?.hdrAfter && !r.fluid && r.active?.some((e) => e.tool === "light"))) return void setTimeout(() => exportPlate(r, ticks), 0); // SDR to HDR's frames: the plate alone, or a Light edit's relit result in HDR
  if (r?.exported && !r.hdrAfter && r.exported.plateText !== undefined) r.exported.text = r.exported.plateText; // SDR to HDR turned off after the export step
  if (r?.exported && fullSizeMade(r)) return download(ticks); // all made, the export too: the zip at once; else the render makes what is due, then the zip
  S.wantDownload = ticks;
  status(r && UPS.some((st) => !r.skip.has(st.id) && doneOf(r, st) === undefined) ? runsFirst("Upscale")
    : `Export: writing ${exportFormat(S.plate.spec)}. The zip downloads when it is done.`);
  exportUI(); stagesUI(); touch();
};
$("#log-btn").onclick = () => {
  const open = $("#log").hidden;
  $("#log").hidden = !open;
  $("#log-btn").setAttribute("aria-expanded", String(open));
  $("#log-btn").classList.remove("alert");
  $("#split-log").hidden = !open;
  layoutUI();
  if (open) $("#log").scrollTop = $("#log").scrollHeight;
};

// The layout: the side panel and the log resize from their dividers. The ResizeObserver on #viewport refits the frame.
const LAYOUT = saved(LAYOUT_PREF); // { side, log } in CSS px, as last dragged
function layoutUI() { // the sizes on the page, kept inside the window as it is now; returns them
  const view = { width: innerWidth, height: innerHeight }, open = !$("#log").hidden;
  const bar = $(".log").offsetHeight - (open ? $("#log").offsetHeight : 0);
  const around = { side: $(".tools").offsetWidth, log: $(".top").offsetHeight + bar };
  const size = (kind, first) => panelSize(kind, LAYOUT[kind] ?? first, view, { least: PANEL_LEAST[kind], stage: STAGE_LEAST[kind], around: around[kind] });
  const shown = { side: size("side", SIDE_W), log: size("log", LOG_H) };
  document.body.style.setProperty("--side-w", `${shown.side}px`);
  document.body.style.setProperty("--log-h", `${shown.log}px`);
  $("#split-side").setAttribute("aria-valuenow", shown.side);
  $("#split-log").setAttribute("aria-valuenow", shown.log);
  return shown;
}
function keepLayout(kind, value) { // value undefined: back to the first size
  if (value === undefined) delete LAYOUT[kind];
  else { LAYOUT[kind] = value; LAYOUT[kind] = layoutUI()[kind]; } // kept as shown: inside the window
  layoutUI();
  try { localStorage.setItem(LAYOUT_PREF, JSON.stringify(LAYOUT)); } catch { /* this session only */ }
}
function divider(el, kind) { // drag it, or the arrow keys once focused; a double-click gives the first size back
  const along = (e) => (kind === "side" ? e.clientX : e.clientY);
  const size = () => (kind === "side" ? $(".side").offsetWidth : $("#log").offsetHeight);
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); el.setPointerCapture(e.pointerId);
    const start = along(e), from = size();
    el.classList.add("dragging"); document.body.classList.add("resizing");
    const move = (m) => { LAYOUT[kind] = from - (along(m) - start); layoutUI(); }; // the panels sit right and below: toward them shrinks
    const end = () => {
      el.classList.remove("dragging"); document.body.classList.remove("resizing");
      for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) el.removeEventListener(t, f);
      keepLayout(kind, size());
    };
    for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) el.addEventListener(t, f);
  });
  el.addEventListener("dblclick", () => keepLayout(kind, undefined));
  el.addEventListener("keydown", (e) => { // left and up grow the panel; nothing reaches the page's own keys
    const sign = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1 }[e.key];
    if (sign === undefined) return;
    e.preventDefault(); e.stopPropagation();
    keepLayout(kind, size() + sign * PANEL_STEP);
  });
}
divider($("#split-side"), "side");
divider($("#split-log"), "log");
layoutUI();
for (const b of $$("#open [role=tab]")) b.onclick = () => showTab(b.dataset.tab);
for (const b of $$("#open [data-root]")) b.onclick = () => browse(b.dataset.root).catch(quiet);
$("#browse-find").oninput = () => drawBrowse();
$("#browse-sort").onchange = () => { keepOpen(); drawBrowse(); };
$("#browse").onscroll = (e) => { const el = e.currentTarget; if (el.scrollTop + el.clientHeight > el.scrollHeight - 240 && OPEN.shown < browseList().length) drawBrowse(true); };
$("#path").oninput = () => { $("#path-error").textContent = ""; OPEN.chosen = null; for (const x of $$("#browse .item.on")) x.classList.remove("on"); openGoUI(); };
$("#files").onchange = filesUI;
$("#open").addEventListener("keydown", (e) => { // Enter in a field does what Open does: the form's first button is Cancel, which would take it
  if (e.key !== "Enter" || e.isComposing || e.target.tagName !== "INPUT" || e.target.type === "file") return;
  e.preventDefault();
  if (!$("#open-go").disabled) $("#open-go").click();
});
$("#scene").onchange = () => { OPEN.scene = null; openGoUI(); };
$("#drop").ondragover = (e) => { e.preventDefault(); e.currentTarget.classList.add("over"); };
$("#drop").ondragleave = (e) => e.currentTarget.classList.remove("over");
$("#drop").ondrop = (e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove("over"); $("#files").files = e.dataTransfer.files; filesUI(); };
// A typed path: the full path of a movie, a frame of a sequence or a folder of frames, when ComfyUI runs on this machine
// (frames.sameMachine); a path in the input folder keeps its meaning. On another machine a note points to the Upload tab.
// ?remote shows that case, for the tests.
const PATHS_HERE = sameMachine(location.hostname) && !Q.has("remote");
$("#path-row").hidden = !PATHS_HERE; $("#path-remote").hidden = PATHS_HERE;
async function plateStat(path, cs = "") { // the server's stat of a plate, or { error } with the one line that says why it cannot read it
  const r = await fetch(`/paintaplate/stat?${new URLSearchParams({ path, config: S.ocio.config, cs })}`).catch(() => null);
  if (!r) return { error: "ComfyUI did not answer. Check that it runs." };
  const body = await r.json().catch(() => ({}));
  return r.ok ? body : { error: body.error ?? `ComfyUI cannot read this path (HTTP ${r.status}).` };
}
$("#open-go").onclick = async () => { // what the tab displayed holds
  const t = OPEN.tab, typed = $("#path").value.trim(), it = OPEN.chosen, go = (job) => { $("#open").close(); job.catch(quiet); };
  if (t === "blank") return go(openBlank());
  if (t === "upload") return go(openPlate([...$("#files").files], ""));
  if (t === "scenes") return go(($("#scene").files[0]?.text() ?? fetch(`/paintaplate/scenes/${encodeURIComponent(OPEN.scene)}`).then((r) => r.text())).then((text) => openScene(text, $("#scene").files.length ? null : OPEN.scene)));
  if (!typed && it?.kind === "scene") return go(fetch(sceneFile(it.path)).then((r) => r.text()).then(openScene));
  if (!typed) return go(openPlate([], it.path));
  const st = await plateStat(typed); // the server reads the path first: the dialog stays open with its line when it cannot
  if (st.error && await browse(typed).then(() => true, () => false)) return void ($("#path").value = "", openGoUI()); // a folder of plates: the dialog lists it
  if (st.error) return void ($("#path-error").textContent = st.error);
  return go(openPlate([], typed, { st }));
};

const timeline = $("#timeline");
let scrub = false;
timeline.addEventListener("pointerdown", (e) => {
  if (!S.plate) return;
  timeline.setPointerCapture(e.pointerId);
  scrub = true; pause(); scrubTo(e);
});
timeline.addEventListener("pointermove", (e) => scrub && scrubTo(e));
timeline.addEventListener("pointerup", () => (scrub = false));
function scrubTo(e) { const r = timeline.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * S.plate.frames - 0.5); }

let wheel = 0;
for (const el of [$("#viewport"), timeline]) el.addEventListener("wheel", (e) => { // RV: the wheel steps through frames
  if (!S.plate) return;
  e.preventDefault();
  wheel += e.deltaY;
  if (Math.abs(wheel) < 40) return;
  if (S.mode) { stepColor(S.mode, wheel < 0 ? 1 : -1); wheel = 0; return; } // during a colour edit the wheel changes the value (RV)
  pause();
  seek(S.frame + Math.sign(wheel) * (e.ctrlKey ? 10 : 1));
  wheel = 0;
}, { passive: false });

document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const folders = [], files = [];
  for (const it of e.dataTransfer.items) { // read now: the drop's data is gone once this handler returns
    if (it.kind !== "file") continue;
    const entry = it.webkitGetAsEntry?.();
    if (entry?.isDirectory) folders.push(entry); else if (it.getAsFile()) files.push(it.getAsFile());
  }
  if (folders.length || files.length) openDropped(folders, files).catch(quiet);
});
// A drop opens one movie, or the frames of one sequence: its files, or one folder of frames. The browser hands a folder over as
// an entry that cannot be read as a file, so its files are read from the entry. Anything else is refused before any upload,
// and the plate open stays displayed (logic.dropRefusal).
async function openDropped(folders, files) {
  const inside = folders.length === 1 && !files.length ? await folderFiles(folders[0]).catch(() => null) : [];
  if (!inside) return stopped("Nothing opened: the browser could not read the folder", "Select the frames inside the folder, and drop them.");
  const list = [...files, ...inside].filter((f) => plateFile(f.name)), why = dropRefusal(list.map((f) => f.name), folders.length, folders.length ? files.length : 0);
  if (why) return stopped(`Nothing opened: ${why}`, "Drop one movie, or one folder of frames.");
  return openPlate(list, "");
}
function folderFiles(folder) { // a folder's files, its sub-folders left out; readEntries gives them in batches, until an empty one
  const reader = folder.createReader(), found = [];
  return new Promise((done, fail) => {
    const next = () => reader.readEntries((batch) => (batch.length ? (found.push(...batch.filter((en) => en.isFile)), next()) : done(found)), fail);
    next();
  }).then((entries) => Promise.all(entries.map((en) => new Promise((done, fail) => en.file(done, fail)))));
}

addEventListener("keydown", (e) => {
  const files = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && ["o", "s"].includes(e.key.toLowerCase());
  if (files) { // Ctrl+O opens a plate and Ctrl+S saves the scene, also from the text prompt; the page takes both from the browser
    e.preventDefault();
    if ($("dialog[open]:not(#colours)") || !$("#ctx").hidden) return;
    if (e.key.toLowerCase() === "o") openDialog(); else if (S.plate) saveScene().catch(quiet);
    return;
  }
  if (e.key === "F5" && !e.ctrlKey && !e.metaKey && !e.altKey) { if (S.plate) toggleInspector(); return e.preventDefault(); } // RV's Color Inspector, here the Colour Inspector; the page takes F5 from the browser's reload
  if (e.target.matches("input, select, textarea")) {
    if (e.key === "Enter" && e.target.id === "prompt") { enter(e.ctrlKey || e.metaKey); e.target.blur(); e.preventDefault(); }
    else if (e.key === "Escape") e.target.blur();
    return;
  }
  if (e.key === "?" && $("#help").open) { $("#help").close(); return e.preventDefault(); }
  if ($("dialog[open]:not(#colours)")) return; // Colours stays open while the page works: its keys close it
  const k = e.key, low = k.toLowerCase(), mod = e.ctrlKey || e.metaKey, combo = `${e.shiftKey && k.length === 1 ? "Shift+" : ""}${low}`;
  if (!$("#ctx").hidden) { if (k === "Escape") closeMenu(); return e.preventDefault(); } // the menu is open: Esc closes it
  if (k === "Escape" && openCtl) { cancelOpen(); return e.preventDefault(); } // a plate opening: Esc cancels it
  if (!S.plate && !["?", "F6"].includes(k)) return;
  if ($("#colours").open && !mod && !e.altKey && (k === "Escape" || combo === "s")) { $("#colours").close(); return e.preventDefault(); }
  if (k === "Home" && e.shiftKey && !mod) { resetDisplay(); hud("Colour reset."); return e.preventDefault(); } // RV's Reset All Color
  if (k === "End" && e.shiftKey && !mod) { resetOcio(); return e.preventDefault(); } // the OCIO menu's Reset OCIO
  if (S.mode && modeKey(k, combo)) return e.preventDefault();
  if (S.picking && k === "Escape") { pickFrame(false); return e.preventDefault(); }
  if (!mod && !e.altKey && combo === "i") { if (!e.repeat) pickColor(); return e.preventDefault(); } // the colour picker, as in Photoshop
  if (!mod && !e.altKey && COLOR_KEYS[combo]) { colorMode(COLOR_KEYS[combo]); return e.preventDefault(); }
  if (!mod && !e.altKey && CHANNEL_KEYS[combo]) { setDisplay({ channel: CHANNEL_KEYS[combo] }); return e.preventDefault(); }
  if (!mod && combo === "Shift+i") { setDisplay({ invert: !S.display.invert }); return e.preventDefault(); }
  if (keying() && mod && !e.shiftKey && (low === "c" || low === "v") && !getSelection().toString()) { if (low === "c") copyKey(); else pasteKey(); return e.preventDefault(); }
  if (keying() && !mod && (k === "Delete" || k === "Backspace")) { deleteKey(); return e.preventDefault(); }
  if (keying() && e.altKey && (k === "ArrowLeft" || k === "ArrowRight")) { jumpKey(k === "ArrowLeft" ? -1 : 1); return e.preventDefault(); }
  if (k === " " || k === "ArrowDown") handPlay(); // by hand: a pause holds this render's later steps still
  else if (k === "ArrowLeft" || k === "ArrowRight") { pause(); seek(S.frame + (k === "ArrowLeft" ? -1 : 1)); }
  else if (k === "Home") { pause(); seek(S.inPt); }
  else if (k === "End") { pause(); seek(S.outPt); }
  else if (k === "[") setIn(S.frame);
  else if (k === "]") setOut(S.frame);
  else if (k === "\\") clearRange();
  else if (k === "F6") setWipe(S.wipe === null);
  else if ((k === "," || k === ".") && !mod && !e.altKey) { if (S.wipe === null) hud("The wipe is off: F6 turns it on.", 2000); else stepWipe(k === "," ? "left" : "right"); }
  else if (combo === "s" && !mod && !e.altKey) openColours();
  else if (combo === "t" && !mod && !e.altKey) openWords(); // the text prompt: RV's t toggles a heads-up timeline, which the page does not have (rvui.mu, 0bd9675)
  else if (combo === "x" && !mod && !e.altKey) setXray(!S.xray); // x is free in RV's rvui.mu (0bd9675), where Shift+X flops the image
  else if (low === "f" && !mod && !e.altKey) zoomTo(1);
  else if (low === "f" && mod && !e.shiftKey) widthZoom(); // RV's Frame Width; the page takes Ctrl+F from the browser's find
  else if (/^Digit[1-8]$/.test(e.code) && !mod && !e.altKey) { const n = +e.code.slice(5); pixelZoom(e.shiftKey ? (n > 1 ? 1 / n : 1) : n); } // RV: 1 to 8 N:1, Ctrl+2 to 8 1:N
  else if (k === "`") fullScreen();
  else if (k === "?") showHelp("keys");
  else if (TOOLS[combo] && !mod) pickTool(TOOLS[combo]); // P, C and L; Shift+P is free
  else if (low === "n" && !mod) nextEdit();
  else if (combo === "e" && !mod && !e.altKey) { if (!e.repeat) holdEraser(e.timeStamp); } // the eraser while E is down; a tap switches it (releaseEraser). RV's e is exposure: here Shift+E
  else if (k === "-" || k === "_") setSize(S.size / 1.2);
  else if (k === "=" || k === "+") setSize(S.size * 1.2);
  else if (k === "Enter") enter(mod);
  else if (k === "Escape" && fullFrom) leaveFull();
  else if (k === "Escape") escape();
  else if (low === "z" && mod) e.shiftKey ? redo() : undo();
  else if (low === "y" && mod) redo();
  else if (low === "o" && !mod) { if (!S.compare) { S.compare = true; render(); hud("Plate"); } }
  else return;
  e.preventDefault();
});
addEventListener("keyup", (e) => {
  if (e.key.toLowerCase() === "o" && S.compare) { S.compare = false; render(); }
  if (e.key.toLowerCase() === "e") releaseEraser(e.timeStamp);
});
addEventListener("blur", () => { if (eraserKey) { eraserKey.dragged = true; releaseEraser(); } }); // E came up in another window: the hold ends
function enter(another) { // Generate (Enter): the edit in progress, then its shot; nothing already made runs again. Ctrl+Enter: another seed
  const resumed = S.halted;
  S.halted = false; // a stop (Esc) lasts until Enter
  const edit = keying() ? fluidEdit() : S.draft, busy = !!(S.running || S.queued); // a fluid shot's keyframes, or strokes in progress; busy: read before launch queues the edits above an unchanged one
  const same = edit && launch(edit, another); // unchanged, it keeps its result and launch returns the line that says so: Enter goes on with the render displayed
  if (edit && !same) return;
  if (resumed) queueWaiting(); // the viewer: with no edit in progress, the edits that waited at the stop run before the render goes on
  if (another) { const target = S.selected ?? S.edits.at(-1); if (target) again(target); return; }
  if (resumed || renderPending(busy)) { // a stopped, failed or waiting render goes on, Finish's steps with it
    const r = S.renders.get(S.heroKey) ?? (plateAlone(S.heroKey) ? want(S.heroKey, true) : null), next = r && !resumed ? finishNext(r) : [];
    if (r) { r.failed = null; r.go = true; }
    touch(0);
    return hud(resumed ? "Generating again from where it stopped." : next.length ? `${next.join(" and ")} ${next.length > 1 ? "start" : "starts"} now.` : "The shot renders now.", 2000);
  }
  hud(same || (S.selected ? UP_TO_DATE : PAINT_FIRST), 3000);
}

function finishNext(r) { // the Finish passes whose steps are all that a render has left to make: what Generate starts
  const left = stepsOf(plan(r, r.active).skip).filter((st) => doneOf(r, st) === undefined);
  return left.length && left.every(ofFinish) ? finishNames(left) : [];
}
const finishWaits = (r) => !r.go && stepsOf(plan(r, r.active).skip).some((st) => waits(r, st));
// The render of the edits displayed failed, never started, or has Finish steps that wait: Generate starts it, unless keyframes
// that changed come first, or an edit at work (`busy`) brings its own render. Keyframes displayed and unchanged leave it to start.
function renderPending(busy = !!(S.running || S.queued)) {
  const r = S.renders.get(S.heroKey), f = keying() ? fluidEdit() : null;
  if (S.halted && S.edits.some((e) => e.on && e.state === "queued")) return true; // the viewer: under a stop an edit waits for its turn, and Generate runs it (queueWaiting)
  return !!S.plate && (!f || f.made === fluidSig()) && !!S.heroKey && !busy && (S.halted || (r ? !!r.failed || finishWaits(r) : !S.piping));
}

function generateUI() { // the Generate button is live when Enter has something to start (enter)
  const b = $("#generate"), f = keying() ? fluidEdit() : null;
  const working = !!(S.running || S.queued || S.piping);
  const todo = !!S.plate && ((f ? S.fluidReady && f.keys.length > 0 && f.made !== fluidSig() : !!S.draft && painted(S.draft) > 0) || renderPending());
  b.disabled = !todo;
  b.textContent = working && !todo ? "Generating…" : "Generate";
  $("#stop").hidden = !generating(); // Stop, beside Generate, while anything generates: what Esc stops
}
new ResizeObserver(() => { fitView(); cacheUI(); }).observe($("#viewport"));

setTool("paint");
setSize(48);
boot().catch(quiet);
