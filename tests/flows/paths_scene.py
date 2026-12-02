"""A blank plate's scene opened again in a new session: a fluid shot on a blank plate of 49 frames at 960 x 512, with SDR to HDR,
saved as a scene. The page loads again, ComfyUI's cache is emptied (/free, as a restart does), and the scene opens: the fluid
shot and SDR to HDR come from the job index, no job is posted, no step says a time, and one line counts the steps. Then
Upscale, turned on at 2560 x 1366 on a 16 GB GPU with 128 GB of RAM, runs its window and its join alone: the fluid shot and SDR
to HDR are not made again. paths_scene_backslash runs the same scene on a ComfyUI that writes its folders with backslashes."""
STEPS = ("ingest", "fluid", "hdr", "upscale", "upscale_export")


def scene(browser, port, U, backslash=False):
    if backslash:
        U.mock_route(port, "/mock/backslash", {})
    U.mock_route(port, "/mock/card", {"vram": 17.2e9, "ram": 128 * 2 ** 30})  # the whole shot in one window at 2560 x 1366
    page = U.load(browser, port)
    page.click("#open-btn"); page.click("#open [data-tab=blank]")
    page.select_option("#b-depth", "8"); page.fill("#b-width", "960"); page.fill("#b-height", "512"); page.fill("#b-frames", "49")
    page.dispatch_event("#b-frames", "input"); page.click("#open-go")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('Fluid shot on a blank plate')", timeout=60000)
    page.click("#finish-btn"); page.click("#finish-hdr")
    page.wait_for_function("!document.querySelector('#finish-hdr-ask').hidden", timeout=10000); page.click("#finish-hdr-yes"); page.keyboard.press("Escape")
    U.paint_once(page, "thick white smoke", [(0.4, 0.8), (0.5, 0.7), (0.6, 0.8)])
    page.evaluate(U.WATCH); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Plate, HDR: done in"), 240000, "SDR to HDR on the fluid shot")
    U.settled(page)
    name, _ = U.save_scene(page)
    page.reload()
    page.wait_for_function("document.querySelector('#status').textContent.startsWith('Ready')", timeout=60000)
    U.mock_route(port, "/free", {"unload_models": True, "free_memory": True})
    page.evaluate(U.WATCH)
    U.open_scene(page, name)
    page.wait_for_function("window.__lines.some((t) => t.startsWith('Scene opened'))", timeout=120000)
    opened = next(t for t in page.evaluate("window.__lines") if t.startswith("Scene opened"))
    U.check(opened == "Scene opened: 1 edit found. Reusing existing caches when available.", f"the scene's line agrees with its one edit: {opened!r}")
    U.wait_log(page, U.added_line(("Plate, HDR: from the job index", "Plate, HDR: done in")), 120000, "SDR to HDR of the scene opened again")
    U.settled(page)
    grew, lines = U.added(page, STEPS), page.evaluate("window.__lines")
    U.check(not any(v for k, v in grew.items() if k.endswith("posted")) and grew["fluid: made before"] == 2 and grew["hdr: made before"] == 1,
            f"the scene opened again posts no job: the fluid shot and SDR to HDR come from the job index: {grew}")
    timed, tally = [t for t in lines if t.startswith("Render v") and ": about " in t], [t for t in lines if t.endswith("came from the job index, none ran.")]
    U.check(not timed and len(tally) == 1, f"no step says a time, and one line counts the steps: {timed[:3]}, {tally}")
    page.evaluate(U.WATCH)
    page.click("#finish-btn"); page.click("#finish-upscale"); page.select_option("#finish-upscale-size", "1"); page.keyboard.press("Escape")
    page.click("#generate")
    U.wait_log(page, U.added_line(("Plate, HDR, upscaled: done in", "failed after")), 240000, "Upscale's step, or a failed job")
    failed = [t for t in page.evaluate("window.__lines") if "failed after" in t]
    U.check(not failed, f"Upscale turned on afterwards upscales SDR to HDR's frames, and no job fails: {failed}")
    U.settled(page)
    grew = U.added(page, STEPS)
    U.check(not any(grew[f"{s}: posted"] for s in ("ingest", "fluid", "hdr")) and grew["upscale: posted"] == 1 and grew["upscale_export: posted"] == 1,
            f"Upscale runs its window and its join alone: the fluid shot and SDR to HDR are not made again: {grew}")
    if backslash:
        held = sorted({x for p in U.mock_route(port, "/mock/posts") for x in p["values"].values() if isinstance(x, str) and "\\" in x})
        U.check(not held, f"no value the page posts holds a backslash: {held[:3]}")
    page.close()


def run(browser, port, U):
    scene(browser, port, U)
