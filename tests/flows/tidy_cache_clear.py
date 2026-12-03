"""Edit > Clear unused cache… clears everything Paint a plate made that no saved scene and no plate on screen uses
(cache.py, app.clearCache). An image sequence opens, then desk.mp4 over it, with a paint. With desk on screen, the files
the sequence's opening made go, and every file desk uploaded or showed stays, so its next edit runs. The line says the
models were unloaded too: the page forgets the outputs it remembered, and ComfyUI's cache goes with its models (/free).
While desk's next edit generates, the item is greyed: a clear waits for a generation, whose files are named as it makes them.
With no plate on screen, desk's files go and nothing unused is left, job index records included. The sequence's own frames,
a person's plate in the input folder, stay throughout."""
import json
import re
import urllib.error
import urllib.parse
import urllib.request

ASKED = "document.querySelector('#ask').open && /^Clear .+ of unused cache\\?$/.test(document.querySelector('#ask-text').textContent)"
OWN = {"filename": "room.1001.exr", "subfolder": "paintaplate/hdr_room", "type": "input"}  # a frame of the sequence itself


def answer(port, f):  # the mock ComfyUI's answer for a file, as the page asks for it
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/view?{urllib.parse.urlencode(f)}", timeout=5) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def clear(page, U):  # the menu button, Edit > Clear unused cache…, then Yes: the line that says what went
    page.evaluate(U.WATCH)
    page.click("#menu-btn")  # the same menu as a right-click: U.menu clicks the frame, which the invitation covers with no plate on screen
    page.locator("#ctx li.group > span:first-child", has_text=re.compile("^Edit$")).first.hover()
    page.get_by_role("menuitemcheckbox", name="Clear unused cache…", exact=True).click()
    page.wait_for_function(ASKED, timeout=10000)
    page.click("#ask-yes")
    U.wait_log(page, U.added_line("Unused cache cleared:"), 30000, "the unused cache cleared")
    return [t for t in page.evaluate("window.__lines") if t.startswith("Unused cache cleared:")][-1]


def greyed(page):  # whether Edit > Clear unused cache… is greyed, read in the menu as a person opens it
    page.click("#menu-btn")
    page.locator("#ctx li.group > span:first-child", has_text=re.compile("^Edit$")).first.hover()
    off = page.get_by_role("menuitemcheckbox", name="Clear unused cache…", exact=True).is_disabled()
    page.keyboard.press("Escape")  # with the menu open, Esc closes it and stops nothing
    return off


def paint(page, U, words, points, what):
    page.evaluate(U.WATCH)
    page.keyboard.press("p")
    U.paint_once(page, words, points)
    page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Composite, full size: done in"), 180000, what)
    U.settled(page)


def run(browser, port, U):
    errors, uploads, shown, frees = [], [], [], []
    page = U.load(browser, port, errors=errors, default_preview=True)  # Latent preview: a render makes its full size alone
    page.on("response", lambda r: uploads.append(r) if "/upload/image" in r.url else None)
    page.on("request", lambda r: shown.append(r.url) if "/view?" in r.url and "type=output" in r.url and "paintaplate" in r.url else None)
    page.on("request", lambda r: frees.append(r.post_data) if r.url.endswith("/free") else None)

    def files(seen, ups=True):  # files the page showed, and those it uploaded, as /view takes them
        up = [{"filename": a["name"], "subfolder": a["subfolder"], "type": a["type"]} for a in (r.json() for r in uploads)] if ups else []
        return up + [dict(t) for t in sorted({tuple(sorted((k, v) for k, v in urllib.parse.parse_qsl(urllib.parse.urlparse(u).query)
                                                             if k in ("filename", "subfolder", "type"))) for u in seen})]

    U.open_path(page, "paintaplate/hdr_room")
    page.wait_for_function("document.querySelector('#spec').textContent.includes('EXR') && document.querySelector('#opening').hidden", timeout=60000)
    page.wait_for_timeout(1000)
    first = files(shown, ups=False)  # what the sequence's opening made and the page showed: its proxy movie
    del shown[:]
    U.open_path(page, "plates/desk.mp4")  # U.open_plate would take the sequence's spec and status for desk's
    page.wait_for_function("document.querySelector('#spec').textContent.startsWith('desk') && document.querySelector('#opening').hidden", timeout=60000)
    paint(page, U, "a red fire", [(0.3, 0.6), (0.35, 0.65)], "the first full-size composite")
    used, n = [f for f in files(shown) if f["subfolder"] != "paintaplate/warm"], len(frees)  # the warm-up's images, made again at each load, go too
    said = clear(page, U)
    went, kept = [answer(port, f) for f in first], [answer(port, f) for f in used]
    U.check(bool(first) and set(went) == {404} and set(kept) == {200} and any("/edits" in f["subfolder"] for f in used) and answer(port, OWN) == 200,
            f"with desk on screen, the sequence's opening files go, every file desk uploaded or showed stays, its edit's results among them, "
            f"and the sequence's own frames stay: {len(first)} gone {sorted(set(went))}, {len(used)} kept {sorted(set(kept))}")
    U.check(bool(re.fullmatch(r"Unused cache cleared: \d+ [KMG]B\. Models unloaded\.", said)) and {"unload_models": True, "free_memory": True} in [json.loads(d or "{}") for d in frees[n:]],
            f"the line says the models were unloaded, and ComfyUI's cache went with them: {said!r}, {frees[n:]}")
    U.mock_route(port, "/mock/hold", {"output": "patch", "seconds": 5, "times": 1})  # the next edit's pass stays open: a generation runs
    page.evaluate(U.WATCH)
    page.keyboard.press("p")
    U.paint_once(page, "a blue lamp", [(0.6, 0.3), (0.62, 0.35)])
    page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Klein edit preview"), 60000, "the next edit's pass")
    during = greyed(page)
    U.wait_log(page, U.added_line("Composite, full size: done in"), 180000, "the next edit's full-size composite")
    U.settled(page)
    U.check(during and not greyed(page), f"Clear unused cache… is greyed while a generation runs, and live once the render is made: {during}")
    U.check(len(files(shown)) > len(used), "desk's next edit runs to its full-size composite with the files it uploaded before")
    page.click("#close-btn")
    page.wait_for_function("!document.querySelector('#empty').hidden", timeout=10000)
    clear(page, U)
    gone, left = [answer(port, f) for f in files(shown)], U.mock_route(port, "/paintaplate/cache", {"keep": [], "clear": False})
    U.check(set(gone) == {404} and left["files"] == 0 and answer(port, OWN) == 200,
            f"with no plate on screen, every file desk uploaded or showed goes, nothing unused is left, and the sequence's own frames stay: {sorted(set(gone))}, {left}")
    U.no_errors(errors, "with the cache cleared twice")
    page.close()
