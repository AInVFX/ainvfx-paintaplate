"""The page checks for the Render panel's rows (tests/flows/README.md): each matte, and each step of a fluid shot, is a
row that shows its pass, and a second click, or Esc, gives the latest result back."""


PICTURE = """() => { const c = document.querySelector('#view'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let spread = 0, white = 0, lit = 0;  // spread: the largest gap between a pixel's channels; a grey picture keeps it small
  for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]);
    spread = Math.max(spread, hi - lo); if (lo > 200) white++; if (hi > 40) lit++; }
  return { spread, white, lit }; }"""


def rows(page):
    return page.eval_on_selector_all("#stages li.pick .name", "els => els.map(e => e.textContent)")


def shown(page):
    return page.eval_on_selector_all("#stages li.shown .name", "els => els.map(e => e.textContent)")


def frames_seen(page, keys=("Home", "ArrowRight", "End")):  # the picture on the first frame, the next one and the last
    seen = []
    for k in keys:
        page.keyboard.press(k); page.wait_for_timeout(700); seen.append(page.evaluate(PICTURE))
    return seen


def pass_rows(page, U):
    """The Render panel's rows for mattes and fluid shots. On a video plate with a paint and an erase: the erase matte, the
    paint matte at the preview and at full size, each a grey movie its row shows on
    every frame. Export adds no row. A fluid shot: its keyframes (the control video), its shot and its SDR to HDR, with the keyframes closed
    and open. A second click, or Esc, gives the latest result back."""
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    U.open_path(page, "plates/desk.mp4")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('desk') && document.querySelector('#opening').hidden", timeout=60000)
    page.evaluate(U.WATCH)
    page.keyboard.press("p"); U.paint_once(page, "a red fire", [(0.3, 0.6), (0.35, 0.65)]); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line(U.REVIEWED), 240000, "the full-size composite of the paint")
    page.keyboard.press("c"); U.paint_once(page, "the cup", [(0.6, 0.4), (0.62, 0.45)]); page.wait_for_timeout(1500); page.keyboard.press("Enter")
    U.wait_log(page, f"window.__lines.filter((t) => {U.HAS_REVIEWED}).length >= 2", 240000, "the full-size composite of both edits")
    U.settled(page)
    page.keyboard.press("n")  # New edit: nothing selected, so frame 0 shows the pass, not the strokes
    mattes = ["Track the object to clean", "Track the paint, preview", "Track the paint, full size"]
    U.check(set(mattes) <= set(rows(page)), f"each matte is a row to click: {rows(page)}")
    for label in mattes:
        page.click(f"#stages li.pick:has-text('{label}')"); page.wait_for_timeout(800)
        seen = frames_seen(page)
        U.check(shown(page) == [label] and all(x["spread"] <= 12 and x["white"] > 0 for x in seen),
                f"{label}: its matte shows, grey, on the first frame, the next and the last: {shown(page)}, {seen}")
        page.click(f"#stages li.pick:has-text('{label}')"); page.wait_for_timeout(500)
        U.check(shown(page) == ["Composite, full size"], f"{label}: a second click gives the latest back: {shown(page)}")
    page.click("#stages li.pick:has-text('Track the object to clean')"); page.wait_for_timeout(500)
    page.keyboard.press("Escape"); page.wait_for_timeout(500)
    U.check(shown(page) == ["Composite, full size"], f"Esc gives the latest back from a matte: {shown(page)}")
    page.click("#export-btn")
    with page.expect_download(timeout=240000):
        page.click("#x-go")
    page.wait_for_function("document.querySelector('#render-left').textContent === 'exported'", timeout=60000)
    names = page.eval_on_selector_all("#stages li .name", "els => els.map(e => e.textContent)")
    U.check("Export" not in names, f"Export adds no row to the Render panel: {names}")
    page.keyboard.press("?"); page.click("#help [role=tab][data-help=models]")  # Help > Models and licences
    page.wait_for_function("!!document.querySelector('#models').dataset.shown", timeout=20000)
    named = page.evaluate("document.querySelector('#models').dataset.shown").split(",")
    U.check({"klein", "ltx", "sam", "ripple"} <= set(named) and "hdr" not in named and "fluid" not in named,
            f"Models and licences names the models the render ran (r.flows): Klein, LTX, SAM, its paint IC-LoRA; no SDR to HDR, no fluid: {named}")
    page.keyboard.press("Escape"); page.keyboard.press("Escape"); page.wait_for_timeout(300)

    page.click("#open-btn"); page.click("#open [data-tab=blank]")
    page.fill("#b-width", "512"); page.fill("#b-height", "320"); page.select_option("#b-fps", "24"); page.fill("#b-frames", "17")
    page.select_option("#b-depth", "16"); page.dispatch_event("#b-frames", "input"); page.click("#open-go")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('Fluid shot on a blank plate')", timeout=60000)
    page.evaluate(U.WATCH)
    U.paint_once(page, "thick white smoke", [(0.4, 0.8), (0.5, 0.7), (0.6, 0.8)]); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line(("Plate, HDR: done in", "Plate, HDR took")), 240000, "the fluid shot through SDR to HDR")
    steps = ["Fluid shot, full size", "Plate, HDR"]
    U.check(rows(page)[-2:] == steps, f"the fluid shot's render lists its steps as every render does: {rows(page)}")
    for label in steps:  # each finished step shows its pass, and a second click gives the latest result back
        page.click(f"#stages li.pick:has-text('{label}')"); page.wait_for_timeout(800)
        U.check(shown(page) == [label], f"{label}: a click shows its pass: {shown(page)}")
        page.click(f"#stages li.pick:has-text('{label}')"); page.wait_for_timeout(500)
        U.check(shown(page) == [steps[-1]], f"{label}: a second click gives the latest result back, SDR to HDR's: {shown(page)}")
    U.check(not errors, f"no console errors in the pass rows: {errors}")


def run(browser, port, U):
    page = browser.new_page(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    page.goto(f"http://127.0.0.1:{port}/extensions/ainvfx-paintaplate/paintaplate.html?blank=0&autoplay=0")
    page.wait_for_function("document.querySelector('#status').textContent.startsWith('Ready')", timeout=60000)
    pass_rows(page, U)
    page.close()
