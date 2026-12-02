"""Open plate > Scenes deletes a saved scene (app.deleteScene, routes.scene_delete). Its Delete button asks first:
« No, keep it » keeps the scene; « Yes, delete it » removes its file from this ComfyUI and its row from the list, and says
so. Clear unused cache then asks, with the size it would free. With no plate on screen, « Yes, clear it » frees every file
that no saved scene names: the scene's render among them."""
import json
import urllib.request

LISTED = "(name) => [...document.querySelectorAll('#scenes .scene .name')].some((e) => e.textContent === name)"
CACHE = ("document.querySelector('#ask').open && /^Clear .+ of unused cache\\?$/.test(document.querySelector('#ask-text').textContent)")


def saved(port):  # the scenes this ComfyUI lists
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/paintaplate/scenes", timeout=5) as r:
        return [s["name"] for s in json.load(r)]


def run(browser, port, U):
    errors = []
    page = U.load(browser, port, errors=errors, default_preview=True)  # Latent preview: the render makes its full size alone
    U.open_plate(page)
    page.evaluate(U.WATCH)
    page.keyboard.press("p")
    U.paint_once(page, "a red fire", [(0.3, 0.6), (0.35, 0.65)])
    page.keyboard.press("Enter")
    U.wait_log(page, U.added_line("Composite, full size: done in"), 180000, "the Paint's full-size composite")
    U.settled(page)
    name, _ = U.save_scene(page)
    page.click("#close-btn")  # no plate on screen: the scene alone names its render's files
    page.wait_for_function("!document.querySelector('#empty').hidden", timeout=10000)
    before = U.mock_route(port, "/paintaplate/cache", {"keep": [], "clear": False})  # what no scene keeps: the uploads, the prompt writer's answers
    page.evaluate(U.WATCH)
    page.click("#open-btn"); page.click("#open [data-tab=scenes]")
    page.wait_for_function(LISTED, arg=name, timeout=10000)
    delete = page.locator("#scenes li").filter(has=page.locator(".scene .name", has_text=name)).locator(".delete")
    delete.click()
    page.wait_for_selector("#ask", state="visible", timeout=10000)
    question = page.text_content("#ask-text")
    page.click("#ask-no")
    page.wait_for_selector("#ask", state="hidden", timeout=10000)
    kept = U.mock_route(port, "/paintaplate/cache", {"keep": [], "clear": False})
    U.check(question == f"Delete scene {name} from this ComfyUI?" and name in saved(port) and page.evaluate(LISTED, name) and kept == before,
            f"the Delete button asks first, and « No, keep it » keeps the scene, which still names every file of its render: {question!r}, saved {saved(port)}, unused {kept} as before {before}")
    delete.click()
    page.wait_for_selector("#ask", state="visible", timeout=10000)
    page.click("#ask-yes")
    asked, freed = U.until(page, CACHE, 10000), U.mock_route(port, "/paintaplate/cache", {"keep": [], "clear": False})
    U.check(asked and name not in saved(port) and not page.evaluate(LISTED, name) and f"Scene {name} deleted." in page.evaluate("window.__lines") and freed["bytes"] > before["bytes"],
            f"« Yes, delete it » removes the scene's file and its row, and says so; Clear unused cache then asks, its render now unused too: {page.text_content('#ask-text')!r}, saved {saved(port)}, unused {freed}")
    page.click("#ask-yes")
    U.wait_log(page, U.added_line("Unused cache cleared:"), 30000, "the unused cache cleared")
    left = U.mock_route(port, "/paintaplate/cache", {"keep": [], "clear": False})
    U.check(left["files"] == 0, f"« Yes, clear it » frees what the scene left: {left} still unused")
    U.no_errors(errors, "with a scene deleted and the cache cleared")
    page.close()
