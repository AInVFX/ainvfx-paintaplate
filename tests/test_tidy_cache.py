"""Clear unused cache keeps what a saved scene or the plate on screen uses, and clears everything else Paint a plate made
(cache.py). A scene keeps its plate's folder, the edits' results and SAM's masks in it, but for the renders it does not
name. A plate's folder that nothing names goes whole, its exports and what its graphs wrote aside. The job index records
that name a file that goes go too, and with no plate on screen, those that name no file. Under the input folder, the uploads and the blank plates that nothing names
go, the warm-up's among them, and so do a page's uploads over plain http; a plate a person uploaded stays. The folders left empty go, the scenes' and
the job index's among them."""
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import cache  # noqa: E402


def put(root, files):
    for rel, text in files.items():
        path = os.path.join(root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as fh:
            fh.write(text)


def record(*paths):  # a job record that names these output files
    return json.dumps({"workflow": "edit", "outputs": {"9": {"images": [{"filename": os.path.basename(p), "subfolder": os.path.dirname(p), "type": "output"}
                                                                        for p in paths]}}})


PROMPT = json.dumps({"workflow": "prompt", "outputs": {"5": {"text": ["a red fire"]}}})  # the prompt writer's answer: no file


class TidyCache(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="tidy_cache_")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.out, self.inp = os.path.join(self.dir, "output"), os.path.join(self.dir, "input")

    def rel(self, found):
        return sorted(os.path.relpath(p, self.dir).replace(os.sep, "/") for p, _ in found)

    def left(self):
        return sorted(os.path.relpath(os.path.join(t, n), self.dir).replace(os.sep, "/") for t, _, names in os.walk(self.dir) for n in names)

    def test_a_saved_scene_keeps_its_plates_edits_and_masks_as_the_page_names_its_folders(self):
        put(self.out, {"paintaplate/aaa/proxy_00001_.mp4": "p", "paintaplate/aaa/edits/e1_00001_.png": "e", "paintaplate/aaa/snap/s_00001_.png": "s",
                       "paintaplate/aaa/v1/review_00001_.mp4": "r", "paintaplate/aaa/v2/review_00001_.mp4": "an older render",
                       "paintaplate/jobs/edit.json": record("paintaplate/aaa/edits/e1_00001_.png"),
                       "paintaplate/scenes/desk.paintaplate.json": json.dumps({"folders": ["paintaplate/aaa", "paintaplate/aaa/v1", "paintaplate/up"],
                                                                               "plate": {"path": "plates/desk.mp4"}})})
        self.assertEqual(self.rel(cache.unused(self.out)), ["output/paintaplate/aaa/v2/review_00001_.mp4"])

    def test_a_plates_folder_that_nothing_names_goes_whole_but_for_its_exports_and_what_its_graphs_wrote(self):
        put(self.out, {"paintaplate/bbb/hero_00001_.png": "h", "paintaplate/bbb/proxy_00001_.mp4": "p",  # an opening with no edit: the ingest alone
                       "paintaplate/ccc/snap/s_00001_.png": "s", "paintaplate/ccc/graph/edits_00001_.png": "g", "paintaplate/ccc/v1/export/shot.mov": "x",
                       "paintaplate/edits/edit_00001_.png": "w"})  # a warm-up's, under its workflow's own prefix
        found = ["output/paintaplate/bbb/hero_00001_.png", "output/paintaplate/bbb/proxy_00001_.mp4", "output/paintaplate/ccc/snap/s_00001_.png",
                 "output/paintaplate/edits/edit_00001_.png"]
        self.assertEqual(self.rel(cache.unused(self.out)), found)
        self.assertEqual(self.rel(cache.unused(self.out, ["paintaplate/bbb"])), found[2:])  # the plate on screen keeps its own files

    def test_the_job_records_go_that_name_a_file_that_goes_or_cannot_be_read_and_with_no_plate_those_that_name_none(self):
        put(self.out, {"paintaplate/aaa/edits/e1_00001_.png": "e", "paintaplate/bbb/hero_00001_.png": "h", "paintaplate/jobs/prompt.json": PROMPT,
                       "paintaplate/jobs/kept.json": record("paintaplate/aaa/edits/e1_00001_.png"), "paintaplate/jobs/goes.json": record("paintaplate/bbb/hero_00001_.png"),
                       "paintaplate/jobs/gone.json": record("paintaplate/ddd/hero_00001_.png"), "paintaplate/jobs/broken.json": "{"})
        self.assertEqual(self.rel(cache.unused(self.out, ["paintaplate/aaa"])),  # a plate on screen: the prompt writer's answer stays
                         ["output/paintaplate/bbb/hero_00001_.png", "output/paintaplate/jobs/broken.json", "output/paintaplate/jobs/goes.json",
                          "output/paintaplate/jobs/gone.json"])
        self.assertEqual(self.rel(cache.unused(self.out)),
                         ["output/paintaplate/aaa/edits/e1_00001_.png", "output/paintaplate/bbb/hero_00001_.png", "output/paintaplate/jobs/broken.json",
                          "output/paintaplate/jobs/goes.json", "output/paintaplate/jobs/gone.json", "output/paintaplate/jobs/kept.json",
                          "output/paintaplate/jobs/prompt.json"])

    def test_under_the_input_folder_the_uploads_and_blank_plates_nothing_names_go_and_a_persons_plate_stays(self):
        put(self.inp, {"paintaplate/up/aaaa.png": "u", "paintaplate/up/bbbb.png": "u",
                       "paintaplate/blank/fluid_320x256_25fps_33f.mov": "b", "paintaplate/blank/fluid_960x512_25fps_121f.mov": "b",
                       "paintaplate/blank/fluid_640x384_24fps_49f.mov": "b",
                       "paintaplate/mx6id5gg/boat.mov": "a plate", "paintaplate/mx6id5gg/mx6id5gg_1_e1_mask.png": "m",  # a plate a person uploaded, and an upload over plain http
                       "paintaplate/mx7aaaaa/mx7aaaaa_2_base_0.png": "m",  # over plain http, the plate on screen's
                       "paintaplate/warm/warm.png": "w", "paintaplate/hdr_room/room.1001.exr": "x"})
        os.symlink(os.path.join(self.inp, "paintaplate", "warm", "warm.png"), os.path.join(self.inp, "paintaplate", "up", "link.png"))  # never followed nor listed
        put(self.out, {"paintaplate/scenes/smoke.paintaplate.json": json.dumps({"folders": [], "plate": {"path": "paintaplate/blank/fluid_320x256_25fps_33f.mov"}})})
        keep = ["paintaplate/mx7aaaaa", "paintaplate/blank/fluid_640x384_24fps_49f.mov", "paintaplate/up/bbbb.png"]  # the page: its plate's folder, its plate, its uploads
        self.assertEqual(self.rel(cache.unused(self.out, keep, self.inp)),
                         ["input/paintaplate/blank/fluid_960x512_25fps_121f.mov", "input/paintaplate/mx6id5gg/mx6id5gg_1_e1_mask.png", "input/paintaplate/up/aaaa.png",
                          "input/paintaplate/warm/warm.png"])

    def test_clear_removes_the_folders_it_leaves_empty_the_scenes_and_the_job_indexs_among_them(self):
        put(self.out, {"paintaplate/bbb/proxy_00001_.mp4": "p", "paintaplate/jobs/prompt.json": PROMPT})
        os.makedirs(os.path.join(self.out, "paintaplate", "scenes"))  # its last scene deleted
        put(self.inp, {"paintaplate/up/aaaa.png": "u", "paintaplate/blank/fluid_320x256_25fps_33f.mov": "b"})
        self.assertEqual(cache.clear(self.out, (), self.inp), (4, 3 + len(PROMPT)))
        self.assertEqual(self.left(), [])
        self.assertFalse(os.path.exists(os.path.join(self.out, "paintaplate")) or os.path.exists(os.path.join(self.inp, "paintaplate")))
        put(self.inp, {"paintaplate/up/cccc.png": "u", "paintaplate/mx6id5gg/boat.mov": "a plate"})
        self.assertEqual(cache.clear(self.out, (), self.inp), (1, 1))
        self.assertEqual(self.left(), ["input/paintaplate/mx6id5gg/boat.mov"])  # input/paintaplate stays with the plate a person uploaded


if __name__ == "__main__":
    unittest.main()
