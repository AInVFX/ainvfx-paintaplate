"""A saved scene deleted (routes.scene_delete, DELETE /paintaplate/scenes/<name>): its file goes and the list no longer
shows it; a name that is not allowed is refused, a scene that is not there answers 404, and a link is never followed or
removed."""
import asyncio
import json
import os
import shutil
import tempfile
import types
import unittest
from unittest import mock

from test_routes import touch  # importing it installs its stand-in for ComfyUI's folder_paths, which routes imports
import routes
from aiohttp import web

SCENE = json.dumps({"format": "paintaplate-scene", "plate": {"path": "plates/shot.mov"}, "edits": []}).encode()


class SceneDelete(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="paintaplate_scenes_")
        self.addCleanup(shutil.rmtree, self.dir)
        patch = mock.patch.object(routes.folder_paths, "get_output_directory", lambda: self.dir, create=True)
        patch.start()
        self.addCleanup(patch.stop)

    def delete(self, name):
        return asyncio.run(routes.scene_delete(types.SimpleNamespace(match_info={"name": name})))

    def test_a_saved_scene_is_deleted(self):
        routes.save_scene("shot010", SCENE)
        routes.save_scene("shot020", SCENE)
        self.assertEqual(json.loads(self.delete("shot010").text), {"deleted": "shot010"})
        self.assertFalse(os.path.exists(routes.scene_path("shot010")))
        self.assertEqual([s["name"] for s in routes.list_scenes()], ["shot020"])

    def test_a_name_not_allowed_or_a_scene_not_there_is_refused(self):
        for bad in ("../x", ".hidden", "a/b", ""):
            with self.assertRaises(web.HTTPBadRequest, msg=bad):
                self.delete(bad)
        with self.assertRaises(web.HTTPNotFound):
            self.delete("never_saved")

    def test_a_link_is_never_followed_or_removed(self):
        target = os.path.join(self.dir, "private.txt")
        touch(target, b"private")
        os.makedirs(os.path.dirname(routes.scene_path("linked")), exist_ok=True)
        os.symlink(target, routes.scene_path("linked"))
        with self.assertRaises(web.HTTPNotFound):
            self.delete("linked")
        self.assertTrue(os.path.islink(routes.scene_path("linked")) and os.path.isfile(target))


if __name__ == "__main__":
    unittest.main()
