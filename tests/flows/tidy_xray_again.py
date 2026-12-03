"""The X-ray follows a second try. A Paint is made, then made again with a second stroke far from the first (its pencil, the
stroke, Enter), so the second try's matte differs from the first: it holds the second stroke's place too. With the X-ray on
through both tries, its tint after the second covers where the second composite differs from the plate, the second stroke's
place included, which the first try's tint left out. The mock's Klein pass does not depend on the seed, so another seed alone
would give the same matte."""
OPEN = "document.querySelector('#spec').textContent.startsWith('desk') && document.querySelector('#opening').hidden"
GRID = """(sel) => { const src = document.querySelector(sel), c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const x = c.getContext('2d'); x.drawImage(src, 0, 0, 64, 36); return Array.from(x.getImageData(0, 0, 64, 36).data); }"""
SHOWS = "(want) => { const v = document.querySelector('#view'); return v.dataset.picture === want && v.dataset.native === 'true'; }"
DRAWN = """(() => { const x = document.querySelector('#xray'); if (x.hidden || x.dataset.from !== 'full') return false;
  const d = x.getContext('2d').getImageData(0, 0, x.width, x.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return true; return false; })()"""
SECOND = (40, 19)  # the second stroke's cell on the 64 x 36 grid, far from the first (cells 19 to 22, 18 to 20)


def changed(page):  # the cells where the composite displayed differs from the plate, on the same frame
    page.wait_for_function(SHOWS, arg="shot", timeout=30000)
    shot = page.evaluate(GRID, "#view")
    page.keyboard.down("o"); page.wait_for_function(SHOWS, arg="plate", timeout=30000)
    plate = page.evaluate(GRID, "#view")
    page.keyboard.up("o"); page.wait_for_function(SHOWS, arg="shot", timeout=30000)
    return {(i % 64, i // 64) for i in range(64 * 36) if sum(abs(shot[4 * i + k] - plate[4 * i + k]) for k in range(3)) > 60}


def tinted(page):
    tint = page.evaluate(GRID, "#xray")
    return {(i % 64, i // 64) for i in range(64 * 36) if tint[4 * i + 3] > 8}


def near(cells):
    return [c for c in cells if abs(c[0] - SECOND[0]) <= 4 and abs(c[1] - SECOND[1]) <= 4]


def run(browser, port, U):
    errors = []
    page = U.load(browser, port, errors=errors, default_preview=True)  # Latent preview: each try makes its full size alone
    U.open_path(page, "plates/desk.mp4")
    page.wait_for_function(OPEN, timeout=60000)
    page.evaluate(U.WATCH)
    page.keyboard.press("p")
    U.paint_once(page, "a red lantern", [(0.3, 0.5), (0.34, 0.56)])
    page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Composite, full size: done in"), 180000, "the first try's full-size composite")
    U.settled(page)
    first = changed(page)
    page.keyboard.press("x")
    page.wait_for_function(DRAWN, timeout=30000)
    tint1 = tinted(page)
    page.evaluate(U.WATCH)
    page.locator("#history li", has_text="1. Paint").locator(".edit").click()
    U.stroke(page, [(0.6, 0.5), (0.64, 0.56)])
    page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Composite, full size: done in"), 180000, "the second try's full-size composite")
    U.settled(page)
    second = changed(page)
    follows = U.until(page, f"{DRAWN} && (() => {{ const c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d');"
                      f" x.drawImage(document.querySelector('#xray'), 0, 0, 64, 36); return x.getImageData({SECOND[0]}, {SECOND[1]}, 1, 1).data[3] > 8; }})()", 30000)
    tint2 = tinted(page)
    covered = sum(c in tint2 for c in second) / max(1, len(second))
    U.check(near(second) and not near(first) and not near(tint1) and follows and near(tint2) and covered >= 0.8,
            f"the second try's matte holds the second stroke, and the X-ray follows it: the tint covers {covered:.0%} of where the second composite "
            f"differs from the plate, {len(near(tint2))} cells at the second stroke after the second try against {len(near(tint1))} after the first")
    U.no_errors(errors, "with the X-ray on through two tries")
    page.close()
