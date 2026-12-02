"""Enter on a fluid shot's keyframes, displayed again with its pencil and unchanged, runs the Finish steps that wait, as Enter
does on the viewer. SDR to HDR turned on with the keyframes displayed adds « Plate, HDR » to the fluid shot's render and posts
no job: Generate is live, and one Enter closes the keyframes and runs that step on the same render. No fluid job runs again,
the fluid shot keeps its seed, and no line offers another seed. Enter's line stays until that step's own: the fluid shot, made
before, writes none."""
import re

FLUID = '#history li[data-id="fluid"]'
FULL = "[...document.querySelectorAll('#log li span')].some((e) => /^Render v1: Fluid shot, full size: done in /.test(e.textContent))"
HUDS = """() => { window.__huds = []; const hud = document.querySelector('#hud');
  new MutationObserver(() => window.__huds.push(hud.textContent)).observe(hud, { childList: true, characterData: true, subtree: true }); }"""  # every line the HUD shows from now on


def run(browser, port, U):
    errors = []
    page = U.load(browser, port, errors=errors)
    posted = []
    page.on("request", lambda req: posted.append(req.url) if req.method == "POST" and req.url.endswith("/prompt") else None)
    page.click("#open-btn"); page.click("#open [data-tab=blank]")
    page.select_option("#b-depth", "8"); page.fill("#b-width", "512"); page.fill("#b-height", "320"); page.select_option("#b-fps", "24"); page.fill("#b-frames", "33")
    page.dispatch_event("#b-frames", "input"); page.click("#open-go")
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('Fluid shot on a blank plate')", timeout=60000)
    U.paint_once(page, "thick white smoke", [(0.4, 0.8), (0.5, 0.7), (0.6, 0.8)])
    page.keyboard.press("Enter")
    U.wait_log(page, FULL, 120000, "the fluid shot's full size")
    U.settled(page)
    seeds = lambda: re.findall(r"Render v\d+: 1 edit \(Fluid 1\), seed (\d+)", "\n".join(U.log_lines(page)))  # noqa: E731  # each render's seed
    first = seeds()
    page.click(f"{FLUID} .edit")
    U.check(page.is_visible("#fluid"), "the pencil brings the fluid shot's keyframes back")
    made = len(posted)
    page.evaluate(U.WATCH)
    page.click("#finish-btn"); page.click("#finish-hdr")
    page.wait_for_function("!document.querySelector('#finish-hdr-ask').hidden", timeout=10000)
    page.click("#finish-hdr-yes"); page.keyboard.press("Escape")
    page.wait_for_timeout(U.QUIET_MS)
    U.check(page.is_visible("#fluid") and len(posted) == made and page.is_enabled("#generate"),
            f"SDR to HDR on with the keyframes displayed and unchanged: no job is posted, and Generate is live: {len(posted) - made} new jobs")
    page.evaluate(HUDS)
    said = lambda: page.evaluate("window.__huds")  # noqa: E731
    page.keyboard.press("Enter")
    U.check(U.poll(page, lambda: "SDR to HDR starts now." in said(), 3), f"one Enter starts SDR to HDR: {said()}")
    U.wait_log(page, U.added_line("Plate, HDR: done in"), 120000, "« Plate, HDR » from Enter on the keyframes")
    U.check(not any(t.startswith("Fluid shot") for t in said()), f"Enter's line stays until SDR to HDR's own: the fluid shot, made before, writes no line: {said()}")
    grew, lines = U.added(page, ("fluid", "hdr")), page.evaluate("window.__lines")
    U.check(page.is_hidden("#fluid") and grew["fluid: posted"] == 0 and grew["hdr: posted"] >= 1 and len(first) == 1 and seeds() == first
            and not any(t.startswith("Fluid shot v2") or re.match(r"Render v[2-9]", t) for t in lines) and not any("another seed" in t for t in said()),
            f"the keyframes close and « Plate, HDR » runs on the same render: no fluid job, no new fluid shot, the seed stays, and no line "
            f"offers another seed: {grew}, seeds {seeds()}, {said()}")
    U.no_errors(errors, "with Enter on the keyframes")
    page.close()
