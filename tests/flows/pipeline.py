"""The page checks (tests/flows/README.md): a movie's name, a 16-bit fluid scene, SDR to HDR on a video plate."""
import time
import zip_rows  # noqa: E402


def settled(page, limit=240):  # Generate reads Generate for three seconds running: no edit, no render step left
    calm, t0 = 0, time.time()
    while calm < 3 and time.time() - t0 < limit:
        page.wait_for_timeout(1000)
        calm = calm + 1 if page.text_content("#generate").strip() == "Generate" else 0


def fluid16_scene(page, U):
    """A 16-bit fluid shot with a paint edit on it, saved as a scene and opened again: Finish > SDR to HDR comes back on,
    and every job comes back from the job index, SDR to HDR included, with none posted twice."""
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.click("#open-btn"); page.click("#open [data-tab=blank]")
    page.fill("#b-width", "512"); page.fill("#b-height", "320"); page.select_option("#b-fps", "24"); page.fill("#b-frames", "17")
    page.select_option("#b-depth", "16"); page.dispatch_event("#b-frames", "input")
    page.click("#open-go")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('Fluid shot on a blank plate')", timeout=60000)
    page.evaluate(U.WATCH)
    U.paint_once(page, "thick white smoke", [(0.4, 0.8), (0.5, 0.7), (0.6, 0.8)])
    page.keyboard.press("Enter")
    U.wait_log(page, U.added_line(("Plate, HDR: done in", "Plate, HDR took")), 240000, "the fluid shot through SDR to HDR")
    page.keyboard.press("p")
    U.paint_once(page, "a lantern", [(0.3, 0.5), (0.34, 0.56)])
    page.keyboard.press("Enter")
    rows = """(() => { const t = [...document.querySelectorAll('#history li .title')].map((e) => e.textContent);
      return t.join() === '2. Paint,1. Fluid' && !document.querySelector('#history li.busy'); })()"""
    page.wait_for_function(rows, timeout=240000)
    U.wait_log(page, U.added_line(U.REVIEWED), 300000, "the full-size composite of the edit on the fluid shot")
    settled(page)
    name, scene = U.save_scene(page)
    U.check(scene["deliver"]["hdr"] and scene["edits"][0]["tool"] == "fluid" and scene["plate"]["color_space"] != "ACES2065-1",
            f"the scene saves Finish > SDR to HDR on, the fluid shot as History's first row, the blank plate in the model space: {scene['plate']['color_space']}")
    page.evaluate(U.WATCH)
    U.open_scene(page, name)
    page.wait_for_function("window.__lines.some((t) => t.startsWith('Scene opened'))", timeout=240000)
    page.wait_for_function(rows, timeout=240000)
    U.wait_log(page, "window.__lines.some((t) => t.startsWith('review: made before') || t.startsWith('review: taken from the job index') || t.startsWith('review '))", 300000, "the review")
    settled(page)
    grew = U.added(page, ("ingest", "fluid", "hdr", "edit", "shot", "matte", "comp", "review"))
    posted = {k: v for k, v in grew.items() if k.endswith("posted") and v}
    U.check(not posted and all(grew[f"{s}: made before"] >= 1 for s in ("ingest", "fluid", "hdr", "edit", "shot", "review")),
            f"a 16-bit fluid scene opens again from the job index: the fluid shot, its SDR to HDR, the edit and every render step, nothing posted: {grew}")
    U.check(not errors, f"no console errors in the 16-bit fluid scene: {errors}")


