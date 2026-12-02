"""The live tests' ComfyUI is the one a pod and people install today: ComfyUI's newest release and ComfyUI-LTXVideo's main
branch, from one rule in tools/pins.sh (latest_comfy) that tools/ci_comfyui.sh and tools/pod_setup.sh both read."""
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


class Latest(unittest.TestCase):
    def test_the_live_tests_and_a_pod_take_the_newest_release_and_ltxs_main_branch(self):
        self.assertEqual(len(re.findall(r"^latest_comfy\(\) \{", read("tools", "pins.sh"), re.M)), 1, "tools/pins.sh holds the rule once")
        for script in ("ci_comfyui.sh", "pod_setup.sh"):
            src = read("tools", script)
            self.assertRegex(src, r"COMFY_REF=\$\{[^\n]*\$\(latest_comfy\)\}", script)
            self.assertRegex(src, r"LTX_REF=\$\{[^\n]*origin/HEAD\}", script)
            self.assertNotIn("latest_comfy()", src, f"{script} reads latest_comfy from tools/pins.sh")
            self.assertEqual(subprocess.run(["bash", "-n", os.path.join(ROOT, "tools", script)]).returncode, 0, script)


if __name__ == "__main__":
    unittest.main()
