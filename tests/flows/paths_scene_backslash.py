"""The scene of paths_scene on a ComfyUI that writes its folders with backslashes, as ComfyUI on Windows writes them
(/mock/backslash): the scene opened again posts no job, Upscale turned on afterwards runs its window and its join alone, and no
value the page posts holds a backslash."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from paths_scene import scene  # noqa: E402


def run(browser, port, U):
    scene(browser, port, U, backslash=True)
