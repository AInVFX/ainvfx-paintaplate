"""A Finish switch waits for Generate on a made edit, as on a plate with no edit (fix4_finish_plate). Over a Paint whose render is
made, SDR to HDR turned on adds its three steps in grey, with their estimates, and posts no job; the status line and the Render
panel's line say what Enter runs, and the Render panel's line stays after another status line. Enter runs them, with the Paint
selected by its pencil, and the line goes. Upscale turned on then waits in the same way. The Paint's words changed and set back
make a draft that changes nothing: one Enter runs Upscale's steps on SDR to HDR's set, makes the Paint no second time, and offers
no other seed."""
ROWS = "els => els.map((e) => [e.querySelector('.name').textContent, e.querySelector('.time').textContent, e.className])"
RESTS = "['full size ready', 'finish ready'].includes(document.querySelector('#render-left').textContent)"
LEFT = "document.querySelector('#render-left').textContent"  # the Render panel's status line
GONE = "!document.querySelector('#render-left').textContent.includes('Press Enter')"
HDR = ["Plate, HDR", "Layer, HDR", "Composite, HDR"]
HUDS = """() => { window.__huds = []; const hud = document.querySelector('#hud');
  new MutationObserver(() => window.__huds.push(hud.textContent)).observe(hud, { childList: true, characterData: true, subtree: true }); }"""  # every line the HUD shows from now on


def run(browser, port, U):
    page = U.load(browser, port)
    posted = []
    page.on("request", lambda req: posted.append(req.url) if req.method == "POST" and req.url.endswith("/prompt") else None)
    U.open_plate(page)
    page.evaluate(U.WATCH)
    rows = lambda: page.eval_on_selector_all("#stages li", ROWS)  # noqa: E731
    waiting = lambda: [r[0] for r in rows() if r[2] == "" and r[1].startswith("~")]  # noqa: E731  # steps in grey, with their estimates
    page.keyboard.press("p"); U.paint_once(page, "a red fire", [(0.3, 0.6), (0.35, 0.65)]); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Composite, full size: done in"), 240000, "the Paint's full-size composite")
    page.wait_for_function(RESTS, timeout=60000)
    made = len(posted)
    page.click("#finish-btn"); page.click("#finish-hdr"); page.click("#finish-hdr-yes"); page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    status = page.text_content("#status") or ""
    U.check(len(posted) == made and waiting() == HDR and page.is_enabled("#generate") and status == "Finish: SDR to HDR on. Press Enter to run SDR to HDR."
            and page.evaluate(LEFT) == "full size ready. Press Enter to run SDR to HDR.",
            f"SDR to HDR on over a made render: its steps wait in grey, no job is posted, Generate is live, and the status line and the "
            f"Render panel say what Enter runs: {rows()}, {len(posted) - made} new jobs, {status!r}, {page.evaluate(LEFT)!r}")
    page.keyboard.press("Control+Shift+Z")
    U.check(page.text_content("#status") == "Nothing to redo." and page.evaluate(LEFT) == "full size ready. Press Enter to run SDR to HDR.",
            f"another status line leaves the Render panel's line as it was: {page.text_content('#status')!r}, {page.evaluate(LEFT)!r}")
    page.click("#history li .edit")  # the Paint selected by its pencil
    page.evaluate(HUDS)
    said = lambda: page.evaluate("window.__huds")  # noqa: E731
    page.keyboard.press("Enter")
    U.check(U.poll(page, lambda: "SDR to HDR starts now." in said(), 3) and U.until(page, GONE, 5000),
            f"with the Paint selected, Enter starts SDR to HDR, and the line no longer says to press Enter: {said()}, {page.evaluate(LEFT)!r}")
    U.wait_log(page, U.added_line("Composite, HDR: done in"), 240000, "SDR to HDR's steps, from Generate")
    page.wait_for_function(RESTS, timeout=60000)
    made = len(posted)
    page.click("#finish-btn"); page.click("#finish-upscale"); U.upscale_custom(page, "1024"); page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    up = [name for name in waiting() if name.endswith("upscaled")]
    U.check(len(posted) == made and len(up) == 3 and page.is_enabled("#generate") and (page.text_content("#status") or "").endswith(". Press Enter to run Upscale.")
            and page.evaluate(LEFT) == "full size ready. Press Enter to run Upscale.",
            f"Upscale on over SDR to HDR's made set: its steps wait in grey, no job is posted, Generate is live, and both lines say what Enter "
            f"runs: {rows()}, {len(posted) - made} new jobs, {page.text_content('#status')!r}, {page.evaluate(LEFT)!r}")
    klein = U.klein_passes(page)
    page.click("#history li .edit"); page.click("#prompt")
    page.keyboard.press("End"); page.keyboard.type(" x"); page.keyboard.press("Backspace"); page.keyboard.press("Backspace")
    row = page.eval_on_selector("#history li", "e => [e.className, e.querySelector('small').textContent]")
    U.check(page.input_value("#prompt") == "a red fire" and "busy" in row[0] and row[1].startswith("Drawing") and page.is_enabled("#generate"),
            f"the Paint's words changed and set back: a draft that changes nothing, and Generate is live: {row}")
    page.evaluate("window.__huds = []")
    page.keyboard.press("Enter")
    U.check(U.poll(page, lambda: "Upscale starts now." in said(), 3), f"Enter on that draft starts Upscale: {said()}")
    U.wait_log(page, U.added_line("Composite, HDR, upscaled: done in"), 300000, "Upscale's steps on SDR to HDR's set, from Generate")
    page.wait_for_function(RESTS, timeout=60000)
    U.check(not waiting() and page.is_disabled("#generate") and U.klein_passes(page) == klein and page.evaluate(U.added_line("Edit 1: unchanged, result reused."))
            and not any("another seed" in t for t in said()),
            f"Generate ran them, made the Paint no second time, offered no other seed, and has nothing left to start: {rows()}, {said()}")
    page.close()