def hdr_video(page, U):
    """SDR to HDR on a video plate, from Deliver's bit-depth pass: off by default; turning it on asks first; once on, the result is an EXR
    sequence that the player reads at full precision, and Export writes that sequence instead of a video file."""
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    U.open_path(page, "plates/desk.mp4")  # waits for desk's own spec: the plate before also says fps
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('desk') && document.querySelector('#opening').hidden", timeout=60000)
    page.click("#finish-btn")
    U.check(page.is_enabled("#finish-hdr") and not page.is_checked("#finish-hdr") and not page.query_selector("#hdr-switch"),
            "a video plate: the Finish menu offers SDR to HDR, off; no switch near the render steps")
    page.click("#finish-hdr")
    U.check(not page.is_hidden("#finish-hdr-ask") and not page.is_checked("#finish-hdr"), "turning it on asks first, and stays off until confirmed")
    page.click("#finish-hdr-no")
    U.check(page.is_hidden("#finish-hdr-ask") and not page.is_checked("#finish-hdr"), "Cancel leaves it off")
    page.click("#finish-hdr"); page.click("#finish-hdr-yes")
    U.check(page.is_hidden("#finish-hdr-ask") and page.is_checked("#finish-hdr"), "« Yes, turn it on » turns it on")
    page.keyboard.press("Escape")  # the Finish menu closes
    page.evaluate("document.activeElement.blur()")
    page.evaluate(U.WATCH)
    page.keyboard.press("p"); U.paint_once(page, "a red lamp", [(0.3, 0.6), (0.36, 0.7)]); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Composite, HDR: done in"), 240000, "the full-size composite, then SDR to HDR on its elements")
    lines = page.evaluate("window.__lines")
    U.check(all(any(f"{name}: done in" in t or f"{name} took" in t for t in lines) for name in ("Plate, HDR", "Layer, HDR", "Composite, HDR")),
            "the plate and the layer went through SDR to HDR, then « Composite, HDR » made the composite again")
    settled(page)
    page.keyboard.press("n")
    if page.evaluate("document.querySelector('#play-btn').classList.contains('playing')"):  # its result plays as it is made; paused, the player shows its EXR frames
        page.click("#play-btn")
    page.wait_for_function("document.querySelector('canvas[data-precision]').dataset.precision === 'float'", timeout=60000)
    U.check(True, "paused, the player shows the result's EXR frames at full precision")
    page.click("#export-btn")
    ticks = [k for k in ("composite", "full", "hdr") if page.is_checked(f"#x-{k}")]  # the dialog opens on the result at its last stage
    with page.expect_download(timeout=240000) as dl:
        page.click("#x-go")
    import zipfile
    names = zipfile.ZipFile(dl.value.path()).namelist()
    U.check(ticks[:1] == ["composite"] and zip_rows.composite(names, (".exr",)) and not any(n.endswith((".mp4", ".webm")) and n.startswith("composite_full_size/") for n in names),
            f"Export writes the EXR sequence, not a video file: {ticks}, {zip_rows.composite(names)[:3]}")
    listed = "".join(zipfile.ZipFile(dl.value.path()).read(n).decode() for n in zip_rows.files(names, "models"))
    U.check("FLUX 3 Image Klein" in listed and listed.count("\n| ") >= 4,
            f"the zip lists the models behind the result, with their licences (its models' list): {listed.splitlines()[6:9]}")
    U.check(not errors, f"no console errors with SDR to HDR on a video plate: {errors}")


def movie_name(page, U):
    """A movie keeps its trailing digits in its name: desk_v2.mp4 is « desk_v2 », not « desk_v » (read as a frame
    number, train_v2.mp4 would show as « train_v »). Trailing digits are a frame number only in an image sequence."""
    base = page.url.split("/extensions/")[0]
    movie = page.request.get(f"{base}/view?filename=desk.mp4&subfolder=plates&type=input").body()
    page.request.post(f"{base}/upload/image", multipart={"image": {"name": "desk_v2.mp4", "mimeType": "video/mp4", "buffer": movie},
                                                         "subfolder": "plates", "overwrite": "true"})
    U.open_path(page, "plates/desk_v2.mp4")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('desk_v') && document.querySelector('#opening').hidden", timeout=60000)
    spec = page.text_content("#spec")
    U.check(spec.startswith("desk_v2: "), f"a movie keeps its trailing digits in its name: {spec}")


def run(browser, port, U):
    page = browser.new_page(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    page.goto(f"http://127.0.0.1:{port}/extensions/ainvfx-paintaplate/paintaplate.html?blank=0&autoplay=0")
    page.wait_for_function("document.querySelector('#status').textContent.startsWith('Ready')", timeout=60000)
    movie_name(page, U)
    fluid16_scene(page, U)
    hdr_video(page, U)
    page.close()
