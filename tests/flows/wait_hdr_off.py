"""Finish > SDR to HDR turned off while its step is not yet in its own job, then on again. On a plate with no edit, the prompt of
« Plate, HDR » still waits in ComfyUI's queue (the mock keeps it there 8 s, /mock/queued): off takes it out of the queue, it never
runs, and nothing waits. Over a Paint, « Layer, HDR » first fetches the export's parts (held 8 s, /mock/hold): off stops that job,
and SDR to HDR's own job never follows. Each time, on again leaves the steps not made waiting in grey, the Render panel says to
press Enter, Generate is live, and one Enter runs them to « finish ready »."""
ROWS = "els => els.map((e) => [e.querySelector('.name').textContent, e.querySelector('.time').textContent, e.className])"
LEFT = "document.querySelector('#render-left').textContent"  # the Render panel's status line


def run(browser, port, U):
    errors = []
    page = U.load(browser, port, errors=errors)
    U.open_plate(page)
    page.evaluate(U.WATCH)
    events = lambda what: [e for e in U.mock_route(port, "/mock/events") if e[0] == what]  # noqa: E731
    hdr_posts = lambda: len([p for p in U.mock_route(port, "/mock/posts") if "hdr" in p["outputs"]])  # noqa: E731  # SDR to HDR's own jobs posted
    rows = lambda: page.eval_on_selector_all("#stages li", ROWS)  # noqa: E731
    grey = lambda: [r[0] for r in rows() if r[2] == "" and r[1].startswith("~")]  # noqa: E731  # steps waiting, with their estimates

    def on_again(names, left):
        page.click("#finish-btn"); page.click("#finish-hdr"); page.click("#finish-hdr-yes"); page.keyboard.press("Escape")
        page.wait_for_timeout(U.QUIET_MS)
        U.check(grey() == names and page.evaluate(LEFT) == left and page.is_enabled("#generate"),
                f"on again: {', '.join(names)} wait in grey, the Render panel says to press Enter, and Generate is live: {rows()}, {page.evaluate(LEFT)!r}, "
                f"{hdr_posts()} of SDR to HDR's own jobs posted so far")
        page.keyboard.press("Enter")
        U.wait_log(page, U.added_line(f"{names[-1]}: done in"), 240000, f"« {names[-1]} » from Enter")
        page.wait_for_function(f"{LEFT} === 'finish ready'", timeout=60000)

    # A plate with no edit: when the switch turns off, the prompt of « Plate, HDR » waits in ComfyUI's queue
    page.click("#finish-btn"); page.click("#finish-hdr"); page.click("#finish-hdr-yes"); page.keyboard.press("Escape")
    U.mock_route(port, "/mock/queued", {"output": "hdr", "seconds": 8, "times": 1})
    page.keyboard.press("Enter")
    U.check(U.poll(page, lambda: bool(events("queued")), 30), "the prompt of « Plate, HDR » waits in ComfyUI's queue")
    page.click("#finish-btn"); page.click("#finish-hdr"); page.keyboard.press("Escape")
    page.wait_for_timeout(9000)  # longer than the queue keeps it: a prompt left in the queue would start in it
    lines = page.evaluate("window.__lines")
    U.check(any(t.startswith("hdr ") and "in ComfyUI's queue" in t for t in lines) and not events("queued job started") and hdr_posts() == 1
            and not any("Plate, HDR: done in" in t for t in lines) and page.evaluate(LEFT) == "" and page.is_disabled("#generate"),
            f"off: the prompt leaves the queue and never runs, and nothing waits: {[t[:90] for t in lines if t.startswith('hdr ')]}, {events('queued job started')}")
    on_again(["Plate, HDR"], "Press Enter to run SDR to HDR.")

    # Over a Paint: when the switch turns off, « Layer, HDR » fetches the export's parts
    U.mock_route(port, "/mock/hold", {"output": "export", "seconds": 8, "times": 1})
    page.keyboard.press("p"); U.paint_once(page, "a red fire", [(0.3, 0.6), (0.35, 0.65)]); page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Layer, HDR: about"), 240000, "« Layer, HDR », its first job posted")
    U.check(U.poll(page, lambda: bool(events("held")), 10), "« Layer, HDR » fetches the export's parts, held on the mock")
    posts = hdr_posts()
    page.click("#finish-btn"); page.click("#finish-hdr"); page.keyboard.press("Escape")
    page.wait_for_timeout(9000)  # longer than the held job: a step that went on would post SDR to HDR's own job in it
    lines = page.evaluate("window.__lines")
    U.check(any(t.startswith("export ") and ": stopped after " in t for t in lines) and hdr_posts() == posts and not any("Layer, HDR: done in" in t for t in lines)
            and page.evaluate(LEFT) == "full size ready",
            f"off: the export's parts stop, and SDR to HDR's own job never follows: {[t[:90] for t in lines if t.startswith(('export ', 'hdr '))]}, "
            f"{hdr_posts() - posts} new posts, {page.evaluate(LEFT)!r}")
    on_again(["Layer, HDR", "Composite, HDR"], "full size ready. Press Enter to run SDR to HDR.")
    U.no_errors(errors, "with SDR to HDR turned off and on")
    page.close()
