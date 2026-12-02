"""Folders written with backslashes, as ComfyUI on Windows writes them (/mock/backslash), on a 16 GB GPU with 24 GB of RAM: a blank
plate of 49 frames at 960 x 512, its fluid shot, then SDR to HDR and Upscale at 2560 x 1366, in three windows of 19 frames. Each
output enters the page with its folder written with "/": the join reads the windows' parent folder, the render's folders are those
of ARCHITECTURE.md, section 9 (SDR to HDR's frames in hdr/plate/, Upscale's windows in hdr/upscale/2560x1366/result/), and no
value the page posts holds a backslash."""
import re


def run(browser, port, U):
    U.mock_route(port, "/mock/backslash", {})
    U.mock_route(port, "/mock/card", {"vram": 17.2e9, "ram": 24 * 2 ** 30})  # windows of 21 frames at 2560 x 1366
    page = U.load(browser, port)
    page.click("#open-btn"); page.click("#open [data-tab=blank]")
    page.select_option("#b-depth", "8"); page.fill("#b-width", "960"); page.fill("#b-height", "512"); page.fill("#b-frames", "49")
    page.dispatch_event("#b-frames", "input"); page.click("#open-go")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('Fluid shot on a blank plate')", timeout=60000)
    page.click("#finish-btn"); page.click("#finish-hdr")
    page.wait_for_function("!document.querySelector('#finish-hdr-ask').hidden", timeout=10000); page.click("#finish-hdr-yes")
    page.click("#finish-upscale"); page.select_option("#finish-upscale-size", "1")
    U.check("2560 x 1366" in page.evaluate(U.UPSCALE_SIZE), f"Upscale asks for 2560 x 1366: {page.evaluate(U.UPSCALE_SIZE)}")
    page.keyboard.press("Escape")
    U.paint_once(page, "thick white smoke", [(0.4, 0.8), (0.5, 0.7), (0.6, 0.8)])
    page.evaluate(U.WATCH); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line(("Plate, HDR, upscaled: done in", "failed after")), 240000, "the upscaled step, or a failed job")
    failed = [t for t in page.evaluate("window.__lines") if "failed after" in t]
    U.check(not failed, f"the fluid shot goes through SDR to HDR, then Upscale, and no job fails: {failed}")
    values = [p["values"] for p in U.mock_route(port, "/mock/posts")]
    windows = [v for v in values if "color_fix" in v]
    join = next(v for v in values if "counts" in v)
    parent = windows[0]["prefix"].rsplit("/", 2)[0]
    U.check(len(windows) == 3 and [w["prefix"] for w in windows] == [f"{parent}/w{i:03d}/f" for i in range(3)] and join["frames"] == f"output:{parent}",
            f"the join reads the windows' parent folder, which holds each window in its own folder: {join['frames']}, {[w['prefix'] for w in windows]}")
    run_dir = next(v for v in values if "keys" in v and not v.get("width"))["prefix"].removesuffix("/plate")  # the fluid shot at full size, in the render's folder
    hdr = next(v for v in values if "cond_fps" in v)
    U.check(re.fullmatch(r"paintaplate/[a-z0-9]+/v\d+", run_dir) and hdr["prefix"] == f"{run_dir}/hdr/plate/f" and parent == f"{run_dir}/hdr/upscale/2560x1366/result",
            f"the render's folders are ARCHITECTURE.md's: {run_dir}, SDR to HDR in {hdr['prefix']}, Upscale's windows in {parent}")
    held = sorted({x for v in values for x in v.values() if isinstance(x, str) and "\\" in x})
    U.check(not held, f"no value the page posts holds a backslash: {held[:3]}")
    page.close()
