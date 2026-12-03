"""A scene saved with SDR to HDR and Upscale on, opened, then closed: the Finish menu is as at the page's start, its button
« Finish », disabled, with its first tooltip and no switch on. Another plate then opens with the menu clear (app.resetFinish)."""
MENU = """() => { const b = document.querySelector('#finish-btn');
  return [b.textContent, b.disabled, b.title, [...document.querySelectorAll('#finish-list input:checked')].map((x) => x.id)]; }"""


def run(browser, port, U):
    errors = []
    page = U.load(browser, port, errors=errors)
    start = page.evaluate(MENU)
    U.open_plate(page)
    page.click("#finish-btn"); page.click("#finish-hdr")
    page.wait_for_function("!document.querySelector('#finish-hdr-ask').hidden", timeout=10000); page.click("#finish-hdr-yes")
    page.click("#finish-upscale"); page.keyboard.press("Escape")
    name, saved = U.save_scene(page)
    page.evaluate(U.WATCH)
    U.open_scene(page, name)
    page.wait_for_function("window.__lines.some((t) => t.startsWith('Scene opened'))", timeout=60000)
    opened = page.evaluate(MENU)
    U.check(opened[0] == "Finish · 2" and not opened[1] and opened[3] == ["finish-hdr", "finish-upscale"] and saved["deliver"]["hdr"] and saved["deliver"]["upscale"],
            f"the scene opens with SDR to HDR and Upscale on: {opened}, saved {saved['deliver']}")
    page.click("#close-btn")
    page.wait_for_function("!document.querySelector('#empty').hidden", timeout=10000)
    closed = page.evaluate(MENU)
    U.check(closed == start and start[:2] == ["Finish", True] and not start[3] and page.is_hidden("#finish"),
            f"the scene closed: the Finish menu is as at the page's start: {closed}, at the start {start}")
    U.open_plate(page)
    again = page.evaluate(MENU)
    U.check(again[0] == "Finish" and not again[1] and again[2] == start[2] and not again[3], f"another plate opens with the Finish menu clear: {again}")
    U.no_errors(errors, "with a scene closed and another plate opened")
    page.close()
