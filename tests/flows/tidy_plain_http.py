"""The page over plain http from another machine, where the browser gives it no WebCrypto: an init script takes crypto.subtle
and crypto.randomUUID away before the page loads, as such a page lacks them. The page starts, and its log says once that the
job index is off, why, and what to do. A plate opens and a Paint runs to its end: its images are uploaded under names of their
own, and no job is looked up in the job index or written to it (comfy.hashing)."""
HIDE = "delete Crypto.prototype.subtle; delete Crypto.prototype.randomUUID;"
LINE = ("Warning: job index off on this page: every job runs, and none is kept for a later session.\n"
        "  The browser lets the page make the job index's keys only through https or on the machine that runs ComfyUI.\n"
        "  Open the page on that machine, or through https, to reuse results.")


def run(browser, port, U):
    errors, index = [], []
    page = browser.new_page(viewport=U.VIEWPORT)
    page.add_init_script(HIDE)
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("request", lambda r: index.append(f"{r.method} {r.url}") if "/paintaplate/jobs/" in r.url else None)
    page.goto(U.PAGE.format(port=port, query="?blank=0&autoplay=0"))
    started = U.until(page, "document.querySelector('#status').textContent.startsWith('Ready')", 60000)
    U.check(started and page.evaluate("crypto.subtle === undefined && crypto.randomUUID === undefined"),
            f"the page starts with no crypto.subtle and no crypto.randomUUID: {page.text_content('#status')!r}, {errors[:2]}")
    said = [t for t in U.log_lines(page) if "job index off on this page" in t]
    U.check(said == [LINE], f"the log says once that the job index is off, why, and what to do: {said}")
    U.open_plate(page)
    page.evaluate(U.WATCH)
    page.keyboard.press("p")
    U.paint_once(page, "a red fire", [(0.3, 0.6), (0.35, 0.65)])
    page.keyboard.press("Enter")
    U.wait_log(page, "window.__lines.some((t) => t.startsWith('Edit 1: done in'))", 120000, "the Paint's Klein pass")
    images = sorted({v for p in U.mock_route(port, "/mock/posts") for v in p["values"].values() if isinstance(v, str) and v.endswith(".png")})
    U.check(images and not any("paintaplate/up/" in v for v in images) and not index,
            f"the Paint runs to its end: its images take names of their own, and no job is looked up in the job index or written to it: {images[:4]}, {index[:3]}")
    U.no_errors(errors, "with no WebCrypto")
    page.close()
