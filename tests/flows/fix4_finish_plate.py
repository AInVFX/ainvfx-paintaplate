"""A Finish switch waits for Generate on a plate with no edit, as on a made edit (fix4_finish_edit). SDR to HDR turned on adds
« Plate, HDR » in grey, with its estimate, and posts no job. The Render panel's line says to press Enter to run it, and keeps
saying it after another status line: Enter runs it, and the line goes. Upscale turned on over that made result adds its step in
grey too, the status line and the Render panel's line say what Enter runs, and no job is posted until Enter, which runs it."""
ROWS = "els => els.map((e) => [e.querySelector('.name').textContent, e.querySelector('.time').textContent, e.className])"
RESTS = "['full size ready', 'finish ready'].includes(document.querySelector('#render-left').textContent)"
LEFT = "document.querySelector('#render-left').textContent"  # the Render panel's status line
GONE = "!document.querySelector('#render-left').textContent.includes('Press Enter')"


def run(browser, port, U):
    page = U.load(browser, port)
    posted = []
    page.on("request", lambda req: posted.append(req.url) if req.method == "POST" and req.url.endswith("/prompt") else None)
    U.open_plate(page)
    page.evaluate(U.WATCH)
    rows = lambda: page.eval_on_selector_all("#stages li", ROWS)  # noqa: E731
    grey = lambda name: [r for r in rows() if r[0] == name and r[2] == "" and r[1].startswith("~")]  # noqa: E731  # waiting, with its estimate
    page.wait_for_timeout(1000)
    made = len(posted)  # the jobs that opened the plate
    page.click("#finish-btn"); page.click("#finish-hdr"); page.click("#finish-hdr-yes"); page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    U.check(len(posted) == made and grey("Plate, HDR") and page.is_enabled("#generate") and page.evaluate(LEFT) == "Press Enter to run SDR to HDR.",
            f"SDR to HDR on: its step waits in grey with its estimate, no job is posted, Generate is live, and the Render panel says to press Enter "
            f"to run it: {rows()}, {len(posted) - made} new jobs, {page.evaluate(LEFT)!r}")
    page.keyboard.press("Control+Shift+Z")
    U.check(page.text_content("#status") == "Nothing to redo." and page.evaluate(LEFT) == "Press Enter to run SDR to HDR.",
            f"another status line leaves the Render panel's line as it was: {page.text_content('#status')!r}, {page.evaluate(LEFT)!r}")
    page.keyboard.press("Enter")
    U.check(U.until(page, GONE, 5000), f"Enter starts it, and the line no longer says to press Enter: {page.evaluate(LEFT)!r}")
    U.wait_log(page, U.added_line("Plate, HDR: done in"), 120000, "SDR to HDR on the plate, from Generate")
    page.wait_for_function(RESTS, timeout=60000)
    made = len(posted)
    page.click("#finish-btn"); page.click("#finish-upscale"); U.upscale_custom(page, "1024"); page.keyboard.press("Escape")
    page.wait_for_timeout(1500)
    up = [r[0] for r in rows() if r[0].endswith("upscaled")]
    status = page.text_content("#status") or ""
    U.check(len(posted) == made and up and grey(up[0]) and page.is_enabled("#generate") and status.endswith(". Press Enter to run Upscale.")
            and page.evaluate(LEFT) == "Press Enter to run Upscale.",
            f"Upscale on over the made result: its step waits in grey, no job is posted, Generate is live, and the status line and the Render "
            f"panel say what Enter runs: {rows()}, {len(posted) - made} new jobs, {status!r}, {page.evaluate(LEFT)!r}")
    page.keyboard.press("Enter")
    U.check(U.until(page, GONE, 5000), f"Enter starts it, and the line goes: {page.evaluate(LEFT)!r}")
    U.wait_log(page, U.added_line("upscaled: done in"), 120000, "Upscale on the plate, from Generate")
    page.wait_for_function(RESTS, timeout=60000)
    U.check(len(posted) > made and page.is_disabled("#generate") and up and not grey(up[0]),
            f"Generate ran it, and has nothing left to start: {rows()}")
    page.close()
